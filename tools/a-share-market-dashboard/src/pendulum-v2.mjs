import { buildSnapshot, pendulumFraction, pendulumTarget, pendulumTimestamp } from './pendulum-strategy.mjs';

export const P2_VERSION = 'US_MARKET_PENDULUM_V2_0';
export const P2_STATES = {
  OPTIMISM_STRENGTHENING: ['乐观强化', 54],
  OPTIMISM_FALTERING: ['乐观动摇', -18],
  PESSIMISM_STRENGTHENING: ['悲观强化', -54],
  PESSIMISM_EASING: ['悲观修复', 18],
};
export const P2_GROUPS = {
  R01: ['经济基本面', 60, 30],
  R02: ['市场运行状况', 40, 20],
  E01: ['经济基本面预期', 60, 30],
  E02: ['市场隐含预期', 40, 20],
};

const p2Fred = (code) => ['FRED · ' + code, 'https://fred.stlouisfed.org/series/' + code];
const p2Cap = ['世界银行 · 美国市值', 'https://data.worldbank.org/indicator/CM.MKT.LCAP.CD?locations=US'];
const p2Pe = ['Dollar Liquidity · NDX', 'https://stock.dollarliquidity.com/en/ndx-forward-pe'];
const p2Eps = ['纳指100 · 同源快照导入', null];
const p2NdxEpsEstimate = [
  ['美股编年史', 'https://historyofmarket.com/zh-cn/nasdaq/ndx-forward-pe/'],
  ['API', 'https://historyofmarket.com/api/ndx/forward-pe.json'],
];
const p2Spf = (code) => [
  '费城联储 SPF · ' + code,
  'https://www.philadelphiafed.org/surveys-and-data/real-time-data-research/median-forecasts',
];
const p2Sources = {
  R01: ['GDPC1', 'UNRATE', 'PCECC96', 'PNFIC1', 'INDPRO', 'CPIAUCSL', 'CPATAX']
    .map((k) => [p2Fred(k)])
    .concat([[['纳斯达克官方月报', null]]]),
  R02: [
    [['Shiller · CAPE', 'https://shillerdata.com/']],
    [p2Cap, p2Fred('GDP')],
    [p2Fred('DFII10')],
    [p2Fred('BOGZ1FL153064486Q')],
    [['FINRA · 融资余额', 'https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics'], p2Cap],
    [['Jay Ritter · 表 9', 'https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf']],
  ],
  E01: ['RGDP', 'UNEMP', 'RCONSUM', 'RNRESIN', 'INDPROD', 'CPI', 'CPROF']
    .map((k) => [p2Spf(k)])
    .concat([p2NdxEpsEstimate]),
  E02: [
    [p2Pe],
    [p2Pe, p2Fred('DGS10')],
    [['Damodaran · FCFE', 'https://pages.stern.nyu.edu/adamodar/New_Home_Page/datafile/histimpl.html']],
    [p2Fred('BAA'), p2Fred('AAA')],
    [p2Fred('BAMLH0A0HYM2'), ['Wind · G1139859', null]],
  ],
};

export const P2_FIELDS = [
  ['R01-A01', '实际 GDP 同比增速', '季，Q4 同比，GDPC1', '+', 10, '增长强 / 增长弱'],
  ['R01-A02', '失业率', '月，12 月水平，UNRATE', '-', 8, '就业较强 / 失业压力较大'],
  ['R01-A03', '实际个人消费支出同比增速', '季，Q4 同比，PCECC96', '+', 6, '需求旺盛 / 需求疲软'],
  ['R01-A04', '实际私人非住宅固定投资同比增速', '季，Q4 同比，PNFIC1', '+', 6, '扩大投资 / 收缩投资'],
  ['R01-A05', '工业生产指数同比增速', '月，12 月同比，INDPRO', '+', 5, '生产扩张 / 生产低迷'],
  ['R01-A06', '总体 CPI 同比', '月，12 月同比，CPIAUCSL', 'C', 5, '温和且有增长 / 高通胀或通缩压力'],
  ['R01-A07', '美国企业税后利润同比增速', '季，Q4 同比，CPATAX，含两项调整', '+', 10, '利润强 / 利润弱'],
  ['R01-A08', '纳指100实际 EPS 同比增速', '月，官方月报中的 Q4 指数 EPS 同比', '+', 10, '实际盈利增长快 / 增长慢或下降'],
  ['R02-A01', '周期调整市盈率 CAPE', '月，12 月传统 Shiller CAPE，倍', '+', 10, '愿付高估值 / 估值受到压缩'],
  ['R02-A02', '巴菲特指数趋势偏离率', '季，Q4 市值与 GDP 之比相对趋势的偏离，%', '+', 5, '高于趋势 / 低于趋势'],
  ['R02-A03', '美国 10 年期实际利率', '日，年末 DFII10，%', 'T', 5, '融资压力缓和 / 利率冲击或增长疲弱'],
  ['R02-A04', '家庭股票配置比例', '季，Q4，BOGZ1FL153064486Q，%', '+', 10, '股票敞口较高 / 股票敞口较低'],
  [
    'R02-A05',
    '融资余额占总市值比例',
    '月度融资、年度市值，12 月末 FINRA 借方余额 ÷ 同年末美国境内上市公司总市值 × 100',
    '+',
    5,
    '杠杆参与高 / 杠杆参与低',
  ],
  [
    'R02-A06',
    '亏损企业 IPO 占比',
    '年，Ritter 全年有效 IPO 样本中上市前 EPS < 0 的百分比',
    '+',
    5,
    '风险容忍度较高 / 较低',
  ],
  ['E01-A01', '实际 GDP 增速预测', '季，SPF RGDP，次年增速', '+', 11, '预计增长较强 / 较弱'],
  ['E01-A02', '失业率预测', '季，SPF UNEMP，次年年均失业率', '-', 9, '预计就业改善 / 承压'],
  ['E01-A03', '实际个人消费支出增速预测', '季，SPF RCONSUM，次年增速', '+', 7, '看好需求 / 看淡需求'],
  ['E01-A04', '实际私人非住宅固定投资增速预测', '季，SPF RNRESIN，次年增速', '+', 7, '看好扩张 / 担忧收缩'],
  ['E01-A05', '工业生产增速预测', '季，SPF INDPROD，次年增速', '+', 6, '看好生产 / 看淡生产'],
  ['E01-A06', '总体 CPI 通胀预测', '季，SPF CPI，次年 Q4 对本年 Q4', 'C', 5, '预期物价稳定 / 预期高通胀或通缩'],
  ['E01-A07', '美国企业税后利润增速预测', '季，SPF CPROF，次年增速', '+', 7, '看好企业利润 / 看淡企业利润'],
  [
    'E01-A08',
    '纳指100未来 12 个月 EPS 增长率',
    '日度预测快照，年末 NTM 相对 LTM 的增长率',
    '+',
    8,
    '盈利增长预期高 / 低',
  ],
  [
    'E02-A01',
    '纳指100远期 PE 历史分位',
    '日，年末原始远期 PE，倍，由本模型做一次排名',
    '+',
    5,
    '对预期盈利给价高 / 给价低',
  ],
  [
    'E02-A02',
    '股债盈利收益率利差',
    '日，同日 100 ÷ 远期 PE − DGS10，百分点',
    '-',
    5,
    '接受较低收益差 / 要求较高收益差',
  ],
  [
    'E02-A03',
    '隐含股票风险溢价 ERP',
    '年，Damodaran 对应年末 Implied ERP (FCFE)，%',
    '-',
    10,
    '要求较低补偿 / 要求较高补偿',
  ],
  ['E02-A04', '企业债信用利差', '月，12 月 BAA − AAA，百分点', '-', 10, '信用利差窄 / 宽'],
  ['E02-A05', '美国高收益债 OAS', '日，年末 BAMLH0A0HYM2，百分点', '-', 10, '对低评级债要求补偿小 / 大'],
].map(([id, name, period, rule, weight, meaning]) => {
  const group = id.slice(0, 3);
  const unit = ['R02-A01', 'E02-A01'].includes(id)
    ? 'MULTIPLE'
    : ['E02-A02', 'E02-A04', 'E02-A05'].includes(id)
      ? 'PERCENTAGE_POINT'
      : 'PERCENT';
  return { id, name, period, rule, weight, meaning, group, unit, sources: p2Sources[group][Number(id.at(-1)) - 1] };
});
const p2ById = new Map(P2_FIELDS.map((f) => [f.id, f]));
const p2OldIds = ['R02-A01', 'E02-A03', 'E02-A04', 'R02-A04', 'R02-A05', 'R02-A06'];

export function p2Defaults(end) {
  return {
    version: P2_VERSION,
    start: 1999,
    end,
    mode: 'review',
    R: 50,
    E: 50,
    items: Object.fromEntries(P2_FIELDS.map((f) => [f.id, { rule: f.rule, weight: f.weight }])),
  };
}
export function validateP2(config, end = pendulumTarget(new Date().toISOString())) {
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  if (
    config?.version !== P2_VERSION ||
    !integer(config.start, 1999, end) ||
    !integer(config.end, config.start, end) ||
    !['review', 'vintage'].includes(config.mode) ||
    Object.keys(config).sort().join() !== 'E,R,end,items,mode,start,version'
  )
    throw new Error('请核对模型版本、回测口径和起止年份');
  if (![config.R, config.E].every((x) => integer(x, 1, 99))) throw new Error('两轴分界须为 1 至 99 的整数');
  if (Object.keys(config.items ?? {}).length !== P2_FIELDS.length) throw new Error(`需要 ${P2_FIELDS.length} 项指标`);
  const totals = { R01: 0, R02: 0, E01: 0, E02: 0 };
  for (const f of P2_FIELDS) {
    const x = config.items[f.id];
    if (
      !x ||
      Object.keys(x).length !== 2 ||
      !integer(x.weight, 0, 100) ||
      !(['+', '-'].includes(f.rule) ? ['+', '-'].includes(x.rule) : x.rule === f.rule)
    )
      throw new Error(f.id + ' 请核对计分规则和整数权重');
    totals[f.group] += x.weight;
  }
  for (const [g, [name, points]] of Object.entries(P2_GROUPS))
    if (totals[g] !== points) throw new Error(name + ' 权重须合计 ' + points + ' 点，当前 ' + totals[g] + ' 点');
  return config;
}

export function p2Micro(value) {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!m) throw new Error('数值格式无效');
  const tail = (m[3] || '').padEnd(7, '0');
  const n = Number(m[2]) * 1e6 + Number(tail.slice(0, 6)) + Number(tail[6] >= '5');
  if (!Number.isSafeInteger(n)) throw new Error('数值超限');
  return m[1] === '-' ? -n : n;
}

function p2Hash(value) {
  let h = 2166136261;
  const s = JSON.stringify(value);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

function p2ValidateRow(r) {
  const f = p2ById.get(r.indicatorId);
  if (!f || !Number.isInteger(r.year) || r.year < 1984 || r.year > 9999) return '指标编号或年份无效';
  if (f.unit !== r.unit) return '单位错误，须为 ' + f.unit;
  if (
    typeof r.source !== 'string' ||
    !r.source.trim() ||
    !['FIRST_SEEN', 'PUBLISHED'].includes(r.availabilityBasis) ||
    !Number.isInteger(r.revision) ||
    r.revision < 0 ||
    !Number.isFinite(pendulumTimestamp(r.availableAt))
  )
    return '来源或版本时间无效';
  const y = String(r.year),
    period = r.sourcePeriod;
  const daily = ['R02-A03', 'E02-A01', 'E02-A02', 'E02-A05', 'E01-A08'].includes(f.id);
  if (daily) {
    const t = Date.parse(period + 'T00:00:00Z');
    const gap = (Date.UTC(r.year, 11, 31) - t) / 86400000;
    if (
      !Number.isFinite(t) ||
      new Date(t).toISOString().slice(0, 10) !== period ||
      gap < 0 ||
      gap > (f.group === 'E01' ? 45 : 7)
    )
      return '超出年末有效日期范围';
  } else {
    const suffix = ['R01-A02', 'R01-A05', 'R01-A06', 'R02-A01', 'R02-A05', 'E02-A04'].includes(f.id)
      ? '-12'
      : ['E02-A03', 'R02-A06'].includes(f.id)
        ? ''
        : '-Q4';
    if (period !== y + suffix) return '观察期不匹配';
  }
  if (
    f.id === 'E01-A08'
      ? r.forecastTarget !== 'NTM'
      : f.group === 'E01' && String(r.forecastTarget) !== String(r.year + 1)
  )
    return '预测期不匹配';
  if (r.withdrawn || r.missingReason) return null;
  if (r.ytd || r.partial) return '非完整年度观测';
  if (['R02-A04', 'R02-A06'].includes(f.id) && (Number(r.value) < 0 || Number(r.value) > 100)) return '比例超出范围';
  try {
    p2Micro(r.value);
  } catch {
    return '观测数值无效';
  }
  return null;
}

// Filter revisions before calculating any target or reference year.
export function p2Snapshot(rows, legacy, asOf) {
  const time = pendulumTimestamp(asOf);
  if (!Number.isFinite(time)) throw new Error('截止时间无效');
  const cells = new Map();
  function add(r, problem) {
    const t = pendulumTimestamp(r.availableAt);
    if (t > time) return;
    const key = r.year + r.indicatorId;
    let prev = cells.get(key);
    // A partial scorecard is a reference only. A complete EPS observation takes precedence.
    if (prev && r.indicatorId === 'R01-A08' && Boolean(prev.row.partial) !== Boolean(r.partial)) {
      if (r.partial) return;
      prev = null;
    }
    if (prev && (prev.t > t || (prev.t === t && prev.row.revision > r.revision))) return;
    if (prev && prev.t === t && prev.row.revision === r.revision) {
      if (
        (prev.row.value == null) !== (r.value == null) ||
        Number(prev.row.value) !== Number(r.value) ||
        prev.row.unit !== r.unit ||
        prev.row.methodId !== r.methodId ||
        prev.row.sourcePeriod !== r.sourcePeriod ||
        Boolean(prev.row.withdrawn) !== Boolean(r.withdrawn) ||
        problem ||
        p2ValidateRow(r)
      )
        prev.error = '同一版本的观测冲突';
      return;
    }
    const error = problem || p2ValidateRow(r);
    const missing = r.withdrawn
      ? '已撤回'
      : r.missingReason ||
        (r.indicatorId === 'R02-A06' && Number(r.inputs?.sampleCount) <= 0 ? '有效 IPO 样本为空' : null) ||
        (r.indicatorId === 'E02-A02' && Number(r.inputs?.['NTM PE']) <= 0 ? '远期市盈率非正' : null) ||
        (['E02-A01', 'R02-A01'].includes(r.indicatorId) && Number(r.value) <= 0 ? '市盈率非正' : null);
    cells.set(key, { row: r, t, error, missing, value: error || missing ? null : p2Micro(r.value) / 1e6 });
  }
  for (const r of rows) add(r);
  const v1 = buildSnapshot(legacy, asOf);
  for (const { row, code, at } of v1.selected.values()) {
    const indicatorId = p2OldIds[Number(row.indicatorId.slice(1)) - 1];
    add(
      {
        ...row,
        indicatorId,
        missingReason: ['MISSING','MISSING_COMPONENT'].includes(code) ? '缺少观测或计算分量' : row.missingReason,
        availableAt: Number.isFinite(at) ? new Date(at).toISOString() : row.availableAt,
        inputs: Object.fromEntries((row.components || []).map((p) => [p.key, p.value + ' ' + p.unit])),
      },
      code && !['WITHDRAWN', 'MISSING', 'MISSING_COMPONENT'].includes(code) ? code : null,
    );
  }
  for (const c of cells.values()) {
    if (c.row.indicatorId !== 'E02-A01' || Number(c.row.value) > 0) continue;
    const spread = cells.get(c.row.year + 'E02-A02');
    if (spread) {
      spread.value = null;
      spread.missing = '远期市盈率非正';
    }
  }
  const manifest = [...cells]
    .map(([k, c]) => [
      k,
      c.t,
      c.row.revision,
      c.row.source,
      c.row.sourcePeriod,
      c.row.methodId,
      c.value,
      c.error,
      c.missing,
    ])
    .sort();
  return { cells, asOf, end: v1.end, inputSnapshotId: P2_VERSION + '-' + p2Hash(manifest) };
}

export function p2Points(rule, x, history, growth, previous) {
  if (!Number.isFinite(x)) return null;
  if (rule === 'C') {
    if (!Number.isFinite(growth)) return null;
    if (x <= 0 || x >= 4) return 75;
    if (x >= 1 && x <= 3 && growth > 0) return 225;
    return growth <= 0 && (x < 1 || x > 3) ? 75 : 150;
  }
  if (rule === 'T') {
    if (!Number.isFinite(growth) || !Number.isFinite(previous)) return null;
    const delta = p2Micro(x) - p2Micro(previous);
    return delta >= 500000 ? 75 : delta <= -500000 ? (growth > 0 ? 225 : 75) : 150;
  }
  if (history?.length !== 15 || !Array.from(history).every(Number.isFinite)) return null;
  const n = history.reduce((s, h) => s + (h < x ? 2 : h === x ? 1 : 0), 0);
  return rule === '+' ? 10 * n : 300 - 10 * n;
}

export function p2Aggregate(scores, config = p2Defaults(2025)) {
  const coverage = { R01: 0, R02: 0, E01: 0, E02: 0 },
    known = { R: 0, E: 0 },
    missing = [];
  for (const { id, group } of P2_FIELDS) {
    const p = scores[id],
      w = config.items[id].weight;
    if (p == null) {
      if (w) missing.push(id);
      continue;
    }
    if (!Number.isInteger(p) || p < 0 || p > 300) throw new Error('单项分超出范围');
    coverage[group] += w;
    known[group[0]] += w * p;
  }
  function axis(a) {
    const m = coverage[a + '01'],
      n = coverage[a + '02'],
      c = m + n,
      lo = known[a],
      hi = lo + (100 - c) * 300;
    const enough = m >= 30 && n >= 20 && c >= 75;
    const high = !enough ? null : lo >= config[a] * 300 ? true : hi < config[a] * 300 ? false : null;
    return { coverage: c, lower: lo / 300, upper: hi / 300, score: c === 100 ? lo / 300 : null, high, enough };
  }
  const R = axis('R'),
    E = axis('E');
  const marketState =
    R.high === null || E.high === null
      ? null
      : R.high
        ? E.high
          ? 'OPTIMISM_STRENGTHENING'
          : 'OPTIMISM_FALTERING'
        : E.high
          ? 'PESSIMISM_EASING'
          : 'PESSIMISM_STRENGTHENING';
  return {
    R,
    E,
    marketState,
    coverage,
    missing,
    dataStatus: !marketState ? 'INSUFFICIENT' : missing.length ? 'BOUNDED' : 'COMPLETE',
  };
}

export function calculateP2(snapshot, year, config = p2Defaults(snapshot.end), computedAt = new Date().toISOString()) {
  const { cells, end, asOf, inputSnapshotId } = snapshot;
  const result = {
    year,
    strategyVersion: P2_VERSION,
    configVersion: p2Hash(config),
    inputSnapshotId,
    computedAt,
    asOf,
    mode: config?.mode,
    marketState: null,
    issues: [],
    details: [],
    dataStatus: 'INVALID',
    R: null,
    E: null,
  };
  try {
    if (!Number.isInteger(year) || year<1999) throw new Error('判断年份无效');
    validateP2(config, Math.max(config?.end, end));
  } catch (e) {
    result.issues.push(e.message);
    return result;
  }
  if (year > end) return { ...result, dataStatus: 'YEAR_OPEN' };
  const scores = {};
  for (const f of P2_FIELDS) {
    const { rule, weight } = config.items[f.id],
      cur = cells.get(year + f.id);
    const growth = cells.get(year + f.group[0] + '01-A01');
    const prev = cells.get(year - 1 + f.id);
    const rank = rule === '+' || rule === '-';
    const referenceYears = rank ? Array.from({ length: 15 }, (_, i) => year - 15 + i) : [];
    const hist = referenceYears.map((y) => cells.get(y + f.id));
    const deps = rank ? [cur, ...hist] : rule === 'T' ? [cur, growth, prev] : [cur, growth];
    const invalid = deps.find((c) => c?.error)?.error;
    const breaks = f.id === 'E01-A07' && year >= 2006 && year - 15 < 2006;
    const mixed = hist.some(
      (c) =>
        c && cur && (c.row.methodId !== cur.row.methodId || (p2EpsInputs[f.id] && c.row.source !== cur.row.source)),
    );
    const missingYears = referenceYears.filter((_, i) => hist[i]?.value == null);
    const xs = hist.map((c) => c?.value);
    const x = cur?.value ?? null;
    const pointsX3 = invalid || breaks || mixed ? null : p2Points(rule, x, xs, growth?.value, prev?.value);
    const reason =
      invalid ||
      cur?.missing ||
      (x == null
        ? f.id === 'E01-A08' ? `缺少 ${year} 年末同口径 EPS` : '缺少当年可用观测'
        : breaks
          ? '2006 年利润口径断点'
          : mixed
            ? '参照期口径不同'
            : missingYears.length
              ? '缺 ' + missingYears.length + ' 年历史'
              : pointsX3 == null
                ? '缺少增长率或上年利率'
                : '');
    if (invalid && weight) result.issues.push(f.id + ' ' + invalid);
    scores[f.id] = pointsX3;
    result.details.push({
      ...f,
      weight,
      rule,
      rawValue: x,
      pointsX3,
      contribution: pointsX3 == null ? null : (weight * pointsX3) / 300,
      referenceYears,
      history: xs,
      missingYears,
      reason,
      row: cur?.row,
      L: rank && pointsX3 != null ? xs.filter((v) => v < x).length : null,
      K: rank && pointsX3 != null ? xs.filter((v) => v === x).length : null,
      growth: growth?.value,
      previous: prev?.value,
      availableAt: cur?.row.availableAt,
    });
  }
  Object.assign(result, p2Aggregate(scores, config));
  if (result.issues.length) Object.assign(result, { dataStatus: 'INVALID', marketState: null });
  return result;
}

export function p2Timeline(rows, legacy, now, config = p2Defaults(pendulumTarget(now))) {
  const timeline = new Map(),
    review = config.mode === 'review' ? p2Snapshot(rows, legacy, now) : null;
  for (let y = config.start; y <= config.end; y++) {
    // Exclude even a revision published at midnight on January 1 in New York.
    const cutoff = Math.min(Date.parse(now), Date.UTC(y + 1, 0, 1, 5) - 1);
    const snap = review || p2Snapshot(rows, legacy, new Date(cutoff).toISOString());
    if (!review && cutoff === Date.UTC(y + 1, 0, 1, 5) - 1) snap.end = y;
    timeline.set(y, calculateP2(snap, y, config));
  }
  return timeline;
}

function p2Ratio(n, den) {
  const micro = ((n < 0n ? -n : n) * 2000000n + den) / (2n * den);
  return (n < 0n ? '-' : '') + String(micro / 1000000n) + '.' + String(micro % 1000000n).padStart(6, '0');
}

const p2EpsInputs = {
  'R01-A08': ['actual', 'base'],
  'E01-A08': ['ntm', 'ltm'],
};
export function p2ImportRow(record) {
  const r = { ...record, imported: true, availabilityBasis: record.availabilityBasis || 'PUBLISHED' };
  const keys = p2EpsInputs[r.indicatorId];
  const get = (k) => r.inputs?.[k] ?? r[k];
  if (!r.methodId) delete r.methodId;
  if (typeof r.sourceRef !== 'string' || !r.sourceRef.trim()) throw new Error('请填写来源引用');
  if (Number.isInteger(r.year) && pendulumTarget(r.availableAt) + 1 < r.year) throw new Error('可用时间早于观测年份');
  if (Object.hasOwn(p2EpsInputs, r.indicatorId) && !r.withdrawn) {
    if (!r.methodId || !r.sourceRef) throw new Error('请注明同源指数 EPS 口径与快照出处');
    const [a, b] = keys.map((k) => pendulumFraction(String(get(k))));
    const [x, d] = a,
      [y, e] = b;
    r.inputs = Object.fromEntries(keys.map(k => [k, get(k)]));
    if (y <= 0n) {
      r.value = null;
      r.missingReason = '亏转盈或基数异常';
    } else {
      r.value = p2Ratio(100n * (x * e - d * y), d * y);
    }
  }
  if (r.indicatorId === 'E02-A02' && !r.withdrawn) {
    const pe = get('pe'),
      dgs10 = get('dgs10');
    if (!pe || dgs10 == null || dgs10 === '') throw new Error('请提供同日的原始远期 PE 和 DGS10');
    const [p, dp] = pendulumFraction(String(pe)),
      [y, dy] = pendulumFraction(String(dgs10));
    r.inputs = { 'NTM PE': pe, DGS10: dgs10 };
    if (p <= 0n) {
      r.value = null;
      r.missingReason = '远期市盈率非正';
    } else r.value = p2Ratio(100n * dp * dy - y * p, p * dy);
  }
  const error = p2ValidateRow(r);
  if (error) throw new Error(r.indicatorId + ' ' + error);
  return r;
}
