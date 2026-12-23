import { homeRefreshDay } from './startup-checks.mjs';
import { buildSnapshot, calculateTimeline, PENDULUM_VERSION } from './pendulum-strategy.mjs';

export const pendulumEmbedded = /* PENDULUM_INPUTS */ null;
export const pendulumColumns =
  'indicatorId,year,value,unit,source,sourcePeriod,availableAt,availabilityBasis,revision,sourceRef';

function pendulumCsv(text) {
  const records = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n';
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(field.trim());
      field = '';
      if (c === '\n') {
        if (row.some(Boolean)) records.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw new Error('CSV 引号未闭合');
  const headers = records.shift();
  if (!headers || !pendulumColumns.split(',').every((k) => headers.includes(k)))
    throw new Error('CSV 缺列，请按模板填写');
  return records.map((cells) => {
    if (cells.length !== headers.length) throw new Error('CSV 列数不一致');
    const item = Object.fromEntries(headers.map((key, i) => [key, cells[i]]));
    for (const key of ['year', 'revision']) item[key] = /^\d+$/.test(item[key]) ? Number(item[key]) : NaN;
    if ('withdrawn' in item) item.withdrawn = /^(true|1)$/i.test(item.withdrawn);
    return item;
  });
}

export function pendulumRecords(text, now) {
  const body = text.trim();
  const file = /^[\[{]/.test(body) ? JSON.parse(body) : pendulumCsv(body);
  const rows = Array.isArray(file) ? file : file?.observations;
  if (file?.example || !Array.isArray(rows) || !rows.length) throw new Error('需要真实年度观测数组');
  const records = rows.map((row) => {
    if (!row || /^(demo|example|fixture|示例|模拟)/i.test(String(row.source).trim()))
      throw new Error('不能导入演示数据');
    // Unknown release times become first-seen now. Date-only publications use the next New York midnight.
    let { availableAt, availabilityBasis } = row;
    if (!availableAt || availabilityBasis === 'FIRST_SEEN') {
      availableAt = now;
      availabilityBasis = 'FIRST_SEEN';
    } else if (/^\d{4}-\d\d-\d\d$/.test(availableAt)) {
      const date = new Date(availableAt + 'T00:00:00Z');
      if (date.toISOString().slice(0, 10) !== availableAt) throw new Error('发布日期无效');
      date.setUTCDate(date.getUTCDate() + 1);
      const midnight = +date;
      date.setUTCHours(5);
      const hour = Number(
        new Intl.DateTimeFormat('en-GB', { hour: '2-digit', timeZone: 'America/New_York' }).format(date),
      );
      availableAt = new Date(midnight + (5 - hour) * 3600000).toISOString();
    }
    if (Date.parse(availableAt) > Date.parse(now)) throw new Error('可用时间晚于当前时间');
    return { ...row, availableAt, availabilityBasis };
  });
  return records;
}

export function parsePendulumFile(text, now) {
  const records = pendulumRecords(text, now);
  const check = buildSnapshot(records, now);
  for (const cell of check.selected.values()) {
    if (cell.code && cell.code !== 'WITHDRAWN')
      throw new Error(cell.row.indicatorId + ' ' + cell.row.year + ' 年导入失败 · ' + cell.code);
  }
  return records;
}

export function pendulumService(win, initial, request) {
  const key = PENDULUM_VERSION;
  let remote = initial,
    local = [],
    cache,
    notice = '',
    running = false;
  const now = () => new Date().toISOString();
  const read = (part) => JSON.parse(win.localStorage.getItem(key + part) ?? 'null');
  const save = (part, value) => win.localStorage.setItem(key + part, JSON.stringify(value));
  try {
    const saved = read(':remote');
    if (saved?.observations?.length && (!remote || Date.parse(saved.checkedAt) > Date.parse(remote.checkedAt)))
      remote = saved;
    const stored = read(':local') ?? [];
    buildSnapshot([...(remote?.observations ?? []), ...stored], now());
    local = stored;
  } catch {
    remote = initial;
    notice = '本地缓存读取失败，使用内置快照';
  }
  function query(asOf) {
    const computedAt = now();
    if (!remote?.observations?.length && !local.length) return null;
    const snapshot = buildSnapshot([...(remote?.observations ?? []), ...local], asOf || computedAt);
    if (!asOf && cache?.snapshotId === snapshot.snapshotId) return cache;
    const result = { ...snapshot, timeline: calculateTimeline(snapshot, computedAt), computedAt };
    if (!asOf) {
      cache = result;
      try {
        const releases = read(':releases') ?? [];
        if (releases.at(-1)?.snapshotId !== snapshot.snapshotId) {
          releases.push({
            snapshotId: snapshot.snapshotId,
            computedAt,
            asOf: snapshot.asOf,
            inputs: [...snapshot.selected.values()].map(({ row }) => [
              row.indicatorId,
              row.year,
              row.availableAt,
              row.revision,
            ]),
            states: [...result.timeline.values()]
              .filter((r) => r.marketState)
              .map((r) => [r.year, r.scoreNumerator, r.marketState]),
          });
          save(':releases', releases);
        }
      } catch {
        notice = '本地空间不足，未保存本次发布记录';
      }
    }
    return result;
  }
  async function refresh(force = false) {
    if (!request || running) return;
    if (!force && remote?.checkedAt && homeRefreshDay(Date.parse(remote.checkedAt)) === homeRefreshDay()) return;
    running = true;
    try {
      const next = await request(force);
      if (!next?.observations?.length || !Number.isFinite(Date.parse(next.checkedAt))) throw new Error();
      buildSnapshot(next.observations, now());
      remote = next;
      notice = '';
      try {
        save(':remote', remote);
      } catch {
        notice = '本地快照保存失败';
      }
    } catch {
      notice = '数据服务读取失败';
    } finally {
      running = false;
    }
  }
  return {
    query,
    refresh,
    get observations() {
      return [...(remote?.observations ?? []), ...local];
    },
    get checkedAt() {
      return remote?.checkedAt;
    },
    get warning() {
      return [notice, ...(remote?.errors ?? [])].filter(Boolean).join(' · ');
    },
    get localCount() {
      return local.length;
    },
    importFile(text) {
      const rows = parsePendulumFile(text, now());
      const combined = [...local, ...rows];
      buildSnapshot([...(remote?.observations ?? []), ...combined], now());
      save(':local', combined);
      local = combined;
      return rows.length;
    },
    clear() {
      save(':local', []);
      local = [];
    },
  };
}
