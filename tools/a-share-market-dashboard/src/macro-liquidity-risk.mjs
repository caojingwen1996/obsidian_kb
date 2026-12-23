import { chartReadoutAttributes } from './chart-readout.mjs';

export const MACRO_LIQUIDITY_VIEW = 'macro-liquidity-risk';
const MACRO_LIQUIDITY_HASH = '#macro-liquidity';
const MACRO_TREND_PATHS = {
  up: 'M2 16l7-7 5 5 9-10m-6 0h6v6',
  down: 'M2 5l7 7 5-5 9 10m-6 0h6v-6',
  flat: 'M7 11h11',
};

export function isMacroLiquidityRoute(hash) {
  return /^#macro-liquidity(?:\/L0[1-6])?$/.test(hash);
}

function renderMacroLiquidityChart(row, points) {
  const values = points.map(point => point.value);
  const labels = points.map(point => macroDate(row, point));
  const min = Math.min(...values), max = Math.max(...values);
  const padding = (max - min) * 0.15 || Math.max(0.01, Math.abs(min) * 0.01);
  const low = min - padding, high = max + padding;
  const times = points.map(point => Date.parse(point.date));
  const x = i => 86 + 320 * (times[i] - times[0]) / (times.at(-1) - times[0]);
  const y = v => 135 - (v - low) / (high - low) * 110;
  const grid = [low, (high + low) / 2, high].map(v => `<line class="macro-liquidity-gridline" x1="82" x2="413" y1="${y(v)}" y2="${y(v)}"/>
      <text x="76" y="${y(v) + 4}" text-anchor="end">${macroFormat(v)}</text>`).join('');
  const marks = points.map((point, i) => `<circle class="macro-liquidity-point" cx="${x(i)}" cy="${y(point.value)}" r="4">
    <title>${labels[i]} · ${macroFormat(point.value)} ${macroEscape(row.unit)}</title></circle>`).join('');
  return `<svg class="macro-liquidity-chart" viewBox="0 0 453 170" role="img" aria-labelledby="macro-liquidity-chart-title" aria-describedby="macro-liquidity-chart-values">
    <title id="macro-liquidity-chart-title">${macroName(row)}走势（${macroEscape(row.unit)}）</title>
    <desc id="macro-liquidity-chart-values">${points.map((p, i) => labels[i] + ' ' + p.value).join('，')}</desc>
    ${grid}<polyline class="macro-liquidity-trend" points="${values.map((v, i) => x(i) + ',' + y(v)).join(' ')}"/>${marks}
    <text x="${x(0)}" y="159" text-anchor="start">${macroDate(row, points[0], true)}</text><text x="${x(points.length - 1)}" y="159" text-anchor="end">${macroDate(row, points.at(-1), true)}</text>
  </svg>`;
}

const MACRO_SAVED = /* MACRO_SNAPSHOT */ null;
const MACRO_DIMENSIONS = {
  L01: {title: '供给规模', goal: '流动性充裕程度', lead: 'L01-03', caption: '广义货币供给'},
  L02: {title: '扩张与收缩', goal: '流动性扩张强度', lead: 'L02-02', caption: '广义货币增速'},
  L03: {title: '期限结构', goal: '资金期限稳定性', lead: 'L03-01', caption: '中期流动性投放'},
  L04: {title: '供给渠道', goal: '资金获取能力', lead: 'L04-03', caption: 'MLF净投放'},
  L05: {title: '配置方向', goal: '信用传导有效性', lead: 'L05-01', caption: 'PSL净投放'},
  L06: {title: '持续性', goal: '流动性维持能力', lead: 'L06-01', caption: '美国TGA余额'},
};
const MACRO_MARKETS = [
  {key: 'cn', title: '中国', reference: /^https?:\/\/(?:www\.)?pbc\.gov\.cn\//i,
    channels: ['L04-06', 'L04-03', 'L05-01', 'L04-04', 'L04-05', 'L04-02']},
  {key: 'us', title: '美国', reference: /^https?:\/\/(?:fred\.stlouisfed\.org|(?:www\.|markets\.)?newyorkfed\.org)\//i,
    channels: ['L04-08', 'L04-01', 'L04-07', 'L04-09']},
];
const MACRO_FREQUENCIES = {daily: '日度', weekly: '周度', monthly: '月度', quarterly: '季度', event: '按事件披露', operation: '按操作期'};
const MACRO_AGES = {daily: 7, weekly: 14, monthly: 65, quarterly: 150};
const macroDecimal = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 3});

const macroSmall = new Intl.NumberFormat('zh-CN', {maximumSignificantDigits: 3});

function macroFormat(value) {
  return (value && Math.abs(value) < 0.001 ? macroSmall : macroDecimal).format(value);
}

function macroEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
}

function macroName(row) { return macroEscape(row?.displayName || row?.name || '观测指标'); }

function macroLatest(row) { return row?.points?.at(-1); }

function macroValue(row) {
  const point = macroLatest(row);
  return point ? macroFormat(point.value) + ' ' + macroEscape(row.unit) : '暂无读数';
}

function macroWarning(row) {
  const point = macroLatest(row);
  if (!point) return row.error || '暂无观测';
  const age = (Date.now() - Date.parse(point.date + 'T00:00:00+08:00')) / 86400000;
  const ended = point.periodEnd && Date.now() >= Date.parse(point.periodEnd + 'T00:00:00+08:00') + 86400000;
  return [ended ? '操作期已结束' : age > MACRO_AGES[row.frequency] ? '观测期较早' : '', row.error].filter(Boolean).join(' · ');
}

function macroDate(row, point = macroLatest(row), short = false) {
  if (!point) return '—';
  if (point.periodEnd && !short) return `${macroEscape(point.date)} 至 ${macroEscape(point.periodEnd)}`;
  const date = row.frequency === 'monthly' ? point.date.slice(0, 7) : point.date;
  return macroEscape(date);
}

function macroChange(row) {
  if (!row || row.frequency === 'event' || row.points.length < 2) return '';
  const prior = row.points.at(-2);
  const change = Number((macroLatest(row).value - prior.value).toFixed(9));
  const unit = row.unit === '%' ? '个百分点' : macroEscape(row.unit);
  const amount = macroFormat(Math.abs(change));
  const direction = change > 0 ? '增加' : change < 0 ? '减少' : '持平';
  const basis = prior.periodEnd ? '上一操作期' : macroDate(row, prior);
  return `较 ${basis} ${direction}${change ? ' ' + amount + ' ' + unit : ''}`;
}

function macroSource(row) {
  const name = macroEscape(row.source);
  return /^https?:\/\//i.test(row.url) ? `<a href="${macroEscape(row.url)}" target="_blank" rel="noopener noreferrer">${name}</a>` : name;
}

function macroLead(id, rows) {
  return rows.find(row => row.id === MACRO_DIMENSIONS[id].lead && macroLatest(row)) ||
    rows.find(row => macroLatest(row)) || rows[0];
}

function macroCoverage(rows) {
  return `${rows.filter(row => macroLatest(row)).length} / ${rows.length} 项有读数`;
}

function macroPeriods(rows) {
  const dates = rows.map(row => macroLatest(row)?.date).filter(Boolean).sort();
  if (dates[0] === dates.at(-1)) return '';
  return ` · 最新读数分属 ${macroEscape(dates[0])} 至 ${macroEscape(dates.at(-1))} 的不同观测期`;
}

function macroSnapshotStatus(snapshot, feedback) {
  const date = snapshot?.checkedAt?.slice(0, 10);
  return `<div class="macro-liquidity-controls"><span>中美市场 · ${date ? '快照 ' + macroEscape(date) : '尚无快照'}</span>
    <span class="macro-liquidity-feedback" role="status">${macroEscape(feedback)}</span></div>`;
}

function macroPriorPeriod(row) {
  const latest = macroLatest(row);
  const prior = row.points.at(-2);
  if (!prior || !Number.isFinite(prior.value)) return null;
  if (row.frequency === 'weekly') {
    return Date.parse(latest.date) - Date.parse(prior.date) === 7 * 86400000 ? prior : null;
  }
  const month = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  return row.frequency === 'monthly' && month(latest.date) - month(prior.date) === 1 ? prior : null;
}

export function macroCardTrend(id, row) {
  const latest = macroLatest(row);
  if (!Number.isFinite(latest?.value)) return {label: '暂无读数'};
  const prior = macroPriorPeriod(row);
  if (!prior) return {label: '缺少上期读数'};
  const value = latest.value, before = prior.value;
  const direction = value > before ? 'up' : value < before ? 'down' : 'flat';
  let label;
  if (id === 'L01' || id === 'L06') {
    const subject = id === 'L01' ? '规模' : '余额';
    label = subject + {up: '上升', down: '下降', flat: '持平'}[direction];
  } else if (id === 'L02') {
    if (value === 0) label = '同比持平';
    else if (value > 0 && before <= 0) label = '转为扩张';
    else if (value < 0 && before >= 0) label = '转为收缩';
    else if (direction === 'flat') label = '增速持平';
    else if (value > 0) label = direction === 'up' ? '扩张加快' : '扩张放缓';
    else label = direction === 'down' ? '收缩加快' : '收缩放缓';
  } else if (value === 0) {
    label = '投放回笼相抵';
  } else {
    const flow = value > 0 ? '净投放' : '净回笼';
    if (before === 0 || Math.sign(before) !== Math.sign(value)) label = '转为' + flow;
    else if (direction === 'flat') label = flow + '持平';
    else label = flow + (Math.abs(value) > Math.abs(before) ? '增加' : '减少');
  }
  return {label, direction};
}

export function renderMacroLiquidityOverview(snapshot, controls = '') {
  const rows = snapshot?.rows || [];
  return `<header class="macro-liquidity-header"><h2 tabindex="-1">宏观流动性风险总览</h2>${controls}</header>
    <section class="macro-liquidity-assessment" aria-labelledby="macro-assessment-title">
      <h3 id="macro-assessment-title">宏观流动性综合评估</h3>
      <div class="macro-assessment-result"><strong>待评估</strong><span class="macro-assessment-score" aria-hidden="true">— <small>/ 100</small></span></div>
      <div class="macro-assessment-track" aria-hidden="true"></div>
      <dl class="macro-assessment-outlook"><div><dt>变化趋势</dt><dd>—</dd></div><div><dt>持续性</dt><dd>—</dd></div></dl>
      <div class="macro-assessment-note"><span>评分口径待定义</span><span>${rows.length ? macroCoverage(rows) : '等待观测数据'}</span></div>
    </section>
    <nav class="macro-liquidity-grid" aria-label="六维流动性状态">
    ${Object.entries(MACRO_DIMENSIONS).map(([id, {title, goal, lead, caption}]) => {
      const row = rows.find(item => item.id === lead);
      const latest = macroLatest(row);
      const available = Number.isFinite(latest?.value);
      const {label, direction} = macroCardTrend(id, row);
      const stamp = latest ? macroDate(row, latest, true) : '';
      const warning = row && macroWarning(row);
      const evidence = row ? [macroName(row), macroDate(row), macroValue(row), macroChange(row), macroEscape(row.qualifier)].filter(Boolean).join(' · ') : caption;
      return `<a class="macro-liquidity-card" data-macro-dimension="${id}" href="${MACRO_LIQUIDITY_HASH}/${id}" title="${evidence}" aria-labelledby="macro-goal-${id}" aria-describedby="macro-dimension-${id}">
        <span class="macro-liquidity-card-title" id="macro-goal-${id}">${goal}</span>
        <span class="macro-liquidity-result"><strong>${available ? macroFormat(latest.value) : '—'}</strong>${available && row.unit ? `<small>${macroEscape(row.unit)}</small>` : ''}</span>
        <span class="macro-liquidity-card-source">${caption}${stamp ? `<time datetime="${stamp}">${stamp}</time>` : ''}</span>
        <span class="macro-liquidity-card-foot"><span class="macro-liquidity-card-trend">
          ${direction ? `<svg class="macro-liquidity-icon" data-direction="${direction}" viewBox="0 0 26 22" aria-hidden="true"><path d="${MACRO_TREND_PATHS[direction]}"/></svg>` : ''}${label}</span>
          <svg class="macro-liquidity-card-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg></span>
        ${warning && warning !== '暂无观测' ? `<small class="macro-liquidity-card-warning">${macroEscape(warning)}</small>` : ''}
        <span class="visually-hidden" id="macro-dimension-${id}">${id} ${title}</span></a>`;
    }).join('')}</nav>`;
}

function macroHistory(row) {
  const points = row?.points || [];
  const schedule = row?.maturitySchedule;
  if (Array.isArray(schedule) && macroLatest(row)) {
    const baseline = Date.parse(macroLatest(row).date);
    const buckets = [0, 0, 0];
    for (const entry of schedule) {
      const days = (Date.parse(entry.date) - baseline) / 86400000;
      if (days > 0 && days <= 90) buckets[days <= 7 ? 0 : days <= 30 ? 1 : 2] += entry.value;
    }
    return `<h2>已公告到期分布</h2><dl class="macro-liquidity-maturities">${buckets.map((v, i) =>
      `<div><dt>${['未来 1–7 天', '8–30 天', '31–90 天'][i]}</dt><dd>${macroFormat(v)} ${macroEscape(row.unit)}</dd></div>`).join('')}</dl>`;
  }
  if (points.length < 2) return '<p class="macro-liquidity-note">至少两个观测期可绘制走势。</p>';
  return renderMacroLiquidityChart(row, points.slice(-12));
}

function pslTickStep(roughStep) {
  const power = 10 ** Math.floor(Math.log10(roughStep || 1));
  return [1, 2, 2.5, 5, 10].find(n => n * power >= roughStep) * power;
}

function pslSeriesPath(samples, field, y) {
  const segments = [];
  let segment = [];
  for (const sample of samples) {
    if (sample[field] != null) segment.push([sample.x, y(sample[field])]);
    else if (segment.length) { segments.push(segment); segment = []; }
  }
  if (segment.length) segments.push(segment);
  return segments.map(points => {
    const path = 'M' + points.map(([x, py]) => x + ',' + py).join(' L');
    const area = field === 'balance' ? `<path class="psl-area" d="${path} V200 H${points[0][0]} Z"/>` : '';
    const dot = points.length === 1 ? `<circle cx="${points[0][0]}" cy="${points[0][1]}" r="2" fill="currentColor"/>` : '';
    return `<g class="psl-${field}">${area}<path class="psl-line" d="${path}"/>${dot}</g>`;
  }).join('');
}

export function renderPslTrend(rows) {
  const balance = rows.find(row => row.id === 'L05-02');
  const flow = rows.find(row => row.id === 'L05-01');
  const series = [balance, flow].map(row => new Map((row?.points || [])
    .filter(p => row.unit === '亿元' && Number.isFinite(p.value))
    .map(p => [p.date.slice(0, 7), p.value])));
  const months = [...new Set(series.flatMap(values => [...values.keys()]))].sort();
  const heading = '<h2 id="macro-psl-title">PSL 抵押补充贷款趋势</h2>';
  const section = '<section class="macro-liquidity-panel macro-psl" aria-labelledby="macro-psl-title">';
  if (!months.length) return section + heading + '<p class="macro-liquidity-warning">暂无可用的 PSL 月度观测。</p></section>';

  const ordinal = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const start = ordinal(months[0]), end = ordinal(months.at(-1));
  const samples = Array.from({length: end - start + 1}, (_, i) => {
    const month = Math.floor((start + i) / 12) + '-' + String((start + i) % 12 + 1).padStart(2, '0');
    return {month, x: end === start ? 500 : Math.round(i * 1000 / (end - start) * 100) / 100,
      balance: series[0].get(month), flow: series[1].get(month)};
  });
  const balanceMax = 4 * pslTickStep(Math.max(0, ...series[0].values()) / 4);
  const flowMax = 2 * pslTickStep(Math.max(0, ...Array.from(series[1].values(), Math.abs)) / 2);
  const yBalance = value => 200 * (1 - value / balanceMax);
  const yFlow = value => 100 * (1 - value / flowMax);
  const signed = value => (value > 0 ? '+' : '') + macroFormat(value);
  const readouts = samples.filter(p => p.balance != null || p.flow != null).map(p => ({
    x: p.x, y: p.flow != null ? yFlow(p.flow) : yBalance(p.balance),
    label: `${p.month}\n期末余额　${p.balance == null ? '暂无数据' : macroFormat(p.balance) + ' 亿元'}\n月度净投放　${p.flow == null ? '暂无数据' : signed(p.flow) + ' 亿元'}`,
  }));
  const axis = (field, labels) => `<div class="psl-axis psl-${field}" aria-hidden="true">${labels.map(label => `<span>${label}</span>`).join('')}</div>`;
  const fractions = [1, .75, .5, .25, 0];
  const tickIndices = [...new Set([0, .25, .5, .75, 1].map(f => Math.round(f * (samples.length - 1))))];
  const last = samples.at(-1);
  const warnings = [balance, flow].map((row, i) => {
    const issue = !series[i].size ? '暂无数据' : macroWarning(row);
    return issue ? (i ? '净投放' : '余额') + ' · ' + issue : '';
  }).filter(Boolean);
  return section + `<header class="psl-heading"><div>${heading}
    <p class="macro-liquidity-note">${months[0]} 至 ${last.month} · 月度 · 亿元</p></div>
    <div class="psl-legend"><span class="psl-balance"><i aria-hidden="true"></i>期末余额（左轴）<b>${last.balance == null ? '—' : macroFormat(last.balance)}</b>${balance?.qualifier ? ' · ' + macroEscape(balance.qualifier) : ''}</span>
    <span class="psl-flow"><i aria-hidden="true"></i>净投放 / 净归还（右轴）<b>${last.flow == null ? '—' : signed(last.flow)}</b></span></div></header>
    ${warnings.length ? `<p class="macro-liquidity-warning">${macroEscape(warnings.join('；'))}</p>` : ''}
    <div class="psl-plot-grid">
      ${axis('balance', fractions.map(f => macroFormat(f * balanceMax)))}
      <svg class="psl-plot" viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-labelledby="macro-psl-title" aria-describedby="macro-psl-desc" ${chartReadoutAttributes(readouts, 0, 200)}>
        <desc id="macro-psl-desc">左轴为期末余额，右轴为月度净投放，负数表示净归还。可用左右方向键逐月查看两项读数。</desc>
        ${[0,50,100,150,200].map(y => `<line class="macro-liquidity-gridline" x1="0" y1="${y}" x2="1000" y2="${y}"/>`).join('')}
        ${pslSeriesPath(samples, 'balance', yBalance)}
        <line class="psl-zero" x1="0" x2="1000" y1="100" y2="100"/>
        ${pslSeriesPath(samples, 'flow', yFlow)}
      </svg>${axis('flow', fractions.map(f => signed((2 * f - 1) * flowMax)))}
      <div class="psl-dates" aria-hidden="true">${tickIndices.map(i => `<span style="left:${samples[i].x / 10}%">${samples[i].month}</span>`).join('')}</div>
    </div>
    <details class="psl-method"><summary>来源与口径</summary><p>中国人民银行 · ${[balance, flow].filter(Boolean).map(row => macroSource({source: row.name, url: row.referenceUrl || row.url})).join(' / ')}</p>
      <p>${macroEscape(flow?.note)} ${macroEscape(balance?.note)}</p></details></section>`;
}

function macroTable(rows, key, heading, label) {
  return `<div class="macro-liquidity-table" data-macro-table="${key}" role="region" aria-label="${label}" tabindex="0"><table aria-labelledby="${heading}">
    <thead><tr><th scope="col">观测指标</th><th scope="col">观测值</th><th scope="col">观测期</th><th scope="col">数据来源</th></tr></thead>
    <tbody>${rows.map(row => {
      const warning = macroWarning(row);
      const point = macroLatest(row);
      const date = macroDate(row, point, true);
      const end = macroEscape(point?.periodEnd);
      const period = point ? `<time datetime="${date}">${date}</time>${end ? ` 至 <time datetime="${end}">${end}</time>` : ''}` : '—';
      return `<tr><th scope="row">${macroName(row)}</th><td>${macroValue(row)}
      ${warning ? `<small class="macro-liquidity-warning">${macroEscape(warning)}</small>` : ''}</td>
      <td>${period}${row.qualifier ? `<span class="macro-liquidity-change">${macroEscape(row.qualifier)}</span>` : ''}</td><td>${macroSource(row)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function renderMacroLiquidityDetail(id, snapshot, controls, selection) {
  const allRows = snapshot?.rows || [];
  const channelPage = id === 'L04';
  const dimensionRows = allRows.filter(row => row.id.startsWith(id + '-'));
  const groups = MACRO_MARKETS.map(({key, title, reference, channels}) => ({
    key, title: channelPage ? `${title} · 央行投放渠道` : title,
    rows: channelPage ? channels.map(key => allRows.find(row => row.id === key)).filter(Boolean) :
      dimensionRows.filter(row => reference.test(row.referenceUrl || row.url)),
  }));
  const rows = channelPage ? groups.flatMap(group => group.rows) : dimensionRows;
  const selected = rows.find(row => row.id === selection) || macroLead(id, rows);
  const options = items => items.map(row => `<option value="${row.id}"${row.id === selected?.id ? ' selected' : ''}>${macroName(row)}</option>`).join('');
  const warning = selected && macroWarning(selected);
  return `<header class="macro-liquidity-header"><div><a class="macro-liquidity-back" data-macro-dimension="" href="${MACRO_LIQUIDITY_HASH}">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8H3m4-4L3 8l4 4"/></svg>返回总览</a>
    <h2 tabindex="-1">${id} · ${MACRO_DIMENSIONS[id].title}</h2></div>${controls}</header>
    <nav class="macro-liquidity-dimensions" aria-label="切换研究维度">${Object.entries(MACRO_DIMENSIONS).map(([key, page]) => `
      <a data-macro-dimension="${key}" href="${MACRO_LIQUIDITY_HASH}/${key}"${id === key ? ' aria-current="page"' : ''}><span>${key}</span>${page.title}</a>`).join('')}</nav>
    ${id === 'L03' ? renderPslTrend(snapshot?.rows || []) : ''}
    ${selected ? `<section class="macro-liquidity-panel"><label class="macro-liquidity-picker">观测指标
      <select data-macro-indicator>${channelPage ? groups.map(group => `<optgroup label="${group.title}">${options(group.rows)}</optgroup>`).join('') : options(rows)}</select></label>
      <div class="macro-liquidity-analysis"><div class="macro-liquidity-reading">
        <h2>${macroName(selected)}</h2><strong>${macroValue(selected)}</strong>
        <span>${macroDate(selected)} · ${MACRO_FREQUENCIES[selected.frequency] || '待披露'}${selected.qualifier ? ' · ' + macroEscape(selected.qualifier) : ''}</span><span class="macro-liquidity-change">${macroChange(selected)}</span>
        ${warning ? `<span class="macro-liquidity-warning">${macroEscape(warning)}</span>` : ''}
        <p class="macro-liquidity-note">${macroEscape(selected.purpose)}</p>
        <details><summary>来源与口径</summary>${macroSource(selected)}
          ${selected.referenceUrl && selected.referenceUrl !== selected.url ? ' · ' + macroSource({url: selected.referenceUrl, source: '观测表原始来源'}) : ''}<p>${macroEscape(selected.note)}</p></details>
      </div><div>${macroHistory(selected)}</div></div></section>` : ''}
    <section class="macro-liquidity-panel"><h2 id="macro-liquidity-table-heading">观测指标明细</h2>
    <p class="macro-liquidity-note">${macroCoverage(rows)}${macroPeriods(rows)}</p>
    <div class="macro-liquidity-market-groups">${groups.map(({key, title, rows: items}) => `<section class="macro-liquidity-market" data-macro-market="${key}">
      <h3 id="macro-liquidity-market-${key}">${title}</h3>
      ${items.length ? macroTable(items, key, `macro-liquidity-market-${key}`, title) :
        '<p class="macro-liquidity-note macro-liquidity-market-empty">暂无已接入指标</p>'}</section>`).join('')}</div></section>`;
}

export function initMacroLiquidityRisk(root, refreshButton) {
  const overview = root.querySelector('[data-macro-overview]');
  const detail = root.querySelector('[data-macro-detail]');
  let snapshot = MACRO_SAVED;
  let dimension = '';
  let selection = '';
  let feedback = /^https?:$/.test(location.protocol) ? '' : '离线快照';
  let loading = false;
  let requested = false;
  let overviewScroll = 0;
  let returnId = '';

  function render(keepContext = false) {
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    refreshButton.setAttribute('aria-disabled', String(loading));
    refreshButton.textContent = loading ? '读取中…' : '刷新数据';
    const controls = macroSnapshotStatus(snapshot, feedback);
    const panel = dimension ? detail : overview;
    const expanded = keepContext ? [...panel.querySelectorAll('details')].map(el => el.open) : [];
    const scrollOffsets = keepContext ? new Map([...panel.querySelectorAll('[data-macro-table]')].map(el => [el.dataset.macroTable, el.scrollLeft])) : null;
    panel.innerHTML = dimension ? renderMacroLiquidityDetail(dimension, snapshot, controls, selection) :
      renderMacroLiquidityOverview(snapshot, controls);
    panel.querySelectorAll('details').forEach((el, i) => { el.open = Boolean(expanded[i]); });
    if (scrollOffsets) panel.querySelectorAll('[data-macro-table]').forEach(el => { el.scrollLeft = scrollOffsets.get(el.dataset.macroTable) || 0; });
    detail.hidden = !dimension;
    overview.hidden = Boolean(dimension);
    if (active && !active.isConnected) {
      const selector = active.matches('[data-macro-indicator]') ? '[data-macro-indicator]' :
        active.matches('[data-macro-dimension]') ? `[data-macro-dimension="${active.dataset.macroDimension}"]` :
        active.matches('.psl-plot') ? '.psl-plot' : active.matches('summary') && active.closest('.macro-psl') ? '.psl-method summary' :
        active.matches('summary') ? '.macro-liquidity-reading summary' : active.matches('.macro-liquidity-header h2') ? '.macro-liquidity-header h2' :
        active.matches('[data-macro-table]') ? `[data-macro-table="${active.dataset.macroTable}"]` : null;
      if (selector) panel.querySelector(selector)?.focus({preventScroll: true});
    }
  }

  async function load(refresh = false) {
    if (loading || !/^https?:$/.test(location.protocol)) return;
    requested = true;
    loading = true;
    feedback = '';
    render(true);
    try {
      const response = await fetch('/api/macro-liquidity' + (refresh ? '?refresh=1' : ''), {cache: 'no-store'});
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.schemaVersion !== 1 || !Array.isArray(data.rows) || !data.rows.length) throw new Error();
      snapshot = data;
      const errors = data.rows.filter(row => row.error).length;
      feedback = errors ? `${errors} 项存在数据缺口，详见各维度` : '';
    } catch {
      feedback = snapshot ? '读取失败，显示已保存的快照' : '读取失败，请重试';
    } finally {
      loading = false;
      render(true);
    }
  }

  function sync({focus = false} = {}) {
    const hash = window.location.hash;
    const next = isMacroLiquidityRoute(hash) ? hash.split('/')[1] || '' : '';
    const previous = dimension;
    if (dimension !== next || !(next ? detail : overview).firstElementChild) {
      dimension = next;
      selection = '';
      render();
    }
    if (!requested) void load();
    if (focus) {
      const target = next ? detail.querySelector('.macro-liquidity-header h2') :
        (previous && returnId && overview.querySelector(`[data-macro-dimension="${returnId}"]`)) || overview.querySelector('.macro-liquidity-header h2');
      target?.focus({preventScroll: true});
      window.scrollTo({top: next ? 0 : overviewScroll, behavior: 'instant'});
    }
  }

  refreshButton.addEventListener('click', () => { void load(true); });
  root.addEventListener('change', event => {
    if (event.target.matches('[data-macro-indicator]')) {
      selection = event.target.value;
      render();
    }
  });
  root.addEventListener('click', event => {
    const link = event.target.closest('a[data-macro-dimension]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.dataset.macroDimension === dimension) return;
    if (!dimension) {
      overviewScroll = window.scrollY;
      returnId = link.dataset.macroDimension;
    }
    window.history.pushState(window.history.state, '', link.hash);
    sync({focus: true});
  });
  return {sync};
}
