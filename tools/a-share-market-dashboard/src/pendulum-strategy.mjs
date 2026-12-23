export const PENDULUM_VERSION = 'US_MARKET_PENDULUM_V1_1';
export const PENDULUM_FIRST_YEAR = 1999;
export const PENDULUM_SENTIMENT = Object.freeze({ 1: '越高越乐观', '-1': '越低越乐观' });
const PENDULUM_HISTORY_START = PENDULUM_FIRST_YEAR - 15;
export const PENDULUM_FIELDS = Object.freeze(
  [
    ['P01', 'cape', '周期调整市盈率', 'MULTIPLE', '倍', '-12', 2, 1, '12 月传统 CAPE，排除总回报版'],
    ['P02', 'impliedErp', '隐含股票风险溢价', 'PERCENT', '%', '', 2, -1, '年末美国隐含 ERP，按 FCFE 计算'],
    [
      'P03',
      'creditSpread',
      '企业债信用利差',
      'PERCENTAGE_POINT',
      '个百分点',
      '-12',
      2,
      -1,
      '12 月 Baa 收益率减同月 Aaa 收益率',
    ],
    [
      'P04',
      'householdEquityShare',
      '家庭股票配置比例',
      'PERCENT',
      '%',
      '-Q4',
      2,
      1,
      '第四季度末家庭与非营利机构直接、间接持股占金融资产比例',
    ],
    [
      'P05',
      'marginToMarketCap',
      '融资余额占总市值比例',
      'PERCENT',
      '%',
      '-12',
      1,
      1,
      '12 月保证金借方余额（百万美元）× 100 万 ÷ 美国境内上市公司年末总市值（美元）× 100%。FINRA 在 2010 年前后调整了统计范围。',
    ],
    [
      'P06',
      'lossMakingIpoShare',
      '亏损企业 IPO 占比',
      'PERCENT',
      '%',
      '',
      1,
      1,
      'Ritter 表 9 全年 IPO 中上市前 EPS 小于 0 的企业比例，不含零收益及年内累计行',
    ],
  ].map(([id, key, name, unit, symbol, period, shares, sign, formula]) =>
    Object.freeze({ id, key, name, unit, symbol, period, shares, sign, formula }),
  ),
);

const pendulumYearFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' });
export function pendulumTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value))
    return NaN;
  const day = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(+day) && day.toISOString().slice(0, 10) === value.slice(0, 10) ? Date.parse(value) : NaN;
}
export function pendulumTarget(asOf) {
  return Number(pendulumYearFormat.format(pendulumTimestamp(asOf))) - 1;
}

// Exact decimal fractions until the single final half-up rounding operation.
export function pendulumFraction(value) {
  if (typeof value !== 'string' || value.length > 70 || !/^[-+]?\d+(?:\.\d+)?$/.test(value))
    throw new Error('INVALID_NUMBER');
  return [BigInt(value.replace('.', '')), 10n ** BigInt(value.split('.')[1]?.length ?? 0)];
}
function pendulumFixed([n, d]) {
  const abs = n < 0n ? -n : n;
  const key = ((abs * 200000000n + d) / (2n * d)) * (n < 0n ? -1n : 1n);
  if (!Number.isSafeInteger(Number(key))) throw new Error('INVALID_NUMBER');
  return Number(key);
}
export function pendulumComposite(id, parts, year) {
  const spread = id === 'P03';
  const keys = spread ? ['BAA', 'AAA'] : ['debit', 'cap'];
  const [a, b] = keys.map((key) => parts.find((p) => p.key === key));
  if (!a || !b || a.value == null || b.value == null) throw new Error('MISSING_COMPONENT');
  if (a.sourcePeriod !== year + '-12' || b.sourcePeriod !== (spread ? year + '-12' : String(year)))
    throw new Error('INVALID_PERIOD');
  if (a.unit !== (spread ? 'PERCENT' : 'MILLION_USD') || b.unit !== (spread ? 'PERCENT' : 'USD'))
    throw new Error('INVALID_UNIT');
  const [x, d] = pendulumFraction(a.value),
    [y, e] = pendulumFraction(b.value);
  if (!spread && (x < 0n || y <= 0n)) throw new Error('INVALID_RANGE');
  return pendulumFixed(spread ? [x * e - y * d, d * e] : [x * e * 100000000n, d * y]);
}

function pendulumCell(row, field) {
  const invalid = (code) => ({ row, code });
  if (row.withdrawn) return invalid('WITHDRAWN');
  if (
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    !['FIRST_SEEN', 'PUBLISHED'].includes(row.availabilityBasis) ||
    ![row.source, row.sourceRef].every((s) => typeof s === 'string' && s.trim())
  )
    return invalid('INVALID_VERSION');
  if (row.unit !== field.unit) return invalid('INVALID_UNIT');
  if (
    row.sourcePeriod !== row.year + field.period ||
    row.ytd ||
    row.partial ||
    pendulumTarget(row.availableAt) < row.year
  )
    return invalid('INVALID_PERIOD');
  if (row.value === null || row.value === '') return invalid('MISSING');
  try {
    const [n, d] = pendulumFraction(row.value);
    if (
      (field.id === 'P01' && n <= 0n) ||
      (field.id === 'P05' && n < 0n) ||
      (['P04', 'P06'].includes(field.id) && (n < 0n || n > 100n * d))
    )
      return invalid('INVALID_RANGE');
    const key = pendulumFixed([n, d]);
    if (row.components && ['P03', 'P05'].includes(field.id)) {
      if (key !== pendulumComposite(field.id, row.components, row.year)) return invalid('INVALID_COMPONENT');
    }
    return { row, key, warning: field.sign < 0 && key <= 0 ? '零值或负值，请核对原表' : null };
  } catch (e) {
    return invalid(e.message);
  }
}

function pendulumDifferentValues(a, b) {
  if (a === b) return false;
  try {
    const [x, d] = pendulumFraction(a),
      [y, e] = pendulumFraction(b);
    return x * e !== y * d;
  } catch {
    return true;
  }
}

export function buildSnapshot(observations, asOf) {
  const cutoff = pendulumTimestamp(asOf);
  if (!Number.isFinite(cutoff)) throw new Error('数据截止时间无效');
  const selected = new Map();
  for (const row of observations) {
    const field = PENDULUM_FIELDS.find((f) => f.id === row.indicatorId);
    if (!field || !Number.isInteger(row.year) || row.year < PENDULUM_HISTORY_START || row.year > 9999)
      throw new Error('指标编号或年份无效');
    const id = row.year + field.id;
    const at = Math.max(
      pendulumTimestamp(row.availableAt),
      ...(row.components ?? []).map((p) => pendulumTimestamp(p.availableAt)),
    );
    if (at > cutoff) continue;
    let cell;
    if (!Number.isFinite(at)) cell = { row, code: 'INVALID_TIME', at: Infinity };
    else {
      cell = pendulumCell(row, field);
      cell.at = at;
    }
    const prior = selected.get(id);
    if (prior) {
      if (prior.at > cell.at || (prior.at === cell.at && prior.row.revision > row.revision)) continue;
      if (prior.at === cell.at && prior.row.revision === row.revision) {
        if (prior.key !== cell.key || prior.code !== cell.code || pendulumDifferentValues(prior.row.value, row.value))
          prior.code = 'CONFLICT';
        continue;
      }
    }
    selected.set(id, cell);
  }
  const end = pendulumTarget(asOf);
  // A deterministic label for the selected input versions, independent of row order.
  const manifest = JSON.stringify([...selected].sort(([a], [b]) => a.localeCompare(b)));
  let hash = 2166136261;
  for (let i = 0; i < manifest.length; i++) hash = Math.imul(hash ^ manifest.charCodeAt(i), 16777619);
  return { selected, asOf, end, snapshotId: PENDULUM_VERSION + '-' + end + '-' + (hash >>> 0).toString(16) };
}

export function pendulumDecision(n, prev) {
  if (!Number.isInteger(n) || n < 0 || n > 300) throw new RangeError('N 超出范围');
  return pendulumTransition(n, prev, 120, 150, 180);
}

function pendulumTransition(n, prev, low, initial, high) {
  const opt = 'OPTIMISTIC',
    pes = 'PESSIMISTIC';
  if (prev === null) return n >= initial ? [opt, 'INIT_AT_OR_ABOVE_50'] : [pes, 'INIT_BELOW_50'];
  if (prev === pes) return n >= high ? [opt, 'SWITCH_TO_OPTIMISTIC'] : [pes, 'KEEP_PESSIMISTIC'];
  if (prev === opt) return n <= low ? [pes, 'SWITCH_TO_PESSIMISTIC'] : [opt, 'KEEP_OPTIMISTIC'];
  throw new RangeError('上一状态无效');
}
export function pendulumRank(x, history, positive) {
  if (history.length !== 15 || ![x, ...history].every(Number.isSafeInteger)) throw new Error('历史窗口无效');
  return rankPendulumWindow(x, history, positive);
}

function rankPendulumWindow(x, history, positive) {
  const span = history.length * 2;
  const lowerCount = history.filter((h) => h < x).length,
    equalCount = history.filter((h) => h === x).length;
  const r = 2 * lowerCount + equalCount,
    u = positive ? r : span - r;
  return { lowerCount, equalCount, u, percentile: (r * 100) / span, adjustedScore: (u * 100) / span };
}
export function calculateTimeline(snapshot, computedAt, through = snapshot.end, fields = PENDULUM_FIELDS) {
  if (
    fields.length !== 6 ||
    fields.some(
      (f, i) =>
        f.id !== PENDULUM_FIELDS[i].id || f.shares !== PENDULUM_FIELDS[i].shares || f.sign !== PENDULUM_FIELDS[i].sign,
    )
  )
    throw new Error('指标配置无效');
  return scorePendulumTimeline(snapshot, computedAt, through, fields);
}

function scorePendulumTimeline(snapshot, computedAt, through, fields, experiment = null) {
  const windowSize = experiment?.windowSize ?? 15;
  const weightTotal = experiment ? 100 : 10;
  const divisor = (2 * windowSize * weightTotal) / 100;
  if (!Number.isFinite(pendulumTimestamp(computedAt)) || !Number.isInteger(through) || through > 9999)
    throw new Error('计算时间或目标年无效');
  const { selected, asOf, snapshotId, end } = snapshot;
  const timeline = new Map();
  let previous = null;
  for (let year = PENDULUM_HISTORY_START; year <= through; year++) {
    const issues = [],
      details = [];
    const result = {
      year,
      strategyVersion: experiment ? experiment.version : PENDULUM_VERSION,
      asOf,
      computedAt,
      snapshotId,
      previousValidYear: previous?.year ?? null,
      previousState: previous?.marketState ?? null,
      dataStatus: null,
      scoreNumerator: null,
      score: null,
      marketState: null,
      reason: null,
      issues,
      details,
    };
    timeline.set(year, result);
    for (let y = Math.max(PENDULUM_HISTORY_START, year - windowSize); y <= year; y++)
      for (const { id } of fields) {
        const cell = selected.get(y + id);
        if (!cell || cell.code) issues.push({ year: y, indicatorId: id, code: cell?.code ?? 'MISSING' });
      }
    result.dataStatus =
      year > end
        ? 'YEAR_OPEN'
        : year < PENDULUM_FIRST_YEAR || year - windowSize < PENDULUM_HISTORY_START
          ? 'WARMUP'
          : issues.some((i) => !['MISSING', 'MISSING_COMPONENT'].includes(i.code))
            ? 'INVALID'
            : issues.some((i) => i.year === year)
              ? 'PENDING'
              : issues.length
                ? 'HISTORY_GAP'
                : 'READY';
    if (result.dataStatus !== 'READY') continue;
    let n = 0;
    for (const { id, shares, sign } of fields) {
      const cell = selected.get(year + id);
      const history = Array.from({ length: windowSize }, (_, k) => selected.get(year - windowSize + k + id).key);
      const rank = rankPendulumWindow(cell.key, history, sign > 0);
      n += rank.u * shares;
      details.push({
        indicatorId: id,
        value: cell.row.value,
        weight: shares / weightTotal,
        direction: sign > 0 ? 'POSITIVE' : 'NEGATIVE',
        windowStart: year - windowSize,
        windowEnd: year - 1,
        ...rank,
        contribution: (rank.u * shares) / divisor,
      });
    }
    const [marketState, reason] = experiment
      ? pendulumTransition(n, result.previousState, experiment.low * divisor, experiment.initial * divisor, experiment.high * divisor)
      : pendulumDecision(n, result.previousState);
    Object.assign(result, {
      scoreNumerator: n, score: n / divisor, marketState,
      reason: experiment && !previous ? 'EXPERIMENT_INITIAL' : reason,
    });
    previous = result;
  }
  return timeline;
}
export function getPendulumView(timeline, requestedYear, mode = 'selected') {
  const requested = timeline.get(requestedYear);
  if (!requested) throw new RangeError('年份超出计算范围');
  const displayed = requested.marketState
    ? requested
    : mode === 'latest'
      ? (timeline.get(requested.previousValidYear) ?? null)
      : null;
  return { requestedYear, requested, displayed, isFallback: !!displayed && displayed !== requested };
}

export function pendulumExperimentDefaults(end) {
  return {
    version: 'PENDULUM_EXPERIMENT_V1',
    start: PENDULUM_FIRST_YEAR, end, mode: 'latest',
    windowSize: 15, low: 40, initial: 50, high: 60,
    weights: PENDULUM_FIELDS.map((f) => f.shares * 10),
    signs: PENDULUM_FIELDS.map((f) => f.sign),
  };
}

export function validatePendulumExperiment(config, end = pendulumTarget(new Date().toISOString())) {
  const defaults = pendulumExperimentDefaults(end);
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  if (!config || config.version !== defaults.version || Object.keys(config).sort().join() !== Object.keys(defaults).sort().join())
    throw new Error('实验方案格式或版本无效');
  if (!integer(config.start, PENDULUM_FIRST_YEAR, end) || !integer(config.end, config.start, end))
    throw new Error('年份须在 1999–' + end + ' 年之间，结束年份不能早于开始年份');
  if (!['latest', 'vintage'].includes(config.mode)) throw new Error('请选择数据口径');
  if (!integer(config.windowSize, 1, 30)) throw new Error('参照窗口须为 1–30 年的整数');
  const { low, initial, high, weights, signs } = config;
  if (![low, initial, high].every((v) => integer(v, 0, 100)) || !(low < initial && initial < high))
    throw new Error('阈值须为 0–100 的整数，且转悲观 < 初始分界 < 转乐观');
  if (!Array.isArray(weights) || weights.length !== 6 || !weights.every((w) => integer(w, 0, 100)) ||
      weights.reduce((a, b) => a + b, 0) !== 100)
    throw new Error('六项权重须为非负整数，合计 100%');
  if (!Array.isArray(signs) || signs.length !== 6 || !signs.every((sign) => sign === 1 || sign === -1))
    throw new Error('请为每项指标选择「越高越乐观」或「越低越乐观」');
  return config;
}

export function runPendulumExperiment(observations, config, now = new Date().toISOString()) {
  validatePendulumExperiment(config, pendulumTarget(now));
  const fields = PENDULUM_FIELDS.map((f, i) => ({ id: f.id, shares: config.weights[i], sign: config.signs[i] }))
    .filter((f) => f.shares > 0);
  function compare(cutoff, through) {
    const snapshot = buildSnapshot(observations, cutoff);
    return {
      reference: calculateTimeline(snapshot, now, through),
      trial: scorePendulumTimeline(snapshot, now, through, fields, config),
    };
  }
  const latest = config.mode === 'latest' && compare(now, config.end);
  const rows = [];
  for (let year = config.start; year <= config.end; year++) {
    // New York is on EST at the January boundary. Exclude every release after the checkpoint.
    const limit = Date.UTC(year + 2, 0, 1, 5) - 1;
    const cutoff = latest ? now : new Date(Math.min(Date.parse(now), limit)).toISOString();
    const { reference, trial } = latest || compare(cutoff, year);
    rows.push({ year, cutoff, reference: reference.get(year), trial: trial.get(year) });
  }
  return rows;
}
