import { initQqqFundamentals } from './qqq-fundamentals.mjs';
import { initMotion, setMotionVisibility, moveWithMotion, motionScrollOptions, requestMotion } from './motion.mjs';
import { initFeaturedMonths } from './featured-months.mjs';
import { vxnHistoricalPercentiles, ndxTemperatureHistory, ndxCurrentEnhancementSignals, NDX_TEMPERATURE_DEFAULTS } from './qqq-temperature.mjs';
import { initDividendMarketTrend, initDividendGrowthTrend } from './dividend-market-trend.mjs';
import { initQqqMonetaryCycle } from './qqq-monetary-cycle.mjs';
import { qqqFedPolicySnapshot, renderEtfFibonacciPlan, updateQqqRetracement, createQqqDailyLoader } from './qqq-fibonacci.mjs';
import { initEtfRatio } from './broad-etf-ratio.mjs';
import { initBroadEtf } from './broad-etf.mjs';
import { chartReadoutAttributes, initChartReadouts } from './chart-readout.mjs';
import { renderRotationComparison, calculateDividendPriceRsi, renderDividendPriceRsiChart, initDividendPriceRsiCharts, initDividendMonthlyBacktest } from './dividend-price-rsi.mjs';
import { initFeaturedReader, initQuoteCollection } from './featured-reader.mjs';
import { initFeaturedTags } from './featured-tags.mjs';
import { initFeaturedSync } from './featured-sync.mjs';
import { dividendTemperatureTechnicals, dividendRsiSeries } from './dividend-temperature.mjs';
import { initFiveYearPlan } from './five-year-plan.mjs';
import { renderDividendYearComparison, initDividendYearComparisons } from './dividend-year-comparison.mjs';
import { initDividendTemperaturePage, initDividendGrowth } from './dividend-temperature-view.mjs';
import { initDividendPlan } from './dividend-plan-view.mjs';
import { dividendExpectedClose, renderDividendCurrentSummaryFromStorage } from './dividend-current-summary.mjs';
import { initEventCalendar } from './event-calendar.mjs';
import { dailyDropComparisons, dailyDropViewState, bindDailyDropDetails } from './daily-drop-detail.mjs';
import { initMarketPendulum } from './market-pendulum.mjs';
import { initLiquidityDashboard } from './liquidity-dashboard.mjs';
import { initSourceCatalog } from './source-catalog.mjs';
import { indexYearPoints, renderMonthlyIndexChart, initMonthlyIndexCharts } from './monthly-index-chart.mjs';
import {
  DIVIDEND_DEFAULT_STRATEGY, DIVIDEND_SCORE_KEYS, DIVIDEND_SCORE_LABELS, DIVIDEND_GRADE_LABELS, DIVIDEND_BUY_RULE,
  validateDividendStrategy, scoreDividendInput,
  readDividendTrial, saveDividendTrial, normalizeDividendStrategy, shouldSyncDividendTrial, resolveDividendManagementStrategy, DIVIDEND_TRIAL_STORAGE_KEY,
} from './dividend-scoring.mjs';
import { initRiskSourceScreen, updateRiskSourceScreen, refreshWindRiskIndicators } from './risk-screen.mjs';
import { initPortfolioAllocation } from './portfolio-allocation.mjs';
import { MACRO_LIQUIDITY_VIEW, initMacroLiquidityRisk, isMacroLiquidityRoute } from './macro-liquidity-risk.mjs';
import { dividendWorkbookPayload, runDividendBacktest, backtestDate, dividendEntryDate } from './dividend-backtest.mjs';
import { calculateDividendWeeklyBollinger, loadDividendBollingerHistory, mergeDividendIndexHistory } from './dividend-bollinger.mjs';
import { renderDividendTaskMonitor, renderDividendTaskSummary, dividendValuationFreshness } from './dividend-task-monitor.mjs';
import { DIVIDEND_INSTRUMENTS, DIVIDEND_INSTRUMENT_STORAGE_KEY, SP_DIVIDEND_BOOTSTRAP, dividendInstrument,
  readInstrumentStrategy, saveInstrumentStrategy, normalizeDividendInstrumentData, loadDividendInstrumentData,
  dividendInstrumentAnnualSeed, dividendInstrumentDayCounts, etfDividendYieldHistory } from './dividend-instruments.mjs';
import { createStartupScreen, marketStartupResult, runStartupChecks, homeRefreshDay, readHomeDailyCache, saveHomeDailyCache, HOME_DAILY_FIELDS } from './startup-checks.mjs';
import {
  BASE_WEIGHTS,
  calculateGreedMetrics,
  calculatePositionMetric,
  calculateValuationMetrics,
  calculateWeightedScore,
  clamp,
  conclusionForScore,
  percentileRank,
} from './core.mjs';
import {
  buildLocalProxyUrl,
  fetchJson,
  isLocalProxyLocation,
  requestTimeout,
  parseCsindexPerformance,
} from './adapters.mjs';
import {
  EXAMPLE_SNAPSHOT,
  createMemoryStorage,
  createDefaultDomainDefinitions,
  refreshDomains,
} from './data-service.mjs';

const LAYER_META = Object.freeze({
  position: { label: '位置层', targetWeight: 40, description: '三大指数相对 MA250 的历史位置' },
  valuation: { label: '估值层', targetWeight: 35, description: '沪深300估值、盈利收益率与 ERP' },
  emotion: { label: '情绪层', targetWeight: 25, description: '市场宽度、涨跌停、成交额与融资' },
});

const STATUS_PRIORITY = Object.freeze({ example: 0, latest: 0, snapshot: 1, expired: 2, missing: 3 });
const STATUS_LABELS = Object.freeze({ example: '示例', latest: '最新', snapshot: '快照', expired: '已过期', missing: '缺失' });
const PORTFOLIO_STORAGE_KEY = 'a-share-market-dashboard:holdings:v1';
const MARGIN_BALANCE_CACHE_STORAGE_KEY = 'a-share-market-dashboard:margin-balance:one-year:v1';
const FEATURED_DELETED_STORAGE_KEY = 'a-share-market-dashboard:featured-deleted:v1';
const ACTIVE_VIEW_STORAGE_KEY = 'a-share-market-dashboard:active-view:v1';
const OBSIDIAN_VAULT_NAME = 'llmwiki';
const TODO_ACTION_TIMEOUT_MS = 12_000;
const TODO_ACTION_ORIGIN = 'http://127.0.0.1:49889';
const REVIEW_DIARY_SAVE_TIMEOUT_MS = 12_000;
const MARGIN_BALANCE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FUGUI_STRATEGY_RULES = Object.freeze({
  allowedOwnership: new Set(['央企', '国企']),
  marketCapMinYi: 1000,
  priceMax: 30,
});
const YOUZHIYOUXING_TEMPERATURE_URL = 'https://youzhiyouxing.cn/data';
const NASDAQ100_SOURCE_URL = 'https://finance.yahoo.com/quote/%5ENDX/';
const ETF_RSI_SNAPSHOT = {
  // ETF_RSI_SNAPSHOT
};
const VXN_DAILY_SNAPSHOT = [
  // VXN_DAILY_SNAPSHOT
];
const NDX_DAILY_SNAPSHOT = {
  // NDX_DAILY_SNAPSHOT
};
const NASDAQ_ETF_SNAPSHOT = {
  // NASDAQ_ETF_SNAPSHOT
};
export const NASDAQ_GRID_LEVELS = Object.freeze([
  Object.freeze({ level: 1, drawdownPercent: -9, assumedPrice: 91, multiplier: 1 }),
  Object.freeze({ level: 2, drawdownPercent: -12.5, assumedPrice: 87.5, multiplier: 1 }),
  Object.freeze({ level: 3, drawdownPercent: -16, assumedPrice: 84, multiplier: 1.5 }),
  Object.freeze({ level: 4, drawdownPercent: -19.5, assumedPrice: 80.5, multiplier: 1.5 }),
  Object.freeze({ level: 5, drawdownPercent: -23, assumedPrice: 77, multiplier: 2 }),
  Object.freeze({ level: 6, drawdownPercent: -26.5, assumedPrice: 73.5, multiplier: 2 }),
  Object.freeze({ level: 7, drawdownPercent: -30, assumedPrice: 70, multiplier: 3 }),
]);
export function parseMarketTurnover(payload) {
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '')
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (payload?.unit !== '亿元' || payload?.scope !== '沪深股票'
      || !validDate(payload.today) || !validDate(payload.startDate)) throw new Error('成交额口径或日期无效');
  const byDate = new Map();
  for (const point of payload.points ?? []) {
    if (validDate(point?.date) && point.date >= payload.startDate && point.date < payload.today
        && typeof point.amount === 'number' && Number.isFinite(point.amount) && point.amount > 0) {
      byDate.set(point.date, point);
    }
  }
  const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!points.length) throw new Error('截至前一天暂无有效的沪深合计数据');
  return { ...payload, points };
}

export function marketTurnoverRequestError(payload, status) {
  return typeof payload?.error === 'string' && payload.error.trim()
    ? payload.error
    : `成交额加载失败：HTTP ${status}`;
}

export function marketTurnoverRanking(data, options = {}) {
  const all = data?.points ?? [];
  const latest = all.at(-1);
  if (!latest) return { points: [], ranked: [], latest: null };
  const months = [3, 6, 12].includes(Number(options.months)) ? Number(options.months) : 12;
  const cutoff = new Date(`${latest.date}T00:00:00Z`);
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate();
  cutoff.setUTCDate(Math.min(day, lastDay));
  const points = all.filter(row => row.date > cutoff.toISOString().slice(0, 10));
  const direction = options.order === 'desc' ? -1 : 1;
  const sorted = [...points].sort((a, b) => direction * (a.amount - b.amount) || b.date.localeCompare(a.date));
  let rank = 0;
  const ranked = sorted.map((row, i) => {
    if (!i || row.amount !== sorted[i - 1].amount) rank = i + 1;
    return { ...row, rank };
  });
  return { points, ranked, latest, months };
}

function renderTurnoverRanking(ranking, options) {
  const { ranked, latest } = ranking;
  const descending = options.order === 'desc';
  const limit = options.expanded ? ranked.length : 10;
  const format = value => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `<section class="turnover-ranking" aria-labelledby="turnover-ranking-heading">
    <div class="turnover-ranking-toolbar"><h3 id="turnover-ranking-heading">成交额排名</h3>
      <div class="turnover-sort" role="group" aria-label="成交额排序方向">${[['asc','从低到高 ↑'],['desc','从高到低 ↓']].map(([value,label]) => `<button type="button" data-turnover-order="${value}" aria-pressed="${descending === (value === 'desc')}">${label}</button>`).join('')}</div>
    </div>
    <div class="turnover-rank-summary"><p>最近交易日在 <strong>${ranked.length}</strong> 个交易日中${descending ? '由高到低' : '由低到高'}排 <strong>第 ${ranked.find(row => row.date === latest.date).rank} 名</strong></p><button type="button" data-turnover-locate>定位最近交易日</button></div>
    <div class="turnover-ranking-scroll${options.expanded ? ' is-expanded' : ''}"><table><thead><tr><th scope="col">排名</th><th scope="col">交易日期</th><th scope="col" aria-sort="${descending ? 'descending' : 'ascending'}">成交额（亿元） ${descending ? '↓' : '↑'}</th></tr></thead><tbody>${ranked.slice(0,limit).map(row => `<tr data-turnover-row="${row.date}" class="${row.date === latest.date ? 'is-latest' : ''}${row.date === options.selectedDate ? ' is-selected' : ''}"><td>${row.rank}</td><td><button type="button" data-turnover-date="${row.date}" aria-label="在走势图定位${row.date}">${row.date}</button>${row.date === latest.date ? '<span class="turnover-latest-badge">最新</span>' : ''}</td><td>${format(row.amount)}</td></tr>`).join('')}</tbody></table></div>
    <div class="turnover-ranking-footer"><span>显示 ${Math.min(limit,ranked.length)} / ${ranked.length} 个交易日</span>${ranked.length > 10 ? `<button class="button-secondary" type="button" data-turnover-expand>${options.expanded ? '收起为前10名' : '展开全部交易日'}</button>` : ''}</div>
  </section>`;
}

export function initMarketTurnoverCard(root, getEntry) {
  const options = { months: 12, order: 'asc', expanded: false, selectedDate: null };
  const render = () => {
    const open = root.querySelector('.turnover-method')?.open;
    root.innerHTML = renderMarketTurnoverCard(getEntry(), options);
    if (open) root.querySelector('.turnover-method')?.setAttribute('open', '');
  };
  const selectDate = date => {
    const { points } = marketTurnoverRanking(getEntry().data, options);
    const index = points.findIndex(row => row.date === date), point = points[index];
    if (!point) return;
    options.selectedDate = date;
    const slider = root.querySelector('#turnover-date-slider');
    const text = `${date} · ${formatNumber(point.amount, 2)} 亿元`;
    slider.value = String(index); slider.setAttribute('aria-valuetext', text);
    root.querySelector('#turnover-selected-value').textContent = text;
    const marker = root.querySelector('#turnover-selected-point');
    marker.setAttribute('cx', String(4 + index / Math.max(1, points.length - 1) * 292));
    marker.setAttribute('cy', String(82 - point.amount / (Math.max(...points.map(row => row.amount)) * 1.05) * 74));
    root.querySelectorAll('[data-turnover-row]').forEach(row => row.classList.toggle('is-selected', row.dataset.turnoverRow === date));
  };
  root.addEventListener('input', event => {
    if (event.target.id !== 'turnover-date-slider') return;
    const { points } = marketTurnoverRanking(getEntry().data, options);
    selectDate(points[Number(event.target.value)]?.date);
  });
  root.addEventListener('change', event => {
    if (!event.target.matches('[data-turnover-months]')) return;
    options.months = Number(event.target.value); options.expanded = false;
    render(); root.querySelector('[data-turnover-months]').focus();
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.turnoverDate) return selectDate(button.dataset.turnoverDate);
    if (button.dataset.turnoverOrder) {
      options.order = button.dataset.turnoverOrder; options.expanded = false;
      render(); root.querySelector(`[data-turnover-order="${options.order}"]`).focus();
    } else if (button.hasAttribute('data-turnover-expand')) {
      options.expanded = !options.expanded; render(); root.querySelector('[data-turnover-expand]')?.focus();
    } else if (button.hasAttribute('data-turnover-locate')) {
      options.expanded = true; options.selectedDate = getEntry().data?.points.at(-1)?.date;
      render(); root.querySelector('[data-turnover-locate]').focus();
      root.querySelector('.turnover-ranking-scroll .is-latest')?.scrollIntoView(motionScrollOptions(root, { block: 'nearest' }));
    }
  });
  render();
  return { render };
}

export function renderMarketTurnoverCard(entry = { status: 'loading' }, options = {}) {
  const heading = '<div><h2 id="market-turnover-heading">每日成交额</h2><small>沪深两市 · 含 A/B 股 · 亿元</small></div>';
  if (!entry.data) return `${heading}<p role="status">${entry.status === 'loading' ? '正在加载近一年数据…' : '成交额待验证'}</p><small>${escapeHtml(entry.error ?? '')}</small>`;
  const ranking = marketTurnoverRanking(entry.data, options);
  const { points, months } = ranking;
  const { incompleteDays = 0 } = entry.data;
  const foundIndex = points.findIndex(row => row.date === options.selectedDate);
  const selectedIndex = foundIndex >= 0 ? foundIndex : points.length - 1;
  const selected = points[selectedIndex];
  const rangeLabel = months === 12 ? '近一年' : months === 6 ? '近六个月' : '近三个月';
  const latest = points.at(-1);
  const high = points.reduce((a, b) => a.amount >= b.amount ? a : b);
  const low = points.reduce((a, b) => a.amount <= b.amount ? a : b);
  const ceiling = high.amount * 1.05;
  const x = index => 4 + index / Math.max(1, points.length - 1) * 292;
  const y = amount => 82 - amount / ceiling * 74;
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(2)},${y(point.amount).toFixed(2)}`).join(' ');
  return `<div class="turnover-layout"><div class="turnover-trend"><div class="turnover-card-heading">${heading}<label>统计范围 <select data-turnover-months aria-label="成交额统计范围">${[[12,'近一年'],[6,'近六个月'],[3,'近三个月']].map(([value,label]) => `<option value="${value}"${months === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label></div>
    <div class="turnover-current"><small>最近交易日成交额 · ${escapeHtml(latest.date)}</small><strong>${formatNumber(latest.amount, 2)}</strong></div>
    <figure class="turnover-chart">
      <svg ${chartReadoutAttributes(points.map((point,i) => ({x:x(i),y:y(point.amount),label:`${point.date}\n成交额 ${formatNumber(point.amount,2)} 亿元`})),8,82)} viewBox="0 0 300 88" preserveAspectRatio="none" role="img" aria-label="${rangeLabel}沪深股票成交额曲线，单位亿元，纵轴从零开始">
        <title>${rangeLabel}成交额：${points[0].date} 至 ${latest.date}，${points.length} 个交易日</title>
        <path d="M4,82 H296" stroke="#d5dde4"/>
        <path d="${path}" fill="none" stroke="#0f8a78" stroke-width="1.6"/>
        <circle id="turnover-selected-point" cx="${x(selectedIndex)}" cy="${y(selected.amount)}" r="3" fill="#2464bf"/>
      </svg>
      <figcaption><span>${points[0].date}</span><span>${latest.date}</span></figcaption>
      <input id="turnover-date-slider" type="range" min="0" max="${points.length - 1}" value="${selectedIndex}" step="1" aria-label="查看每日成交额" aria-valuetext="${selected.date}，${formatNumber(selected.amount, 2)}亿元">
      <output id="turnover-selected-value" for="turnover-date-slider" aria-live="polite">${selected.date} · ${formatNumber(selected.amount, 2)} 亿元</output>
    </figure>
    </div>
    ${renderTurnoverRanking(ranking, { ...options, selectedDate: selected.date })}
    </div>
    ${entry.status === 'missing' ? `<p class="turnover-refresh-error" role="status">刷新失败，保留上次结果：${escapeHtml(entry.error)}</p>` : ''}
    <details class="turnover-method"><summary>数据来源与排名口径</summary>
    <p>截至前一天 · 已发布日度统计。走势图与排名共用所选范围。相同成交额并列排名，同值按日期从新到旧排列。最近交易日以有效统计数据为准；缺失日期不补零。</p>
    <div class="turnover-extrema"><div><small>${rangeLabel}最高</small><strong>${formatNumber(high.amount, 2)}</strong><small>${high.date}</small></div><div><small>${rangeLabel}最低</small><strong>${formatNumber(low.amount, 2)}</strong><small>${low.date}</small></div></div>
    <small class="turnover-source"><a href="https://tushare.pro/document/2?doc_id=215" target="_blank" rel="noopener noreferrer">Tushare · 日度统计</a> · ${points.length} 日${incompleteDays ? ` · ${incompleteDays} 日缺少单边数据，已排除` : ''}${entry.status === 'missing' ? ` · 刷新失败，保留上次结果：${escapeHtml(entry.error)}` : ''}</small></details>`;
}

const CSI_DIVIDEND_SIGNAL_SOURCE_URL = '../../sources/automations/中证红利信号/最新信号.md';
const CSI_DIVIDEND_WORKBOOK_SOURCE_URL = '../../sources/automations/中证红利信号/中证红利每日信号.xlsx';
const HOLDING_STATUSES = new Set(['持有', '观察', '计划加仓', '计划减仓']);
const REVIEW_DIARY_MARKET_TARGET = Object.freeze({
  id: 'review-diary-market-index',
  code: 'market-index',
  name: '大盘指数',
  status: '观察',
});
const REVIEW_DIARY_WEEKDAYS = Object.freeze(['周一', '周二', '周三', '周四', '周五', '周六', '周日']);
const REVIEW_DIARY_MONTH_LABELS = Object.freeze(['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']);
const TODO_QUADRANT_DEFINITIONS = Object.freeze([
  { label: '重要且紧急', shortLabel: 'Q1', description: '立即处理', className: 'is-important-urgent' },
  { label: '重要不紧急', shortLabel: 'Q2', description: '排入计划', className: 'is-important-not-urgent' },
  { label: '紧急不重要', shortLabel: 'Q3', description: '压缩或委托', className: 'is-urgent-not-important' },
  { label: '不重要且不紧急', shortLabel: 'Q4', description: '延后或删除', className: 'is-not-important-not-urgent' },
]);
const TODO_QUADRANTS = Object.freeze(TODO_QUADRANT_DEFINITIONS.map(quadrant => quadrant.label));
const TODO_STATUSES = Object.freeze(['未开始', '进行中', '已完成']);
const ALLOCATION_CATEGORIES = Object.freeze([
  { key: 'strategy', label: '战略资源', color: '#26a68f' },
  { key: 'emerging', label: '新兴', color: '#f3b42b' },
  { key: 'pillar', label: '支柱', color: '#2f7ee6' },
]);
const UNCATEGORIZED_ALLOCATION_CATEGORY = Object.freeze({ key: 'uncategorized', label: '未分类', color: '#8aa0b4' });
const STOCK_CODE_ALIASES = Object.freeze({
  宁德时代: '300750',
  西部矿业: '601168',
  三一重工: '600031',
  兴业银锡: '000426',
  三花智控: '002050',
  航天电子: '600879',
  云铝股份: '000807',
  东阳光: '600673',
  紫光股份: '000938',
  国药现代: '600420',
  中国卫星: '600118',
  中国卫通: '601698',
  中国中车: '601766',
  中国船舶: '600150',
  神马电力: '603530',
  华明装备: '002270',
  中证500ETF南方: '510500',
  有色ETF: '512400',
});
const STOCK_REPORT_LINKS = Object.freeze({
  // STOCK_REPORT_LINKS
});
const STOCK_THREE_FACTOR_REPORT_LINKS = Object.freeze({
  // STOCK_THREE_FACTOR_REPORT_LINKS
});
const DAILY_MONITOR_LINKS = Object.freeze({
  // DAILY_MONITOR_LINKS
});
const EVENT_CALENDAR = Object.freeze(
  // EVENT_CALENDAR
);
const CSI_DIVIDEND_MANAGEMENT_TRIAL = (
  // CSI_DIVIDEND_MANAGEMENT_TRIAL
  null
);

const CSI_DIVIDEND_SCORE_PAYLOAD = Object.freeze(
  // CSI_DIVIDEND_SCORE_PAYLOAD
);
const CSI_DIVIDEND_SCORE_SOURCE_URL = '../../sources/automations/中证红利信号/评分记录.json';
const CSI_DIVIDEND_SIGNAL = Object.freeze(
  // CSI_DIVIDEND_SIGNAL
);
const CSI_DIVIDEND_YIELD_HISTORY = Object.freeze(
  // CSI_DIVIDEND_YIELD_HISTORY
);
const DIVIDEND_TEMPERATURE_BACKTEST_DATA = /* DIVIDEND_TEMPERATURE_BACKTEST_DATA */ null;
const CSI500_HISTORY = Object.freeze(
  // CSI500_HISTORY
  []
);
const CHINEXT_HISTORY = Object.freeze(
  // CHINEXT_HISTORY
  []
);

const CSI_DIVIDEND_INDEX_HISTORY = Object.freeze(
  // CSI_DIVIDEND_INDEX_HISTORY
);
const CSI_DIVIDEND_INDEX_SOURCE_META = Object.freeze(
  // CSI_DIVIDEND_INDEX_SOURCE_META
);
const CSI_DIVIDEND_ANNUAL_PERFORMANCE = Object.freeze(
  // CSI_DIVIDEND_ANNUAL_PERFORMANCE
);

function domain(snapshot, id) {
  return snapshot?.domains?.[id] ?? { data: null, source: null, status: 'missing', dataAt: null, fetchedAt: null, errors: [] };
}

function usableData(snapshot, id) {
  const entry = domain(snapshot, id);
  return ['missing', 'expired'].includes(entry.status) ? null : entry.data;
}

function combineMeta(...entries) {
  const valid = entries.filter(Boolean);
  const worst = valid.reduce((current, entry) => (
    (STATUS_PRIORITY[entry.status] ?? 3) > (STATUS_PRIORITY[current.status] ?? 3) ? entry : current
  ), valid[0] ?? { status: 'missing' });
  return {
    status: worst.status ?? 'missing',
    source: [...new Set(valid.map(entry => entry.source).filter(Boolean))].join(' + ') || '无可靠来源',
    dataAt: Math.min(...valid.map(entry => Number(entry.dataAt)).filter(Number.isFinite)),
    fetchedAt: Math.max(...valid.map(entry => Number(entry.fetchedAt)).filter(Number.isFinite)),
    errors: valid.flatMap(entry => entry.errors ?? []),
  };
}

function alignByDate(left, right) {
  const rightByDate = new Map((right ?? []).map(point => [point.date, point.value]));
  const pairs = (left ?? []).flatMap(point => (
    rightByDate.has(point.date) && Number.isFinite(point.value) && Number.isFinite(rightByDate.get(point.date))
      ? [{ date: point.date, left: point.value, right: rightByDate.get(point.date) }]
      : []
  ));
  return {
    left: pairs.map(point => point.left),
    right: pairs.map(point => point.right),
  };
}

function marginChangePercentile(points, lag = 20) {
  if (!Array.isArray(points) || points.length <= lag) return null;
  const changes = [];
  for (let index = lag; index < points.length; index += 1) {
    const current = points[index]?.value;
    const previous = points[index - lag]?.value;
    if (Number.isFinite(current) && Number.isFinite(previous) && previous !== 0) {
      changes.push((current / previous - 1) * 100);
    }
  }
  return changes.length ? percentileRank(changes, changes.at(-1)) : null;
}

function metricMeta(snapshot, ...domainIds) {
  return combineMeta(...domainIds.map(id => domain(snapshot, id)));
}

function createMetric({ id, layer, label, value = null, percentile = null, score = null, weight, formula, meta, unit = '' }) {
  return { id, layer, label, value, percentile, score, weight, formula, unit, ...meta };
}

export function deriveDashboard(snapshot, windowYears = 5) {
  const shanghai = usableData(snapshot, 'shanghaiHistory');
  const csi300 = usableData(snapshot, 'csi300History');
  const csiAll = usableData(snapshot, 'csiAllHistory');
  const positions = {
    shanghai: Array.isArray(shanghai) ? calculatePositionMetric(shanghai, windowYears) : null,
    csi300: Array.isArray(csi300) ? calculatePositionMetric(csi300, windowYears) : null,
    csiAll: Array.isArray(csiAll) ? calculatePositionMetric(csiAll, windowYears) : null,
  };

  const csi300Stats = usableData(snapshot, 'csi300Stats') ?? [];
  const forwardPePoints = usableData(snapshot, 'forwardPe') ?? [];
  const treasuryPoints = usableData(snapshot, 'treasury') ?? [];
  const alignedForward = alignByDate(forwardPePoints, treasuryPoints);
  const valuation = calculateValuationMetrics({
    ttmPeHistory: csi300Stats.map(point => point.ttmPe),
    forwardPeHistory: alignedForward.left,
    bond10yHistory: alignedForward.right,
  });

  const market = usableData(snapshot, 'market');
  const turnoverHistory = usableData(snapshot, 'turnoverHistory') ?? [];
  const turnoverValues = turnoverHistory.map(point => point.value).filter(Number.isFinite);
  const turnoverPercentile = market && Number.isFinite(market.turnover) && turnoverValues.length
    ? percentileRank([...turnoverValues, market.turnover], market.turnover)
    : null;
  const marginPercentile = marginChangePercentile(usableData(snapshot, 'margin'));
  const greed = calculateGreedMetrics({
    advancers: market?.advancers,
    decliners: market?.decliners,
    limitUp: market?.limitUp,
    limitDown: market?.limitDown,
    turnoverPercentile,
    marginChangePercentile: marginPercentile,
  });

  const metrics = [
    createMetric({ id: 'positionShanghai', layer: 'position', label: '上证指数趋势偏离', value: positions.shanghai?.deviation * 100, percentile: positions.shanghai?.percentile, score: positions.shanghai?.score, weight: BASE_WEIGHTS.positionShanghai, formula: '收盘价 ÷ MA250 - 1；得分 = 100 - 历史分位', meta: metricMeta(snapshot, 'shanghaiHistory'), unit: '%' }),
    createMetric({ id: 'positionCsi300', layer: 'position', label: '沪深300趋势偏离', value: positions.csi300?.deviation * 100, percentile: positions.csi300?.percentile, score: positions.csi300?.score, weight: BASE_WEIGHTS.positionCsi300, formula: '收盘价 ÷ MA250 - 1；得分 = 100 - 历史分位', meta: metricMeta(snapshot, 'csi300History'), unit: '%' }),
    createMetric({ id: 'positionCsiAll', layer: 'position', label: '中证全指趋势偏离', value: positions.csiAll?.deviation * 100, percentile: positions.csiAll?.percentile, score: positions.csiAll?.score, weight: BASE_WEIGHTS.positionCsiAll, formula: '收盘价 ÷ MA250 - 1；得分 = 100 - 历史分位', meta: metricMeta(snapshot, 'csiAllHistory'), unit: '%' }),
    createMetric({ id: 'ttmPe', layer: 'valuation', label: '沪深300 TTM PE', value: valuation.ttmPe?.value, percentile: valuation.ttmPe?.percentile, score: valuation.ttmPe?.score, weight: BASE_WEIGHTS.ttmPe, formula: '得分 = 100 - TTM PE 历史分位', meta: metricMeta(snapshot, 'csi300Stats'), unit: '倍' }),
    createMetric({ id: 'forwardEarningsYield', layer: 'valuation', label: '前瞻盈利收益率', value: valuation.forwardEarningsYield?.value, percentile: valuation.forwardEarningsYield?.percentile, score: valuation.forwardEarningsYield?.score, weight: BASE_WEIGHTS.forwardEarningsYield, formula: '100 ÷ 沪深300前瞻PE', meta: metricMeta(snapshot, 'forwardPe'), unit: '%' }),
    createMetric({ id: 'erp', layer: 'valuation', label: '股权风险溢价 ERP', value: valuation.erp?.value, percentile: valuation.erp?.percentile, score: valuation.erp?.score, weight: BASE_WEIGHTS.erp, formula: '前瞻盈利收益率 - 中国10年期国债收益率', meta: metricMeta(snapshot, 'forwardPe', 'treasury'), unit: '个百分点' }),
    createMetric({ id: 'breadth', layer: 'emotion', label: '上涨家数占比', value: greed.components.breadth.score, percentile: greed.components.breadth.score, score: Number.isFinite(greed.components.breadth.score) ? 100 - greed.components.breadth.score : null, weight: BASE_WEIGHTS.breadth, formula: '上涨家数 ÷ (上涨家数 + 下跌家数)', meta: metricMeta(snapshot, 'market'), unit: '%' }),
    createMetric({ id: 'limitBalance', layer: 'emotion', label: '涨停/跌停强弱', value: greed.components.limitBalance.score, percentile: greed.components.limitBalance.score, score: Number.isFinite(greed.components.limitBalance.score) ? 100 - greed.components.limitBalance.score : null, weight: BASE_WEIGHTS.limitBalance, formula: '涨停数 ÷ (涨停数 + 跌停数)', meta: metricMeta(snapshot, 'market'), unit: '%' }),
    createMetric({ id: 'turnover', layer: 'emotion', label: '全市场成交额分位', value: market?.turnover, percentile: turnoverPercentile, score: Number.isFinite(turnoverPercentile) ? 100 - turnoverPercentile : null, weight: BASE_WEIGHTS.turnover, formula: '当日沪深A股成交额的历史分位', meta: metricMeta(snapshot, 'market', 'turnoverHistory'), unit: '元' }),
    createMetric({ id: 'margin', layer: 'emotion', label: '融资余额20日变化分位', value: marginPercentile, percentile: marginPercentile, score: Number.isFinite(marginPercentile) ? 100 - marginPercentile : null, weight: BASE_WEIGHTS.margin, formula: '融资余额20日变化率的历史分位', meta: metricMeta(snapshot, 'margin'), unit: '%' }),
  ];

  const score = calculateWeightedScore(metrics.map(metric => ({ id: metric.id, score: metric.score, weight: metric.weight })));
  const scoreById = new Map(score.items.map(item => [item.id, item]));
  const enrichedMetrics = metrics.map(metric => ({ ...metric, ...scoreById.get(metric.id) }));
  const layers = Object.fromEntries(Object.entries(LAYER_META).map(([id, meta]) => {
    const layerMetrics = metrics.filter(metric => metric.layer === id);
    const layerScore = calculateWeightedScore(layerMetrics.map(metric => ({ id: metric.id, score: metric.score, weight: metric.weight })));
    const layerMeta = combineMeta(...layerMetrics);
    return [id, {
      id,
      ...meta,
      score: layerScore.score,
      coverage: meta.targetWeight ? clamp(layerScore.coverage / meta.targetWeight * 100) : 0,
      dataAt: layerMeta.dataAt,
      status: layerMeta.status,
      errors: layerMeta.errors,
    }];
  }));

  return {
    mode: snapshot?.mode ?? 'live',
    generatedAt: snapshot?.generatedAt ?? new Date().toISOString(),
    windowYears,
    positions,
    valuation,
    greed,
    metrics: enrichedMetrics,
    layers,
    score,
    margin: domain(snapshot, 'margin'),
    usTreasury10y: domain(snapshot, 'usTreasury10y'),
    usDollarIndex: domain(snapshot, 'usDollarIndex'),
    usdJpy: domain(snapshot, 'usdJpy'),
    conclusion: conclusionForScore(score.score, score.coverage),
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

export function renderMarketSourceDetails(state = {}, derived = {}) {
  const statusText = entry => {
    const status = { loading: '正在读取', latest: '读取成功', snapshot: '本地快照', expired: '缓存已过期', example: '示例数据', missing: '读取失败' }[entry?.status] ?? '尚未读取';
    const errors = [entry?.error, ...(entry?.errors ?? [])].filter(Boolean).join('；');
    return `${status}${entry?.data && entry.status === 'missing' ? '，保留上次结果' : ''}${errors ? `：${errors}` : ''}`;
  };
  const row = (label, source, date, status, note = '', url = '') => {
    const link = /^https?:\/\//i.test(url) ? ` · <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">查看来源</a>` : '';
    return `<li><strong>${escapeHtml(label)}</strong>：${escapeHtml(source || '来源待确认')}；数据日期：${escapeHtml(date || '待确认')}；${escapeHtml(status)}${note ? `。${escapeHtml(note)}` : ''}${link}</li>`;
  };
  const temperature = state.youzhiyouxingTemperature;
  const nasdaq = state.nasdaq100;
  const turnover = state.marketTurnover;
  const signal = state.dividendSignal;
  const rows = [
    row('有知有行温度计', temperature?.proxySource || '有知有行公开温度计', temperature?.data?.updatedText,
      statusText(temperature), '沿用来源页面的更新时间，不代表实时行情。', temperature?.sourceUrl),
    row('中证红利信号', signal?.sourceNote, signal ? `股息率 ${signal.indexDate || '待确认'} / 国债 ${signal.bondDate || '待确认'}` : '',
      signal ? '本地信号记录' : '暂无信号记录', '股债利差由股息率2减去10年国债收益率计算；详细口径及原始Excel见中证红利页面。'),
    row('纳斯达克100', nasdaq?.proxySource, nasdaq?.data?.marketDate || nasdaq?.data?.updatedText,
      statusText(nasdaq), [nasdaq?.data?.valuationNote, nasdaq?.data?.dailyMetricsNote].filter(Boolean).join('；') || '点位按来源交易日展示；未提供的估值字段保持缺失。', nasdaq?.data?.sourceUrl || nasdaq?.sourceUrl),
    row('沪深每日成交额', turnover?.data?.source, turnover?.data?.points?.at(-1)?.date,
      statusText(turnover), `沪深股票，含A/B股，单位亿元；采用已发布日度统计，不代表盘中实时成交额。${turnover?.data?.incompleteDays ? `已排除 ${turnover.data.incompleteDays} 日缺少单边数据的记录。` : ''}`, turnover?.data?.sourceUrl),
    ...[['融资余额', 'margin'], ['美国10年国债收益率', 'usTreasury10y'], ['美元指数', 'usDollarIndex'], ['美元兑日元', 'usdJpy']].map(([label, key]) => {
      const entry = derived[key];
      return row(label, entry?.source, entry?.data?.at(-1)?.date, statusText(entry));
    }),
    row('每日跟踪与事件日历', '本地归档：BBXM每日汇总、老木匠每日汇总；data/市场总览/event-calendar.json', '', '本地内容', '文章按归档日期、事件按计划日期展示；不代表实时行情或事件已经发生。'),
  ];
  return `<ul>${rows.join('')}</ul><p>风险等级是页面规则判断：美债10年收益率高于4.5%、美元指数高于100或美元兑日元达到160时提示高风险，其余情况暂空。示例、缓存、缺失数据均按上方状态披露；暂空不代表低风险。各来源更新节奏和交易日可能不同。</p>`;
}

function formatNumber(value, digits = 1) {
  return Number.isFinite(value) ? new Intl.NumberFormat('zh-CN', { maximumFractionDigits: digits }).format(value) : '—';
}

function formatValue(metric) {
  if (!Number.isFinite(metric.value)) return '—';
  if (metric.id === 'turnover') return `${formatNumber(metric.value / 100_000_000, 0)} 亿`;
  return `${formatNumber(metric.value, 2)}${metric.unit && metric.unit !== '元' ? ` ${metric.unit}` : ''}`;
}

function formatTime(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(timestamp) : '—';
}

function formatSignedPercent(value) {
  if (!Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${formatNumber(value, 2)}%`;
}

export function normalizeNasdaqGridUnitAmount(value, fallback = 10_000) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : fallback;
}

export function parseNasdaqEtfHistory(payload, now = new Date()) {
  const rows = payload?.data?.klines;
  if (!Array.isArray(rows) || !rows.length) throw new Error('ETF 历史行情为空');
  const chinaTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const today = chinaTime.toISOString().slice(0, 10);
  const points = rows.filter(row => String(row).slice(0, 10) <= today).map(row => {
    const [date, , close, high] = String(row).split(',');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
        || !Number.isFinite(Number(close)) || !(Number(close) > 0) || !Number.isFinite(Number(high)) || Number(high) < Number(close)) {
      throw new Error('ETF 历史行情不完整，无法确定前高');
    }
    return { date, close: Number(close), high: Number(high) };
  }).sort((a, b) => a.date.localeCompare(b.date));
  const completedPoints = points.filter(point => point.date < today || chinaTime.getUTCHours() >= 15);
  if (!completedPoints.length) throw new Error('ETF 已收盘日线为空');
  const peak = points.reduce((best, point) => point.high >= best.high ? point : best);
  const latest = completedPoints.at(-1);
  return {
    daily: completedPoints.map(({ date, close }) => ({ date, close })),
    highPrice: peak.high,
    highDate: peak.date,
    close: latest.close,
    date: latest.date,
    startDate: points[0].date,
    endDate: points.at(-1).date,
    drawdownPercent: (latest.close / peak.high - 1) * 100,
    source: payload.proxySource || '东方财富',
    frequency: payload.frequency || 'intraday',
  };
}

export function calculateNasdaqGridPlan(unitAmount = 10_000, drawdownPercent = null, highPrice = null) {
  const amount = normalizeNasdaqGridUnitAmount(unitAmount);
  const hasDrawdown = Number.isFinite(drawdownPercent);
  let cumulativeAmount = 0;
  const levels = NASDAQ_GRID_LEVELS.map(rule => {
    const levelAmount = amount * rule.multiplier;
    cumulativeAmount += levelAmount;
    return {
      ...rule,
      buyPrice: Number.isFinite(highPrice) && highPrice > 0
        ? Math.floor((highPrice * (1 + rule.drawdownPercent / 100) + 1e-10) * 1000) / 1000
        : null,
      levelAmount,
      cumulativeAmount,
      triggered: hasDrawdown ? drawdownPercent <= rule.drawdownPercent : null,
    };
  });
  const triggeredLevels = levels.filter(level => level.triggered === true);
  return {
    unitAmount: amount,
    levels,
    totalAmount: cumulativeAmount,
    triggeredAmount: triggeredLevels.at(-1)?.cumulativeAmount ?? 0,
    nextLevel: levels.find(level => level.triggered !== true) ?? null,
  };
}

export function parseTodoActionResponse(response) {
  return response.json().catch(() => ({})).then(payload => {
    if (!response.ok) {
      throw new Error(payload?.error ? `HTTP ${response.status}: ${payload.error}` : `HTTP ${response.status}`);
    }
    return payload;
  });
}

export async function fetchTodoAction(url, options = {}, fetcher = globalThis.fetch, timeoutMs = TODO_ACTION_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { ...options, signal: controller.signal });
    return await parseTodoActionResponse(response);
  } finally {
    clearTimeout(timer);
  }
}

export function todoActionUrl(path, location = globalThis.location) {
  return isLocalProxyLocation(location) ? `${TODO_ACTION_ORIGIN}${path}` : path;
}

export async function openDividendSignalSource(fetcher = globalThis.fetch, location = globalThis.location) {
  if (!isLocalProxyLocation(location)) {
    throw new Error('请通过“启动面板.command”（Mac）或“启动面板.cmd”（Windows）打开看板，再打开信号源。');
  }
  const result = await fetchTodoAction('/api/open-dividend-source', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }, fetcher);
  if (result?.opened !== true) throw new Error('信号源未能打开，请重启看板服务后重试。');
  return result;
}

export async function loadDailyDividendStrategy(fetcher = globalThis.fetch, location = globalThis.location) {
  if (!isLocalProxyLocation(location)) throw new Error('应用每日策略需通过“启动面板.command”或“启动面板.cmd”打开看板。');
  const settings = await fetchTodoAction('/api/dividend-strategy', { cache: 'no-store' }, fetcher);
  if (!Number.isInteger(settings?.revision) || settings.revision < 0 || validateDividendStrategy(settings.strategy).length) throw new Error('每日策略配置响应无效，请重启看板服务。');
  return { ...settings, strategy: normalizeDividendStrategy(settings.strategy) };
}

export async function loadDividendBacktestData(fetcher = globalThis.fetch, location = globalThis.location) {
  if (!isLocalProxyLocation(location)) throw new Error('请通过“启动面板.command”（Mac）或“启动面板.cmd”（Windows）打开看板，再读取当前Excel回测。');
  const response = await fetcher('/api/dividend-backtest-data', { cache: 'no-store' });
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload?.error || `HTTP ${response.status}`);
    error.indexHistoryMeta = payload?.indexHistoryMeta;
    throw error;
  }
  if (payload?.schemaVersion !== 1 || !Array.isArray(payload.rows) || !Array.isArray(payload.indexPoints)) throw new Error('回测数据格式无效');
  return payload;
}

export async function applyDailyDividendStrategy(strategy, expectedRevision, fetcher = globalThis.fetch, location = globalThis.location) {
  if (!isLocalProxyLocation(location)) throw new Error('应用每日策略需通过“启动面板.command”或“启动面板.cmd”打开看板。');
  if (validateDividendStrategy(strategy).length) throw new Error('参数无效，无法应用到每日测算。');
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error('请先读取有效的每日策略配置。');
  const saved = await fetchTodoAction('/api/dividend-strategy', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ strategy, expectedRevision }),
  }, fetcher);
  if (!Number.isInteger(saved?.revision) || saved.revision < 0 || validateDividendStrategy(saved.strategy).length) throw new Error('每日策略未能保存，请重新读取配置。');
  if (!saved.recalculation?.updatedRows || !saved.recalculation?.view) throw new Error('策略已保存，但当前服务未完成Excel重算，请重启最新版启动面板后再次应用。');
  dividendViewFromData(saved.recalculation.view);
  return saved;
}

function normalizeStockName(value) {
  return String(value ?? '').trim().replace(/\s+/g, '');
}

export function stockSecidFromCode(code) {
  const digits = String(code ?? '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(digits)) return '';
  if (/^[69]/.test(digits)) return `1.${digits}`;
  if (/^[023]/.test(digits)) return `0.${digits}`;
  return '';
}

function stockCodeForTrackingItem(item = {}) {
  const explicitCode = String(item.code ?? '').trim();
  if (stockSecidFromCode(explicitCode)) return explicitCode;
  const normalizedName = normalizeStockName(item.name);
  if (!normalizedName) return '';
  if (STOCK_CODE_ALIASES[normalizedName]) return STOCK_CODE_ALIASES[normalizedName];
  const partialMatch = Object.entries(STOCK_CODE_ALIASES).find(([alias]) =>
    alias.includes(normalizedName) || normalizedName.includes(alias)
  );
  return partialMatch?.[1] ?? '';
}

function secidForTrackingItem(item = {}, report = {}) {
  if (/^[01]\.\d{6}$/.test(String(report.secid ?? ''))) return report.secid;
  return stockSecidFromCode(stockCodeForTrackingItem(item));
}

function reportLinkForTrackingItemFromMap(item, links) {
  const candidates = [item.name, ...Object.entries(STOCK_CODE_ALIASES)
    .filter(([, code]) => code === item.code)
    .map(([name]) => name)]
    .map(normalizeStockName)
    .filter(Boolean);
  for (const candidate of candidates) {
    if (links[candidate]) return links[candidate];
  }
  const partial = Object.entries(links).find(([name]) =>
    candidates.some(candidate => name.includes(candidate) || candidate.includes(name))
  );
  return partial?.[1] ?? '';
}

function reportLinkForTrackingItem(item) {
  return reportLinkForTrackingItemFromMap(item, STOCK_REPORT_LINKS);
}

function threeFactorReportLinkForTrackingItem(item) {
  return reportLinkForTrackingItemFromMap(item, STOCK_THREE_FACTOR_REPORT_LINKS);
}

function dailyMonitorLinkForTrackingItem(item = {}, report = {}) {
  const code = stockCodeForTrackingItem(item);
  const secidCode = String(report.secid ?? '').match(/^[01]\.(\d{6})$/)?.[1] ?? '';
  const candidates = [
    item.code,
    code,
    secidCode,
    item.name,
    ...Object.entries(STOCK_CODE_ALIASES)
      .filter(([, aliasCode]) => [item.code, code, secidCode].includes(aliasCode))
      .map(([name]) => name),
  ].map(normalizeStockName).filter(Boolean);
  for (const candidate of candidates) {
    if (DAILY_MONITOR_LINKS[candidate]) return DAILY_MONITOR_LINKS[candidate];
  }
  const partial = Object.entries(DAILY_MONITOR_LINKS).find(([key]) =>
    candidates.some(candidate => key.includes(candidate) || candidate.includes(key))
  );
  return partial?.[1] ?? null;
}

export function valuationDispositionPresentation(status) {
  return {
    NO_REVALUE: { label: '维持估值', tone: 'no-revalue' },
    LIGHT_REVALUE: { label: '局部重算', tone: 'light-revalue' },
    FULL_REVALUE: { label: '完整重估', tone: 'full-revalue' },
    MANUAL_REVIEW: { label: '人工判断', tone: 'manual-review' },
  }[status] ?? { label: '未提供', tone: 'missing' };
}

export function allocationCategoryForReport(reportHref) {
  const href = (() => {
    try { return decodeURIComponent(reportHref); }
    catch { return reportHref; }
  })();
  if (href.includes('支柱产业')) return 'pillar';
  if (href.includes('战略资源')) return 'strategy';
  if (href.includes('新兴产业')) return 'emerging';
  return '';
}

function holdingValueForTrackingItem(item, holdings) {
  const itemCode = String(item.code ?? '').trim();
  const itemName = normalizeStockName(item.name);
  const holding = holdings.find(entry =>
    (itemCode && String(entry.code ?? '').trim() === itemCode)
    || (itemName && normalizeStockName(entry.name) === itemName)
  );
  const value = Number(holding?.quantity) * Number(holding?.price);
  if (Number.isFinite(value) && value > 0) return value;
  return item.status === '持有' ? 1 : 0;
}

function summarizeTrackingAllocation(items, holdings) {
  const buckets = Object.fromEntries(ALLOCATION_CATEGORIES.map(category => [category.key, { value: 0, targets: [] }]));
  for (const item of items) {
    if (item.status !== '持有') continue;
    const category = allocationCategoryForReport(reportLinkForTrackingItem(item));
    if (!category) continue;
    const value = holdingValueForTrackingItem(item, holdings);
    if (value <= 0) continue;
    buckets[category].value += value;
    buckets[category].targets.push({
      name: item.name,
      code: item.code,
      value,
      percent: 0,
    });
  }
  const total = Object.values(buckets).reduce((sum, bucket) => sum + bucket.value, 0);
  return ALLOCATION_CATEGORIES.map(category => {
    const bucket = buckets[category.key] ?? { value: 0, targets: [] };
    return {
      ...category,
      value: bucket.value,
      percent: total > 0 ? bucket.value / total * 100 : 0,
      targets: bucket.targets
        .map(target => ({ ...target, percent: total > 0 ? target.value / total * 100 : 0 }))
        .sort((left, right) => right.percent - left.percent),
    };
  });
}

function compactText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function nodeText(node) {
  return compactText(node?.textContent ?? '');
}

function tableValueByLabel(documentNode, labels) {
  for (const row of documentNode.querySelectorAll('tr')) {
    const cells = [...row.children].map(nodeText);
    if (cells.length < 2) continue;
    if (labels.some(label => cells[0].includes(label))) return cells[1];
  }
  return '';
}

function trackingCardValue(documentNode, key) {
  const card = documentNode.querySelector(`[data-tracking-key="${key}"]`);
  if (!card) return '';
  const value = nodeText(card.querySelector('.tracking-value'));
  const detail = nodeText(card.querySelector('.tracking-detail'));
  return [value, detail].filter(Boolean).join('；');
}

function firstTextMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return compactText(match[1]);
  }
  return '';
}

function priceRangeOnly(value) {
  const text = compactText(value);
  const match = text.match(/\d+(?:\.\d+)?\s*[—\-–至到]\s*\d+(?:\.\d+)?\s*元(?:\s*\/\s*股)?/);
  return match ? compactText(match[0]) : text;
}

export function leftEdgeFromValueRange(value) {
  const text = compactText(value);
  const match = text.match(/(\d+(?:\.\d+)?)\s*[—\-–至到]\s*\d+(?:\.\d+)?\s*元/);
  const leftEdge = match ? Number(match[1]) : NaN;
  return Number.isFinite(leftEdge) && leftEdge > 0 ? leftEdge : null;
}

export function valueRangePrices(value) {
  const text = compactText(value);
  const match = text.match(/(\d+(?:\.\d+)?)\s*[—\-–至到]\s*(\d+(?:\.\d+)?)/);
  const left = match ? Number(match[1]) : NaN;
  const right = match ? Number(match[2]) : NaN;
  if (!Number.isFinite(left) || !Number.isFinite(right) || left <= 0 || right <= 0 || left >= right) return null;
  return { left, right, center: (left + right) / 2 };
}

export function trackingLeftEdgeDistance({ valueRange, livePrice } = {}) {
  const leftEdge = leftEdgeFromValueRange(valueRange);
  const price = Number(livePrice);
  if (!leftEdge || !Number.isFinite(price) || price <= 0) return Number.POSITIVE_INFINITY;
  return Math.abs(price - leftEdge) / leftEdge;
}

export function trackingSignalForQuote({ valueRange, livePrice, riskRewardRatio } = {}) {
  const range = valueRangePrices(valueRange);
  const price = Number(livePrice);
  if (!range || !Number.isFinite(price) || price <= 0) {
    return { addStars: 0, reducible: false };
  }
  const ratio = riskRewardRatio !== undefined
    ? Number(riskRewardRatio)
    : trackingRiskRewardForQuote({ valueRange, livePrice: price }).ratio;
  const isAddable = ratio > 1;
  if (price < range.left && isAddable) return { addStars: 2, reducible: false };
  if (price < range.center && isAddable) return { addStars: 1, reducible: false };
  return { addStars: 0, reducible: price > range.right };
}

export function trackingRiskRewardForQuote({ valueRange, livePrice } = {}) {
  const range = valueRangePrices(valueRange);
  const price = Number(livePrice);
  if (!range || !Number.isFinite(price) || price <= 0) {
    return { label: '等待实时', ratio: null, sortValue: Number.NEGATIVE_INFINITY };
  }
  const upside = range.right / price - 1;
  const downside = price / range.left - 1;
  if (price <= range.left) {
    return {
      label: '低于下沿',
      ratio: Number.POSITIVE_INFINITY,
      sortValue: Number.POSITIVE_INFINITY,
    };
  }
  if (price >= range.right) {
    return {
      label: '无正向盈亏比',
      ratio: 0,
      sortValue: 0,
    };
  }
  const ratio = upside / downside;
  return {
    label: `约 ${ratio.toFixed(1)}:1`,
    ratio,
    sortValue: ratio,
  };
}

export function trackingQuotePriceOnly(value) {
  const text = compactText(value);
  const price = text.match(/(\d+(?:\.\d+)?)\s*元/)?.[0];
  return price || text;
}

export function pricingDeviationFromText(value) {
  const text = compactText(value);
  const judgement = text.match(/当前判断[：:]\s*([^。；;]+)/)?.[1] || text;
  const mappings = [
    ['严重估值泡沫', '严重估值泡沫'],
    ['估值泡沫', '估值泡沫'],
    ['价格脱锚', '估值泡沫'],
    ['普通高估', '普通高估'],
    ['高溢价', '普通高估'],
    ['可解释估值溢价', '估值溢价'],
    ['合理溢价', '估值溢价'],
    ['估值溢价', '估值溢价'],
    ['公允价值内', '公允价值内'],
    ['折价', '折价'],
    ['证据不足', '证据不足'],
  ];
  return mappings.find(([needle]) => judgement.startsWith(needle))?.[1] || '';
}

export function pricingDeviationToneClass(value) {
  return {
    估值溢价: 'is-premium',
    普通高估: 'is-overvalued',
    估值泡沫: 'is-bubble',
    严重估值泡沫: 'is-severe',
  }[value] ?? 'is-neutral';
}

export function parseValuationListDetails(valueText, kellyText) {
  const value = compactText(valueText);
  const kelly = compactText(kellyText);
  const percent = '(\\d+(?:\\.\\d+)?%)';
  return {
    midpoint: firstTextMatch(value, [/中枢(?:价格)?\s*[：:]?\s*(?:约\s*)?(\d+(?:\.\d+)?)\s*元/]),
    kellyUpside: firstTextMatch(kelly, [new RegExp(`上涨(?:空间|幅度)?\\s*[：:]?\\s*${percent}`)]),
    kellyDownside: firstTextMatch(kelly, [new RegExp(`下跌(?:空间|幅度)?\\s*[：:]?\\s*${percent}`)]),
    kellyBreakEven: firstTextMatch(kelly, [new RegExp(`盈亏平衡概率\\s*[：:]?\\s*${percent}`)]),
    kellyUnavailable: /不适用/.test(kelly),
    kellyPrice: firstTextMatch(kelly, [/现价\s*[：:]?\s*(\d+(?:\.\d+)?\s*元(?:（[^）]+）)?)/]),
  };
}

export function renderValuationListCell(report = {}, fallback = '未获取到') {
  const lines = [escapeHtml(report.valueRange || fallback), `<strong>中枢：${escapeHtml(report.midpoint ? `${report.midpoint}元` : '未获取到')}</strong>`];
  if (report.kellyUnavailable) {
    lines.push('<small>凯利：不适用（详见研报）</small>');
  } else if (report.kellyUpside || report.kellyDownside || report.kellyBreakEven) {
    const upside = Number.parseFloat(report.kellyUpside);
    const downside = Number.parseFloat(report.kellyDownside);
    const payoffRatio = Number.isFinite(upside) && upside >= 0 && Number.isFinite(downside) && downside > 0
      ? `${(upside / downside).toFixed(2)}:1` : '未获取到';
    lines.push(`<small title="研报上涨空间 ÷ 下跌空间">盈亏比：${payoffRatio}</small>`);
    lines.push(`<small>盈亏平衡概率：${escapeHtml(report.kellyBreakEven || '未获取到')}</small>`);
  } else {
    lines.push('<small>凯利：未获取到</small>');
  }
  if (report.kellyPrice) lines.push(`<small class="valuation-reference">研报价：${escapeHtml(report.kellyPrice)}</small>`);
  return `<div class="valuation-list-details">${lines.join('')}</div>`;
}

export function trackingPriceToMidpoint(price, midpoint) {
  const value = Number(midpoint);
  return Number.isFinite(price) && price > 0 && Number.isFinite(value) && value > 0
    ? price / value : null;
}

export function fundamentalStatusToneClass(value) {
  const text = compactText(value);
  // Prefer the explicit overall conclusion over individual metric descriptions.
  const overall = text.match(/综合(?:状态|判断)?\s*[：:]\s*([^；;。\n]+)/)?.[1]
    || text.replace(/^基本面(?:状态|判断)?\s*[：:]\s*/, '').split(/[；;。]/)[0];
  const status = overall.match(/^(改善|稳定|走弱|待确认|待验证|证据不足)/)?.[1];
  if (!status || /待确认|待验证|证据不足/.test(overall)) return 'is-pending';
  return { 改善: 'is-improving', 稳定: 'is-stable', 走弱: 'is-weakening' }[status] || 'is-pending';
}

export function parseReportSummary(html) {
  if (typeof DOMParser === 'undefined') return {};
  const documentNode = new DOMParser().parseFromString(html, 'text/html');
  const bodyText = nodeText(documentNode.body);
  const secid = documentNode.querySelector('meta[name="stock-secid"]')?.getAttribute('content')
    || firstTextMatch(html, [/stock-quote\?secid=([01]\.\d{6})/])
    || stockSecidFromCode(firstTextMatch(bodyText, [/证券代码[：:]\s*(\d{6})(?:\.(?:SH|SZ|BJ))?/i]));
  const fundamental = trackingCardValue(documentNode, 'fundamental-status')
    || tableValueByLabel(documentNode, ['基本面状态', '基本面判断'])
    || [
      tableValueByLabel(documentNode, ['估值状态']),
      tableValueByLabel(documentNode, ['操作建议']),
    ].filter(Boolean).join('；')
    || firstTextMatch(bodyText, [
      /我的判断[：:]\s*([^。；]{8,120})/,
      /一句话[：:]\s*([^。；]{8,120})/,
    ]);
  const valueText = trackingCardValue(documentNode, 'fair-value-range')
    || trackingCardValue(documentNode, 'dynamic-value-range')
    || tableValueByLabel(documentNode, ['公允价值区间', '综合公允价值', '综合估值区间', '公允价值', '估值区间'])
    || firstTextMatch(bodyText, [
      /综合公允价值(?:为|取)?\s*([0-9.]+[—\\-–至到][0-9.]+\s*元(?:\/股)?)/,
      /公允价值(?:为|取)?\s*([0-9.]+[—\\-–至到][0-9.]+\s*元(?:\/股)?)/,
      /综合估值区间\s*([0-9.]+[—\\-–至到][0-9.]+\s*元(?:\/股)?)/,
    ]);
  const valueRange = priceRangeOnly(valueText);
  const valuationDetails = parseValuationListDetails(
    `${valueText}；中枢：${tableValueByLabel(documentNode, ['公允价值中枢'])}`,
    nodeText(documentNode.querySelector('.kelly-summary')) || tableValueByLabel(documentNode, ['凯利测算'])
  );
  const pricingDeviationCard = documentNode.querySelector('[data-tracking-key="pricing-deviation"]')
    || documentNode.querySelector('[data-tracking-key="trading-premium"]');
  const pricingDeviation = pricingDeviationFromText(
    firstTextMatch(nodeText(pricingDeviationCard?.querySelector('.tracking-detail')), [
      /当前判断[：:]\s*([^。；]{2,30})/,
    ])
    || nodeText(pricingDeviationCard?.querySelector('[aria-current="true"], .pricing-level.active'))
    || nodeText(pricingDeviationCard?.querySelector('.tracking-value'))
    || tableValueByLabel(documentNode, ['交易定价偏离', '交易定价偏离状态', '交易溢价状态', '估值泡沫判断', '估值状态'])
  );
  const reportQuote = trackingCardValue(documentNode, 'daily-quote')
    || tableValueByLabel(documentNode, ['当前价格及时间', '当前价格'])
    || firstTextMatch(bodyText, [/当前价格[：:]\s*([^。；]{3,80})/]);
  const riskDirection = firstTextMatch(bodyText, [
    /风险方向[：:]\s*([^。；，,]{2,40})/,
    /(风险重新增强)/,
    /(风险明显增强)/,
    /(风险增强)/,
    /(风险持平)/,
    /(风险减弱)/,
    /(风险释放)/,
  ]) || tableValueByLabel(documentNode, ['风险方向']);
  return {
    secid,
    fundamental,
    valueRange,
    ...valuationDetails,
    pricingDeviation,
    reportQuote,
    riskDirection,
    sourceUpdated: documentNode.querySelector('#daily-tracking')?.getAttribute('data-updated-at')
      || firstTextMatch(bodyText, [/报告生成时间[：:]\s*([^。；]{6,50})/]),
  };
}

function textFromHtmlFragment(value) {
  if (typeof DOMParser !== 'undefined') {
    const documentNode = new DOMParser().parseFromString(String(value ?? ''), 'text/html');
    return nodeText(documentNode.body);
  }
  return compactText(String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'"));
}

export function parseThreeFactorSummary(html) {
  const source = String(html ?? '');
  if (!source.trim()) return {};
  const cards = [];
  if (typeof DOMParser !== 'undefined') {
    const documentNode = new DOMParser().parseFromString(source, 'text/html');
    for (const card of documentNode.querySelectorAll('.factor-summary .factor-card')) {
      cards.push({
        label: nodeText(card.querySelector('p')),
        value: nodeText(card.querySelector('strong')),
        tone: ['positive', 'neutral', 'negative'].find(tone => card.classList.contains(tone)) ?? 'neutral',
      });
    }
  } else {
    const summaryHtml = source.match(/<section\b[^>]*class=["'][^"']*factor-summary[^"']*["'][^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? '';
    for (const match of summaryHtml.matchAll(/<div\b[^>]*class=["']([^"']*\bfactor-card\b[^"']*)["'][^>]*>([\s\S]*?)<\/div>/gi)) {
      const label = textFromHtmlFragment(match[2].match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '');
      const value = textFromHtmlFragment(match[2].match(/<strong\b[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? '');
      const tone = ['positive', 'neutral', 'negative'].find(candidate => new RegExp(`(?:^|\\s)${candidate}(?:\\s|$)`).test(match[1])) ?? 'neutral';
      cards.push({ label, value, tone });
    }
  }
  const summary = {};
  for (const card of cards) {
    const key = card.label.includes('综合') ? 'overall'
      : card.label.includes('竞争') ? 'competition'
      : card.label.includes('流动') ? 'liquidity'
      : card.label.includes('情绪') ? 'emotion'
      : '';
    if (key && card.value) summary[key] = { value: card.value, tone: card.tone };
  }
  return summary;
}

function threeFactorToneClass(tone) {
  return ['positive', 'neutral', 'negative'].includes(tone) ? `is-${tone}` : 'is-neutral';
}

function metricStatus(metric) {
  return Number.isFinite(metric.score) ? metric.status : 'missing';
}

function normalizeSignalLevel(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^([ABCD])(?:[（(](.+)[）)])?$/);
  return match ? { grade: match[1], label: match[2] ?? '' } : { grade: '', label: text };
}

function signalDataTime(signal) {
  const date = signal?.indexDate || signal?.recordDate;
  const timestamp = date ? Date.parse(`${date}T15:00:00+08:00`) : NaN;
  return Number.isFinite(timestamp) ? timestamp : null;
}

function parseNumberFromText(value) {
  const match = String(value ?? '').replaceAll(',', '').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function parseDividendSignalMarkdown(markdown) {
  if (!markdown?.trim()) return null;
  const pick = label => markdown.match(new RegExp(`^- ${label}：(.+)$`, 'mu'))?.[1].trim() ?? '';
  const pickAny = labels => labels.map(pick).find(Boolean) ?? '';
  const runTime = pick('运行时间');
  const recordDate = runTime.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
  const signal = {
    recordDate,
    runTime,
    indexDate: pickAny(['指数估值日期', 'AKShare 指数估值日期']),
    bondDate: pick('10年国债收益率日期'),
    dividendYield2: parseNumberFromText(pickAny(['中证红利股息率口径', 'AKShare 中证红利股息率2'])),
    ytdReturn: parseNumberFromText(pickAny(['全年收益率', '年内收益率'])),
    ytdMaxDrawdown: parseNumberFromText(pickAny(['年内最大回撤', '全年最大回撤'])),
    xueqiuChangePercent: pickAny(['当天涨跌幅', '雪球当天涨跌幅']),
    lixingerDate: pick('理杏仁估值日期'),
    lixingerDividendYield: pick('理杏仁市值加权股息率'),
    lixingerPercentile10y: pick('理杏仁近10年股息率分位'),
    lixingerPercentile80Value: pick('理杏仁近10年80%分位点'),
    bond10yYield: parseNumberFromText(pick('中国10年国债收益率')),
    spread: parseNumberFromText(pickAny(['指数股息率口径 - 10年国债收益率', 'AKShare 股息率2 - 10年国债收益率'])),
    percentileSignal: pick('历史分位点触发'),
    absoluteSignal: pick('绝对股息率触发'),
    spreadSignal: pick('相对债券收益率触发'),
    headline: pick('综合结论'),
    source: 'zzhl-dividend-signal 最新信号',
    sourceNote: markdown.match(/^## 来源[\s\S]*?^- (.+)$/mu)?.[1].trim() ?? '',
    status: recordDate ? 'latest' : 'snapshot',
  };
  return signal.recordDate || signal.indexDate ? signal : null;
}

export function dividendScoringForSignal(signal) {
  if (signal?.scoring && !Object.hasOwn(signal.scoring.components ?? {}, 'percentile')) {
    return { ...signal.scoring, label: DIVIDEND_GRADE_LABELS[signal.scoring.grade] ?? signal.scoring.label };
  }
  if (!signal) return null;
  const note = signal.sourceNote ?? '';
  return scoreDividendInput({ dividendYield: signal.dividendYield2, bondYield: signal.bond10yYield },
    DIVIDEND_DEFAULT_STRATEGY, { index: signal.indexDate ?? '', bond: signal.bondDate ?? '' },
    note, /推算/.test(note), 'legacy');
}

export function signalFromDividendPayload(payload) {
  if (payload?.schemaVersion !== 1 || !payload.latest?.input || !payload.latest?.dates || !Array.isArray(payload.records) || !Array.isArray(payload.tradingDates) || validateDividendStrategy(payload.strategy).length) throw new Error('评分记录格式无效');
  const record = payload.latest;
  const raw = record.raw ?? {};
  const scoring = scoreDividendInput(record.input, payload.strategy, record.dates, record.sourceKey, record.reference, record.kind);
  return {
    recordDate: record.recordDate, runTime: [raw.run_date, raw.run_time].filter(Boolean).join(' '), indexDate: record.dates.index,
    bondDate: record.dates.bond,
    dividendYield2: scoring.input.dividendYield, bond10yYield: scoring.input.bondYield,
    spread: scoring.input.dividendYield !== null && scoring.input.bondYield !== null ? scoring.input.dividendYield - scoring.input.bondYield : null,
    ytdReturn: raw.ytd_return, ytdMaxDrawdown: raw.ytd_max_drawdown, xueqiuChangePercent: raw.intraday_change_percent ?? raw.xueqiu_change_percent,
    absoluteSignal: raw.absolute_signal, spreadSignal: raw.spread_signal,
    headline: scoring.label, sourceNote: raw.source_note ?? record.sourceKey, scoring,
    status: payload.recalculatedAt ? 'recalculated' : record.kind === 'daily' ? 'latest' : 'snapshot',
    recalculatedAt: payload.recalculatedAt,
  };
}

export function dividendViewFromData(data) {
  if (data?.schemaVersion !== 1 || !Array.isArray(data.yieldHistory) || !Array.isArray(data.indexHistory)) throw new Error('红利查看页数据格式无效');
  return { signal: signalFromDividendPayload(data.payload), payload: data.payload, yieldHistory: data.yieldHistory, indexHistory: data.indexHistory, indexHistoryMeta: data.indexHistoryMeta };
}

function dividendCalculationText(component) {
  if (component.score === null) return '输入缺失或无效，保留原权重，暂不计入确定贡献。';
  const [left, right] = component.interval;
  const n = value => formatNumber(value, 2);
  const formula = component.clipped ? `端点截断：${n(left[0])} → ${n(left[1])}分`
    : `${n(left[1])} + (${n(component.value)} − ${n(left[0])}) ÷ (${n(right[0])} − ${n(left[0])}) × (${n(right[1])} − ${n(left[1])})`;
  return `${formula}；${n(component.score)} × ${n(component.weight)}% = ${n(component.contribution)}分`;
}

export function renderDividendScorePanel(score, title = '每日记录结果', baseline = null) {
  if (!score) return '';
  const n = value => value === null || value === undefined ? '—' : value.toFixed(1);
  const complete = score.score !== null;
  const distance = score.nextGrade ? `距离 ${score.nextGrade}（${DIVIDEND_GRADE_LABELS[score.nextGrade]}）还差 ${n(score.nextDistance)}分` : complete ? '已达到最高评分等级' : '缺项不重分配权重，暂不发布完整等级';
  const delta = baseline?.score !== null && baseline?.score !== undefined && complete
    ? `相对每日结果 ${score.score - baseline.score >= 0 ? '+' : ''}${n(score.score - baseline.score)}分；等级 ${baseline.grade} → ${score.grade}` : '';
  const unit = { absolute: '%', ratio: '倍' };
  return `<section class="dividend-score-panel" aria-label="${escapeHtml(title)}">
    <div class="dividend-score-heading"><div><p class="eyebrow">${escapeHtml(title)}</p><h3><strong>${complete ? n(score.score) : `${n(score.lower)}～${n(score.upper)}`}</strong><span> / 100</span></h3></div>
    <div class="dividend-score-verdict"><b>${escapeHtml(`${score.grade ?? '待验证'} · ${DIVIDEND_GRADE_LABELS[score.grade] ?? score.label}`)}</b><p>${escapeHtml(distance)}</p><small>${escapeHtml(score.quality.join(' · '))}</small></div></div>
    ${delta ? `<p class="dividend-trial-delta">${escapeHtml(delta)}</p>` : ''}
    <div class="dividend-score-bar" aria-label="各项贡献">${DIVIDEND_SCORE_KEYS.map(key => `<span class="score-${key}" style="width:${Math.max(0, Math.min(100, score.components[key].contribution ?? 0))}%" title="${escapeHtml(DIVIDEND_SCORE_LABELS[key])}"></span>`).join('')}</div>
    <div class="dividend-table-scroll"><table class="dividend-score-table"><thead><tr><th>指标</th><th>当前值</th><th>子分数</th><th>权重</th><th>贡献</th></tr></thead><tbody>
    ${DIVIDEND_SCORE_KEYS.map(key => { const c = score.components[key]; return `<tr><th>${DIVIDEND_SCORE_LABELS[key]}</th><td>${c.value === null ? '—' : c.value.toFixed(2)}${unit[key]}</td><td>${n(c.score)}</td><td>${n(c.weight)}%</td><td><b>${n(c.contribution)}</b></td></tr><tr class="dividend-score-reason"><td colspan="5">${escapeHtml(dividendCalculationText(c))}</td></tr>`; }).join('')}
    </tbody></table></div><p class="dividend-score-footnote">分级使用未舍入分数 · ${title === '本地试算结果' ? '参数：当前编辑值' : `策略 ${escapeHtml(score.strategyVersion)}`}</p>
    <p class="dividend-score-footnote">数据日期：指数 ${escapeHtml(score.dates.index || '待验证')} · 国债 ${escapeHtml(score.dates.bond || '待验证')}</p>
  </section>`;
}

export function renderDividendSignalCard(signal) {
  if (!signal) {
    return `<button class="dividend-signal-card is-missing is-clickable-card" type="button" data-open-dividend-signal aria-label="查看红利信号详情">
      <div class="dividend-signal-main"><span>中证红利信号</span><strong>待接入</strong><p>未找到本地最新信号记录。</p></div>
    </button>`;
  }
  const score = dividendScoringForSignal(signal);
  const displayDate = signal.indexDate || signal.recordDate || '日期待确认';
  return `<button class="dividend-signal-card is-clickable-card${score.grade === 'A' ? ' is-focus' : ''}" type="button" data-open-dividend-signal aria-label="查看红利信号详情">
    <div class="dividend-signal-main"><span>中证红利股息率信号</span><strong>${escapeHtml(`${score.grade ?? '待验证'} · ${score.label}`)}</strong><p class="dividend-signal-date"><span class="dividend-signal-date-label">数据日期</span>${escapeHtml(displayDate)}</p></div>
    <div class="dividend-signal-grid"><div><small>综合分 / 100</small><strong>${score.score === null ? `${score.lower.toFixed(1)}～${score.upper.toFixed(1)}` : score.score.toFixed(1)}</strong><span>${escapeHtml(score.quality.join(' · '))}</span></div>
    <div><small>股息率2</small><strong>${formatNumber(signal.dividendYield2, 2)}%</strong></div><div><small>股债倍数</small><strong>${formatNumber(score.components.ratio.value, 2)}倍</strong></div></div>
  </button>`;
}

const dividendMonthlyHistory = new Map();
const dividendMonthKey = annual => `${annual.year}:${annual.startDate}:${annual.endDate}`;

function dividendCalendarClock(asOf) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(asOf).map(part => [part.type, part.value]));
  return { today: `${parts.year}-${parts.month}-${parts.day}`, year: Number(parts.year), hour: Number(parts.hour) };
}

export function buildDividendLiveReturnHistory(snapshot, history, { asOf = new Date(), quote = null, quoteSource = '指数实时报价', indexCode = '000922', dailySource = 'Tushare指数日线＋已保存历史' } = {}) {
  const clock = dividendCalendarClock(asOf);
  let points = mergeDividendIndexHistory(history).filter(point => point.date <= clock.today);
  if (!points.length) throw new Error('未取得有效指数日线');
  let quoteAt = null;
  let quoteDate = null;
  if (quote) {
    const timestamp = quote.quoteTimestamp * 1000;
    if (quote.code !== indexCode || !Number.isFinite(quote.price) || quote.price <= 0
        || !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > asOf.getTime() + 60_000) {
      throw new Error('中证红利报价代码、价格或时间无效');
    }
    quoteAt = new Date(timestamp).toISOString();
    if (snapshot?.quoteAt && timestamp < Date.parse(snapshot.quoteAt)) throw new Error('报价时间早于上次成功结果');
    quoteDate = dividendCalendarClock(new Date(timestamp)).today;
    if (quoteDate < points.at(-1).date || quoteDate > clock.today
        || [0, 6].includes(new Date(`${quoteDate}T00:00:00Z`).getUTCDay())) throw new Error('报价日期早于最新日线或不是有效交易日期');
    points = mergeDividendIndexHistory(points, [{ date: quoteDate, close: quote.price }]);
  }
  const rows = new Map((snapshot?.rows ?? []).map(row => [row.year, { ...row }]));
  const years = new Set(points.map(point => Number(point.date.slice(0, 4))));
  const updatedYears = new Set();
  for (const year of years) {
    const annual = points.filter(point => point.date.startsWith(`${year}-`));
    const saved = rows.get(year);
    // A short recent-history response cannot replace a complete year's starting baseline.
    if (saved ? annual[0].date !== saved.startDate || (annual.at(-1).date < saved.endDate && !saved.quoteAt)
      : year !== clock.year || !annual[0].date.startsWith(`${year}-01-`) || Number(annual[0].date.slice(-2)) > 15) continue;
    let peak = annual[0].close;
    let maxDrawdown = 0;
    for (const point of annual) {
      peak = Math.max(peak, point.close);
      maxDrawdown = Math.min(maxDrawdown, (point.close / peak - 1) * 100);
    }
    const row = { ...saved, year, startDate: annual[0].date, endDate: annual.at(-1).date,
      annualReturn: (annual.at(-1).close / annual[0].close - 1) * 100, maxDrawdown,
      status: year === clock.year ? '年内' : ['成立首年', '样本首年'].includes(saved?.status) ? saved.status : '完整年度',
      isIntraday: year === clock.year && annual.at(-1).date === clock.today && clock.hour < 15,
      quoteAt: annual.at(-1).date === quoteDate ? quoteAt : null };
    row.monthlyReturns = calculateDividendMonthlyReturns(points, row);
    row.drawdownCounts = countAnnualDrawdownEvents(annual);
    row.daily = annual.map(({ date, close }) => ({ date, close }));
    rows.set(year, row);
    updatedYears.add(year);
  }
  if (!updatedYears.has(Number(points.at(-1).date.slice(0, 4)))) throw new Error('最新日线未覆盖年度起点，保留上次年度结果');
  const result = [...rows.values()].sort((a, b) => a.year - b.year);
  return { ...snapshot, rows: result, firstDate: result[0].startDate, lastDate: result.at(-1).endDate,
    source: quoteAt ? `${dailySource}＋${quoteSource}` : dailySource,
    quoteAt, quoteDate, isIntraday: result.some(row => row.isIntraday) };
}

export async function loadDividendLiveReturns({ snapshot, baseHistory = [], asOf = new Date(), fetcher = fetchJson, location = globalThis.location } = {}) {
  if (!isLocalProxyLocation(location)) throw new Error('请通过启动面板读取实时年度数据');
  const [daily, quote] = await Promise.allSettled([
    loadDividendBollingerHistory({ asOf, fetcher, location }),
    fetcher(buildLocalProxyUrl('/api/stock-quote', { secid: '1.000922' }, location), requestTimeout(location)),
  ]);
  if (daily.status === 'rejected') throw new Error(`指数日线读取失败：${daily.reason.message ?? daily.reason}`);
  const indexHistory = mergeDividendIndexHistory(baseHistory, daily.value);
  let history = buildDividendLiveReturnHistory(snapshot, indexHistory, { asOf });
  const warnings = [];
  let monthlyQuote = null;
  if (quote.status === 'fulfilled') {
    try {
      history = buildDividendLiveReturnHistory(snapshot, indexHistory, { asOf, quote: quote.value?.data, quoteSource: quote.value?.proxySource || '指数实时报价' });
      if (!history.quoteAt) throw new Error('未取得有效指数报价');
      monthlyQuote = quote.value;
      if (history.quoteDate !== dividendCalendarClock(asOf).today && isTradingSession(asOf)) warnings.push(`报价日期为${history.quoteDate}，尚未取得今日行情`);
    } catch (error) { warnings.push(`实时报价未采用：${error.message}`); }
  } else warnings.push(`实时报价读取失败：${quote.reason.message ?? quote.reason}`);
  if (warnings.length && snapshot?.quoteAt && history.lastDate < snapshot.lastDate) history = snapshot;
  return { history, indexHistory, warnings, monthlyQuote, fetchedAt: asOf.toISOString() };
}

export function calculateDividendMonthlyReturns(points, annual) {
  const byDate = new Map();
  for (const point of points) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(point.date) && Number.isFinite(Date.parse(point.date))
        && new Date(point.date).toISOString().slice(0, 10) === point.date
        && point.date >= annual.startDate && point.date <= annual.endDate
        && typeof point.close === 'number' && Number.isFinite(point.close) && point.close > 0) byDate.set(point.date, point);
  }
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length || rows[0].date !== annual.startDate || rows.at(-1).date !== annual.endDate) {
    throw new Error('日线未覆盖年度统计起止日期，月收益待验证');
  }
  if (Math.abs((rows.at(-1).close / rows[0].close - 1) * 100 - annual.annualReturn) > 0.02) {
    throw new Error('日线收益与年度表不一致，月收益待验证');
  }
  return Array.from({ length: 12 }, (_, index) => {
    const month = `${annual.year}-${String(index + 1).padStart(2, '0')}`;
    const monthly = rows.filter(row => row.date.startsWith(month));
    const base = index === Number(rows[0].date.slice(5, 7)) - 1
      ? rows[0] : rows.filter(row => row.date.startsWith(`${annual.year}-${String(index).padStart(2, '0')}`)).at(-1);
    if (!monthly.length || !base) return { month: index + 1, value: null, status: month > annual.endDate.slice(0, 7) ? '未开始' : '数据不足' };
    let peak = monthly[0].close;
    let maxDrawdown = monthly.length >= 2 ? 0 : null;
    for (const point of monthly) {
      peak = Math.max(peak, point.close);
      if (maxDrawdown !== null) maxDrawdown = Math.min(maxDrawdown, (point.close / peak - 1) * 100);
    }
    return { month: index + 1, maxDrawdown, value: (monthly.at(-1).close / base.close - 1) * 100,
      startDate: base.date, endDate: monthly.at(-1).date,
      status: annual.status === '年内' && month === annual.endDate.slice(0, 7) ? '月内累计' : '已统计' };
  });
}

export function storedDividendMonthlyReturns(annual) {
  const months = annual.monthlyReturns;
  if (!Array.isArray(months) || months.length !== 12) return null;
  if (months.some((row, index) => row?.month !== index + 1
      || (row.value !== null && (typeof row.value !== 'number' || !Number.isFinite(row.value)
        || !String(row.endDate).startsWith(`${annual.year}-${String(row.month).padStart(2, '0')}-`)
        || row.endDate > annual.endDate)))) return null;
  const active = months.slice(Number(annual.startDate.slice(5, 7)) - 1, Number(annual.endDate.slice(5, 7)));
  if (active.some(row => row.value === null) || active[0]?.startDate !== annual.startDate
      || active.at(-1)?.endDate !== annual.endDate) return null;
  const compounded = (active.reduce((value, row) => value * (1 + row.value / 100), 1) - 1) * 100;
  return Math.abs(compounded - annual.annualReturn) <= 0.02 ? months : null;
}

export function monthlyPriceDetails(annual, month, daily) {
  const points = indexYearPoints(daily, annual).filter(point => Number(point.date.slice(5, 7)) === month);
  if (points.length < 2) return null;
  const first = points[0];
  let peak = first, low = first, maxDrawdown = 0, peakDate = null, troughDate = null;
  for (const point of points) {
    if (point.close > peak.close) peak = point;
    if (point.close < low.close) low = point;
    const drawdown = (point.close / peak.close - 1) * 100;
    if (drawdown < maxDrawdown) { maxDrawdown = drawdown; peakDate = peak.date; troughDate = point.date; }
  }
  const partial = ['成立首年', '样本首年'].includes(annual.status) && first.date === annual.startDate;
  return { startDate:first.date, lowDate:low.date, startToLow:(low.close / first.close - 1) * 100,
    maxDrawdown, peakDate, troughDate, baselineLabel:partial ? '样本起点' : '月初' };
}

export function renderDividendMonthlyCards(months, options = {}) {
  return months.map(month => {
    const isDrawdown = options.metric === 'drawdown';
    const drawdown = Number.isFinite(month.maxDrawdown) && month.maxDrawdown <= 0 && month.maxDrawdown >= -100 ? month.maxDrawdown : null;
    const isStartLow = options.metric === 'year-start-low';
    const details = month.priceDetails;
    const value = typeof month.endDate !== 'string' ? null : isStartLow ? details?.startToLow ?? null : isDrawdown ? drawdown : month.value;
    let dates = '';
    if (isStartLow) dates = details
      ? `${escapeHtml(details.baselineLabel)} <time>${escapeHtml(details.startDate)}</time><br>最低点 <time>${escapeHtml(details.lowDate)}</time>${value === 0 ? '<br>未跌破起点' : ''}` : '日线不足，待核验';
    else if (isDrawdown && value !== null) {
      const matched = details && Math.abs(details.maxDrawdown - value) <= 0.00500001;
      dates = !matched ? '回撤日期待核验' : details.peakDate
        ? `高点 <time>${escapeHtml(details.peakDate)}</time><br>低点 <time>${escapeHtml(details.troughDate)}</time>` : '月内无回撤';
    }
    if (value === null && month.status === '未开始') dates = '';
    const status = value === null ? ((isDrawdown || isStartLow) && month.status !== '未开始' ? '数据不足' : month.status) : `${month.status} · 截至 ${month.endDate.slice(5)}`;
    const range = isStartLow ? details && [details.startDate, details.lowDate]
      : isDrawdown ? details && value !== null && Math.abs(details.maxDrawdown - value) <= 0.00500001 && details.peakDate && [details.peakDate, details.troughDate]
        : value !== null && [month.startDate, month.endDate];
    if (!isDrawdown && !isStartLow && range) dates = `<time>${escapeHtml(range[0])}</time> 至 <time>${escapeHtml(range[1])}</time>`;
    const tag = options.interactive ? 'button' : 'article';
    const attributes = options.interactive ? ` type="button" data-index-month="${month.month}" data-index-start="${escapeHtml(range?.[0] ?? '')}" data-index-end="${escapeHtml(range?.[1] ?? '')}" aria-pressed="false"${options.points?.filter(p => Number(p.date.slice(5, 7)) === month.month).length >= 2 ? '' : ' disabled'}` : '';
    return `<${tag}${attributes} class="dividend-month-card ${value > 0 ? 'is-gain' : value < 0 ? 'is-loss' : 'is-flat'}">
    <h3>${month.month}月</h3><strong>${value === null ? '—' : formatSignedPercent(value)}</strong>
    <small>${escapeHtml(status)}${dates ? `<span class="dividend-card-range">${dates}</span>` : ''}</small>
  </${tag}>`;
  }).join('');
}

export const DRAWDOWN_THRESHOLDS = Object.freeze([10, 15, 20, 25, 30, 35, 40, 60, 80]);

// Input is a single year's ordered, validated daily closes. Recovery to the peak resets the episode.
export function countAnnualDrawdownEvents(points) {
  if (points.length < 2) return null;
  const counts = Object.fromEntries(DRAWDOWN_THRESHOLDS.map(value => [value, 0]));
  let peak = points[0].close;
  const reached = new Set();
  for (const { close } of points) {
    if (close >= peak) { peak = close; reached.clear(); }
    const depth = (1 - close / peak) * 100;
    for (const threshold of DRAWDOWN_THRESHOLDS) {
      if (depth + 1e-9 >= threshold && !reached.has(threshold)) {
        counts[threshold]++;
        reached.add(threshold);
      }
    }
  }
  return counts;
}

export const DAILY_DROP_THRESHOLDS = Object.freeze([5, 8, 10]);
const drawdownStatisticsExpanded = new Map();

// Daily returns retain the prior December close for the first January trading day.
export function countDailyDropEvents(points, previousPoint = null) {
  const counts = Object.fromEntries(DAILY_DROP_THRESHOLDS.map(value => [value, 0]));
  const comparisons = dailyDropComparisons(points, previousPoint);
  for (const point of comparisons) {
    for (const threshold of DAILY_DROP_THRESHOLDS) {
      if (-point.change > threshold + 1e-9) counts[threshold]++;
    }
  }
  return { counts: comparisons.length ? counts : null, comparedDays: comparisons.length };
}

export function buildDailyDropRows(rows) {
  const ordered = [...rows].sort((a, b) => a.year - b.year);
  let previousPoint = null;
  return ordered.map(row => {
    const points = (row.chartPoints ?? []).filter(point => !row.isIntraday || point.date !== row.endDate);
    const { counts, comparedDays } = countDailyDropEvents(points, previousPoint);
    previousPoint = points.at(-1) ?? null;
    return { ...row, isIntraday: false, dailyDropCounts: counts,
      status: `${row.status || '完整年度'} · 已比较${comparedDays}日${row.isIntraday ? ' · 不含盘中' : ''}` };
  }).reverse();
}

export function renderDrawdownStatistics(rows, namespace, { source = '', error = '' } = {}) {
  const dropView = dailyDropViewState(rows, namespace, source);
  return `<details class="dividend-history-disclosure drawdown-statistics" data-drawdown-statistics="${namespace}"${drawdownStatisticsExpanded.get(namespace) ? ' open' : ''}>
    <summary>回撤统计 <span>年度回撤事件 · 单日跌幅次数</span></summary>
    <div class="drawdown-statistics-body" data-daily-drop-view="${namespace}">
      <div data-daily-drop-overview${dropView.active ? ' hidden' : ''}>
        ${rows.length ? `${renderAnnualDrawdownFrequency(rows)}${renderAnnualDrawdownFrequency(buildDailyDropRows(rows), { daily: true })}` : '<p class="dividend-calendar-empty" role="status">历史日线暂不可用，取得数据后自动更新回撤统计。</p>'}
        ${error ? `<p class="dividend-calendar-empty" role="status">${escapeHtml(error)}${namespace === 'dividend' ? ' <button type="button" class="button-secondary" data-drawdown-history-retry>重新读取历史日线</button>' : ''}</p>` : ''}
      </div>
      <section data-daily-drop-detail${dropView.active ? '' : ' hidden'} aria-label="单日回撤明细">${dropView.html}</section>
    </div>
  </details>`;
}

export function renderDrawdownSection(history, options = {}) {
  const namespace = ['nasdaq', 'spdividend'].includes(options.namespace) ? options.namespace : 'dividend';
  const rows = (history?.rows ?? []).map(row => {
    const points = indexYearPoints(row.daily ?? (namespace === 'dividend' ? dividendMonthlyHistory.get(dividendMonthKey(row))?.points : null) ?? options.daily, row);
    return { ...row, chartPoints: points, drawdownCounts: row.drawdownCounts ?? countAnnualDrawdownEvents(points) };
  }).sort((a, b) => b.year - a.year);
  return renderDrawdownStatistics(rows, namespace, { source: history?.source, error: options.error });
}

export function bindDrawdownStatistics(root) {
  root.addEventListener('toggle', event => {
    const key = event.target.dataset?.drawdownStatistics;
    if (key) drawdownStatisticsExpanded.set(key, event.target.open);
  }, true);
}

export function renderAnnualDrawdownFrequency(rows, { daily = false } = {}) {
  const thresholds = daily ? DAILY_DROP_THRESHOLDS : DRAWDOWN_THRESHOLDS;
  const field = daily ? 'dailyDropCounts' : 'drawdownCounts';
  const title = daily ? '单日跌幅发生次数' : '年度回撤发生次数';
  const comparison = daily ? '>' : '≥';
  const label = daily ? '单日跌幅' : '回撤';
  const validCount = value => Number.isInteger(value) && value >= 0;
  const countContent = (count, threshold, year) => daily && validCount(count)
    ? `<button type="button" class="daily-drop-count" data-daily-drop-threshold="${threshold}" data-daily-drop-scope="${year}" aria-label="查看${year === 'all' ? '全部年份' : year + '年'}单日跌幅超过${threshold}%的${count}次事件明细">${count}</button>`
    : validCount(count) ? count : '—';
  const years = rows.map(row => row.year).sort((a, b) => a - b);
  const range = years.length ? `${years[0]}—${years.at(-1)}年` : '暂无可统计年份';
  const hasEstimate = rows.some(row => row.isIntraday && thresholds.some(t => validCount(row[field]?.[t])));
  const totalCells = thresholds.map(t => {
    const available = rows.filter(row => validCount(row[field]?.[t]));
    const total = available.reduce((sum, row) => sum + row[field][t], 0);
    const coverage = `已统计${available.length}/${rows.length}年`;
    return `<td title="${label}${comparison}${t}%累计：${available.length ? total + '次' : '日线不足'}；${coverage}">${available.length ? countContent(total, t, 'all') : '—'}${available.length < rows.length ? `<small>${coverage}</small>` : ''}</td>`;
  }).join('');
  const maximum = Math.max(1, ...rows.flatMap(row => thresholds.map(t => validCount(row[field]?.[t]) ? row[field][t] : 0)));
  return `<section class="drawdown-frequency${daily ? ' daily-drop-frequency' : ''}" aria-label="${title}">
    <div class="drawdown-frequency-head"><div><h3>${title}</h3><p>${daily ? '按交易日计数 · 严格超过指定跌幅' : '年内独立回撤事件 · 达到或超过指定幅度'}</p></div><span class="drawdown-frequency-legend">次数 <i></i> 0 → ${maximum}</span></div>
    <div class="drawdown-frequency-scroll" tabindex="0" role="region" aria-label="${title}热力图，可横向滚动">
    <table class="drawdown-frequency-table"><caption>${label}阈值（${comparison}） · 单位：次；— 表示日线不足</caption>
      <thead><tr><th scope="col">年份 / ${label}</th>${thresholds.map(t => `<th scope="col">${comparison}${t}%</th>`).join('')}</tr></thead>
      <tbody><tr class="drawdown-frequency-total"><th scope="row">${daily ? '累计单日下跌次数' : '累计回撤次数'}<small>${escapeHtml(range)}${hasEstimate ? ' · 含暂估' : ''}</small></th>${totalCells}</tr>${rows.map(row => `<tr><th scope="row">${escapeHtml(row.year)}<small>${escapeHtml(row.status || '完整年度')}${row.isIntraday ? ' · 暂估' : ''}</small></th>${thresholds.map(t => {
        const count = row[field]?.[t];
        const valid = validCount(count);
        const level = valid && count > 0 ? Math.max(1, Math.ceil(count / maximum * 4)) : 0;
        return `<td data-frequency-level="${level}" title="${escapeHtml(row.year)}年，${label}${comparison}${t}%：${valid ? count + '次' : '日线不足'}">${countContent(count, t, row.year)}</td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="drawdown-frequency-note">${daily ? '单日跌幅＝（上一交易日收盘价－当日收盘价）÷上一交易日收盘价。严格超过5%、8%、10%才计入，恰好等于阈值不计；一次跌幅超过10%也计入5%与8%档，各列不可相加。按下跌当天所属年份汇总，年初沿用上年末可用收盘价；连续下跌的每个交易日分别计数。仅比较可用收盘日线，排除盘中估算；缺少前值或日线相隔超过7天时跳过，已比较日数不代表全年完整覆盖。累计只汇总有效年份，缺失不按零处理。' : '累计为表内各年度有效次数之和，缺失年份不按零计入；沿用逐年重置口径，不是跨年连续回撤事件数。按日收盘价计算，每年从首个可用交易日重新起算。恢复至前高才开启下一次事件；未恢复前反复穿越同一阈值不重复计数。一次35%回撤也计入10%至30%各档，各列不可相加。尚未修复的回撤已计入；样本首年与年内数据不作全年推算。'}</p>
  </section>`;
}

// Keep the first occurrence when peaks or maximum drawdowns tie.
export function annualDrawdownInterval(row, daily) {
  const points = indexYearPoints(daily, row);
  if (points.length < 2 || !Number.isFinite(row.maxDrawdown) || row.maxDrawdown > 0 || row.maxDrawdown < -100) return null;
  let peak = points[0], worst = 0, peakDate = null, troughDate = null;
  for (const point of points) {
    if (point.close > peak.close) peak = point;
    const drawdown = (point.close / peak.close - 1) * 100;
    if (drawdown < worst) {
      worst = drawdown;
      peakDate = peak.date;
      troughDate = point.date;
    }
  }
  // Dates must explain the displayed number, allowing its two-decimal rounding.
  if (Math.abs(worst - row.maxDrawdown) > 0.00500001) return null;
  return { peakDate, troughDate, maxDrawdown: worst };
}

export function annualStartToLow(row, daily) {
  const points = indexYearPoints(daily, row);
  if (points.length < 2) return null;
  const first = points[0];
  // Including the baseline makes a year that never falls below it exactly zero.
  const low = points.reduce((lowest, point) => point.close < lowest.close ? point : lowest, first);
  const partial = ['成立首年', '样本首年'].includes(row.status) || first.date.slice(5, 7) !== '01';
  return { value: (low.close / first.close - 1) * 100, startDate: first.date,
    lowDate: low.date, baselineLabel: partial ? '样本起点' : '年初' };
}

// Ordered lows prevent an earlier high from becoming an impossible later gain.
export function annualGainInterval(row, daily, fromStart = false) {
  const points = indexYearPoints(daily, row);
  if (points.length < 2) return null;
  const first = points[0];
  let low = first, start = first, high = first, value = 0;
  for (const point of points) {
    if (!fromStart && point.close < low.close) low = point;
    const gain = (point.close / low.close - 1) * 100;
    if (gain > value) { value = gain; start = low; high = point; }
  }
  const partial = ['成立首年', '样本首年'].includes(row.status) || first.date.slice(5, 7) !== '01';
  return { value, startDate: start.date, highDate: high.date,
    baselineLabel: fromStart ? (partial ? '样本起点' : '年初') : '低点' };
}

export function renderDividendAnnualPerformance(history, options = {}) {
  const namespace = ['nasdaq', 'spdividend'].includes(options.namespace) ? options.namespace : 'dividend';
  const rows = Array.isArray(history?.rows) ? [...history.rows].sort((left, right) => right.year - left.year) : [];
  if (!rows.length) {
    return `<article class="panel dividend-annual-panel"><h3>年度收益与最大回撤</h3><p class="dividend-annual-empty">年度历史数据暂未生成。</p></article>`;
  }
  const period = [history.firstDate, history.lastDate].filter(Boolean).join(' 至 ');
  const toneClass = value => value > 0 ? 'is-gain' : value < 0 ? 'is-loss' : 'is-flat';
  const mode = options.mode === 'year' ? 'year' : 'month';
  const selected = rows.find(row => row.year === Number(options.year)) ?? rows[0];
  const isAnnualGain = mode === 'year' && ['max-gain', 'year-start-high'].includes(options.metric);
  const metric = isAnnualGain ? options.metric : options.metric === 'year-start-low' ? 'year-start-low' : options.metric === 'drawdown' ? 'drawdown' : 'return';
  const metricLabel = metric === 'max-gain' ? '年度最大涨幅' : metric === 'year-start-high' ? '年初至最高点' : metric === 'year-start-low' ? '年初至最低点' : metric === 'drawdown' ? '年度最大回撤' : '年度收益率';
  const metricPeriod = mode === 'year' ? '年度' : '月度';
  const monthlyState = namespace === 'dividend' ? options.monthlyState ?? dividendMonthlyHistory.get(dividendMonthKey(selected)) : null;
  let months = monthlyState?.months ?? storedDividendMonthlyReturns(selected);
  const chartPoints = indexYearPoints(selected.daily ?? monthlyState?.points ?? options.daily, selected);
  if (!months && chartPoints.length >= 2) months = calculateDividendMonthlyReturns(chartPoints, selected);
  if (months) months = months.map(month => ({...month, priceDetails:monthlyPriceDetails(selected, month.month, chartPoints)}));
  const drawdownPending = namespace === 'dividend' && metric === 'drawdown' && !monthlyState?.months
    && !months?.every(month => month.value === null || Object.hasOwn(month, 'maxDrawdown'));
  const annualRows = rows.map(row => ({ ...row, chartPoints: indexYearPoints(row.daily ?? dividendMonthlyHistory.get(dividendMonthKey(row))?.points ?? options.daily, row) }));
  const annualPoints = annualRows.flatMap(row => row.chartPoints).sort((a, b) => a.date.localeCompare(b.date));
  const annualRange = { startDate: annualPoints[0]?.date ?? history.firstDate, endDate: annualPoints.at(-1)?.date ?? history.lastDate };
  const live = options.liveState;
  const liveMessage = live?.status === 'loading' ? `正在刷新，暂显示截至${history.lastDate}的数据`
    : live?.status === 'error' ? `更新失败：${live.error}；保留截至${history.lastDate}的数据`
      : live?.status === 'loaded' ? `${history.isIntraday ? '盘中动态估算' : '最新可得数据'} · 数据截至${history.quoteAt ? new Date(history.quoteAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : history.lastDate}${live.warnings?.length ? ` · ${live.warnings.join('；')}` : ''}`
        : `本地快照 · 截至${history.lastDate}，进入本页后自动更新`;

  const calendarNote = (label, copy) => namespace === 'nasdaq'
    ? `<details class="qqq-fib-notes"><summary>${label}</summary>${copy}</details>` : copy;
  const yearStep = (step, label) => `<button type="button" data-${namespace}-calendar-step="${step}" aria-label="${label}" title="${label}" aria-controls="${namespace}-calendar-content"${rows.some(row => row.year === selected.year + step) ? '' : ' disabled'}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="${step < 0 ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}"/></svg></button>`;
  return `<article class="panel dividend-annual-panel">
    <div class="dividend-annual-head">
      <div><div class="nasdaq-calendar-metric-switch" role="group" aria-label="${metricPeriod}统计指标">${[['return', `${metricPeriod}收益`], ...(mode === 'year' ? [['max-gain', '年度最大涨幅'], ['year-start-high', '年初至最高点']] : []), ['drawdown', `${metricPeriod}最大回撤`], ['year-start-low', mode === 'year' ? '年初至最低点' : '月初至最低点']].map(([value, label]) => `<button type="button" data-${namespace}-calendar-metric="${value}" aria-pressed="${metric === value}" aria-controls="${namespace}-calendar-content">${label}</button>`).join('')}</div><p>${escapeHtml(mode === 'year' ? `${period} · ${rows.length}个年度` : `${selected.year}年 · ${selected.startDate} 至 ${selected.endDate}`)}</p></div>
      <div class="dividend-calendar-switch" role="group" aria-label="收益日历显示方式"><span>收益日历：</span>${[['year', '年'], ['month', '月']].map(([value, label]) => `<button type="button" data-${namespace}-calendar-mode="${value}" aria-pressed="${mode === value}" aria-controls="${namespace}-calendar-content">${label}</button>`).join('')}</div>
    </div>
    ${live ? `<div class="dividend-calendar-live" role="status"><span>${escapeHtml(liveMessage)}</span><button type="button" class="button-secondary" data-dividend-calendar-refresh${live.status === 'loading' ? ' disabled' : ''}>${live.status === 'loading' ? '刷新中…' : live.status === 'error' ? '重试' : '刷新'}</button></div>` : ''}
    <div id="${namespace}-calendar-content">
    ${mode === 'month' ? `<div class="dividend-calendar-months dividend-calendar-grid">
      <div class="dividend-calendar-year"><span>年份</span><div class="dividend-calendar-year-controls">${yearStep(-1, '上一年')}<select data-${namespace}-calendar-year aria-label="收益日历年份">${rows.map(row => `<option value="${row.year}"${row.year === selected.year ? ' selected' : ''}>${row.year}年</option>`).join('')}</select>${yearStep(1, '下一年')}</div><p class="dividend-calendar-total"><span>${selected.status === '年内' ? '年内累计收益' : selected.status === '成立首年' ? '成立首年收益' : selected.status === '样本首年' ? '样本期累计收益' : '年度总体收益'}</span><strong class="${toneClass(selected.annualReturn)}">${escapeHtml(formatSignedPercent(selected.annualReturn))}</strong></p></div>
      <div class="monthly-index-row"><div class="monthly-index-calendar">
      ${drawdownPending ? `<p class="dividend-calendar-empty" role="status">${monthlyState?.status === 'error' ? `月度回撤读取失败：${escapeHtml(monthlyState.error)} <button type="button" class="button-secondary" data-dividend-calendar-retry>重新读取</button>` : '正在读取所选年份日线并计算月度回撤…'}</p>` : months ? `<div class="dividend-monthly-grid" aria-label="${selected.year}年${metric === 'year-start-low' ? '月初至最低点' : metric === 'drawdown' ? '月度最大回撤' : '月收益率'}">${renderDividendMonthlyCards(months, { metric, interactive: true, points: chartPoints })}</div>` : '<p class="dividend-calendar-empty" role="status">该年份的月度数据缺失或校验未通过，请切回“年”查看年度结果；也可点击该年份重新读取月度数据。</p>'}
      ${namespace === 'nasdaq' ? '' : '<p class="monthly-index-help">点击月份高亮对应走势，再次点击取消。</p>'}</div>
      ${renderMonthlyIndexChart(selected, { namespace, points: chartPoints, benchmark: namespace === 'dividend' ? CSI500_HISTORY : undefined, growthBenchmark: namespace === 'dividend' ? CHINEXT_HISTORY : undefined, months, status: monthlyState?.status, error: monthlyState?.error })}</div>
      ${calendarNote('月度统计口径', `<p class="monthly-index-note">纵轴：${namespace === 'nasdaq' ? '指数点位（非零起点）' : '累计涨幅（%）；价格模式为原价格／点位'}；横轴：交易日期。聚焦时横纵轴随可见区间调整${namespace === 'nasdaq' ? '' : '，累计涨幅按所选区间共同首日归零'}，${namespace === 'nasdaq' ? '超过7天的日线间隔断开显示' : '正常休市前后连线，缺少交易日或交易日历未覆盖的区间断开'}，不补造日线数据。月收益使用上月末基准，高亮范围与卡片起止日期一致。</p>
      <p class="dividend-calendar-note">${metric === 'year-start-low' ? '月初至最低点＝（当月最低收盘价÷当月首个交易日收盘价－1）×100%。最低点含起始日，未跌破起点为0%；相同低点取首次日期，成立或样本首月以样本起点计算。少于两个有效交易日显示“—”；当月截至当前数据日期，盘中读数为暂估。' : metric === 'drawdown' ? '月度最大回撤按当月日收盘价相对当月此前最高收盘价计算，每月重新起算；少于两个有效交易日显示“—”。当前月份统计截至最新可用交易日。' : namespace === 'spdividend' ? 'ETF前复权月末收盘价相对上月末计算；首月沿用年度首日基准，未结束月份为月内累计。' : '月末收盘价相对上月末计算；首个统计月沿用年度首个交易日基准。价格收益不含分红再投资，未结束月份为月内累计。'}</p>`)}
    </div>` : `<div class="dividend-calendar-years dividend-calendar-grid"><div class="monthly-index-row annual-index-row"><div class="monthly-index-calendar">
      <div class="dividend-monthly-grid" aria-label="${metricLabel}">${rows.map(row => {
        const yearPoints = annualRows.find(r => r.year === row.year)?.chartPoints ?? [];
        const startToLow = metric === 'year-start-low' ? annualStartToLow(row, yearPoints) : null;
        const gain = isAnnualGain ? annualGainInterval(row, yearPoints, metric === 'year-start-high') : null;
        const rawValue = isAnnualGain ? gain?.value : metric === 'year-start-low' ? startToLow?.value : metric === 'drawdown' ? row.maxDrawdown : row.annualReturn;
        const value = Number.isFinite(rawValue) && (metric !== 'drawdown' || (rawValue <= 0 && rawValue >= -100)) ? rawValue : null;
        const interval = metric === 'drawdown' ? annualDrawdownInterval(row, yearPoints) : null;
        const highLabel = metric === 'max-gain' ? '高点' : '最高点';
        const gainDateText = !gain ? '日线不足，待核验' : gain.value === 0 ? (metric === 'max-gain' ? '年内无上涨' : '未突破起点') : `${gain.baselineLabel} ${gain.startDate} → ${highLabel} ${gain.highDate}`;
        const dateText = isAnnualGain ? gainDateText : metric === 'year-start-low' ? (startToLow ? `${startToLow.baselineLabel} ${startToLow.startDate} → 最低点 ${startToLow.lowDate}` : '日线不足，待核验') : metric !== 'drawdown' ? `${row.startDate} 至 ${row.endDate}`
          : value === null ? '回撤日期不可用' : !interval ? '回撤日期待核验'
            : interval.peakDate ? `高点 ${interval.peakDate} → 低点 ${interval.troughDate}` : '年内无回撤';
        const dates = isAnnualGain ? (gain && gain.value > 0
          ? `${gain.baselineLabel} <time>${escapeHtml(gain.startDate)}</time><br>${highLabel} <time>${escapeHtml(gain.highDate)}</time>`
          : escapeHtml(gainDateText)) : metric === 'year-start-low' ? (startToLow
          ? `${startToLow.baselineLabel} <time>${escapeHtml(startToLow.startDate)}</time><br>最低点 <time>${escapeHtml(startToLow.lowDate)}</time>${startToLow.value === 0 ? '<br>未跌破起点' : ''}`
          : escapeHtml(dateText)) : metric === 'drawdown' && interval?.peakDate
          ? `高点 <time>${escapeHtml(interval.peakDate)}</time><br>低点 <time>${escapeHtml(interval.troughDate)}</time>`
          : metric === 'drawdown' ? escapeHtml(dateText)
            : `<time>${escapeHtml(row.startDate)}</time> 至 <time>${escapeHtml(row.endDate)}</time>`;
        const range = isAnnualGain ? gain && gain.value > 0 && [gain.startDate, gain.highDate] : metric === 'year-start-low' ? startToLow && [startToLow.startDate, startToLow.lowDate]
          : metric === 'drawdown' ? interval?.peakDate && [interval.peakDate, interval.troughDate] : [row.startDate, row.endDate];
        return `<button type="button" class="dividend-month-card dividend-year-card ${toneClass(value)}" data-index-year="${row.year}" aria-pressed="false" data-index-start="${escapeHtml(range?.[0] ?? '')}" data-index-end="${escapeHtml(range?.[1] ?? '')}" ${annualRows.find(r => r.year === row.year)?.chartPoints.length >= 2 ? '' : 'disabled'} aria-label="${escapeHtml(`${row.year}年${metricLabel} ${value === null ? '数据不足' : formatSignedPercent(value)}，${row.status || '完整年度'}，${dateText}，高亮年度走势`)}">
          <span class="dividend-card-period">${escapeHtml(row.year)}年<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></span>
          <strong>${value === null ? '—' : escapeHtml(formatSignedPercent(value))}</strong>
          <small>${value === null ? '数据不足' : escapeHtml(row.status || '完整年度')}${row.isIntraday ? ' · 盘中动态' : ''}<span class="dividend-card-range">${dates}</span></small>
        </button>`;
      }).join('')}</div>${calendarNote('年度统计口径', `<p class="monthly-index-help">${isAnnualGain ? (metric === 'max-gain' ? '年度最大涨幅＝年内先出现的低点至后续高点的最大收盘价涨幅，不将高点之前的上涨与之后的低点倒序组合。无上涨为0%。' : '年初至最高点＝（年内最高收盘价÷年初首个交易日收盘价－1）×100%。最高点含起始日，未突破起点为0%；非完整年度以样本起点计算。') + '相同幅度取首次区间；不足两个有效交易日显示“—”。当年截至当前数据日期，盘中读数为暂估。' : metric === 'year-start-low' ? '年初至最低点＝（年内最低收盘价÷年初首个交易日收盘价－1）×100%。最低点含起始日，未跌破起点为0%；同价取首次日期，非完整年度以样本起点计算。当年统计截至当前数据日期，盘中读数为暂估。' : metric === 'drawdown' ? '卡片日期为最大回撤的高点与后续低点；相同幅度取首次发生的区间。' : ''}点击年份高亮对应走势，再次点击取消。可通过图表按钮查看该年月度。</p>`)}</div>
      ${renderMonthlyIndexChart(annualRange, { namespace, points: annualPoints, period: 'year', benchmark: namespace === 'dividend' ? CSI500_HISTORY : undefined, growthBenchmark: namespace === 'dividend' ? CHINEXT_HISTORY : undefined, rows: rows.map(({year, annualReturn, maxDrawdown}) => ({year, annualReturn, maxDrawdown})) })}</div>
      ${options.annualError ? `<p role="status" class="dividend-calendar-empty">${escapeHtml(options.annualError)} <button type="button" class="button-secondary" data-annual-history-retry>重新读取历史日线</button></p>` : ''}
      ${namespace === 'nasdaq' ? `<p>日线覆盖 ${annualRows.filter(r => r.chartPoints.length >= 2).length} / ${rows.length} 个年度</p>` : `<p class="monthly-index-note">已核验日线覆盖${annualRows.filter(r => r.chartPoints.length >= 2).length}/${rows.length}个年度；无日线的年份不可高亮。累计涨幅以所显示曲线的共同起点为0%，价格模式显示原始价格或点位；横轴为交易日期。高亮与卡片日期一致，聚焦时横纵轴随可见区间调整${namespace === 'nasdaq' ? '' : '，累计涨幅按所选区间共同首日归零'}；${namespace === 'nasdaq' ? '超过7天的间隔断开显示' : '正常休市前后连线，缺少交易日或交易日历未覆盖的区间断开'}。</p>`}
    </div>`}
    </div>
    ${mode === 'year' && namespace !== 'nasdaq' ? renderDividendYearComparison(annualRows, namespace) : ''}
    ${history.historyNote ? `<p class="dividend-calendar-empty" role="status">${escapeHtml(history.historyNote)}</p>` : ''}
    ${calendarNote('收益计算与来源', `<p class="dividend-annual-note">${escapeHtml(history.returnConvention || '收益率按每年首个交易日至末个交易日收盘价计算')}；${escapeHtml(history.drawdownConvention || '最大回撤按年内日收盘价计算')}。${history.isIntraday ? '当年盘中以最新点位作为当日暂定收盘价动态估算，收盘后以最新日线核对；不统计分时最低点回撤。' : ''}来源：${escapeHtml(history.source || '中证指数官网')}。</p>`)}
  </article>`;
}

export function renderNasdaqAnnualPerformance(envelope, options = {}) {
  if (envelope?.data?.returnHistory?.rows?.length) {
    return renderDividendAnnualPerformance(envelope.data.returnHistory, { ...options, namespace: 'nasdaq' });
  }
  const message = envelope?.status === 'loading' ? '正在读取纳斯达克100日线…'
    : '纳斯达克100日线暂不可用，请使用页面顶部的“刷新数据”重试。';
  return `<article class="panel dividend-annual-panel"><h3>纳斯达克100收益日历</h3><p class="dividend-annual-empty" role="status">${message}</p></article>`;
}

export function renderDividendStrategyHelp(strategy) {
  const { C, B, A } = strategy.thresholds;
  const validThresholds = !validateDividendStrategy(strategy).some(error => error.field.startsWith('thresholds'));
  return `<p class="dividend-score-footnote">等级按综合得分划分（满分100分，含下限、不含上限）：${validThresholds ? `D ＜ ${C}分（不买入）；C 为 ${C}～＜${B}分（等待，不买入）；B 为 ${B}～＜${A}分（观察，不买入）；A 为 ${A}～100分（可买入，含100分）。` : '请先填写有效且依次递增的C、B、A起点。'}</p>
    <p class="dividend-score-footnote">打分锚点：指标落在相邻两个输入值之间时，分数按所处位置等比例换算（线性插值）；例如恰好位于两个输入值的中间，就取两者分数的平均值。低于首个输入值按0分，高于最后一个输入值按100分；两项分数再按上方权重合成为综合得分。</p>`;
}

export function renderDividendStrategyDetails(strategy = DIVIDEND_DEFAULT_STRATEGY, storageNotice = '', dailyOptions = {}) {
  const input = (path, value, fixed = false) => `<input type="number" step="any" data-dividend-param="${path}" aria-label="${escapeHtml(path.startsWith('weights.') ? `${DIVIDEND_SCORE_LABELS[path.split('.')[1]]}权重` : path.startsWith('anchors.') ? `${DIVIDEND_SCORE_LABELS[path.split('.')[1]]}第${Number(path.split('.')[2]) + 1}锚点${path.endsWith('.0') ? '输入值' : '分数'}` : `${path.split('.')[1]}等级起点`)}" value="${Number.isFinite(value) ? value : ''}"${fixed ? ' readonly aria-readonly="true"' : ''}>`;
  return `<details class="panel dividend-strategy-panel" data-dividend-disclosure="settings">
    <summary class="dividend-settings-summary"><span><strong id="dividend-strategy-heading">评分参数</strong><span data-dividend-param-summary>${escapeHtml(dividendStrategySummary(strategy))}</span></span><span class="dividend-disclosure-label">编辑参数</span></summary>
    <div class="dividend-settings-body">
    <p class="dividend-settings-intro">权重设为0%即停用该指标，停用指标的缺失或日期不影响评分。先调整参数，再回测比较。回测使用本次编辑值，无需先保存；“保存并应用到每日测算”会立即重算当前Excel，并更新查看页和后续每日任务。重算前自动备份。</p>
    <h4 class="dividend-settings-section">评分权重 <span>合计 100% · 0%表示停用</span></h4>
    <div class="dividend-param-weights">${DIVIDEND_SCORE_KEYS.map(key => `<label>${DIVIDEND_SCORE_LABELS[key]}权重（%）${input(`weights.${key}`, strategy.weights[key])}</label>`).join('')}</div>
    <h4 class="dividend-settings-section">打分规则 <span>输入指标值，换算为 0～100 分</span></h4>
    <div class="dividend-param-curves">${DIVIDEND_SCORE_KEYS.map(key => `<section><h4>${DIVIDEND_SCORE_LABELS[key]}打分锚点${key === 'ratio' ? '（倍）' : '（%）'}</h4><table><thead><tr><th>输入值</th><th>对应分数</th></tr></thead><tbody>${strategy.anchors[key].map(([x, y], i) => `<tr><td>${input(`anchors.${key}.${i}.0`, x)}</td><td>${input(`anchors.${key}.${i}.1`, y, [0, 4].includes(i))}</td></tr>`).join('')}</tbody></table></section>`).join('')}</div>
    <h4 class="dividend-settings-section">等级分界 <span>决定得分对应哪个等级</span></h4>
    <div class="dividend-param-levels">${['C', 'B', 'A'].map(grade => `<label data-strategy-grade="${grade}">${grade} · ${DIVIDEND_GRADE_LABELS[grade]}起点${input(`thresholds.${grade}`, strategy.thresholds[grade])}</label>`).join('')}</div>
    <p class="dividend-score-footnote"><strong>买入规则：</strong>${DIVIDEND_BUY_RULE}</p>
    <details class="dividend-rule-help" data-dividend-disclosure="rules"><summary>打分如何计算？</summary><div data-dividend-strategy-help>${renderDividendStrategyHelp(strategy)}</div></details>
    <div data-dividend-errors role="status" class="dividend-param-errors"></div><div class="dividend-param-actions"><button class="button-secondary dividend-backtest-button" type="button" data-open-dividend-backtest aria-controls="dividend-backtest-panel">用这些参数回测</button><button type="button" class="button-primary" data-dividend-apply${dailyOptions.ready ? '' : ' disabled'}>保存并应用到每日测算</button></div>
    <p data-dividend-daily-note class="dividend-daily-config-note" role="status">${escapeHtml(dailyOptions.notice || '请通过启动面板保存并应用策略，立即重算Excel和刷新查看页。')}</p>
    <details class="dividend-local-tools" data-dividend-disclosure="local-tools"><summary>本地保存与恢复</summary><div class="dividend-param-actions"><button type="button" class="button-secondary" data-dividend-save>保存本地参数</button><button type="button" class="button-secondary" data-dividend-undo>撤销修改</button><button type="button" class="button-secondary" data-dividend-reset>恢复双指标默认值</button></div>
    <p data-dividend-storage-note class="dividend-score-footnote" role="status">${escapeHtml(storageNotice || '参数保存在本浏览器当前站点；更换浏览器或服务端口不共享。')}</p>
    <p class="dividend-score-footnote">保存本地参数仅影响本浏览器，不会应用到每日任务。</p></details>
    <p class="dividend-score-footnote">股债倍数 = 股息率 ÷ 10年国债收益率；股债利差单独记录。权重和阈值尚未经收益回测验证；未设定每次投入金额、定投频率或仓位比例。</p>
    </div></details>`;
}

function dividendStrategySummary(strategy) {
  return DIVIDEND_SCORE_KEYS.map(key => `${DIVIDEND_SCORE_LABELS[key]} ${Number.isFinite(strategy.weights[key]) ? strategy.weights[key] : '—'}%`).join(' · ');
}

function dividendClosedDailyRows(indexHistory = [], { asOf = new Date() } = {}) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(asOf).map(part => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const rows = mergeDividendIndexHistory(indexHistory).filter(row => row.date < today || row.date === today && Number(parts.hour) >= 15);
  return { rows, today };
}

export function calculateDividendMonthlyRsi(indexHistory = [], options = {}) {
  const { rows, today } = dividendClosedDailyRows(indexHistory, options);
  const months = new Map();
  for (const row of rows) months.set(row.date.slice(0, 7), row);
  const monthly = [...months.values()];
  const values = dividendRsiSeries(monthly.map(row => row.close), 6);
  const rsi = values.at(-1) ?? null;
  const date = monthly.at(-1)?.date ?? null;
  return { rsi, previousRsi: values.at(-2) ?? null, date, close: monthly.at(-1)?.close ?? null,
    count: monthly.length, isPartialMonth: Boolean(date && date.slice(0, 7) === today.slice(0, 7)),
    series: monthly.flatMap((row, i) => values[i] === null ? [] : [{ date: row.date, rsi: values[i] }]),
    status: rsi !== null ? 'ready' : monthly.length ? 'insufficient' : 'missing' };
}

function rsiWeekKey(date) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

export function calculateDividendWeeklyRsi(indexHistory = [], options = {}) {
  const { rows, today } = dividendClosedDailyRows(indexHistory, options);
  const weeks = new Map();
  for (const row of rows) weeks.set(rsiWeekKey(row.date), row);
  const weekly = [...weeks.values()];
  const values = dividendRsiSeries(weekly.map(row => row.close), 6);
  const rsi = values.at(-1) ?? null;
  const date = weekly.at(-1)?.date ?? null;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return { rsi, previousRsi: values.at(-2) ?? null, date, close: weekly.at(-1)?.close ?? null,
    count: weekly.length,
    isPartialWeek: Boolean(date && rsiWeekKey(date) === rsiWeekKey(today) && weekday >= 1 && weekday <= 5 && (weekday < 5 || date !== today)),
    series: weekly.flatMap((row, i) => values[i] === null ? [] : [{ date: row.date, rsi: values[i] }]),
    status: rsi !== null ? 'ready' : weekly.length ? 'insufficient' : 'missing' };
}

export function renderQqqWeeklyIndicator(envelope = {}, options = {}) {
  const history = envelope.data?.returnHistory;
  const live = history?.rows?.flatMap(year => year.daily ?? []) ?? [];
  const points = options.closeHistory ?? (live.length ? live : NDX_DAILY_SNAPSHOT.daily ?? []);
  return renderDividendMarketIndicators(points, { ...options, namespace: 'nasdaq100-signals',
    signalProfile: 'qqq', unit: '点', indexCode: 'NDX', indexName: '纳斯达克100指数',
    indexStatus: envelope.error ? 'error' : envelope.status,
    snapshotDate: live.length ? null : points.at(-1)?.date,
    temperatureHistory: daily => {
      const history = ndxTemperatureHistory(daily, options.temperatureConfig, options.vxnRanks);
      return {...history,enhancementCycle:ndxCurrentEnhancementSignals(history.points,options.enhancement,options.vxnCloses)};
    },
    indexError: envelope.error, indexSource: options.indexSource ?? (live.length ? history.source : NDX_DAILY_SNAPSHOT.source) });
}

export function calculateDividendDailyRsi(indexHistory = [], options = {}) {
  const { rows } = dividendClosedDailyRows(indexHistory, options);
  // Use the shared Wilder calculation with its fixed default 14-day period.
  const technical = dividendTemperatureTechnicals(rows);
  const values = dividendRsiSeries(rows.map(row => row.close), 14);
  const series = rows.flatMap((row, i) => values[i] === null ? [] : [{ date: row.date, rsi: values[i] }]);
  return { ...technical, series, close: rows.at(-1)?.close ?? null,
    status: technical.rsi !== null ? 'ready' : rows.length ? 'insufficient' : 'missing' };
}

const RSI_CHART_RANGES = Object.freeze([['1y', '近1年'], ['3y', '近3年'], ['5y', '近5年'], ['all', '全部']]);
const RSI_CHART_RANGE_KEY = 'a-share-market-dashboard:rsi-chart-ranges:v1';
let rsiChartRanges = {};

export function selectRsiChartPoints(series = [], range = '1y') {
  if (!series.length || range === 'all') return series;
  const years = { '1y': 1, '3y': 3, '5y': 5 }[range] ?? 1;
  const last = new Date(`${series.at(-1).date}T00:00:00Z`);
  const year = last.getUTCFullYear() - years, month = last.getUTCMonth();
  const day = Math.min(last.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  const cutoff = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  return series.filter(point => point.date >= cutoff);
}

export function initRsiChartRanges(document, storage) {
  if (document.documentElement.dataset.rsiRangesBound) return;
  document.documentElement.dataset.rsiRangesBound = 'true';
  try {
    const saved = JSON.parse(storage.getItem(RSI_CHART_RANGE_KEY) || '{}');
    rsiChartRanges = Object.fromEntries(Object.entries(saved ?? {}).filter(([, value]) => RSI_CHART_RANGES.some(([range]) => range === value)));
  } catch { rsiChartRanges = {}; }
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-rsi-range]');
    const figure = button?.closest('[data-rsi-chart-key]');
    if (!figure) return;
    const range = button.dataset.rsiRange;
    if (!RSI_CHART_RANGES.some(([value]) => value === range)) return;
    rsiChartRanges[figure.dataset.rsiChartKey] = range;
    try { storage.setItem(RSI_CHART_RANGE_KEY, JSON.stringify(rsiChartRanges)); } catch { /* Keep the selection in this session. */ }
    const key = figure.dataset.rsiChartKey;
    const options = { chartKey: key, range, weekly: figure.dataset.rsiPeriod === 'week', monthly: figure.dataset.rsiPeriod === 'month' };
    const host = figure.parentElement;
    figure.outerHTML = renderDividendRsiChart(JSON.parse(figure.dataset.rsiSeries), options);
    [...host.querySelectorAll('[data-rsi-chart-key]')].find(chart => chart.dataset.rsiChartKey === key)
      ?.querySelector(`[data-rsi-range="${range}"]`)?.focus({ preventScroll: true });
  });
}

export function renderDividendRsiChart(series = [], { monthly = false, weekly = false, chartKey = '', range } = {}) {
  const period = monthly || weekly ? 6 : 14;
  const timeframe = weekly ? '周线' : monthly ? '月线' : '日线';
  const key = chartKey || `rsi-${weekly ? 'week' : monthly ? 'month' : 'day'}`;
  const selected = range ?? rsiChartRanges[key] ?? '1y';
  const activeRange = RSI_CHART_RANGES.some(([value]) => value === selected) ? selected : '1y';
  const points = selectRsiChartPoints(series, activeRange);
  if (!points.length) return '';
  const x = i => points.length === 1 ? 280 : 4 + i / (points.length - 1) * 552;
  const y = value => 4 + (100 - value) / 100 * 172;
  const path = points.map((point, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(point.rsi).toFixed(2)}`).join(' ');
  return `<figure class="dividend-rsi-chart" data-rsi-chart-key="${escapeHtml(key)}" data-rsi-period="${weekly ? 'week' : monthly ? 'month' : 'day'}" data-rsi-series="${escapeHtml(JSON.stringify(series))}">
    <figcaption>${timeframe}走势 <span>${RSI_CHART_RANGES.find(([value]) => value === activeRange)[1]} · ${points.length}${weekly ? '周' : monthly ? '个月' : '个交易日'}</span></figcaption>
    <div class="dividend-rsi-ranges" role="group" aria-label="${timeframe}RSI显示范围">${RSI_CHART_RANGES.map(([value, label]) => `<button type="button" data-rsi-range="${value}" aria-pressed="${value === activeRange}">${label}</button>`).join('')}</div>
    <div class="dividend-rsi-plot">
      <div class="dividend-rsi-axis" aria-hidden="true">${[100,80,50,20,0].map(value => `<span style="top:${y(value)/180*100}%">${value}</span>`).join('')}</div>
      <svg ${chartReadoutAttributes(points.map((point,i) => ({x:x(i),y:y(point.rsi),label:`${point.date}\n${timeframe} RSI(${period}) ${formatNumber(point.rsi,2)} / 100`})),4,176)} viewBox="0 0 560 180" preserveAspectRatio="none" role="img" aria-label="RSI(${period})${timeframe}折线图，${points[0].date}至${points.at(-1).date}，最新${formatNumber(points.at(-1).rsi,2)}，参考线20和80">
        ${[100,80,50,20,0].map(value => `<line class="${value === 20 || value === 80 ? 'rsi-reference' : 'rsi-grid'}" x1="0" x2="560" y1="${y(value)}" y2="${y(value)}"/>`).join('')}
        <path class="rsi-line" d="${path}"/>
        ${points.map((point,i) => `<circle class="rsi-point${i === points.length-1 ? ' is-latest' : ''}" cx="${x(i)}" cy="${y(point.rsi)}" r="${i === points.length-1 ? 3 : 5}"><title>${point.date} · RSI ${formatNumber(point.rsi,2)}</title></circle>`).join('')}
      </svg>
    </div>
    <div class="dividend-rsi-dates"><span>${points[0].date}</span><span>${points.at(-1).date}</span></div>
  </figure>`;
}

export function renderDividendMarketIndicators(indexHistory = [], options = {}) {
  const headingId = `${options.namespace ?? 'dividend'}-market-indicators-heading`;
  const updated = options.indexFetchedAt ? new Date(options.indexFetchedAt) : null;
  const updatedAt = updated && Number.isFinite(updated.getTime())
    ? updated.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) : null;
  const cutoff = dividendClosedDailyRows(indexHistory, options).rows.at(-1)?.date;
  const updateLabel = updatedAt ? `数据更新 ${updatedAt}` : `数据截至 ${cutoff ?? '暂无数据'}`;
  return `<section class="panel dividend-market-indicators" aria-labelledby="${headingId}">
    <div class="dividend-buy-decision-heading"><h3 id="${headingId}">${options.indexCode === 'NDX' ? '增强策略信号' : '动量信号'}</h3><div class="price-rsi-heading-meta">${options.indexCode === '515450' ? '' : `<p>${escapeHtml(options.indexName ?? '中证红利')} · ${escapeHtml(options.indexCode ?? '000922')}</p>`}${options.signalProfile === 'qqq' ? '' : `<p class="price-rsi-updated" data-price-rsi-updated>${escapeHtml(updateLabel)}</p>`}</div></div>
    ${renderDividendPriceRsiChart(indexHistory, options)}
  </section>`;
}

export const ETF_RSI_INSTRUMENTS = Object.freeze([
  { code: '159915', name: '创业板 ETF' },
  { code: '510500', name: '中证500 ETF' },
]);

export function renderEtfRsiCards(states = {}, options = {}) {
  const rsiCards = ETF_RSI_INSTRUMENTS.map(({ code, name }) => {
    const state = states[code] ?? {};
    return `<article class="panel etf-rsi-card" data-etf-rsi="${code}">
      <header><h2>${name}</h2><span>${code}</span></header>
      ${renderDividendRsiStrategy(state.data?.daily ?? [], {
        ...options, namespace: `etf-${code}`, rsiTimeframe: 'month', unit: '元', decimals: 3,
        indexStatus: state.status ?? 'snapshot', indexError: state.error,
        indexSource: state.data?.source ?? 'Tushare fund_daily + fund_adj（前复权）',
      })}
    </article>`;
  }).join('');
  const plans = ETF_RSI_INSTRUMENTS.map(({ code, name }) => {
    const state = states[code] ?? {};
    return renderEtfFibonacciPlan(state.data?.daily ?? [], code, options.asOf, name,
      state.status === 'error' ? '更新失败，请以图中收盘日期为准。' : '');
  }).join('');
  return `${rsiCards}<article class="panel etf-fib-panel" aria-labelledby="rotation-fib-title">
    <h2 id="rotation-fib-title">斐波那契波段计划</h2>
    <div class="etf-rsi-grid">${plans}</div>
  </article>`;
}

export function initEtfRsiPage(root, { snapshots = ETF_RSI_SNAPSHOT, fetcher = fetchJson, location = globalThis.location } = {}) {
  if (!root) return null;
  const states = Object.fromEntries(ETF_RSI_INSTRUMENTS.map(({ code }) => [code, { data: snapshots[code], status: 'snapshot' }]));
  const content = root.querySelector('[data-etf-rsi-content]');
  const button = root.querySelector('[data-etf-rsi-refresh]');
  let pending = null;
  const render = () => { content.innerHTML = renderEtfRsiCards(states); };
  render();
  const load = () => {
    if (pending) return pending;
    button.disabled = true;
    button.textContent = '更新中…';
    pending = Promise.all(ETF_RSI_INSTRUMENTS.map(async ({ code }) => {
      states[code].status = 'loading';
      render();
      try {
        const payload = await fetcher(buildLocalProxyUrl('/api/etf-rsi-history', { code }, location), 120_000);
        if (payload?.code !== code || payload.adjustment !== 'qfq' || !Array.isArray(payload.daily) || !payload.daily.length
            || payload.daily.some(row => !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(row.close) || row.close <= 0)) {
          throw new Error('返回的ETF数据不完整或标的不匹配');
        }
        states[code] = { data: payload, status: 'latest' };
      } catch (error) {
        states[code] = { ...states[code], status: 'error', error: error.message || '行情暂不可用' };
      }
      render();
    })).finally(() => { pending = null; button.disabled = false; button.textContent = '刷新数据'; });
    return pending;
  };
  button.addEventListener('click', load);
  return { load };
}

export function renderDividendRsiStrategy(indexHistory = [], options = {}) {
  const monthly = options.rsiTimeframe === 'month';
  const weekly = options.rsiTimeframe === 'week';
  const unit = weekly ? '周' : monthly ? '月' : '日';
  const period = monthly || weekly ? 6 : 14;
  const timeframe = `${unit}线`;
  const result = weekly ? calculateDividendWeeklyRsi(indexHistory, options) : monthly ? calculateDividendMonthlyRsi(indexHistory, options) : calculateDividendDailyRsi(indexHistory, options);
  const ready = result.status === 'ready';
  const status = options.indexStatus ?? 'snapshot';
  const headingId = `${options.namespace ?? 'dividend'}${weekly ? '-weekly' : monthly ? '-monthly' : ''}-rsi-strategy-heading`;
  const label = !ready ? `${timeframe} RSI 待判断` : result.rsi <= 30 ? '超卖区间' : result.rsi >= 70 ? '超买区间' : '中性区间';
  const badge = status === 'loading' ? '更新中' : status === 'error' ? '更新失败' : ready ? '' : '数据不足';
  return `<section class="dividend-rsi-strategy" aria-labelledby="${headingId}" data-status="${result.status}" data-rsi-timeframe="${weekly ? 'week' : monthly ? 'month' : 'day'}" id="${headingId}-panel"${options.switchable && options.selectedTimeframe !== (weekly ? 'week' : monthly ? 'month' : 'day') ? ' hidden' : ''}>
    <div class="dividend-detail-hero"><div>
      <h4 id="${headingId}" class="dividend-strategy-title"${options.switchable ? ' hidden' : ''}>RSI(${period}) <span class="dividend-strategy-period">${timeframe}</span></h4>
      <p class="dividend-strategy-verdict">${label}</p>
      <p class="dividend-strategy-score">RSI(${period}) <strong>${formatNumber(result.rsi, 2)}</strong><span> / 100</span></p>
      <p class="dividend-detail-date">收盘日 ${result.date ?? '待确认'}${weekly && result.isPartialWeek ? ' · 本周未收盘（动态值）' : monthly && result.isPartialMonth ? ' · 本月未收盘（动态值）' : ''}</p></div>${badge ? `<span class="status-badge">${badge}</span>` : ''}</div>
    ${ready ? renderDividendRsiChart(result.series, { monthly, weekly, chartKey: headingId }) : `<p class="dividend-bollinger-note" role="status">有效历史${result.count}个${weekly ? '周' : monthly ? '月' : ''}收盘价，至少需要${period + 1}个${weekly ? '周' : monthly ? '月' : ''}收盘价计算${period}次${unit}涨跌。</p>`}
    <details class="dividend-bollinger-method" data-dividend-disclosure="${monthly ? 'monthly-rsi-method' : 'rsi-method'}"><summary>详情</summary><p class="dividend-bollinger-note">${weekly ? '每周（周一至周日）取最后一个有效交易日的收盘价，当前周采用最新已收盘日线，本周值随后续收盘价变化；缺失周不补值。按周收盘价' : monthly ? '每月取最后一个有效交易日的收盘价，当前月采用最新已收盘日线，本月值随后续收盘价变化；缺失月份不补值。按月收盘价' : '按日收盘价'}计算 RSI(${period})，使用 Wilder 平滑：初始平均涨跌幅取${period}次${unit}涨跌的均值，此后按（前值×${period - 1}＋当期涨跌幅）÷${period}递推。仅采用已收盘日线；RSI≤30为超卖区间，RSI≥70为超买区间，其余为中性区间；无涨跌时记为50。图表虚线位于20和80；区间仅作技术参考。来源：${escapeHtml(options.indexSource ?? 'Tushare指数日线＋已保存历史')}。</p></details>
    ${status === 'error' ? `<p class="dividend-bollinger-note is-error" role="status">更新失败：${escapeHtml(options.indexError || '行情暂不可用')} ${ready ? '保留本地数据，请以所示数据日期为准。' : '可稍后重新进入本页重试。'}</p>` : ''}
  </section>`;
}

export function renderDividendBollingerStrategy(indexHistory = [], options = {}) {
  const decimals = options.decimals ?? 2;
  const unit = options.unit ?? '点';
  const indexName = options.indexName ?? '中证红利';
  const indexSource = options.indexSource ?? 'Tushare指数日线＋已保存历史';
  const headingId = options.namespace === 'spdividend' ? 'spdividend-bollinger-strategy-heading' : 'dividend-bollinger-strategy-heading';
  const bands = calculateDividendWeeklyBollinger(indexHistory, { asOf: options.asOf });
  const ready = bands.status === 'ready';
  const status = options.indexStatus ?? 'snapshot';
  const badge = status === 'loading' ? '更新中' : status === 'error' ? '更新失败' : ready ? '' : '数据不足';
  const note = ready ? '20周均线 ± 2倍标准差；按每周最后一个交易日收盘价计算。'
    : bands.weeks ? `有效历史仅${bands.weeks}周，需至少20周，暂不生成轨道判断。` : `暂无有效的${indexName}日线数据，暂不生成轨道判断。`;
  return `<section class="dividend-bollinger-strategy" aria-labelledby="${headingId}" data-status="${ready ? 'ready' : bands.status}">
    <div class="dividend-detail-hero">
      <div><h4 id="${headingId}" class="dividend-strategy-title">信号2：布林线 <span class="dividend-strategy-period">周线</span></h4>
      <p class="dividend-strategy-verdict">${ready ? bands.label : '周线布林轨道待判断'}</p>
      <p class="dividend-strategy-score">最新收盘 <strong>${formatNumber(bands.close, decimals)}</strong><span> ${unit}</span></p>
      <p class="dividend-detail-date">收盘日 ${bands.date ?? '待确认'}${ready && bands.isPartialWeek ? ' · 本周未收盘（动态值）' : ''}</p></div>
      ${badge ? `<span class="status-badge">${badge}</span>` : ''}
    </div>
    <div class="dividend-detail-metrics" aria-label="${escapeHtml(indexName)}周线布林轨道指标">
      <article><small>周线上轨</small><strong>${formatNumber(bands.upper, decimals)}</strong></article>
      <article><small>周线中轨</small><strong>${formatNumber(bands.middle, decimals)}</strong></article>
      <article><small>周线下轨</small><strong>${formatNumber(bands.lower, decimals)}</strong></article>
      <article><small>轨道位置 %B</small><strong>${ready && bands.percentB !== null ? `${formatNumber(bands.percentB, 1)}%` : '—'}</strong></article>
    </div>
    ${ready && bands.percentB !== null ? `<div class="dividend-band-position" role="img" aria-label="当前轨道位置：${escapeHtml(bands.label)}，%B ${formatNumber(bands.percentB, 1)}%"><div class="dividend-band-track"><span style="--position:${clamp(bands.percentB)}%"></span></div><div class="dividend-band-labels"><span>下轨</span><span>中轨</span><span>上轨</span></div></div>` : ''}
    ${ready ? `<details class="dividend-bollinger-method" data-dividend-disclosure="bollinger-method"><summary>详情</summary><p class="dividend-bollinger-note">${escapeHtml(note)} 轨道价格单位为${unit}；%B以下轨为0%、上轨为100%。来源：${escapeHtml(indexSource)}。计算窗口 ${bands.windowStart} 至 ${bands.date}。${bands.percentB < 0 || bands.percentB > 100 ? ' 位置标记贴边显示，%B保留轨道外的实际值。' : ''}</p></details>` : `<p class="dividend-bollinger-note" role="status">${escapeHtml(options.missingNote || note)} 来源：${escapeHtml(indexSource)}。</p>`}
    ${status === 'error' ? `<p class="dividend-bollinger-note is-error" role="status">更新失败：${escapeHtml(options.indexError || '行情暂不可用')} ${ready ? '保留本地数据，请以所示数据日期为准。' : '可稍后重新进入本页重试。'}</p>` : ''}
  </section>`;
}

function hasIncompleteSpHistory(data) {
  return ['recent-window', 'partial-history'].includes(data?.historyCoverage);
}

export function spDividendModel(data, strategy = DIVIDEND_DEFAULT_STRATEGY, bond = {}) {
  const valuation = data?.valuation;
  const strategyValid = validateDividendStrategy(strategy).length === 0;
  const score = scoreDividendInput({ dividendYield: strategyValid ? valuation?.dividendYield ?? null : null, bondYield: strategyValid ? bond.value ?? null : null },
    strategyValid ? strategy : DIVIDEND_DEFAULT_STRATEGY, { index: valuation?.date ?? '', bond: bond.date ?? '' }, data?.source ?? 'ETF行情', true, 'reference');
  score.reference = true;
  if (!strategyValid) score.quality = ['本标的策略参数有误'];
  let annual = null;
  let annualError = '';
  if (data?.daily.length && !hasIncompleteSpHistory(data)) {
    try {
      annual = buildDividendLiveReturnHistory(dividendInstrumentAnnualSeed(data), data.daily,
        { indexCode: '515450', dailySource: data.source });
      annual.rows[0].status = '样本首年';
    } catch (error) { annualError = error.message; }
  }
  return { data, strategy, score, bond, annual, annualError };
}

function etfSignalModel(model) {
  const { data, score, bond } = model;
  return { indexDate: data?.valuation?.date, recordDate: data?.fetchedAt?.slice(0, 10),
    dividendYield2: data?.valuation?.dividendYield, bond10yYield: bond.value,
    spread: Number.isFinite(data?.valuation?.dividendYield) && Number.isFinite(bond.value) ? data.valuation.dividendYield - bond.value : null,
    score, headline: score.grade };
}

function renderEtfSource(data, options = {}) {
  return `<details class="dividend-source-disclosure" data-dividend-disclosure="sources"><summary>数据来源与验证边界</summary><div class="dividend-source-body">
    <button type="button" class="button-secondary" data-sp-source-refresh${options.loading ? ' disabled' : ''}>${options.loading ? '读取中…' : '更新ETF数据'}</button>
    <article class="panel dividend-detail-panel dividend-detail-source"><h3>来源与验证边界</h3>
    <p>ETF收盘价 ${formatNumber(data?.lastPoint?.close, 3)}元 · ${escapeHtml(data?.lastPoint?.date ?? '待取得')}；前复权日线 ${data?.daily.length ?? 0}条。</p>
    <p>${escapeHtml(options.error || data?.sourceStatus.error || data?.sourceStatus.daily || '')}</p>
    <p>近365天已除息现金分红除以未复权收盘价；布林线及收益使用ETF前复权行情。评分阈值尚未完成ETF校准，仅供参考。</p>
    <a href="https://fund.eastmoney.com/515450.html" target="_blank" rel="noreferrer">查看515450基金资料</a> · <a href="https://fundf10.eastmoney.com/fhsp_515450.html" target="_blank" rel="noreferrer">查看基金分红来源</a>
    <details><summary>现金分红记录</summary><div class="dividend-table-scroll"><table class="dividend-backtest-table"><thead><tr><th>除息日</th><th>每份现金分红（元）</th><th>发放日</th></tr></thead><tbody>${[...(data?.distributions ?? [])].reverse().map(e => `<tr><td>${escapeHtml(e.exDate)}</td><td>${formatNumber(e.cashPerShare, 4)}</td><td>${escapeHtml(e.payDate || '来源未提供')}</td></tr>`).join('')}</tbody></table></div></details>
    ${data?.sourceStatus.distributionError ? `<p role="status">${escapeHtml(data.sourceStatus.distributionError)}</p>` : ''}</article></div></details>`;
}

function renderEtfDayCounts(data) {
  const rows = data && !hasIncompleteSpHistory(data) ? dividendInstrumentDayCounts(data) : [];
  const total = rows.reduce((sum, r) => sum + r.total, 0);
  const keys = ['up', 'flat', 'down'];
  return `<section class="panel index-day-chart" data-index-day-chart="515450"><h3>逐年涨跌震荡天数</h3><p>按ETF前复权日线统计，首年为可用样本，当前年截至${escapeHtml(data?.daily.at(-1)?.date ?? '待取得')}。</p>
    <div class="index-day-summary">${keys.map((key, i) => { const n = rows.reduce((sum, r) => sum + r[key], 0); return `<div><small>${['上涨 > +0.5%', '震荡 ±0.5%内', '下跌 < −0.5%'][i]}</small><strong>合计 ${n} 天</strong><span>占 ${total ? (n / total * 100).toFixed(1) : '—'}%</span></div>`; }).join('')}</div>
    <p>绿涨 / 蓝震荡 / 红跌；右侧依次为三类天数。</p>${rows.map(r => `<div class="index-day-row"><span>${r.year}</span><div class="index-day-bar" role="img" aria-label="${r.year}年：上涨${r.up}天，震荡${r.flat}天，下跌${r.down}天">${keys.map(k => `<span style="width:${r[k] / r.total * 100}%" title="${r[k]}天"></span>`).join('')}</div><span>${r.up} / ${r.flat} / ${r.down}</span></div>`).join('')}<p>来源：${escapeHtml(data?.source || '已保存ETF日线')}；样本首日因缺前收盘不分类。</p></section>`;
}

export function renderSpDividendIndexView(model, options = {}) {
  const { data, annual, annualError } = model;
  const signal = etfSignalModel(model);
  const yieldHistory = etfDividendYieldHistory(data);
  if (!yieldHistory.length && data?.valuation) yieldHistory.push({ date: data.valuation.date, value: data.valuation.dividendYield });
  const detail = renderDividendSignalDetail(signal, { omitCurrentSignal: true, score: model.score, instrument: 'etf', indexName: '南方红利低波50ETF', indexCode: '515450', namespace: 'spdividend', unit: '元', decimals: 3,
    indexSource: data?.source || '已保存ETF日线', indexHistory: hasIncompleteSpHistory(data) ? [] : data?.daily ?? [], yieldHistory,
    yieldIndexHistory: data?.unadjustedDaily?.length ? data.unadjustedDaily : data?.lastPoint ? [data.lastPoint] : [],
    missingNote: data?.dataQuality?.note || 'ETF日线完整性待核验，暂不生成周线轨道。', indexStatus: options.error || data?.sourceStatus.error ? 'error' : 'snapshot', indexError: options.error || data?.sourceStatus.error });
  const statusNote = [options.error || data?.sourceStatus.error, data?.dataQuality?.note].filter(Boolean).join('；');
  return `<div data-sp-index-view>${statusNote ? `<p class="dividend-calendar-note" role="status">${escapeHtml(statusNote)}</p>` : ''}${renderDividendTaskSummary(null, 'ETF按页面查询更新；尚未配置每日任务')}${detail.replaceAll('dividend-buy-decision-heading', 'spdividend-buy-decision-heading').replaceAll('dividend-yield-strategy-heading', 'spdividend-yield-strategy-heading')}
    <details class="dividend-history-disclosure" open><summary>年度收益与历史统计 <span>展开查看长期表现和对照指数</span></summary><div class="dividend-history-body">
    ${annual ? renderDividendAnnualPerformance(annual, { ...options.calendar, namespace: 'spdividend' }) : `<p class="dividend-calendar-empty">${escapeHtml(annualError || '等待ETF历史日线后计算收益与回撤。')}</p>`}${renderEtfDayCounts(data)}</div></details>
    ${renderDrawdownSection(annual, { namespace: 'spdividend', error: annualError })}</div>`;
}

export function renderSpDividendManagement(model, notice = '', backtest = null) {
  const { strategy, data } = model;
  const unavailable = validateDividendStrategy(strategy).length || !data?.records.length || !data?.daily.length || hasIncompleteSpHistory(data);
  let editor = renderDividendStrategyDetails(strategy, notice, { ready: false, notice: 'ETF参数保存在本浏览器；尚未配置每日评分任务。' })
    .replaceAll('data-dividend-param', 'data-sp-param').replaceAll('data-dividend-save', 'data-sp-save')
    .replaceAll('data-dividend-undo', 'data-sp-undo').replaceAll('data-dividend-reset', 'data-sp-reset')
    .replaceAll('data-dividend-apply', 'data-sp-apply').replaceAll('data-open-dividend-backtest', 'data-sp-backtest')
    .replace('data-dividend-errors', 'data-sp-settings-notice').replaceAll('id="dividend-strategy-heading"', 'id="spdividend-strategy-heading"')
    .replace('回测使用本次编辑值，无需先保存；“保存并应用到每日测算”会立即重算当前Excel，并更新查看页和后续每日任务。重算前自动备份。', '回测使用本次编辑值，无需先保存；ETF历史评分记录尚待实际采集。ETF股息率采用近365天已除息分红除以未复权收盘价口径。');
  if (validateDividendStrategy(strategy).length) editor = editor.replaceAll('data-sp-save', 'data-sp-save disabled');
  if (unavailable) editor = editor.replaceAll('data-sp-backtest', 'data-sp-backtest disabled');
  return `<div class="dividend-detail-layout">${editor}<article class="panel dividend-backtest-panel" aria-labelledby="spdividend-backtest-title"><header class="dividend-backtest-heading"><div><h3 id="spdividend-backtest-title" tabindex="-1">策略回测</h3><p class="dividend-backtest-lead">比较不同等级信号之后的ETF表现</p></div><div class="dividend-backtest-controls"><button type="button" class="button-primary" data-sp-backtest${unavailable ? ' disabled' : ''}>读取记录并回测</button></div></header><p class="dividend-backtest-status" data-sp-settings-notice role="status">${escapeHtml(notice || `历史评分记录${data?.records.length ?? 0}条；回测需要实际采集的ETF历史输入。`)}</p>${backtest ? renderDividendBacktest(backtest) : ''}</article>${renderEtfSource(data)}</div>`;
}

export function renderSpDividendMonitor(data, options = {}) {
  const checks = [{ label: 'ETF日线', ok: Boolean(data?.daily.length), detail: `${data?.daily.length ?? 0}条` }, { label: 'ETF股息率', ok: Boolean(data?.valuation), detail: data?.valuation ? `${formatNumber(data.valuation.dividendYield, 2)}%` : '未取得' }];
  const payload = { name: '南方红利低波50ETF每日信号', checkedAt: data?.checkedAt ?? '',
    schedule: { label: '尚未配置', graceMinutes: 0 }, current: { source: 'artifact', status: 'unconfirmed', runDate: data?.checkedAt?.slice(0, 10) ?? '', recordedAt: null },
    validation: { ok: checks.every(c => c.ok), checks, dates: { index: data?.valuation?.date, quote: data?.lastPoint?.date }, artifacts: [{ ok: Boolean(data?.daily.length), name: 'ETF行情与分红数据', href: 'data/红利信号/南方红利低波50ETF.json', message: '查询缓存；不作为每日评分执行凭证。' }], warnings: ['尚未配置每日任务；当前行情查询记录不等于每日评分记录。'] }, history: [], boundary: 'ETF数据与中证红利任务独立保存。' };
  return `<div class="task-monitor-toolbar"><span class="task-auto-refresh">自动刷新 · 60s</span><button type="button" class="button-secondary" data-sp-source-refresh${options.loading ? ' disabled' : ''}>刷新状态</button></div>${renderDividendTaskMonitor(payload, options.error || '').replaceAll('task-monitor-name', 'etf-task-monitor-name').replaceAll('task-history-title', 'etf-task-history-title')}`;
}

export function renderDividendSignalDetail(signal, trialOptions = {}) {
  const dailyScore = trialOptions.score ?? (signal ? dividendScoringForSignal(signal) : null);
  const etf = trialOptions.instrument === 'etf';
  const freshness = !etf && signal ? dividendValuationFreshness(signal.indexDate, trialOptions.indexHistory ?? CSI_DIVIDEND_INDEX_HISTORY, trialOptions.asOf) : null;
  const quality = (dailyScore?.quality ?? []).filter(label => label !== '数据完整')
    .map(label => label === '历史数据试算' ? '历史试算' : label === '本地参考快照' ? '参考快照' : label);
  if (freshness) quality.push('估值待更新');
  if (signal?.status === 'recalculated' && !quality.includes('历史试算')) quality.push('历史试算');
  const buyDecision = `<section class="panel dividend-buy-decision" aria-labelledby="dividend-buy-decision-heading">
    <div class="dividend-buy-decision-heading"><h3 id="dividend-buy-decision-heading">当前信号</h3>${etf ? '' : '<p>中证红利 · 000922</p>'}</div>
    ${freshness ? `<p class="task-summary-warning" role="status">${escapeHtml(freshness.message)}</p>` : ''}
    <div class="dividend-buy-strategies">
    <section class="dividend-detail-summary" aria-labelledby="dividend-yield-strategy-heading">
    <h4 id="dividend-yield-strategy-heading" class="dividend-strategy-title">信号1：${etf ? 'ETF股息率' : '股息率'} <span class="dividend-strategy-policy">${etf ? '参考评分' : '仅A级买入'}</span></h4>
    ${!signal ? `<div class="dividend-detail-empty">
      <p class="dividend-strategy-verdict">未找到本地最新信号记录</p>
      <p>尚无已保存的红利记录。完成每日信号采集后，再查看评分与指标。</p>
    </div>` : `
    <div class="dividend-detail-hero">
      <div>
        <p class="dividend-strategy-verdict">${escapeHtml(`${dailyScore.grade ?? '待验证'} · ${etf ? '现金分红参考等级' : dailyScore.label}`)}</p>
        <p class="dividend-strategy-score">综合分 <strong>${dailyScore.score === null ? `${dailyScore.lower.toFixed(1)}～${dailyScore.upper.toFixed(1)}` : dailyScore.score.toFixed(1)}</strong><span> / 100</span></p>
        <p class="dividend-detail-date">${escapeHtml(`估值日 ${signal.indexDate || signal.recordDate || signal.runTime?.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '日期待确认'}`)}</p>
      </div>
      ${quality.length ? `<span class="dividend-signal-quality">${escapeHtml(quality.join(' · '))}</span>` : ''}
    </div>
    <div class="dividend-detail-metrics" aria-label="红利信号核心指标">
      <article><small>${etf ? 'ETF股息率（近12个月）' : '股息率2'}</small><strong>${formatNumber(signal.dividendYield2, 2)}%</strong></article>
      <article><small>10年国债</small><strong>${formatNumber(signal.bond10yYield, 2)}%</strong></article>
      <article><small>股债利差</small><strong>${formatNumber(signal.spread, 2)}个百分点</strong></article>
      <article><small>股债倍数</small><strong>${formatNumber(dailyScore.components.ratio.value, 2)}倍</strong></article>
    </div>
    <details class="dividend-signal-method" data-dividend-disclosure="signal-method"><summary>详情</summary>
      <p>${etf ? '近365天已除息现金分红 / 未复权收盘价；阈值未完成ETF校准，仅供参考。' : DIVIDEND_BUY_RULE + ' 股息率2用于绝对股息率评分；'}股债倍数 = 股息率 ÷ 10年国债收益率。股债利差只作记录。</p>
      ${signal.recordDate ? `<p>记录日 ${escapeHtml(signal.recordDate)}</p>` : ''}
      ${signal.recalculatedAt ? `<p>重算时间：${escapeHtml(signal.recalculatedAt)}；使用Excel已保存指标，历史重算不作为当时已发布的每日信号。</p>` : ''}
    </details>`}
    </section>
    </div>
  </section>`;
  if (trialOptions.currentSignalOnly) return `<div class="dividend-detail-layout">${buyDecision}</div>`;
  if (!signal) return trialOptions.omitCurrentSignal ? '' : `<div class="dividend-detail-layout">${buyDecision}</div>`;
  return `<div class="dividend-detail-layout">
    ${trialOptions.omitCurrentSignal ? '' : buyDecision}
    ${etf ? '' : renderDividendYieldChart(trialOptions.yieldHistory ?? CSI_DIVIDEND_YIELD_HISTORY, trialOptions.indexHistory ?? CSI_DIVIDEND_INDEX_HISTORY, { indexName: trialOptions.indexName, indexCode: trialOptions.indexCode })}
    <details class="dividend-view-disclosure" data-dividend-disclosure="score-breakdown"><summary>评分拆解 <span>查看两项贡献与公式</span></summary>${renderDividendScorePanel(dailyScore, etf ? 'ETF参考结果' : signal.recalculatedAt ? '当前策略重算结果' : '每日记录结果')}</details>
  </div>`;
}

export function renderDividendManagement(signal, options = {}) {
  return renderDividendStrategyDetails(options.strategy ?? DIVIDEND_DEFAULT_STRATEGY, options.storageNotice, options.dailyOptions);
}

export function renderDividendManagementSource(signal, indexMetadata = CSI_DIVIDEND_INDEX_SOURCE_META) {
  return `<details class="dividend-source-disclosure" data-dividend-disclosure="sources"><summary>数据来源与验证边界</summary><div class="dividend-source-body"><button class="button-secondary" type="button" data-open-dividend-source title="Mac 上使用 Microsoft Excel 打开中证红利每日信号.xlsx">打开信号源（Excel）</button>${signal ? renderDividendSourceDetails(signal, indexMetadata) : `<p class="dividend-page-description">暂无信号记录；可先配置策略，生成每日信号后查看来源信息。</p><ul>${renderDividendIndexSource(indexMetadata)}</ul>`}</div></details>`;
}

export function dividendBacktestCompletionNotice(result, _updatedAt, completedAt = new Date()) {
  const time = completedAt.toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  return `回测完成（${time}）：读取 ${result.coverage.rawRecords} 条Excel记录，${result.coverage.usableSamples} 条可用信号。结果见下方。`;
}

export function sortDividendBacktestRows(rows, sort = {}) {
  const fields = {
    workbookRow: row => row.workbookRow,
    date: row => /^\d{4}-\d{2}-\d{2}$/.test(row.date ?? '') ? row.date : null,
    entryDate: row => row.observation?.entryDate ?? null,
    entryClose: row => row.observation?.entryClose ?? null,
    grade: row => ({ D: 0, C: 1, B: 2, A: 3 })[row.grade],
    score: row => row.score,
    returnPct: row => row.observation?.returnPct,
    drawdownPct: row => row.observation?.drawdownPct,
    status: row => row.reasons?.join('；') || row.observation?.status,
    ...Object.fromEntries(DIVIDEND_SCORE_KEYS.flatMap(key => ['value', 'score'].map(field =>
      [`${key}.${field}`, row => row.components?.[key]?.[field]]))),
  };
  const valueFor = Object.hasOwn(fields, sort.key) ? fields[sort.key] : null;
  if (!valueFor) return [...rows];
  const missing = value => value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value));
  const direction = sort.direction === 'desc' ? -1 : 1;
  return rows.map((row, index) => ({ row, index, value: valueFor(row) })).sort((a, b) => {
    if (missing(a.value) || missing(b.value)) return Number(missing(a.value)) - Number(missing(b.value)) || a.index - b.index;
    const compared = typeof a.value === 'number' ? a.value - b.value : String(a.value).localeCompare(String(b.value), 'zh-CN');
    return direction * compared || a.index - b.index;
  }).map(item => item.row);
}

export function renderDividendBacktestSignalTable(result, sort = {}) {
  const points = value => Number.isFinite(value) ? value.toFixed(1) : '—';
  const componentText = (component, key) => {
    const value = Number.isFinite(component?.value) ? `${component.value.toFixed(2)}${key === 'ratio' ? '倍' : '%'}` : '—';
    const score = Number.isFinite(component?.score) ? `${points(component.score)}分` : '—';
    return `${value} / ${score}`;
  };
  const pct = value => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}%` : '—';
  const button = (key, label, accessibleLabel = label) => {
    const active = sort.key === key;
    const ascending = sort.direction !== 'desc';
    return `<button type="button" class="dividend-signal-sort${active ? ` is-${ascending ? 'asc' : 'desc'}` : ''}" data-dividend-signal-sort="${key}" aria-label="按${accessibleLabel}${active && ascending ? '降序' : '升序'}排序">${label}<svg viewBox="0 0 16 20" width="12" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path class="sort-up" d="M4 8l4-4 4 4"/><path class="sort-down" d="M4 12l4 4 4-4"/></svg></button>`;
  };
  const header = (content, keys = []) => `<th scope="col"${keys.includes(sort.key) ? ` aria-sort="${sort.direction === 'desc' ? 'descending' : 'ascending'}"` : ''}>${content}</th>`;
  return `<table class="dividend-backtest-table dividend-backtest-signal-table" aria-label="逐条信号与未纳入原因"><thead><tr>${header(button('workbookRow', 'Excel行'), ['workbookRow'])}${header(button('date', '信号估值日'), ['date'])}${header(`${button('grade', '综合等级')} / ${button('score', '得分', '综合得分')}`, ['grade', 'score'])}${DIVIDEND_SCORE_KEYS.map(key => header(`<span class="dividend-signal-column-label">${DIVIDEND_SCORE_LABELS[key]}及得分</span><span class="dividend-signal-sort-options">${button(`${key}.value`, '指标值', `${DIVIDEND_SCORE_LABELS[key]}指标值`)}${button(`${key}.score`, '得分', `${DIVIDEND_SCORE_LABELS[key]}得分`)}</span>`, [`${key}.value`, `${key}.score`])).join('')}${header(button('entryDate', '（假设）买入日') + '<small class="dividend-purchase-context">场外买入</small>', ['entryDate'])}${header(button('entryClose', '（假设）买入价', '（假设）买入价') + '<small class="dividend-purchase-context">指数收盘参考</small>', ['entryClose'])}${header(button('returnPct', '信号后收益'), ['returnPct'])}${header(button('drawdownPct', '信号后最大回撤'), ['drawdownPct'])}${header(button('status', '状态'), ['status'])}${header('收益计算区间')}</tr></thead><tbody>
    ${sortDividendBacktestRows(result.rows, sort).map(row => { const observation = row.observation ?? {}; const grade = ['A', 'B', 'C', 'D'].includes(row.grade) ? row.grade : 'unknown'; return `<tr data-signal-grade="${grade}"><td>${row.workbookRow ?? '—'}</td><td>${escapeHtml(row.date || '—')}</td><td><span class="dividend-grade-label">${escapeHtml(row.grade || '—')}</span> / ${points(row.score)}</td>${DIVIDEND_SCORE_KEYS.map(key => `<td data-dividend-component="${key}">${componentText(row.components?.[key], key)}</td>`).join('')}<td>${escapeHtml(observation.entryDate || '—')}</td><td>${Number.isFinite(observation.entryClose) ? observation.entryClose.toFixed(2) + ' 点' : '—'}<small class="dividend-entry-change">较前日 ${pct(observation.entryChangePct)}</small></td><td>${pct(observation.returnPct)}</td><td>${pct(observation.drawdownPct)}</td><td>${escapeHtml(row.reasons.join('；') || observation.status || '—')}</td><td>${escapeHtml(observation.entryDate ? `${observation.entryDate} ～ ${observation.exitDate}` : '—')}</td></tr>`; }).join('')}
  </tbody></table>`;
}

export function renderDividendBacktest(result, sort = {}) {
  const c = result.coverage;
  const strategySnapshot = Object.fromEntries(Object.entries(result.strategy).filter(([key]) => key !== 'confirmationDays'));
  const groupingLabel = '评分口径';
  const pct = value => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}%` : '—';
  const rate = value => Number.isFinite(value) ? `${value.toFixed(1)}%` : '—';
  const sourceName = value => value === '中证官方指数推算' ? '价格与全收益指数估算' : value || '未记录';
  const summary = [...result.referenceSummary]
    .sort((a, b) => 'ABCD'.indexOf(a.grade) - 'ABCD'.indexOf(b.grade) || a.sourceKey.localeCompare(b.sourceKey));
  const completed = summary.reduce((sum, item) => sum + item.completed, 0);
  const pending = summary.reduce((sum, item) => sum + item.pending, 0);
  const priceGaps = summary.reduce((sum, item) => sum + item.priceGaps, 0);
  return `<header class="dividend-results-heading"><h4>各等级信号的后续表现</h4><p>统一截至 ${escapeHtml(result.period.endDate)}</p></header>
    <p class="dividend-results-question">${DIVIDEND_BUY_RULE}各等级均保留假设买入的收益用于对照，不代表都可买入。先比较同一${groupingLabel}的收益，再看样本量与回撤。</p>
    <div class="dividend-backtest-overview" aria-label="回测样本概况"><span><strong>${c.usableSamples}</strong> 条可用信号</span><span><strong>${completed}</strong> 条已计算收益</span><span><strong>${pending}</strong> 条待观察</span><span>价格缺失 <strong>${priceGaps}</strong> 条</span></div>
    <div class="dividend-table-scroll"><table class="dividend-backtest-table dividend-summary-table" aria-label="各等级信号后续表现"><thead><tr><th scope="col">等级与${groupingLabel}</th><th scope="col">计入收益 / 全部<small>信号数量</small></th><th scope="col">平均收益<small>各次收益的均值</small></th><th scope="col">中位收益<small>排序后的中间值</small></th><th scope="col">上涨比例<small>最终收益大于零</small></th><th scope="col">最大回撤<small>组内最差一次</small></th></tr></thead><tbody>
      ${summary.length ? summary.map(item => `<tr><th scope="row"><span class="dividend-result-grade">${escapeHtml(item.grade)} 级</span><span class="dividend-result-source">${escapeHtml(sourceName(item.sourceKey))}</span></th><td data-label="计入收益 / 全部"><strong>${item.completed} / ${item.signals}</strong><small>${item.pending || item.priceGaps ? [item.pending ? `${item.pending} 条待观察` : '', item.priceGaps ? `${item.priceGaps} 条缺价格` : ''].filter(Boolean).join(' · ') : '全部可计算'}</small></td><td data-label="平均收益" class="dividend-result-value">${pct(item.meanReturnPct)}</td><td data-label="中位收益">${pct(item.medianReturnPct)}</td><td data-label="上涨比例">${rate(item.positiveRatePct)}</td><td data-label="最大回撤">${pct(item.worstDrawdownPct)}</td></tr>`).join('') : '<tr><td colspan="6">没有满足日期、来源与输入要求的样本。展开“样本与数据检查”查看原因。</td></tr>'}
    </tbody></table></div>
    <p class="dividend-results-boundary">各信号的持有时长不同、区间相互重叠。这里是信号后的指数表现，平均收益不代表策略资金收益，不能据此单独证明参数有效。</p>
    <details class="dividend-backtest-help"><summary>怎么看这张表？</summary><dl>
      <div><dt>每行代表什么</dt><dd>相同等级、相同${groupingLabel}的一组信号。仅使用股息率与股债倍数，按同一评分口径统计。</dd></div>
      <div><dt>从哪天算到哪天</dt><dd>每条信号从记录日之后首个交易日收盘价起，统一计算到Excel最后交易日 ${escapeHtml(result.period.endDate)}。</dd></div>
      <div><dt>计入收益 / 全部</dt><dd>可以计算收益的信号数 / 这组的全部可用信号数。后续交易日不足两个收盘价的记为“待观察”；缺价格的记录也不计收益，不填零。</dd></div>
      <div><dt>平均、中位与上涨比例</dt><dd>仅统计已计算收益的样本。平均收益是算术平均；中位收益是排序后的中间值；上涨比例是最终收益大于零的样本占比。</dd></div>
      <div><dt>最大回撤</dt><dd>每条信号计算期间，从阶段收盘高点到随后低点的最大跌幅，再取组内最严重的一次；它不等于最终亏损。</dd></div>
    </dl></details>
    <details class="dividend-backtest-audit"><summary>样本与数据检查 <span>${c.rawRecords} 条原始记录 · ${c.usableSamples} 条可用</span></summary>
      <dl class="dividend-audit-facts"><div><dt>Excel原始记录</dt><dd>${c.rawRecords} 条，去重 ${c.duplicates} 条重复估值日</dd></div><div><dt>未纳入统计</dt><dd>${c.uniqueRecords - c.usableSamples} 条去重后记录</dd></div><div><dt>A／B 样本</dt><dd>${c.gradeCounts.A + c.gradeCounts.B} 条${c.gradeCounts.A + c.gradeCounts.B ? '' : '，当前样本无法评价A／B效果'}</dd></div><div><dt>Excel全区间</dt><dd>${escapeHtml(result.period.startDate)} ～ ${escapeHtml(result.period.endDate)}，${result.period.tradingDays} 个交易日</dd></div></dl>
      <p class="dividend-score-footnote">数据源：当前Excel磁盘文件（已保存内容）及本地指数日线。使用本次填写的策略参数，未保存或应用策略。${result.workbookUpdatedAt ? ` Excel文件修改时间：${escapeHtml(new Date(result.workbookUpdatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }))}。` : ''}</p>
      <p class="dividend-score-footnote">信号区间 ${escapeHtml(c.signalFirstDate || '—')} ～ ${escapeHtml(c.signalLastDate || '—')} · 价格截至 ${escapeHtml(c.priceLastDate || '—')} · 参数 ${escapeHtml(result.strategy.version)}（本次编辑值）</p>
      <p class="dividend-score-footnote">可用样本：${['A', 'B', 'C', 'D'].map(grade => `${grade} ${c.gradeCounts[grade]}条`).join(' · ')}。</p>
      ${Object.keys(c.reasonCounts).length ? `<p class="dividend-backtest-exclusions">未纳入原因：${Object.entries(c.reasonCounts).map(([reason, count]) => `${escapeHtml(reason)} ${count}条`).join('；')}。同一条记录可能有多个原因。</p>` : '<p class="dividend-score-footnote">没有因日期、来源或指标缺失而排除的记录。</p>'}
    </details>
    <details class="dividend-backtest-details"><summary>逐条信号与未纳入原因（${result.rows.length}条）</summary>
    <p class="dividend-score-footnote">信号估值日是评分指标所属日期，不是收益起算日。信号后收益从记录日之后首个交易日收盘起算，至统一截止日收盘；“（假设）买入日”即收益起算日，按场外申购口径，以该日指数收盘点位近似基金净值，并非真实交易记录；完整起止见末列“收益计算区间”。当前未接入具体基金净值，“（假设）买入价”仍为该日指数收盘点位，收益和回撤均为指数参考表现；下方涨跌幅相对前一交易日收盘计算，缺少前收盘时显示“—”。浅蓝列为估值日指标与评分，浅绿列为假设买入信息、后续收益与回撤、状态及收益计算区间；同一色相内，A、B、C、D等级底色依次变浅。按信号后收益排序，比较的是各信号起算后的涨跌幅。</p>
    <p class="dividend-score-footnote">每项按“指标值 / 得分”显示：绝对股息率以%计，股债倍数以倍计；指标值保留2位小数，得分保留1位小数。各项得分满分100分；综合得分 = 绝对股息率得分 × ${result.strategy.weights.absolute}% + 股债倍数得分 × ${result.strategy.weights.ratio}%。计算和分级使用未舍入数值；缺项显示“—”。</p>
    <p class="dividend-score-footnote">点击表头按钮切换升序、降序；等级按D、C、B、A升序，指标值和得分可分别排序。缺失值始终放在末尾，同值保留原顺序。</p>
    <div class="dividend-table-scroll">${renderDividendBacktestSignalTable(result, sort)}</div></details>
    <details class="dividend-backtest-details"><summary>计算口径与参数快照</summary><ul>${result.methodology.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul><p class="dividend-score-footnote">权重：股息率 ${result.strategy.weights.absolute}% · 股债倍数 ${result.strategy.weights.ratio}%；等级分界 C/B/A：${['C', 'B', 'A'].map(key => result.strategy.thresholds[key]).join('/')}。本次结果不保存或应用策略，也不改写Excel。</p><pre>${escapeHtml(JSON.stringify(strategySnapshot, null, 2))}</pre></details>`;
}

export function renderDividendIndexSource(metadata = {}) {
  const meta = metadata ?? {};
  const timestamp = value => {
    if (!value) return '待确认';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '待确认' : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  };
  const result = {
    updated: '更新成功，已覆盖回测截止日',
    cached: '更新失败，使用本地价格',
    failed: '更新失败，价格不足，回测停止',
    saved: '已有本地日线，尚无自动更新结果',
    missing: '日线信息不可用，请重新回测更新',
  }[meta.status] ?? '尚无自动更新结果';
  return `<li data-dividend-index-source><strong>指数日线</strong>：${escapeHtml(meta.source || '来源待确认')}（价格指数）；截止日期：${escapeHtml(meta.cutoffDate || '待确认')}；最近更新时间：${escapeHtml(timestamp(meta.fetchedAt))}；更新结果：${escapeHtml(result)}${meta.lastAttemptAt ? `（最近尝试：${escapeHtml(timestamp(meta.lastAttemptAt))}）` : ''}。每次回测前自动更新。</li>`;
}

function renderDividendSourceDetails(signal, indexMetadata) {
  const sourceNotes = String(signal.sourceNote ?? '').split(/[;；]/).map(item => item.trim()).filter(item => item && !/理杏仁|lixinger|分位|H00922/.test(item));
  const sourceNoteText = sourceNotes.join('；');
  const sourceBoundary = pattern => sourceNotes.find(item => pattern.test(item)) ?? '';
  const sourceRows = [
    {
      metric: '股息率2',
      source: 'AKShare stock_zh_index_value_csindex(000922, 股息率2)',
      date: signal.indexDate || signal.recordDate || '待确认',
      note: sourceBoundary(/stock_zh_index_value_csindex|股息率2/) || '用于判断绝对股息率分档。',
    },
    {
      metric: '10年国债收益率',
      source: 'AKShare bond_zh_us_rate',
      date: signal.bondDate || '待确认',
      note: sourceBoundary(/bond_zh_us_rate|国债/) || '用于计算股债利差。',
    },
    {
      metric: '股债利差',
      source: '股息率2 - 10年国债收益率',
      date: `${signal.indexDate || '股息率日期待确认'} / ${signal.bondDate || '国债日期待确认'}`,
      note: '由上面两个指标计算，不是独立抓取字段。',
    },
    {
      metric: '当天行情',
      source: /腾讯/.test(sourceNoteText) ? '腾讯行情接口' : '雪球历史记录',
      date: signal.recordDate || signal.runTime || '待确认',
      note: sourceBoundary(/腾讯|雪球/) || '用于辅助记录当日涨跌幅；失败时不参与核心信号判断。',
    },
  ];
  return `<article class="panel dividend-detail-panel dividend-detail-source">
      <h3>来源与验证边界</h3>
      <ul>${renderDividendIndexSource(indexMetadata)}${sourceRows.map(item => `<li><strong>${escapeHtml(item.metric)}</strong>：${escapeHtml(item.source)}；日期：${escapeHtml(item.date)}；说明：${escapeHtml(item.note)}</li>`).join('')}</ul>
      ${sourceNoteText ? `<p>原始来源备注：${escapeHtml(sourceNoteText)}</p>` : ''}
    </article>`;
}

export function dividendBuyPointGrade(headline) {
  const text = String(headline ?? '').trim();
  if (/^A(?:$|[（(\s·:：、])/u.test(text)) return 'A';
  if (['重点买入', '重点配置区间', '买入区间'].includes(text)) return 'A';
  return '';
}

export function renderDividendYieldChart(points = [], indexPoints = [], options = {}) {
  const etf = options.instrument === 'etf';
  const indexName = options.indexName ?? '中证红利指数';
  const indexCode = options.indexCode ?? '000922';
  const valid = (Array.isArray(points) ? points : [])
    .map(point => ({ date: backtestDate(point.date), recordDate: backtestDate(point.recordDate), value: point.value == null ? NaN : Number(point.value),
      headline: String(point.headline ?? '').trim(), buyGrade: dividendBuyPointGrade(point.headline) }))
    .filter(point => point.date && Number.isFinite(point.value))
    .sort((left, right) => left.date.localeCompare(right.date));
  if (!valid.length) {
    return `<article class="dividend-yield-chart-card">
      <div class="dividend-yield-chart-empty">暂无可绘制的股息率历史数据。</div>
    </article>`;
  }
  const indexRows = (Array.isArray(indexPoints) ? indexPoints : []).map(point => ({ ...point, date: backtestDate(point.date) }))
    .filter(point => point.date && point.date >= valid[0].date);
  const calendar = [...new Set(indexRows.map(point => point.date))].sort();
  const closes = new Map(indexRows
    .filter(point => point.close != null && Number.isFinite(Number(point.close)) && Number(point.close) > 0)
    .map(point => [String(point.date), Number(point.close)]));
  const yields = new Map(valid.map(point => [point.date, point]));
  const dates = [...new Set([...yields.keys(), ...closes.keys()])].sort();
  const datePositions = new Map(dates.map((date, index) => [date, index]));
  const values = valid.map(point => point.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const span = Math.max(0.1, maxValue - minValue);
  const yMin = Math.max(0, Math.floor((minValue - span * 0.18) * 10) / 10);
  const yMax = Math.ceil((maxValue + span * 0.18) * 10) / 10;
  const prices = [...closes.values()];
  const priceSpan = prices.length ? Math.max(etf ? 0.01 : 1, Math.max(...prices) - Math.min(...prices)) : 1;
  const priceStep = 10 ** Math.floor(Math.log10(priceSpan));
  const priceMin = prices.length ? Math.max(0, Math.floor((Math.min(...prices) - priceSpan * 0.18) / priceStep) * priceStep) : 0;
  const priceMax = prices.length ? Math.ceil((Math.max(...prices) + priceSpan * 0.18) / priceStep) * priceStep : 1;
  const latest = valid.at(-1);
  const latestIndexDate = dates.findLast(date => closes.has(date));
  const maxPoint = valid.reduce((current, point) => point.value > current.value ? point : current, valid[0]);
  const minPoint = valid.reduce((current, point) => point.value < current.value ? point : current, valid[0]);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const firstByValuationDate = new Map();
  for (const point of [...valid].sort((a, b) => (a.recordDate ?? '9999').localeCompare(b.recordDate ?? '9999'))) {
    if (!firstByValuationDate.has(point.date)) firstByValuationDate.set(point.date, point);
  }
  const candidates = [...firstByValuationDate.values()].filter(point => point.buyGrade);
  const buyPoints = [], skipped = { invalid: 0, pending: 0, price: 0 };
  for (const point of candidates) {
    if (!point.recordDate || point.recordDate < point.date || !calendar.includes(point.date)) { skipped.invalid += 1; continue; }
    const entryDate = dividendEntryDate(calendar, point.recordDate);
    if (!entryDate) { skipped.pending += 1; continue; }
    if (!closes.has(entryDate)) { skipped.price += 1; continue; }
    buyPoints.push({ ...point, entryDate });
  }
  const buysByDate = new Map();
  for (const point of buyPoints) {
    if (!buysByDate.has(point.entryDate)) buysByDate.set(point.entryDate, []);
    buysByDate.get(point.entryDate).push(point);
  }
  const skippedText = [skipped.invalid ? `${skipped.invalid}条记录日期或交易日信息无效` : '',
    skipped.pending ? `${skipped.pending}条尚无区间内下一交易日` : '', skipped.price ? `${skipped.price}条买入日缺收盘价` : ''].filter(Boolean).join('；');
  const renderPlot = mobile => {
    const width = mobile ? 360 : 920;
    const height = mobile ? 300 : 360;
    const padding = mobile ? { top: 36, right: 60, bottom: 42, left: 58 } : { top: 42, right: 78, bottom: 58, left: 78 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const xAt = date => padding.left + (dates.length === 1 ? plotWidth / 2 : datePositions.get(date) / (dates.length - 1) * plotWidth);
    const yAt = value => padding.top + (yMax - value) / (yMax - yMin) * plotHeight;
    const priceYAt = close => padding.top + (priceMax - close) / (priceMax - priceMin) * plotHeight;
    const path = valid.map((point, index) => `${index && (!etf || Date.parse(point.date) - Date.parse(valid[index - 1].date) <= 7 * 86400000) ? 'L' : 'M'}${xAt(point.date).toFixed(2)},${yAt(point.value).toFixed(2)}`).join(' ');
    const indexPath = dates.filter(date => closes.has(date)).map((date, index) =>
      `${index ? 'L' : 'M'}${xAt(date).toFixed(2)},${priceYAt(closes.get(date)).toFixed(2)}`).join(' ');
    const tickCount = mobile ? 4 : 6;
    const ticks = Array.from({ length: tickCount }, (_, index) => yMin + (yMax - yMin) * index / (tickCount - 1));
    const labelStep = Math.max(1, mobile ? Math.ceil((dates.length - 1) / 3) : Math.ceil(dates.length / 8));
    const labels = dates.filter((_, index) => index % labelStep === 0 || index === dates.length - 1);
    const buyMarkers = [...buysByDate].map(([entryDate, sources]) =>
      `<circle class="dividend-buy-point is-grade-a" data-buy-date="${entryDate}" data-buy-grade="A" data-buy-close="${closes.get(entryDate)}" data-signal-date="${sources[0].date}" data-record-date="${sources[0].recordDate}" data-signal-count="${sources.length}" cx="${xAt(entryDate).toFixed(1)}" cy="${priceYAt(closes.get(entryDate)).toFixed(1)}" r="4"></circle>`
    ).join('');
    const hoverMarkers = dates.map((date, index) => {
      const point = yields.get(date);
      const close = closes.get(date);
      const sources = buysByDate.get(date) ?? [];
      const buy = sources[0];
      const cx = xAt(date);
      const cy = close !== undefined ? priceYAt(close) : yAt(point.value);
      const left = index === 0 ? padding.left : (xAt(dates[index - 1]) + cx) / 2;
      const right = index === dates.length - 1 ? width - padding.right : (cx + xAt(dates[index + 1])) / 2;
      const tooltipWidth = buy ? (mobile ? 230 : 240) : mobile ? 200 : 178;
      const extraLines = buy ? (sources.length > 1 ? 4 : 3) : 0;
      const tooltipHeight = mobile ? 78 + extraLines * 22 : 62 + extraLines * 17;
      const tooltipX = clamp(cx + 10, padding.left, width - padding.right - tooltipWidth);
      const tooltipY = mobile ? clamp(cy - tooltipHeight - 12, 8, height - padding.bottom - tooltipHeight - 4)
        : cy - tooltipHeight - 12 < 8 ? cy + 14 : cy - tooltipHeight - 12;
      const yieldText = point ? `${formatNumber(point.value, 2)}%` : '—';
      const closeText = close !== undefined ? `${formatNumber(close, etf ? 3 : 2)} 点` : '无当日点位';
      const label = `${date} · 指数 ${closeText} · 股息率 ${yieldText}${buy ? ` · （假设）买入日 ${date} · 场外买入 · ${sources.map(source => `A级信号估值日 ${source.date} · 记录日 ${source.recordDate} · 信号股息率 ${formatNumber(source.value, 2)}%`).join('；')}` : ''}`;
      return `<g class="dividend-hover-point" tabindex="0" aria-label="${escapeHtml(label)}">
          <title>${escapeHtml(label)}</title>
          <rect class="dividend-hover-hit" x="${left.toFixed(1)}" y="${padding.top}" width="${Math.max(1, right - left).toFixed(1)}" height="${plotHeight}"></rect>
          <line class="dividend-hover-line" x1="${cx.toFixed(1)}" y1="${padding.top}" x2="${cx.toFixed(1)}" y2="${height - padding.bottom}"></line>
          <circle class="dividend-hover-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5"></circle>
          <g class="dividend-hover-tooltip" transform="translate(${tooltipX.toFixed(1)} ${tooltipY.toFixed(1)})">
            <rect width="${tooltipWidth}" height="${tooltipHeight}" rx="6"></rect>
            <text x="10" y="${mobile ? 20 : 17}">${escapeHtml(date)}${buy ? '（假设买入日）' : ''}</text>
            <text x="10" y="${mobile ? 42 : 34}">指数 ${escapeHtml(closeText)}</text>
            <text x="10" y="${mobile ? 64 : 51}">${buy ? '当日' : ''}股息率 ${yieldText}</text>
            ${buy ? `<text class="dividend-buy-tooltip-label" x="10" y="${mobile ? 86 : 68}">A估值日 ${buy.date}</text>
            <text x="10" y="${mobile ? 108 : 85}">记录日 ${buy.recordDate}</text>
            <text x="10" y="${mobile ? 130 : 102}">信号股息率 ${formatNumber(buy.value, 2)}% · 场外</text>
            ${sources.length > 1 ? `<text x="10" y="${mobile ? 152 : 119}">另有${sources.length - 1}条A级信号对应此买入日</text>` : ''}` : ''}
          </g>
        </g>`;
    }).join('');
    return `<svg class="dividend-yield-chart" data-chart-layout="${mobile ? 'mobile' : 'desktop'}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(indexName)}与股息率双轴折线图">
          <rect x="0" y="0" width="${width}" height="${height}" rx="0"></rect>
          <text class="dividend-index-axis" x="12" y="22">指数（点）</text>
          <text class="dividend-yield-axis" x="${width - 12}" y="22" text-anchor="end">股息率（%）</text>
          ${ticks.map((tick, index) => {
            const y = yAt(tick);
            const price = priceMin + (priceMax - priceMin) * index / (tickCount - 1);
            const axisGap = mobile ? 8 : 12;
            return `<g><line x1="${padding.left}" y1="${y.toFixed(2)}" x2="${width - padding.right}" y2="${y.toFixed(2)}"></line><text class="dividend-yield-axis" x="${width - padding.right + axisGap}" y="${(y + 4).toFixed(2)}">${formatNumber(tick, 2)}%</text>${prices.length ? `<text class="dividend-index-axis" text-anchor="end" x="${padding.left - axisGap}" y="${(y + 4).toFixed(2)}">${formatNumber(price, etf ? 3 : 0)}</text>` : ''}</g>`;
          }).join('')}
          <path class="dividend-yield-line" d="${path}"></path>
          ${indexPath ? `<path class="dividend-index-line" d="${indexPath}"></path>` : ''}
          <g class="dividend-buy-markers" aria-label="指数线上的A级信号场外假设买入点">${buyMarkers}</g>
          ${labels.map(date => `<text class="x-label" x="${xAt(date).toFixed(2)}" y="${height - 20}" ${mobile ? 'text-anchor="middle"' : `transform="rotate(-40 ${xAt(date).toFixed(2)} ${height - 20})"`}>${escapeHtml(etf ? date.slice(0, 7) : date.slice(5))}</text>`).join('')}
          ${hoverMarkers}
        </svg>`;
  };
  const freshness = !etf ? dividendValuationFreshness(latest.date, indexPoints, options.asOf) : null;
  const html = `<article class="dividend-yield-chart-card">
    <div class="dividend-yield-chart-head">
      <div><h3>指数与股息率走势</h3><p>${escapeHtml(valid[0].date)} 至 ${escapeHtml(dates.at(-1))} · 指数截至 ${escapeHtml(latestIndexDate || '待验证')} · 股息率截至 ${escapeHtml(latest.date)}</p></div>
      <span>${etf ? '' : `指数 ${escapeHtml(indexCode)} · `}${escapeHtml(options.yieldSource ?? (etf ? '近365天现金分红 ÷ 当日未复权收盘价' : '股息率来自每日信号.xlsx'))}</span>
    </div>
    ${freshness ? `<p class="task-summary-warning" role="status">${escapeHtml(freshness.message)}</p>` : ''}
    <div class="dividend-buy-legend" aria-label="走势与买点图例"><span class="is-index">${etf ? 'ETF收盘价' : escapeHtml(indexName)}（左轴）</span><span class="is-yield">股息率（右轴）</span>${etf ? '' : `<span class="is-grade-a">A · 场外假设买入点</span><small>${candidates.length}条A级信号 · ${buysByDate.size}个假设买入日${skippedText ? ` · 未标记：${skippedText}` : ''}</small>`}</div>
    <p class="dividend-calendar-note">${etf ? 'ETF自身现金分红收益率，非跟踪指数股息率。历史曲线从首条已知分红满365天后计算；缺少分红覆盖或未复权价格的日期留空。' : '圆点按记录日之后首个交易日收盘价定位，与回测的“（假设）买入日”一致；同一估值日取最早记录。股息率曲线仍按估值日绘制，圆点仅为场外申购的指数参考。'}</p>
    ${!prices.length ? '<p class="dividend-index-notice">指数点位暂缺，买点待取得买入日的指数收盘价后显示。</p>' : ''}
    <div class="dividend-yield-chart-layout">
      <div class="dividend-yield-plot">${renderPlot(false)}${renderPlot(true)}</div>
      <aside class="dividend-yield-chart-stats" aria-label="指数与股息率统计">
        <div class="dividend-index-stat"><small>最新指数点位</small><strong>${latestIndexDate ? formatNumber(closes.get(latestIndexDate), etf ? 3 : 2) : '—'}</strong><span>${escapeHtml(latestIndexDate || '待验证')}</span></div>
        <div><small>${freshness ? '最近可用股息率' : '最新股息率'}</small><strong>${formatNumber(latest.value, 2)}%</strong><span>${escapeHtml(latest.date)}</span></div>
        <div><small>区间最高</small><strong>${formatNumber(maxPoint.value, 2)}%</strong><span>${escapeHtml(maxPoint.date)}</span></div>
        <div><small>区间最低</small><strong>${formatNumber(minPoint.value, 2)}%</strong><span>${escapeHtml(minPoint.date)}</span></div>
        <div><small>区间均值</small><strong>${formatNumber(average, 2)}%</strong><span>${valid.length} 条记录</span></div>
      </aside>
    </div>
  </article>`;
  return etf ? html.replaceAll('指数与股息率走势', 'ETF价格与股息率（近12个月）走势').replaceAll('最新指数点位', '最新ETF价格').replaceAll('指数（点）', 'ETF（元）').replaceAll(' 点', ' 元').replaceAll('指数 ', 'ETF ') : html;
}

function renderYouzhiyouxingTemperatureCard(envelope) {
  const data = envelope?.data;
  const sourceUrl = data?.sourceUrl ?? envelope?.sourceUrl ?? YOUZHIYOUXING_TEMPERATURE_URL;
  const status = envelope?.status ?? 'loading';
  if (status === 'latest' && data && Number.isFinite(data.temperature)) {
    const probabilities = data.probabilities ?? {};
    return `<a class="overview-card market-thermometer-card is-clickable-card" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" aria-label="打开有知有行市场温度计源数据">
      <div class="overview-card-head"><span>有知有行</span><strong>市场温度计</strong></div>
      <div class="dcs-temperature-reading">
        <div><span>当前市场温度</span><strong>${formatNumber(data.temperature, 0)}°</strong></div>
        <div class="dt-market-reading"><span>估值区间</span><strong>${escapeHtml(data.band ?? '待确认')}</strong></div>
      </div>
      <div class="market-temperature-scale" aria-label="有知有行全市场温度 ${formatNumber(data.temperature, 0)}°"><span style="--position:${clamp(data.temperature)}%"></span></div>
      <p class="market-temperature-note">${escapeHtml(data.trend || '温度方向待确认')} · ${escapeHtml(data.updatedText || '更新时间待确认')}</p>
      <dl class="dcs-actions market-temperature-bands">
        ${[['低估','low'], ['中估','mid'], ['高估','high']].map(([label,key]) =>
          `<div><dt>${label}</dt><dd>${formatNumber(probabilities[key], 0)}%</dd></div>`).join('')}
      </dl>
      <span class="source-link">打开官方温度计 →</span>
    </a>`;
  }
  const copy = status === 'loading'
    ? '正在通过本地代理读取有知有行官方温度计。'
    : envelope?.error || '启动本地代理后读取有知有行官方温度计。';
  return `<a class="overview-card market-thermometer-card is-pending is-clickable-card" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" aria-label="打开有知有行市场温度计源数据">
    <div class="overview-card-head"><span>有知有行</span><strong>市场温度计</strong></div>
    <p class="market-temperature-empty">${escapeHtml(copy)}</p>
    <span class="source-link">打开官方温度计 →</span>
  </a>`;
}

function nasdaqPercent(value) {
  return Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}%` : '待验证';
}

export function nasdaqOverviewStatus(envelope) {
  if (envelope?.status === 'latest' && Number.isFinite(envelope.data?.currentPoint)) return '';
  return envelope?.status === 'loading' ? '正在读取纳斯达克100指数行情。'
    : envelope?.error || '启动本地代理后读取纳斯达克100指数。';
}

function renderNasdaqOverviewDrawdown(envelope) {
  const data = envelope?.status === 'latest' ? envelope.data : null;
  return `<dt>距样本高点回撤</dt><dd class="${data?.drawdownPercent < 0 ? 'nasdaq-loss' : ''}">${nasdaqPercent(data?.drawdownPercent)}</dd>
    <dd class="nasdaq-caption" title="${escapeHtml(data?.highPointLabel || '历史最高点')}">最高点 ${formatNumber(data?.highPoint, 2)}</dd>`;
}

export function renderNasdaqSourceDetails(envelope) {
  const data = envelope?.data;
  return `<p>周/月自上周末/上月末收盘计算；均线含当前点位；年内回撤相对本年最高收盘点。</p>
    <p>${escapeHtml(data?.valuationNote || '指数估值数据待验证')}</p>
    ${data?.dailyMetricsNote ? `<p>${escapeHtml(data.dailyMetricsNote)}</p>` : ''}`;
}

export function renderNasdaqGridStrategy(envelope, unitAmount) {
  const data = envelope?.data;
  const drawdown = envelope?.status === 'latest' && Number.isFinite(data?.drawdownPercent)
    ? data.drawdownPercent
    : null;
  const highPrice = data?.highPrice ?? null;
  const plan = calculateNasdaqGridPlan(unitAmount, drawdown, highPrice);
  const formatGridMoney = value => `¥${formatNumber(value, 2)}`;
  const nextText = drawdown === null
    ? '等待 ETF 数据'
    : plan.nextLevel
      ? `第${plan.nextLevel.level}档 · ${plan.nextLevel.drawdownPercent}%`
      : '七档已全部触发';
  const updatedText = `${escapeHtml(data?.date)} 收盘 ¥${data?.close?.toFixed(3) ?? '—'}`;
  return {
    referenceText: highPrice > 0
      ? `广发纳指100ETF（159941） · 动态前高 ¥${highPrice.toFixed(3)}（${data.highDate}）。${envelope?.status !== 'latest' ? `沿用上次计算结果，最新行情待验证（${envelope?.error || (envelope?.status === 'loading' ? '正在读取' : '本地快照')}）。` : ''}`
      : `广发纳指100ETF（159941） · ${envelope?.status === 'loading' ? '正在读取 ETF 前高与日线行情…' : envelope?.error || 'ETF 前高待验证'}，买入参考价待验证。`,
    methodText: highPrice > 0 ? `${data.source}前复权日线，日内最高价；样本 ${data.startDate} 至 ${data.endDate || data.date}。${data.frequency === 'daily' ? '前高为已收盘日线的最高价，不含当日盘中行情；页面每分钟检查更新，数据按日发布。' : '每次行情刷新重新计算前高，含当日盘中最高价；本页可见时每分钟刷新。'}买入参考价向下取至 0.001 元，回撤及触发状态按 ETF 最新已收盘日线判断。` : '',
    summaryHtml: `<article><small>ETF 收盘回撤</small><strong>${drawdown === null ? '待验证' : `${drawdown.toFixed(2)}%`}</strong><span>${drawdown === null ? '尚未取得 ETF 行情' : updatedText}</span></article>
      <article><small>下一档</small><strong>${nextText}</strong><span>${plan.nextLevel ? `本档计划 ${formatGridMoney(plan.nextLevel.levelAmount)}` : '等待新策略条件'}</span></article>
      <article><small>已触发计划金额</small><strong>${drawdown === null ? '待判断' : formatGridMoney(plan.triggeredAmount)}</strong><span>仅表示计划触发，不代表已成交</span></article>
      <article><small>七档总计划</small><strong>${formatGridMoney(plan.totalAmount)}</strong><span>合计 12 份</span></article>`,
    rowsHtml: plan.levels.map(level => {
      const status = level.triggered === null ? '待判断' : level.triggered ? '已触发' : level === plan.nextLevel ? '下一档' : '未触发';
      const tone = level.triggered === true ? 'is-triggered' : drawdown !== null && level === plan.nextLevel ? 'is-next' : '';
      return `<tr class="${tone}">
        <td><strong>第${level.level}档</strong></td>
        <td>${level.drawdownPercent}%</td>
        <td>${level.buyPrice === null ? '待验证' : level.buyPrice.toFixed(3)}</td>
        <td>${formatNumber(level.multiplier, 1)} 倍</td>
        <td>${formatGridMoney(level.levelAmount)}</td>
        <td>${formatGridMoney(level.cumulativeAmount)}</td>
        <td><span class="nasdaq-grid-status ${tone}">${status}</span></td>
      </tr>`;
    }).join(''),
  };
}

function renderMarginBalanceCard(envelope) {
  const points = Array.isArray(envelope?.data) ? envelope.data : [];
  const latest = points.at(-1);
  const previous = points.at(-2);
  const value = Number(latest?.value);
  const previousValue = Number(previous?.value);
  const change = Number.isFinite(value) && Number.isFinite(previousValue) ? value - previousValue : null;
  const changeClass = Number.isFinite(change) && change > 0 ? 'is-up' : Number.isFinite(change) && change < 0 ? 'is-down' : '';
  const status = STATUS_LABELS[envelope?.status] ?? '读取中';
  if (!Number.isFinite(value)) {
    return `<p class="eyebrow">MARGIN BALANCE</p>
      <h2 id="margin-balance-card-heading">融资余额</h2>
      <p class="shortcut-empty">${escapeHtml(envelope?.status === 'missing' ? '未获取到每日市场融资余额。' : '正在读取每日市场融资余额。')}</p>`;
  }
  return `<div>
      <p class="eyebrow">MARGIN BALANCE</p>
      <h2 id="margin-balance-card-heading">每日市场融资余额</h2>
    </div>
    <div class="margin-balance-main">
      <strong>${formatNumber(value / 100_000_000, 0)} 亿</strong>
      <span>${escapeHtml(latest.date || '日期待确认')}</span>
    </div>
    <div class="margin-balance-foot">
      <span class="${changeClass}">较前日 ${Number.isFinite(change) ? `${change >= 0 ? '+' : ''}${formatNumber(change / 100_000_000, 0)} 亿` : '—'}</span>
      <small>${escapeHtml(status)} · ${escapeHtml(envelope?.source || 'Tushare')}</small>
    </div>`;
}

function marketMarginBalancePoints(payload) {
  const rows = Array.isArray(payload?.summary) ? payload.summary : [];
  return rows.flatMap(row => {
    const rawDate = String(row.trade_date ?? row.tradeDate ?? row.date ?? '');
    const date = /^\d{8}$/.test(rawDate)
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate.slice(0, 10);
    const value = Number(row.rzye);
    return date && Number.isFinite(value) ? [{ date, value }] : [];
  }).sort((left, right) => left.date.localeCompare(right.date));
}

function renderMarginBalanceChart(points = []) {
  if (!Array.isArray(points) || points.length < 2) {
    return '<div class="margin-chart-empty">未获取到足够的融资余额数据。</div>';
  }
  const width = 760;
  const height = 280;
  const pad = { left: 58, right: 22, top: 22, bottom: 42 };
  const values = points.map(point => point.value / 1_000_000_000_000);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = index => pad.left + (index / Math.max(1, points.length - 1)) * (width - pad.left - pad.right);
  const y = value => pad.top + (max - value) / span * (height - pad.top - pad.bottom);
  const line = values.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const hoverMarkers = points.map((point, index) => {
    const cx = x(index);
    const cy = y(values[index]);
    const left = index === 0 ? pad.left : (x(index - 1) + cx) / 2;
    const right = index === points.length - 1 ? width - pad.right : (cx + x(index + 1)) / 2;
    const tooltipWidth = 150;
    const tooltipHeight = 46;
    const tooltipX = clamp(cx + 10, pad.left, width - pad.right - tooltipWidth);
    const tooltipY = cy - tooltipHeight - 12 < 6 ? cy + 14 : cy - tooltipHeight - 12;
    const valueTrillion = point.value / 1_000_000_000_000;
    const label = `${point.date} · 融资余额 ${formatNumber(valueTrillion, 3)} 万亿`;
    return `<g class="margin-hover-point" tabindex="0" aria-label="${escapeHtml(label)}">
        <title>${escapeHtml(label)}</title>
        <rect class="margin-hover-hit" x="${left.toFixed(1)}" y="${pad.top}" width="${Math.max(1, right - left).toFixed(1)}" height="${height - pad.top - pad.bottom}"></rect>
        <line class="margin-hover-line" x1="${cx.toFixed(1)}" y1="${pad.top}" x2="${cx.toFixed(1)}" y2="${height - pad.bottom}"></line>
        <circle class="margin-hover-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5"></circle>
        <g class="margin-hover-tooltip" transform="translate(${tooltipX.toFixed(1)} ${tooltipY.toFixed(1)})">
          <rect width="${tooltipWidth}" height="${tooltipHeight}" rx="7"></rect>
          <text x="10" y="18">${escapeHtml(point.date)}</text>
          <text x="10" y="36">融资余额 ${formatNumber(valueTrillion, 3)} 万亿</text>
        </g>
      </g>`;
  }).join('');
  const latest = points.at(-1);
  const previous = points.at(-2);
  const latestTrillion = latest.value / 1_000_000_000_000;
  const changeTrillion = (latest.value - previous.value) / 1_000_000_000_000;
  const grid = [0, 0.5, 1].map(ratio => {
    const yy = pad.top + ratio * (height - pad.top - pad.bottom);
    const label = max - ratio * span;
    return `<line x1="${pad.left}" y1="${yy.toFixed(1)}" x2="${width - pad.right}" y2="${yy.toFixed(1)}"></line>
      <text x="${pad.left - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${formatNumber(label, 2)}</text>`;
  }).join('');
  const firstDate = points[0].date;
  const midDate = points[Math.floor(points.length / 2)].date;
  return `<article class="margin-chart-card">
    <div class="margin-chart-head">
      <div><p class="eyebrow">ONE YEAR</p><h4>融资余额折线</h4></div>
      <span>${escapeHtml(firstDate)} 至 ${escapeHtml(latest.date)}</span>
    </div>
    <svg class="margin-buy-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="近一年融资余额折线图">
      <rect x="0" y="0" width="${width}" height="${height}"></rect>
      ${grid}
      <path d="${line}"></path>
      <circle cx="${x(points.length - 1).toFixed(1)}" cy="${y(latestTrillion).toFixed(1)}" r="4"></circle>
      ${hoverMarkers}
      <text class="x-label" x="${pad.left}" y="${height - 14}" text-anchor="start">${escapeHtml(firstDate)}</text>
      <text class="x-label" x="${width / 2}" y="${height - 14}" text-anchor="middle">${escapeHtml(midDate)}</text>
      <text class="x-label" x="${width - pad.right}" y="${height - 14}" text-anchor="end">${escapeHtml(latest.date)}</text>
    </svg>
    <div class="margin-chart-stats">
      <div><small>最新融资余额</small><strong>${formatNumber(latestTrillion, 3)} 万亿</strong><span>${escapeHtml(latest.date)}</span></div>
      <div><small>较前日变化</small><strong class="${changeTrillion > 0 ? 'is-up' : changeTrillion < 0 ? 'is-down' : ''}">${changeTrillion >= 0 ? '+' : ''}${formatNumber(changeTrillion, 3)} 万亿</strong><span>截至收盘尚未偿还的融资负债变化</span></div>
      <div><small>指标含义</small><strong>${points.length}</strong><span>截至某个交易日收盘，投资者尚未偿还的融资负债总额。</span></div>
    </div>
  </article>`;
}

function riskLevelForDashboard(derived) {
  const isExampleMode = derived?.mode === 'example';
  const usTreasuryLatest = Array.isArray(derived?.usTreasury10y?.data)
    ? derived.usTreasury10y.data.at(-1)
    : null;
  const usTreasuryYield = Number(usTreasuryLatest?.value);
  const rateRiskHigh = !isExampleMode && Number.isFinite(usTreasuryYield) && usTreasuryYield > 4.5;
  const dollarLatest = Array.isArray(derived?.usDollarIndex?.data)
    ? derived.usDollarIndex.data.at(-1)
    : null;
  const dollarIndex = Number(dollarLatest?.value);
  const dollarRiskHigh = !isExampleMode && Number.isFinite(dollarIndex) && dollarIndex > 100;
  const usdJpyLatest = Array.isArray(derived?.usdJpy?.data)
    ? derived.usdJpy.data.at(-1)
    : null;
  const usdJpy = Number(usdJpyLatest?.value);
  const yenDepreciationRiskHigh = !isExampleMode && Number.isFinite(usdJpy) && usdJpy >= 160;
  const highRisk = rateRiskHigh || dollarRiskHigh || yenDepreciationRiskHigh;
  const highRiskMessages = [
    rateRiskHigh ? `美国10年国债收益率 ${formatNumber(usTreasuryYield, 2)}%，已高于 4.5% 风险线。` : '',
    dollarRiskHigh ? `美元指数 ${formatNumber(dollarIndex, 2)}，已高于 100 风险线。` : '',
    yenDepreciationRiskHigh ? `美元兑日元 ${formatNumber(usdJpy, 2)}，已触发 160 日元贬值风险线。` : '',
  ].filter(Boolean);
  return {
    label: isExampleMode ? '示例' : highRisk ? '高风险' : '暂空',
    className: highRisk ? 'is-high' : 'is-unknown',
    riskScore: highRisk ? 80 : null,
    buyScore: Number(derived?.score?.score),
    action: isExampleMode
      ? '当前显示内置示例数据；请等待联网刷新完成，或点击“刷新数据”切换到真实数据。'
      : highRisk
      ? highRiskMessages.join(' ')
      : '风险等级计算暂未接入，当前页面先用于集中观察融资、温度计、美债利率和美元指数信号。',
    usTreasury10y: {
      date: usTreasuryLatest?.date ?? null,
      value: Number.isFinite(usTreasuryYield) ? usTreasuryYield : null,
      highRisk: rateRiskHigh,
      status: derived?.usTreasury10y?.status ?? 'missing',
      errors: derived?.usTreasury10y?.errors ?? [],
    },
    usDollarIndex: {
      date: dollarLatest?.date ?? null,
      value: Number.isFinite(dollarIndex) ? dollarIndex : null,
      highRisk: dollarRiskHigh,
      status: derived?.usDollarIndex?.status ?? 'missing',
      errors: derived?.usDollarIndex?.errors ?? [],
    },
    usdJpy: {
      date: usdJpyLatest?.date ?? null,
      value: Number.isFinite(usdJpy) ? usdJpy : null,
      highRisk: yenDepreciationRiskHigh,
      status: derived?.usdJpy?.status ?? 'missing',
      errors: derived?.usdJpy?.errors ?? [],
    },
  };
}

function riskWatchMissingLabel(entry) {
  if (entry?.status === 'example') return '示例数据';
  if (entry?.status === 'missing' && (entry?.errors ?? []).some(error => /validation failed|row_count.*0|rows=0/i.test(error))) return '上游返回空';
  if (entry?.status === 'missing') return '数据源为空';
  if (entry?.status === 'expired') return '缓存过期';
  return '等待数据';
}

function dateStamp(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const timestamp = Number(value);
  return Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(timestamp)
    : '';
}

function datedRiskLabel(valueText, dateValue, statusText, cadence = '日线') {
  const date = dateStamp(dateValue);
  return [valueText, date ? `${date}${cadence}` : '', statusText].filter(Boolean).join(' · ');
}

function riskWatchValueLabel(entry, valueText) {
  if (entry?.status === 'example') return '示例数据';
  if (!Number.isFinite(entry?.value)) return riskWatchMissingLabel(entry);
  return datedRiskLabel(valueText, entry.date, entry.highRisk ? '高风险' : '未触发');
}

function updateRiskMonitor(derived) {
  const risk = riskLevelForDashboard(derived);
  updateRiskSourceScreen(risk);
  const setText = (id, text) => {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  };
  const riskLevelNodes = [
    document.getElementById('risk-level-value'),
  ];
  riskLevelNodes.forEach(node => {
    if (!node) return;
    node.textContent = risk.label;
    node.className = risk.className;
  });
  setText('risk-level-detail', Number.isFinite(risk.riskScore)
    ? `综合风险 ${formatNumber(risk.riskScore, 0)} / 100`
    : '风险等级计算暂未接入');
  setText('risk-monitor-updated', `统计窗口 ${derived?.windowYears ?? 5} 年 · ${formatTime(derived?.generatedAt)}`);
  const watchList = document.getElementById('risk-watch-list');
  if (watchList) {
    const us = risk.usTreasury10y;
    const dollar = risk.usDollarIndex;
    const yen = risk.usdJpy;
    const usLabel = riskWatchValueLabel(us, `${formatNumber(us.value, 2)}%`);
    const dollarLabel = riskWatchValueLabel(dollar, formatNumber(dollar.value, 2));
    const yenLabel = riskWatchValueLabel(yen, formatNumber(yen.value, 2));
    watchList.innerHTML = [
      `<li class="${us.highRisk ? 'is-high-risk' : ''}"><span>美债10年</span><strong>${escapeHtml(usLabel)}</strong></li>`,
      `<li class="${dollar.highRisk ? 'is-high-risk' : ''}"><span>美元指数</span><strong>${escapeHtml(dollarLabel)}</strong></li>`,
      `<li class="${yen.highRisk ? 'is-high-risk' : ''}"><span>美元兑日元</span><strong>${escapeHtml(yenLabel)}</strong></li>`,
    ].join('');
  }
}

function detailCard(metric) {
  const status = metricStatus(metric);
  return `<article class="detail-card">
    <div class="detail-top"><h3>${escapeHtml(metric.label)}</h3><span class="status-badge is-${status}">${STATUS_LABELS[status] ?? status}</span></div>
    <div class="detail-data">
      <div><small>原始值</small><strong>${formatValue(metric)}</strong></div>
      <div><small>历史分位</small><strong>${formatNumber(metric.percentile, 1)}%</strong></div>
      <div><small>买点得分</small><strong>${formatNumber(metric.score, 1)}</strong></div>
      <div><small>有效权重</small><strong>${formatNumber(metric.effectiveWeight, 1)}%</strong></div>
      <div><small>数据来源</small><strong>${escapeHtml(metric.source)}</strong></div>
      <div><small>数据时间</small><strong>${formatTime(metric.dataAt)}</strong></div>
    </div>
    <p class="formula">${escapeHtml(metric.formula)}</p>
  </article>`;
}

function renderDerived(derived, officialTemperature = { status: 'loading' }, nasdaq100 = { status: 'loading' }, dividendSignal = CSI_DIVIDEND_SIGNAL, dividendTrialOptions = {}) {
  const byId = id => document.getElementById(id);
  const scoreValue = derived.score.score;
  byId('conclusion-label').textContent = derived.conclusion.label;
  byId('conclusion-detail').textContent = derived.conclusion.actionable
    ? '这是历史赔率判断，不是短期涨跌预测；按既定仓位规则分批执行。'
    : '有效数据覆盖率低于 70%，当前分数仅供试算，不输出行动性结论。';
  byId('score-value').textContent = formatNumber(scoreValue, 1);
  byId('coverage-value').textContent = `覆盖率 ${formatNumber(derived.score.coverage, 1)}%`;
  byId('data-mode').textContent = derived.mode === 'example' ? '示例' : '联网';
  byId('temperature-title').textContent = derived.conclusion.label;
  byId('temperature-updated').textContent = `统计窗口 ${derived.windowYears} 年`;
  byId('temperature-marker').style.setProperty('--position', `${Number.isFinite(scoreValue) ? clamp(100 - scoreValue) : 50}%`);

  byId('layer-scores').innerHTML = Object.values(derived.layers).map(layer => `<article class="layer-card">
    <div class="layer-head"><div><strong>${layer.label}</strong><span> · ${layer.targetWeight}%</span></div><strong>${formatNumber(layer.score, 1)}</strong></div>
    <div class="layer-rule"><span style="--score:${Number.isFinite(layer.score) ? clamp(layer.score) : 0}%"></span></div>
    <p>${layer.description} · 层内覆盖 ${formatNumber(layer.coverage, 0)}%</p>
  </article>`).join('');
  byId('youzhiyouxing-temperature-card').innerHTML = renderYouzhiyouxingTemperatureCard(officialTemperature);
  for (const [id, html] of [
    ['dividend-signal-detail', () => renderDividendSignalDetail(dividendSignal, { ...dividendTrialOptions, omitCurrentSignal: true })],
    ['dividend-management-detail', () => renderDividendManagement(dividendSignal, dividendTrialOptions)],
    ['dividend-management-source', () => renderDividendManagementSource(dividendSignal, dividendTrialOptions.indexHistoryMeta)],
  ]) {
    const container = byId(id);
    if (container.contains(document.activeElement) && document.activeElement?.matches('[data-dividend-param]')) continue;
    const expanded = new Set([...container.querySelectorAll('details[open][data-dividend-disclosure]')].map(node => node.dataset.dividendDisclosure));
    container.innerHTML = html();
    container.querySelectorAll('[data-dividend-disclosure]').forEach(node => { node.open = expanded.has(node.dataset.dividendDisclosure); });
  }
  const returnCalendar = byId('dividend-annual-detail');
  if (!returnCalendar.contains(document.activeElement) || !document.activeElement?.matches('[data-dividend-calendar-year]')) {
    returnCalendar.innerHTML = dividendSignal ? renderDividendAnnualPerformance(dividendTrialOptions.returnHistory ?? CSI_DIVIDEND_ANNUAL_PERFORMANCE, {
      mode: returnCalendar.dataset.calendarMode, year: returnCalendar.dataset.calendarYear, metric: returnCalendar.dataset.calendarMetric,
      liveState: dividendTrialOptions.calendarLiveState, daily: dividendTrialOptions.indexHistory,
    }) : '';
  }
  byId('nasdaq-overview-status').textContent = nasdaqOverviewStatus(nasdaq100);
  byId('nasdaq-overview-drawdown').innerHTML = renderNasdaqOverviewDrawdown(nasdaq100);
  byId('nasdaq-source-content').innerHTML = renderNasdaqSourceDetails(nasdaq100);
  const nasdaqCalendar = byId('nasdaq-annual-detail');
  if (!nasdaqCalendar.contains(document.activeElement)) {
    nasdaqCalendar.innerHTML = renderNasdaqAnnualPerformance(nasdaq100, {
      mode: nasdaqCalendar.dataset.calendarMode, year: nasdaqCalendar.dataset.calendarYear, metric: nasdaqCalendar.dataset.calendarMetric,
    });
  }
  for (const [id, history, options] of [
    ['nasdaq-drawdown-detail', nasdaq100?.data?.returnHistory, { namespace: 'nasdaq', error: nasdaq100?.error }],
    ['dividend-drawdown-detail', dividendTrialOptions.returnHistory ?? CSI_DIVIDEND_ANNUAL_PERFORMANCE, { daily: dividendTrialOptions.indexHistory, error: dividendTrialOptions.annualError }],
  ]) {
    const container = byId(id);
    if (container && !container.contains(document.activeElement)) container.innerHTML = renderDrawdownSection(history, options);
  }
  if (byId('margin-balance-card')) {
    byId('margin-balance-card').innerHTML = renderMarginBalanceCard(derived.margin);
  }
  updateRiskMonitor(derived);

  byId('metric-list').innerHTML = derived.metrics.map(metric => {
    const missing = !Number.isFinite(metric.score);
    return `<article class="metric-row${missing ? ' is-missing' : ''}">
      <div class="metric-name"><strong>${escapeHtml(metric.label)}</strong><small>${escapeHtml(metric.formula)}</small></div>
      <div class="metric-scale" aria-label="${escapeHtml(metric.label)}历史分位 ${formatNumber(metric.percentile, 1)}%"><span class="metric-marker" style="--position:${Number.isFinite(metric.percentile) ? clamp(metric.percentile) : 50}%"></span></div>
      <div class="metric-value"><strong>${formatValue(metric)}</strong><small>当前值</small></div>
      <div class="metric-score"><strong>${formatNumber(metric.score, 1)}</strong><small>买点得分</small></div>
    </article>`;
  }).join('');

  for (const layer of ['position', 'valuation', 'emotion']) {
    byId(`${layer}-details`).innerHTML = derived.metrics.filter(metric => metric.layer === layer).map(detailCard).join('');
  }
  byId('rules-weights').innerHTML = derived.metrics.map(metric => `<div class="weight-row"><span>${escapeHtml(metric.label)}</span><strong>${metric.weight}%</strong></div>`).join('');
  const validCount = derived.metrics.filter(metric => Number.isFinite(metric.score)).length;
  const dividendErrors = dividendSignal?.sourceNote
    ? dividendSignal.sourceNote.split(';').map(item => item.trim()).filter(item => /失败|待验证|429|空响应/.test(item))
    : [];
  const temperatureError = officialTemperature.status === 'missing' && officialTemperature.error ? [officialTemperature.error] : [];
  const errors = [...new Set([...derived.metrics.flatMap(metric => metric.errors ?? []), ...dividendErrors, ...temperatureError])];
  byId('audit-summary').innerHTML = `
    <div><small>规则版本</small><strong>v1.0</strong></div>
    <div><small>有效指标</small><strong>${validCount} / ${derived.metrics.length}</strong></div>
    <div><small>有效覆盖率</small><strong>${formatNumber(derived.score.coverage, 1)}%</strong></div>
    <div><small>接口错误</small><strong>${errors.length}</strong></div>`;
  byId('audit-errors').innerHTML = errors.length
    ? `<ul>${errors.map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul>`
    : '';
  const dividendAuditRow = dividendSignal ? `<tr>
    <td>中证红利股息率信号</td><td>${dividendSignal.status === 'latest' ? '最新' : '快照'}</td><td>${escapeHtml(dividendSignal.source ?? 'zzhl-dividend-signal 最新信号')}</td>
    <td>${formatTime(signalDataTime(dividendSignal))}</td><td>观察项</td><td>—</td><td>—</td>
  </tr>` : `<tr class="is-missing">
    <td>中证红利股息率信号</td><td>缺失</td><td>本地最新信号</td><td>—</td><td>观察项</td><td>—</td><td>—</td>
  </tr>`;
  const temperatureAuditRow = `<tr${officialTemperature.status === 'missing' ? ' class="is-missing"' : ''}>
    <td>有知有行市场温度计</td><td>${officialTemperature.status === 'latest' ? '最新' : officialTemperature.status === 'loading' ? '读取中' : '缺失'}</td><td>有知有行公开温度计</td>
    <td>${escapeHtml(officialTemperature.data?.updatedText ?? '—')}</td><td>观察项</td><td>—</td><td>—</td>
  </tr>`;
  byId('audit-table-body').innerHTML = derived.metrics.map(metric => `<tr>
    <td>${escapeHtml(metric.label)}</td><td>${STATUS_LABELS[metricStatus(metric)] ?? metricStatus(metric)}</td><td>${escapeHtml(metric.source)}</td>
    <td>${formatTime(metric.dataAt)}</td><td>${metric.weight}%</td><td>${formatNumber(metric.effectiveWeight, 1)}%</td><td>${formatNumber(metric.contribution, 2)}</td>
  </tr>`).join('') + temperatureAuditRow + dividendAuditRow;
  byId('sidebar-valid').textContent = `${validCount} / ${derived.metrics.length} 项有效`;
  byId('sidebar-updated').textContent = formatTime(Math.max(...derived.metrics.map(metric => Number(metric.fetchedAt)).filter(Number.isFinite)));
  byId('sidebar-status').textContent = derived.mode === 'example' ? '等待联网' : derived.score.coverage >= 70 ? '数据可判断' : '数据不完整';
  byId('sidebar-status-dot').className = `status-dot ${derived.mode !== 'example' && derived.score.coverage >= 70 ? 'is-live' : derived.mode !== 'example' ? 'is-error' : ''}`;
}

export function isTradingSession(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  if (['Sat', 'Sun'].includes(parts.weekday)) return false;
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return (minutes >= 570 && minutes <= 690) || (minutes >= 780 && minutes <= 900);
}

export function resolveStorage(getStorage = () => globalThis.localStorage) {
  try {
    const storage = getStorage();
    const probe = '__a_share_dashboard_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return createMemoryStorage();
  }
}

function roundMoney(value) {
  return Number(value.toFixed(2));
}

export function summarizeHoldings(holdings = []) {
  const items = holdings.map(holding => {
    const quantity = Math.max(0, Number(holding.quantity) || 0);
    const cost = Math.max(0, Number(holding.cost) || 0);
    const price = Math.max(0, Number(holding.price) || 0);
    const costValue = quantity * cost;
    const marketValue = quantity * price;
    const profit = marketValue - costValue;
    return {
      ...holding,
      quantity,
      cost,
      price,
      costValue: roundMoney(costValue),
      marketValue: roundMoney(marketValue),
      profit: roundMoney(profit),
      profitRate: costValue > 0 ? roundMoney((profit / costValue) * 100) : 0,
      weight: 0,
    };
  });
  const costValue = roundMoney(items.reduce((sum, item) => sum + item.costValue, 0));
  const marketValue = roundMoney(items.reduce((sum, item) => sum + item.marketValue, 0));
  const profit = roundMoney(marketValue - costValue);
  return {
    costValue,
    marketValue,
    profit,
    profitRate: costValue > 0 ? roundMoney((profit / costValue) * 100) : 0,
    items: items.map(item => ({
      ...item,
      weight: marketValue > 0 ? roundMoney((item.marketValue / marketValue) * 100) : 0,
    })),
  };
}

function normalizeHoldings(items) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => item && typeof item === 'object').map(item => ({
      id: String(item.id ?? ''),
      code: String(item.code ?? '').slice(0, 12),
      name: String(item.name ?? '').slice(0, 30),
      quantity: Math.max(0, Number(item.quantity) || 0),
      cost: Math.max(0, Number(item.cost) || 0),
      price: Math.max(0, Number(item.price) || 0),
      status: HOLDING_STATUSES.has(item.status) ? item.status : '持有',
      note: String(item.note ?? '').slice(0, 240),
      updatedAt: Number(item.updatedAt) || Date.now(),
    })).filter(item => item.id && item.code && item.name);
}

export function normalizeTrackingItems(items) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => item && typeof item === 'object').map(item => ({
      id: String(item.id ?? '').slice(0, 80),
      code: String(item.code ?? '').trim().slice(0, 12),
      name: String(item.name ?? '').trim().slice(0, 30),
      status: HOLDING_STATUSES.has(item.status) ? item.status : '观察',
      thesis: String(item.thesis ?? '').trim().slice(0, 300),
      riskLine: String(item.riskLine ?? '').trim().slice(0, 220),
      nextAction: String(item.nextAction ?? '').trim().slice(0, 80),
      reviewCondition: String(item.reviewCondition ?? '').trim().slice(0, 220),
      updatedAt: Number(item.updatedAt) || Date.now(),
    })).filter(item => item.id && item.name);
}

export function summarizeTrackingItems(items = []) {
  const normalized = normalizeTrackingItems(items);
  const countByStatus = Object.fromEntries([...HOLDING_STATUSES].map(status => [status, 0]));
  for (const item of normalized) countByStatus[item.status] += 1;
  return {
    items: normalized.sort((left, right) => right.updatedAt - left.updatedAt),
    count: normalized.length,
    countByStatus,
    latestUpdatedAt: normalized.length ? Math.max(...normalized.map(item => item.updatedAt)) : null,
  };
}

export function findDuplicateTrackingItem(items = [], candidate = {}, editingId = '') {
  const candidateCode = String(candidate.code ?? '').trim();
  const candidateName = String(candidate.name ?? '').trim();
  return normalizeTrackingItems(items).find(item =>
    item.id !== editingId
    && (
      (candidateCode && item.code === candidateCode)
      || (candidateName && item.name === candidateName)
    )
  ) ?? null;
}

function finitePositiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function evaluateFuguiStrategyCandidate(item = {}) {
  const ownership = String(item.ownership ?? '').trim();
  const dividendYield = finitePositiveNumber(item.dividendYield);
  const price = finitePositiveNumber(item.price);
  const bond10yYield = finitePositiveNumber(item.bond10yYield);
  const issues = [];
  if (bond10yYield === null) issues.push('10年国债利率无效');
  const dividendYieldMin = bond10yYield === null ? null : bond10yYield * 3;
  if (dividendYield === null || (dividendYieldMin !== null && dividendYield < dividendYieldMin)) {
    issues.push('股息率未达到3倍10年国债利率');
  }
  return {
    passed: issues.length === 0,
    issues,
    criteria: {
      ownership,
      marketCapMinYi: FUGUI_STRATEGY_RULES.marketCapMinYi,
      priceMax: FUGUI_STRATEGY_RULES.priceMax,
      price,
      bond10yYield,
      dividendYieldMin: dividendYieldMin === null ? null : roundMoney(dividendYieldMin),
    },
  };
}

export function normalizeFuguiStrategyItems(items = []) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => item && typeof item === 'object').map(item => {
    const marketCapYi = finitePositiveNumber(item.marketCapYi);
    const dividendYield = finitePositiveNumber(item.dividendYield);
    const expectedDividendYield = finitePositiveNumber(item.expectedDividendYield);
    const price = finitePositiveNumber(item.price);
    const bond10yYield = finitePositiveNumber(item.bond10yYield);
    const weeklyMiddle = finitePositiveNumber(item.weeklyMiddle);
    const weeklyLower = finitePositiveNumber(item.weeklyLower);
    const dailyLower = finitePositiveNumber(item.dailyLower);
    return {
      id: String(item.id ?? '').slice(0, 80),
      industry: String(item.industry ?? '').trim().slice(0, 24),
      name: String(item.name ?? '').trim().slice(0, 30),
      code: String(item.code ?? '').trim().slice(0, 12),
      ownership: String(item.ownership ?? '').trim().slice(0, 8),
      marketCapYi,
      dividendYield,
      expectedDividendYield,
      price,
      bond10yYield,
      weeklyMiddle,
      weeklyLower,
      dailyLower,
      addedAt: Number(item.addedAt) || Date.now(),
    };
  }).filter(item =>
    item.id
    && item.industry
    && item.name
    && item.marketCapYi !== null
    && item.dividendYield !== null
    && item.price !== null
    && item.bond10yYield !== null
  );
}

function normalizePortfolioPayload(payload) {
  if (Array.isArray(payload)) {
    return { holdings: normalizeHoldings(payload), trackingItems: [] };
  }
  if (!payload || typeof payload !== 'object') {
    return { holdings: [], trackingItems: [] };
  }
  return {
    holdings: normalizeHoldings(payload.holdings),
    trackingItems: normalizeTrackingItems(payload.trackingItems),
  };
}

function loadPortfolio(storage) {
  try {
    return normalizePortfolioPayload(JSON.parse(storage.getItem(PORTFOLIO_STORAGE_KEY) ?? '{}'));
  } catch {
    return { holdings: [], trackingItems: [] };
  }
}

const DIVIDEND_PAGE_VIEWS = new Set(['dividend-signal-view', 'dividend-history-view', 'dividend-management-view', 'dividend-task-monitor-view']);

function menuViewFor(viewId) {
  return DIVIDEND_PAGE_VIEWS.has(viewId) ? 'dividend-management-view'
    : viewId === 'indicator-signals-view' ? 'dual-index-rotation-strategy' : viewId;
}

export function resolveTreeNavigation(activeViews, requestedDomain, requestedView = null) {
  const defaults = {
    thermometer: 'market-summary',
    strategy: 'dividend-management-view',
    industry: 'industry-strategy',
    personal: 'position-manager',
    changelog: 'changelog-view',
  };
  const domain = Object.hasOwn(defaults, requestedDomain) ? requestedDomain : 'thermometer';
  const viewId = requestedView ?? activeViews[domain] ?? defaults[domain];
  if (viewId === 'fugui-strategy' || viewId === 'xiaomei-strategy') return { domain: 'strategy', viewId: defaults.strategy };
  if (viewId === 'holding-tracker') return { domain: 'personal', viewId: 'portfolio-allocation' };
  return { domain: DIVIDEND_PAGE_VIEWS.has(viewId) ? 'strategy' : domain, viewId };
}

export function shouldApplyPortfolioLoad(requestVersion, currentVersion) {
  return requestVersion === currentVersion;
}

function startApp() {
  initFiveYearPlan(document.getElementById('dual-index-rotation-strategy'), CHINEXT_HISTORY);
  const rotationComparison = document.createElement('article');
  rotationComparison.className = 'plan-study rotation-comparison';
  document.querySelector('#dual-index-rotation-strategy .dividend-page-nav').after(rotationComparison);
  let previousComparisonEtf, previousComparisonNdx;
  function updateRotationComparison() {
    const etf = spData?.daily ?? SP_DIVIDEND_BOOTSTRAP?.daily;
    const current = document.getElementById('qqq-retracement').ndxWave?.rows;
    const ndx = current?.length ? current : NDX_DAILY_SNAPSHOT.daily;
    if (rotationComparison.hasChildNodes() && etf === previousComparisonEtf && ndx === previousComparisonNdx) return;
    rotationComparison.innerHTML = renderRotationComparison(etf,ndx);
    previousComparisonEtf = etf;
    previousComparisonNdx = ndx;
  }
  initSourceCatalog(document);
  const pendulum = initMarketPendulum(document, undefined, isLocalProxyLocation()
    ? force => fetchJson(buildLocalProxyUrl('/api/market-pendulum' + (force ? '?refresh=1' : '')), 75000)
    : null, isLocalProxyLocation() ? buildLocalProxyUrl('/api/pendulum-settings') : null);
  const qqqFundamentalSnapshot = {
    // QQQ_FUNDAMENTAL_SNAPSHOT
  };
  const monetaryCycle = initQqqMonetaryCycle(document.getElementById('qqq-monetary-cycle'), qqqFedPolicySnapshot, qqqFundamentalSnapshot.buffettHistory);
  const refreshQqqFundamentals = initQqqFundamentals(document.getElementById('qqq-fundamentals'), qqqFundamentalSnapshot, monetaryCycle.updateBuffett);
  initEventCalendar({ document, localEvents: EVENT_CALENDAR });
  const updateDividendTrend = initDividendMarketTrend(document.getElementById('dividend-market-trend'), DIVIDEND_TEMPERATURE_BACKTEST_DATA?.bonds);
  const temperatureController=initDividendTemperaturePage(document.getElementById('dividend-temperature-page'),{live:true,externalMarket:true,backtestHistory:DIVIDEND_TEMPERATURE_BACKTEST_DATA});
  const dividendPlanController = initDividendPlan(document.getElementById('dividend-plan'), { onRefresh: () => refreshAlternateDividendInstrument(true) });
  const dividendMonthlyBacktest = initDividendMonthlyBacktest(document.getElementById('dividend-monthly-backtest'));
  document.addEventListener('dividend-temperature-refresh',()=>{dividendSignalLoadedAt=0;void refreshDividendSignalFromSource();void refreshAlternateDividendInstrument(true);});
  initChartReadouts(document);
  initDividendPriceRsiCharts(document);
  initMonthlyIndexCharts(document);
  initDividendYearComparisons(document);
  const startup = createStartupScreen();
  let startingUp = true;
  const instrumentStorage = resolveStorage();
  initRsiChartRanges(document, instrumentStorage);
  let selectedDividendInstrument = dividendInstrument(instrumentStorage.getItem(DIVIDEND_INSTRUMENT_STORAGE_KEY)).id;
  let spData = null;
  const growthTrend = initDividendGrowthTrend(document.getElementById('dividend-growth-trend'), /* DIVIDEND_GROWTH_HISTORY */ []);
  const growthView = initDividendGrowth(document.querySelectorAll('[data-dt-growth]'), /* DIVIDEND_GROWTH */ null,
    globalThis.fetch, (snapshot,error)=>growthTrend(spData?.daily, snapshot, error));
  function updateDividendGrowth(force = false) {
    if (!document.hidden && !spLoading && document.querySelector('#dividend-signal-view.is-active, #dividend-management-view.is-active, #dividend-history-view.is-active')) {
      growthTrend(spData?.daily);
      void growthView(spData?.daily?.at(-1)?.date, force, dividendExpectedClose());
    }
  }
  let spNotice = '';
  let spError = '';
  let spLoading = false;
  let spMonthlyQuote = null;
  let spMonthlyQuoteError = '';
  let spLoadedAt = 0;
  let spBacktest = null;
  let spStrategy = structuredClone(DIVIDEND_DEFAULT_STRATEGY);
  const spCalendar = { mode: 'month', metric: 'return' };
  try { spData = normalizeDividendInstrumentData(SP_DIVIDEND_BOOTSTRAP); } catch (error) { spError = error.message; }
  try { spStrategy = readInstrumentStrategy(instrumentStorage, '515450'); } catch (error) { spNotice = error.message; }
  const renderInstrumentPickers = () => {
    const instrument = dividendInstrument(selectedDividendInstrument);
    document.querySelectorAll('[data-dividend-instrument-picker]').forEach((container, index) => {
      if (!container.querySelector('select')) container.innerHTML = `<label for="dividend-instrument-${index}">分析标的</label><select id="dividend-instrument-${index}" data-dividend-instrument-select>${DIVIDEND_INSTRUMENTS.map(item => `<option value="${item.id}">${escapeHtml(item.label)}</option>`).join('')}</select><p data-dividend-instrument-description></p>`;
      container.querySelector('select').value = instrument.id;
      container.querySelector('[data-dividend-instrument-description]').textContent = instrument.fundCode
        ? '价格与现金分红' : `指数 ${instrument.indexCode}`;
    });
    document.querySelectorAll('[data-dividend-csi-content]').forEach(element => { element.hidden = instrument.id !== '000922'; });
    document.querySelectorAll('[data-dividend-alternate-content]').forEach(element => { element.hidden = instrument.id === '000922'; });
    document.getElementById('dividend-task-monitor-view').setAttribute('aria-label', instrument.id === '000922' ? '中证红利任务监控' : '南方红利低波50ETF任务监控');
  };
  renderInstrumentPickers();
  initRiskSourceScreen();
  const macroRefreshButton = document.getElementById('macro-liquidity-refresh');
  const macroLiquidityRisk = initMacroLiquidityRisk(document.getElementById(MACRO_LIQUIDITY_VIEW), macroRefreshButton);
  let dividendTaskPayload = null;
  let dividendTaskError = '';
  let dividendTaskRequest = null;
  let dividendTaskLoadedAt = 0;
  let dividendTaskRendered = '';
  let dividendTaskIndexHistory = CSI_DIVIDEND_INDEX_HISTORY;
  const taskContent = document.getElementById('dividend-task-monitor-content');
  const taskRefreshButton = document.getElementById('refresh-dividend-task');
  const renderTaskMonitor = (indexHistory = dividendTaskIndexHistory) => {
    dividendTaskIndexHistory = indexHistory;
    if (selectedDividendInstrument !== '000922') return;
    const freshness = dividendValuationFreshness(dividendTaskPayload?.validation?.dates?.index, indexHistory);
    const signature = JSON.stringify([freshness, dividendTaskPayload ? { ...dividendTaskPayload, checkedAt: '' } : null, dividendTaskError]);
    if (signature === dividendTaskRendered) {
      const checked = taskContent.querySelector('[data-task-check-time]');
      if (checked && dividendTaskPayload) {
        checked.textContent = new Date(dividendTaskPayload.checkedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
        checked.setAttribute('datetime', dividendTaskPayload.checkedAt);
        checked.parentElement.title = `最近核对：${new Date(dividendTaskPayload.checkedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
      }
      return;
    }
    dividendTaskRendered = signature;
    const expanded = new Set([...taskContent.querySelectorAll('[data-task-run-id][open]')].map(item => item.dataset.taskRunId));
    const validationOpen = taskContent.querySelector('.task-validation-details')?.open;
    const overviewOpen = taskContent.querySelector('.task-overview-details')?.open;
    taskContent.innerHTML = renderDividendTaskMonitor(dividendTaskPayload, dividendTaskError, freshness);
    taskContent.querySelectorAll('[data-task-run-id]').forEach(item => { item.open = expanded.has(item.dataset.taskRunId); });
    const validationDetails = taskContent.querySelector('.task-validation-details');
    if (validationDetails) validationDetails.open = Boolean(validationOpen);
    const overviewDetails = taskContent.querySelector('.task-overview-details');
    if (overviewDetails) overviewDetails.open = Boolean(overviewOpen);
    document.getElementById('dividend-task-summary').innerHTML = renderDividendTaskSummary(dividendTaskPayload, dividendTaskError, freshness);
  };
  const refreshDividendTaskMonitor = (force = false) => {
    if (selectedDividendInstrument !== '000922') return Promise.resolve();
    if (dividendTaskRequest) return dividendTaskRequest;
    if (!force && Date.now() - dividendTaskLoadedAt < 15_000) return Promise.resolve();
    if (!isLocalProxyLocation()) {
      dividendTaskError = '请通过“启动面板”打开看板后读取任务监控。';
      renderTaskMonitor();
      return Promise.resolve();
    }
    taskRefreshButton.disabled = true;
    taskRefreshButton.textContent = '读取中…';
    taskContent.setAttribute('aria-busy', 'true');
    document.getElementById('dividend-task-fetch-status').textContent = '正在核对本地执行记录与信号文件…';
    dividendTaskRequest = (async () => {
      try {
        const response = await fetch('/api/dividend-task-monitor', { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
        if (response.status === 404) throw new Error('当前服务尚未提供任务监控，请重新运行“启动面板”。');
        if (!response.ok) throw new Error(`任务状态读取失败（${response.status}），请重试。`);
        const payload = await response.json();
        if (payload.schemaVersion !== 1 || !payload.current || !payload.validation || !Array.isArray(payload.history)) throw new Error('任务状态格式异常，请重新运行“启动面板”。');
        dividendTaskPayload = payload;
        dividendTaskError = '';
      } catch (error) {
        dividendTaskError = error?.name === 'TimeoutError' ? '任务状态读取超时，请重试。' : error?.message || '任务状态读取失败，请检查本地服务。';
      } finally {
        dividendTaskLoadedAt = Date.now();
        dividendTaskRequest = null;
        taskRefreshButton.disabled = false;
        taskRefreshButton.textContent = '刷新状态';
        taskContent.setAttribute('aria-busy', 'false');
        renderTaskMonitor();
        document.getElementById('dividend-task-fetch-status').textContent = dividendTaskError ? '读取失败；刷新状态可重新检查。' : '状态已核对；本页停留期间每30秒更新。';
      }
    })();
    return dividendTaskRequest;
  };
  taskRefreshButton.addEventListener('click', () => refreshDividendTaskMonitor(true));
  renderTaskMonitor();
  setInterval(() => {
    if (!document.hidden && document.querySelector('#dividend-signal-view.is-active, #dividend-history-view.is-active, #dividend-task-monitor-view.is-active')) refreshDividendTaskMonitor();
  }, 30_000);
  const monthlyDialog = document.getElementById('dividend-monthly-dialog');
  const monthlyBody = document.getElementById('dividend-monthly-grid');
  const monthlyStatus = document.getElementById('dividend-monthly-status');
  const monthlyCache = new Map();
  let monthlyYear = null;
  let monthlyRequest = 0;
  const returnCalendar = document.getElementById('dividend-annual-detail');
  let annualHistoryKey = '';
  const ensureAnnualDividendHistory = async () => {
    const history = state.dividendReturnHistory;
    if (history.rows.every(row => indexYearPoints(row.daily, row).length
      || indexYearPoints(state.dividendIndexHistory, row).length)) return;
    const key = `${history.firstDate}:${history.lastDate}`;
    if (annualHistoryKey === key) return;
    annualHistoryKey = key;
    state.dividendAnnualHistoryError = '';
    try {
      const payload = await fetchJson(buildLocalProxyUrl('/api/csindex-performance', {
        indexCode: '000922', startDate: history.firstDate.replaceAll('-', ''), endDate: history.lastDate.replaceAll('-', ''),
      }), requestTimeout());
      state.dividendIndexHistory = mergeDividendIndexHistory(parseCsindexPerformance(payload), state.dividendIndexHistory);
    } catch (error) {
      state.dividendAnnualHistoryError = `历史日线读取失败：${error instanceof Error ? error.message : String(error)}`;
    }
    renderReturnCalendar();
  };
  const ensureDividendDrawdown = async () => {
    if (returnCalendar.dataset.calendarMode === 'year') { void ensureAnnualDividendHistory(); return; }
    const annual = state.dividendReturnHistory.rows.find(row => row.year === Number(returnCalendar.dataset.calendarYear))
      ?? state.dividendReturnHistory.rows.at(-1);
    if (!annual) return;
    const key = dividendMonthKey(annual);
    const saved = storedDividendMonthlyReturns(annual);
    if (indexYearPoints(annual.daily, annual).length && saved?.every(month => month.value === null || Object.hasOwn(month, 'maxDrawdown'))) {
      dividendMonthlyHistory.set(key, { status: 'ready', months: saved, points: annual.daily });
      return;
    }
    if (dividendMonthlyHistory.has(key)) return;
    dividendMonthlyHistory.set(key, { status: 'loading' });
    renderReturnCalendar();
    try {
      let months;
      let points = state.dividendIndexHistory;
      try { months = calculateDividendMonthlyReturns(points, annual); } catch { /* Read the complete selected year below. */ }
      if (!months || !indexYearPoints(points, annual).length) {
        if (!isLocalProxyLocation()) throw new Error('请通过本地看板服务读取日线');
        const payload = await fetchJson(buildLocalProxyUrl('/api/csindex-performance', {
          indexCode: '000922', startDate: annual.startDate.replaceAll('-', ''), endDate: annual.endDate.replaceAll('-', ''),
        }), requestTimeout());
        points = parseCsindexPerformance(payload);
        months = calculateDividendMonthlyReturns(points, annual);
      }
      if (!indexYearPoints(points, annual).length) throw new Error('指数日线未覆盖所选年度或与年度收益不一致');
      dividendMonthlyHistory.set(key, { status: 'ready', months, points });
    } catch (error) {
      dividendMonthlyHistory.set(key, { status: 'error', error: error instanceof Error ? error.message : String(error) });
    }
    renderReturnCalendar();
  };
  const renderReturnCalendar = () => {
    returnCalendar.innerHTML = renderDividendAnnualPerformance(state.dividendReturnHistory, {
      mode: returnCalendar.dataset.calendarMode, year: returnCalendar.dataset.calendarYear, metric: returnCalendar.dataset.calendarMetric,
      liveState: state.dividendCalendarLiveState, daily: state.dividendIndexHistory, annualError: state.dividendAnnualHistoryError,
    });
    const statistics = document.getElementById('dividend-drawdown-detail');
    statistics.innerHTML = renderDrawdownSection(state.dividendReturnHistory, { daily: state.dividendIndexHistory, error: state.dividendAnnualHistoryError });
    void ensureDividendDrawdown();
  };
  document.getElementById('dividend-drawdown-detail').addEventListener('click', event => {
    if (event.target.closest('[data-drawdown-history-retry]')) { annualHistoryKey = ''; void ensureAnnualDividendHistory(); }
  });
  document.addEventListener('toggle', event => {
    if (event.target.dataset?.drawdownStatistics === 'dividend' && event.target.open) void ensureAnnualDividendHistory();
  }, true);
  returnCalendar.addEventListener('change', event => {
    const select = event.target.closest('[data-dividend-calendar-year]');
    if (!select) return;
    returnCalendar.dataset.calendarYear = select.value;
    renderReturnCalendar();
    returnCalendar.querySelector('[data-dividend-calendar-year]')?.focus();
  });
  returnCalendar.addEventListener('click', async event => {
    if (event.target.closest('[data-annual-history-retry]')) { annualHistoryKey = ''; renderReturnCalendar(); return; }
    if (event.target.closest('[data-dividend-calendar-refresh]')) {
      void refreshDividendIndexHistory(true);
      return;
    }
    const metricButton = event.target.closest('[data-dividend-calendar-metric]');
    const retry = event.target.closest('[data-dividend-calendar-retry]');
    if (metricButton || retry) {
      if (metricButton) returnCalendar.dataset.calendarMetric = metricButton.dataset.dividendCalendarMetric;
      if (retry) {
        const annual = state.dividendReturnHistory.rows.find(row => row.year === Number(returnCalendar.querySelector('select')?.value));
        if (annual) dividendMonthlyHistory.delete(dividendMonthKey(annual));
      }
      renderReturnCalendar();
      returnCalendar.querySelector(`[data-dividend-calendar-metric="${returnCalendar.dataset.calendarMetric}"]`)?.focus();
      return;
    }
    const stepButton = event.target.closest('[data-dividend-calendar-step]');
    if (stepButton) {
      if (stepButton.disabled) return;
      const year = Number(returnCalendar.querySelector('[data-dividend-calendar-year]')?.value) + Number(stepButton.dataset.dividendCalendarStep);
      if (!state.dividendReturnHistory.rows.some(row => row.year === year)) return;
      returnCalendar.dataset.calendarYear = String(year);
      renderReturnCalendar();
      const nextButton = returnCalendar.querySelector(`[data-dividend-calendar-step="${stepButton.dataset.dividendCalendarStep}"]`);
      (nextButton && !nextButton.disabled ? nextButton : returnCalendar.querySelector('[data-dividend-calendar-year]'))?.focus();
      return;
    }
    const modeButton = event.target.closest('[data-dividend-calendar-mode]');
    if (modeButton) {
      returnCalendar.dataset.calendarMode = modeButton.dataset.dividendCalendarMode;
      renderReturnCalendar();
      returnCalendar.querySelector(`[data-dividend-calendar-mode="${modeButton.dataset.dividendCalendarMode}"]`)?.focus();
      return;
    }
    const target = event.target.closest('[data-dividend-year]');
    if (!target) return;
    const annual = state.dividendReturnHistory.rows.find(row => row.year === Number(target.dataset.dividendYear));
    if (!annual) return;
    monthlyYear = annual.year;
    const request = ++monthlyRequest;
    const cacheKey = `${annual.year}:${annual.endDate}`;
    document.getElementById('dividend-monthly-title').textContent = `${annual.year}年月收益率`;
    const saved = storedDividendMonthlyReturns(annual) ?? monthlyCache.get(cacheKey);
    if (saved) {
      monthlyBody.innerHTML = renderDividendMonthlyCards(saved);
      monthlyStatus.textContent = `中证红利（000922） · ${annual.startDate} 至 ${annual.endDate} · ${state.dividendReturnHistory.source}${annual.isIntraday ? ' · 盘中动态估算' : ''}`;
      monthlyDialog.showModal();
      return;
    }
    monthlyBody.innerHTML = '';
    monthlyStatus.textContent = '正在读取中证红利日线…';
    monthlyDialog.showModal();
    try {
      let months = monthlyCache.get(cacheKey);
      if (!months) {
        if (!isLocalProxyLocation()) throw new Error('请通过本地看板服务读取月度数据');
        const payload = await fetchJson(buildLocalProxyUrl('/api/csindex-performance', {
          indexCode: '000922', startDate: annual.startDate.replaceAll('-', ''), endDate: annual.endDate.replaceAll('-', ''),
        }), requestTimeout());
        months = calculateDividendMonthlyReturns(parseCsindexPerformance(payload), annual);
        monthlyCache.set(cacheKey, months);
      }
      if (request !== monthlyRequest || !monthlyDialog.open) return;
      monthlyBody.innerHTML = renderDividendMonthlyCards(months);
      monthlyStatus.textContent = `中证红利（000922） · ${annual.startDate} 至 ${annual.endDate} · Tushare指数日线`;
    } catch (error) {
      if (request !== monthlyRequest || !monthlyDialog.open) return;
      monthlyStatus.textContent = `读取失败：${error instanceof Error ? error.message : String(error)}。关闭后可重新点击年份重试。`;
    }
  });
  monthlyDialog.addEventListener('close', () => {
    monthlyRequest += 1;
    document.querySelector(`button[data-dividend-year="${monthlyYear}"]`)?.focus();
  });
  bindDrawdownStatistics(document);
  bindDailyDropDetails(document);
  const nasdaqCalendar = document.getElementById('nasdaq-annual-detail');
  const renderNasdaqCalendar = () => {
    nasdaqCalendar.innerHTML = renderNasdaqAnnualPerformance(state.nasdaq100, {
      mode: nasdaqCalendar.dataset.calendarMode, year: nasdaqCalendar.dataset.calendarYear, metric: nasdaqCalendar.dataset.calendarMetric,
    });
  };
  nasdaqCalendar.addEventListener('change', event => {
    const select = event.target.closest('[data-nasdaq-calendar-year]');
    if (!select) return;
    nasdaqCalendar.dataset.calendarYear = select.value;
    renderNasdaqCalendar();
    nasdaqCalendar.querySelector('[data-nasdaq-calendar-year]')?.focus();
  });
  nasdaqCalendar.addEventListener('click', event => {
    const metric = event.target.closest('[data-nasdaq-calendar-metric]');
    const mode = event.target.closest('[data-nasdaq-calendar-mode]');
    const step = event.target.closest('[data-nasdaq-calendar-step]');
    const year = event.target.closest('[data-nasdaq-year]');
    let focus = '[data-nasdaq-calendar-year]';
    if (metric) {
      nasdaqCalendar.dataset.calendarMetric = metric.dataset.nasdaqCalendarMetric;
      focus = `[data-nasdaq-calendar-metric="${metric.dataset.nasdaqCalendarMetric}"]`;
    } else if (mode) {
      nasdaqCalendar.dataset.calendarMode = mode.dataset.nasdaqCalendarMode;
      focus = `[data-nasdaq-calendar-mode="${mode.dataset.nasdaqCalendarMode}"]`;
    } else if (step && !step.disabled) {
      const next = Number(nasdaqCalendar.querySelector('[data-nasdaq-calendar-year]')?.value) + Number(step.dataset.nasdaqCalendarStep);
      if (!state.nasdaq100.data?.returnHistory?.rows.some(row => row.year === next)) return;
      nasdaqCalendar.dataset.calendarYear = String(next);
      focus = `[data-nasdaq-calendar-step="${step.dataset.nasdaqCalendarStep}"]:not(:disabled)`;
    } else if (year) {
      nasdaqCalendar.dataset.calendarYear = year.dataset.nasdaqYear;
      nasdaqCalendar.dataset.calendarMode = 'month';
    } else return;
    renderNasdaqCalendar();
    (nasdaqCalendar.querySelector(focus) ?? nasdaqCalendar.querySelector('[data-nasdaq-calendar-year]'))?.focus();
  });
  const state = {
    snapshot: EXAMPLE_SNAPSHOT,
    windowYears: 5,
    busy: false,
    youzhiyouxingTemperature: { status: 'loading', sourceUrl: YOUZHIYOUXING_TEMPERATURE_URL },
    nasdaq100: { status: 'loading', sourceUrl: NASDAQ100_SOURCE_URL },
    marketTurnover: { status: 'loading' },
    nasdaqEtf: { status: 'snapshot', data: NASDAQ_ETF_SNAPSHOT },
    dividendSignal: CSI_DIVIDEND_SCORE_PAYLOAD?.latest ? signalFromDividendPayload(CSI_DIVIDEND_SCORE_PAYLOAD) : CSI_DIVIDEND_SIGNAL,
    dividendSignalError: '',
    dividendPayload: CSI_DIVIDEND_SCORE_PAYLOAD,
    dividendIndexHistory: CSI_DIVIDEND_INDEX_HISTORY ?? [],
    dividendReturnHistory: CSI_DIVIDEND_ANNUAL_PERFORMANCE,
    dividendCalendarLiveState: { status: 'snapshot' },
    dividendIndexHistoryMeta: CSI_DIVIDEND_INDEX_SOURCE_META ?? {},
    dividendIndexStatus: 'snapshot',
    dividendIndexError: '',
    dividendYieldHistory: CSI_DIVIDEND_YIELD_HISTORY ?? [],
  };
  const storage = resolveStorage();
  const homeDailyCache = readHomeDailyCache(storage);
  if (homeDailyCache) for (const key of HOME_DAILY_FIELDS) state[key] = homeDailyCache.state[key];
  if (!state.nasdaqEtf.data?.daily?.length) state.nasdaqEtf = { status: 'snapshot', data: NASDAQ_ETF_SNAPSHOT };
  let dividendSavedStrategy = readDividendTrial(storage);
  let dividendDraftStrategy = structuredClone(dividendSavedStrategy);
  let dividendStorageNotice = '';
  let dividendDailySettings = homeDailyCache?.settings ?? null;
  let dividendApplying = false;
  let dividendDraftEdited = false;
  let dividendHasLocalTrial = Boolean(storage.getItem(DIVIDEND_TRIAL_STORAGE_KEY));
  let dividendDailyNotice = dividendDailySettings ? '已读取今日保存的策略配置；保存时将核对版本。' : isLocalProxyLocation() ? '正在读取每日策略配置…' : '请通过启动面板保存并应用策略，立即重算Excel和刷新查看页。';
  async function refreshDailyDividendSettings() {
    if (!isLocalProxyLocation()) return;
    try {
      dividendDailySettings = await loadDailyDividendStrategy();
      const trialOptions = { hasLocalTrial: dividendHasLocalTrial, edited: dividendDraftEdited };
      if (shouldSyncDividendTrial(dividendDraftStrategy, dividendDailySettings, trialOptions) || (!dividendDraftEdited && CSI_DIVIDEND_MANAGEMENT_TRIAL?.previousStrategy && ['weights', 'anchors', 'thresholds', 'confirmationDays'].every(key => JSON.stringify(dividendDraftStrategy[key]) === JSON.stringify(CSI_DIVIDEND_MANAGEMENT_TRIAL.previousStrategy[key])))) {
        dividendSavedStrategy = resolveDividendManagementStrategy(dividendDraftStrategy, dividendDailySettings, CSI_DIVIDEND_MANAGEMENT_TRIAL, trialOptions);
        dividendDraftStrategy = structuredClone(dividendSavedStrategy);
      }
      dividendDailyNotice = `每日任务配置：${dividendDailySettings.strategy.version}。点击保存并应用可立即重算Excel并更新查看页。`;
      describeDividendDraft();
    } catch (error) {
      dividendDailySettings = null;
      dividendDailyNotice = `每日策略配置读取失败：${error.message}。若服务尚未支持，请重新启动启动面板。`;
    }
    render();
  }
  let dividendPersistentStorage = false;
  try {
    dividendPersistentStorage = storage === globalThis.localStorage;
    if (!dividendPersistentStorage) dividendStorageNotice = '浏览器存储不可用：仅保留本次会话，无法持久保存。';
  } catch { dividendStorageNotice = '浏览器存储不可用：仅保留本次会话，无法持久保存。'; }
  function describeDividendDraft() {
    if (!dividendDailySettings) return;
    const same = ['weights', 'anchors', 'thresholds', 'confirmationDays'].every(key => JSON.stringify(dividendDraftStrategy[key]) === JSON.stringify(dividendDailySettings.strategy[key]));
    dividendDailyNotice = same
      ? `当前参数与每日任务配置 ${dividendDailySettings.strategy.version} 一致；点击保存并应用可重新计算Excel并刷新查看页。`
      : `当前编辑参数尚未应用到每日测算。每日任务仍使用 ${dividendDailySettings.strategy.version}；点击“保存并应用到每日测算”后，立即重算Excel并更新查看页和走势图。`;
  }
  function updateDividendParameterValidation() {
    const container = document.getElementById('dividend-management-detail');
    const errors = validateDividendStrategy(dividendDraftStrategy);
    const preview = container.querySelector('[data-dividend-param-summary]');
    if (preview) {
      preview.textContent = errors.length ? '参数有误，请展开修正后再回测' : dividendStrategySummary(dividendDraftStrategy);
      preview.classList.toggle('is-error', errors.length > 0);
    }
    const help = container.querySelector('[data-dividend-strategy-help]');
    if (help) help.innerHTML = renderDividendStrategyHelp(dividendDraftStrategy);
    const dailyNote = container.querySelector('[data-dividend-daily-note]');
    if (dailyNote) { dailyNote.textContent = dividendDailyNotice; dailyNote.classList.toggle('is-error', /应用失败|读取失败/.test(dividendDailyNotice)); }
    container.querySelectorAll('[data-dividend-param]').forEach(input => {
      const path = input.dataset.dividendParam;
      const relevant = errors.filter(e => e.field === path || path.startsWith(e.field + '.'));
      input.setAttribute('aria-invalid', String(relevant.length > 0));
      input.title = relevant.map(e => e.message).join('；');
    });
    const errorBox = container.querySelector('[data-dividend-errors]');
    if (errorBox) errorBox.textContent = errors.length ? [...new Set(errors.map(e => e.message))].join('；') : '';
    const save = container.querySelector('[data-dividend-save]');
    if (save) save.disabled = errors.length > 0 || dividendApplying;
    const apply = container.querySelector('[data-dividend-apply]');
    if (apply) { apply.disabled = errors.length > 0 || !dividendDailySettings || dividendApplying; apply.textContent = dividendApplying ? '正在保存并重算Excel…' : '保存并应用到每日测算'; }
    const backtest = container.querySelector('[data-open-dividend-backtest]');
    const backtestBusy = document.getElementById('dividend-backtest-result').getAttribute('aria-busy') === 'true';
    if (backtest) backtest.disabled = errors.length > 0 || dividendApplying || backtestBusy;
    document.getElementById('dividend-backtest-run').disabled = errors.length > 0 || dividendApplying || backtestBusy;
    container.querySelectorAll('[data-dividend-param], [data-dividend-undo], [data-dividend-reset]').forEach(control => { control.disabled = dividendApplying; });
  }
  document.getElementById('dividend-management-detail').addEventListener('input', event => {
    const input = event.target.closest('[data-dividend-param]');
    if (!input || input.readOnly || dividendApplying) return;
    dividendDraftEdited = true;
    const parts = input.dataset.dividendParam.split('.');
    let target = dividendDraftStrategy;
    for (const part of parts.slice(0, -1)) target = target[part];
    target[parts.at(-1)] = input.value === '' ? NaN : Number(input.value);
    describeDividendDraft();
    updateDividendParameterValidation();
    markDividendBacktestStale();
  });
  document.getElementById('dividend-management-detail').addEventListener('click', async event => {
    if (dividendApplying) return;
    if (event.target.closest('[data-dividend-apply]')) {
      if (!dividendDailySettings || validateDividendStrategy(dividendDraftStrategy).length) return;
      const requested = structuredClone(dividendDraftStrategy);
      const revision = dividendDailySettings.revision;
      dividendApplying = true;
      dividendDailyNotice = '正在备份并重算当前Excel，完成后更新查看页和走势图…';
      render();
      try {
        const settings = await applyDailyDividendStrategy(requested, revision);
        dividendDailySettings = settings;
        dividendDraftStrategy = structuredClone(settings.strategy);
        dividendSavedStrategy = structuredClone(settings.strategy);
        dividendDraftEdited = true;
        dividendHasLocalTrial = true;
        const view = dividendViewFromData(settings.recalculation.view);
        dividendSignalRequest += 1;
        state.dividendSignal = view.signal;
        state.dividendSignalError = '';
        state.dividendPayload = view.payload;
        state.dividendYieldHistory = view.yieldHistory;
        state.dividendIndexHistory = mergeDividendIndexHistory(view.indexHistory, state.dividendIndexHistory);
        state.dividendIndexHistoryMeta = view.indexHistoryMeta ?? state.dividendIndexHistoryMeta;
        dividendSignalLoadedAt = Date.now();
        dividendDailyNotice = `已保存并应用 ${settings.strategy.version}，重算Excel ${settings.recalculation.updatedRows} 条记录；查看页、评分和走势图已同步更新。后续每日任务也使用此策略；重算前文件已备份。`;
        markDividendBacktestStale();
        try {
          saveDividendTrial(storage, settings.strategy);
          dividendStorageNotice = dividendPersistentStorage ? '浏览器本地参数也已同步保存。' : '每日策略已保存；浏览器参数仅保留本次会话。';
        } catch { dividendStorageNotice = '每日策略已保存；浏览器本地保存失败，本次编辑参数已保留。'; }
      } catch (error) {
        if (/HTTP 409/.test(error.message)) {
          try { dividendDailySettings = await loadDailyDividendStrategy(); } catch { dividendDailySettings = null; }
        }
        dividendDailyNotice = `应用失败：${error.message.replace(/[。；]+$/, '')}。${/HTTP 409/.test(error.message) && dividendDailySettings ? '已重新读取最新配置，可再次应用当前参数；' : ''}当前编辑参数保留，请排除错误后重试。`;
      } finally {
        dividendApplying = false;
        render();
      }
      return;
    }
    if (event.target.closest('[data-dividend-save]')) {
      try {
        saveDividendTrial(storage, dividendDraftStrategy);
        dividendSavedStrategy = structuredClone(dividendDraftStrategy);
        dividendHasLocalTrial = true;
        dividendStorageNotice = dividendPersistentStorage ? '本地参数已保存；每日自动任务参数不变。' : '仅保留本次会话，无法持久保存。';
      } catch { dividendStorageNotice = '无法持久保存；本次编辑参数已保留。'; }
    } else if (event.target.closest('[data-dividend-undo]')) {
      dividendDraftStrategy = structuredClone(dividendSavedStrategy);
      dividendStorageNotice = '已撤销未保存的修改。';
    } else if (event.target.closest('[data-dividend-reset]')) {
      dividendDraftEdited = true;
      dividendDraftStrategy = structuredClone(DIVIDEND_DEFAULT_STRATEGY);
      dividendStorageNotice = '已恢复双指标默认参数。保存本地参数仅保存在浏览器；用于每日任务请点击“保存并应用到每日测算”。';
    } else return;
    describeDividendDraft();
    markDividendBacktestStale();
    render();
  });
  const backtestPanel = document.getElementById('dividend-backtest-panel');
  const backtestStatus = document.getElementById('dividend-backtest-status');
  const backtestBody = document.getElementById('dividend-backtest-result');
  const backtestRun = document.getElementById('dividend-backtest-run');
  let backtestResult = null;
  let backtestSort = {};
  let backtestRequest = 0;
  function markDividendBacktestStale() {
    if (!backtestResult) return;
    backtestStatus.classList.remove('is-error');
    backtestStatus.textContent = '参数或Excel已更新，下方仍为上次回测结果；点击“用这些参数回测”或“重新读取Excel并回测”更新。';
  }
  const setBacktestBusy = busy => {
    backtestBody.setAttribute('aria-busy', String(busy));
    backtestRun.textContent = busy ? '正在回测…' : backtestResult ? '重新读取Excel并回测' : '读取Excel并回测';
    updateDividendParameterValidation();
  };
  const updateDividendIndexSource = metadata => {
    if (!metadata) return;
    state.dividendIndexHistoryMeta = metadata;
    const container = document.getElementById('dividend-management-source');
    const wasOpen = Boolean(container.querySelector('details')?.open);
    container.innerHTML = renderDividendManagementSource(state.dividendSignal, metadata);
    container.querySelector('details').open = wasOpen;
  };
  const executeDividendBacktest = async () => {
    const request = ++backtestRequest;
    const strategy = structuredClone(dividendDraftStrategy);
    if (!backtestResult) backtestBody.innerHTML = '<p class="dividend-score-footnote">正在计算，完成后将在这里显示回测结果。</p>';
    backtestStatus.classList.remove('is-error');
    backtestStatus.textContent = `正在读取Excel并自动更新指数日线，随后按本次参数回测…${backtestResult ? ' 下方暂为上次结果，完成后更新。' : ''}`;
    setBacktestBusy(true);
    try {
      const errors = validateDividendStrategy(strategy);
      if (errors.length) throw new Error(errors.map(error => error.message).join('；'));
      const data = await loadDividendBacktestData();
      if (request !== backtestRequest) return;
      updateDividendIndexSource(data.indexHistoryMeta);
      const payload = dividendWorkbookPayload(data.rows, data.indexPoints);
      backtestResult = runDividendBacktest(payload, data.indexPoints, strategy);
      backtestBody.innerHTML = renderDividendBacktest({ ...backtestResult, workbookUpdatedAt: data.workbookUpdatedAt }, backtestSort);
      backtestStatus.textContent = dividendBacktestCompletionNotice(backtestResult, data.workbookUpdatedAt) + (data.indexUpdate?.message ? ` ${data.indexUpdate.message}` : "");
      if (JSON.stringify(strategy) !== JSON.stringify(dividendDraftStrategy)) markDividendBacktestStale();
    } catch (error) {
      if (request !== backtestRequest) return;
      updateDividendIndexSource(error.indexHistoryMeta);
      backtestResult = null;
      backtestBody.innerHTML = '';
      backtestStatus.classList.add('is-error');
      backtestStatus.textContent = `回测失败：${error instanceof Error ? error.message : String(error)}。请确认Excel文件已保存，并通过启动面板运行最新版看板服务后重试。`;
    } finally {
      if (request === backtestRequest) setBacktestBusy(false);
    }
  };
  document.getElementById('dividend-management-detail').addEventListener('click', event => {
    const button = event.target.closest('[data-open-dividend-backtest]');
    if (!button || button.disabled) return;
    document.getElementById('dividend-backtest-title').focus({ preventScroll: true });
    backtestPanel.scrollIntoView({ behavior: 'auto', block: 'start' });
    executeDividendBacktest();
  });
  backtestRun.addEventListener('click', executeDividendBacktest);
  backtestBody.addEventListener('click', event => {
    const button = event.target.closest('[data-dividend-signal-sort]');
    if (!button || !backtestResult) return;
    const key = button.dataset.dividendSignalSort;
    backtestSort = { key, direction: backtestSort.key === key && backtestSort.direction === 'asc' ? 'desc' : 'asc' };
    backtestBody.querySelector('.dividend-backtest-signal-table').outerHTML = renderDividendBacktestSignalTable(backtestResult, backtestSort);
    backtestBody.querySelector(`[data-dividend-signal-sort="${key}"]`)?.focus({ preventScroll: true });
  });

  let { holdings, trackingItems } = loadPortfolio(storage);
  let portfolioVersion = 0;
  let featuredDeletedIds = new Set();
  try {
    featuredDeletedIds = new Set(JSON.parse(storage.getItem(FEATURED_DELETED_STORAGE_KEY) ?? '[]'));
  } catch {
    featuredDeletedIds = new Set();
  }
  let trackingStatusFilter = 'all';
  let trackingAllocationMode = true;
  let trackingAllocationCollapsed = false;
  let trackingSortMode = 'updated';
  let reviewDiaryItems = [];
  let reviewDiaryCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let reviewDiariesLoaded = false;
  let reviewDiarySaving = false;
  let todoLoadVersion = 0;
  let dividendSignalLoadedAt = 0;
  let dividendSignalRequest = 0;
  let dividendMetricsLoading = false;
  let dividendMetricsCheckedAt = 0;
  let dividendMetricsNotice = '';
  let dividendMetricsError = '';
  let dividendDailyJob = null;
  let dividendIndexLoadedAt = 0;
  let dividendIndexLoading = false;
  const reportSummaryCache = new Map();
  const threeFactorSummaryCache = new Map();
  const trackingQuoteCache = new Map();
  const trackingClosePerformanceCache = new Map();
  const launcherHint = globalThis.location?.protocol === 'file:'
    ? ' 稳定联网请双击“启动面板.cmd”。'
    : '';
  const notice = document.getElementById('global-notice');
  const refreshButton = document.getElementById('refresh-data');
  const exampleToggle = document.getElementById('example-mode');
  const marketActions = document.getElementById('market-actions');
  const topbar = document.querySelector('.topbar');
  const pageTitle = document.getElementById('page-title');
  const pageEyebrow = document.querySelector('.topbar .eyebrow');
  const sidebarFooter = document.querySelector('.sidebar-footer');
  const activeViewByShell = {
    thermometer: 'market-summary',
    strategy: 'dividend-management-view',
    industry: 'industry-strategy',
    personal: 'position-manager',
    changelog: 'changelog-view',
  };

  const formatMoney = value => `¥${Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const findStockCodeByName = name => {
    const normalizedName = String(name ?? '').trim();
    if (!normalizedName) return '';
    const exactMatch = [...holdings, ...trackingItems].find(item => item.name === normalizedName && item.code);
    if (exactMatch) return exactMatch.code;
    if (STOCK_CODE_ALIASES[normalizedName]) return STOCK_CODE_ALIASES[normalizedName];
    const reportHref = STOCK_REPORT_LINKS[normalizeStockName(normalizedName)];
    const secid = reportSummaryCache.get(reportHref)?.data?.secid;
    return /^[01]\.\d{6}$/.test(secid ?? '') ? secid.slice(2) : '';
  };

  const trackingCodeRequests = new Map();
  const fillTrackingCodeFromName = async (force = false) => {
    const form = document.getElementById('tracking-form');
    const codeInput = form.elements.code;
    const name = form.elements.name.value.trim();
    if (!force && codeInput.value.trim()) return;
    const status = document.getElementById('tracking-form-status');
    codeInput.value = findStockCodeByName(name);
    status.textContent = '';
    if (codeInput.value || !name) return;
    if (!isLocalProxyLocation()) {
      status.textContent = '股票名称查询需要通过“启动面板.cmd”打开看板，或手动填写代码。';
      return;
    }
    status.textContent = '正在查询股票基础信息…';
    if (!trackingCodeRequests.has(name)) {
      const request = (async () => {
        try {
          const response = await fetch(todoActionUrl(`/api/stock-lookup?name=${encodeURIComponent(name)}`), {
            cache: 'no-store', signal: AbortSignal.timeout(15000),
          });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.source || `HTTP ${response.status}`);
          return { data: payload.data };
        } catch (error) {
          return { error: error.name === 'TimeoutError' ? '查询超时' : error.message };
        } finally {
          trackingCodeRequests.delete(name);
        }
      })();
      trackingCodeRequests.set(name, request);
    }
    const result = await trackingCodeRequests.get(name);
    if (form.elements.name.value.trim() !== name || codeInput.value.trim()) return;
    const match = result.data?.match;
    if (match?.name === name && /^\d{6}$/.test(match.code)) {
      codeInput.value = match.code;
      status.textContent = `已匹配：${match.name}（${match.code}）。`;
    } else if (result.error) {
      status.textContent = `代码查询失败：${result.error}。可手动填写或稍后重试。`;
    } else {
      const candidates = result.data?.candidates ?? [];
      status.textContent = candidates.length
        ? `请填写完整名称：${candidates.map(item => `${item.name}（${item.code}）`).join('、')}。`
        : '未找到对应的 A 股公司，请核对完整名称或手动填写代码。';
    }
  };

  const savePortfolio = () => {
    portfolioVersion += 1;
    const payload = { holdings, trackingItems };
    storage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(payload));
    if (isLocalProxyLocation()) {
      fetch('/api/portfolio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  };

  const closeReviewDiary = () => {
    setMotionVisibility(document.getElementById('review-diary-modal'), false);
  };

  const closeMarginBalanceModal = () => {
    setMotionVisibility(document.getElementById('margin-balance-modal'), false);
  };

  const loadMarginBuyPoints = async () => {
    const end = new Date();
    const start = new Date(end);
    start.setFullYear(start.getFullYear() - 1);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    try {
      const cached = JSON.parse(storage.getItem(MARGIN_BALANCE_CACHE_STORAGE_KEY) ?? 'null');
      if (
        cached?.startDate === startDate
        && cached?.endDate === endDate
        && Array.isArray(cached.points)
        && Date.now() - Number(cached.savedAt) < MARGIN_BALANCE_CACHE_MAX_AGE_MS
      ) {
        return { points: cached.points, startDate, endDate, cached: true };
      }
    } catch {
      storage.removeItem(MARGIN_BALANCE_CACHE_STORAGE_KEY);
    }
    const payload = await fetchJson(
      buildLocalProxyUrl('/api/margin', { start_date: startDate, end_date: endDate }),
      requestTimeout(),
    );
    const points = marketMarginBalancePoints(payload);
    if (points.length) {
      storage.setItem(MARGIN_BALANCE_CACHE_STORAGE_KEY, JSON.stringify({
        startDate,
        endDate,
        savedAt: Date.now(),
        points,
      }));
    }
    return { points, startDate, endDate, cached: false };
  };

  const refreshRiskMarginChart = async () => {
    const chart = document.getElementById('risk-margin-chart');
    if (!chart) return;
    chart.innerHTML = '<div class="margin-chart-empty">正在读取近一年融资余额。</div>';
    if (!isLocalProxyLocation()) {
      chart.innerHTML = '<div class="margin-chart-empty">请通过“启动面板.cmd”打开面板后查看融资余额。</div>';
      return;
    }
    try {
      const { points } = await loadMarginBuyPoints();
      chart.innerHTML = renderMarginBalanceChart(points);
    } catch {
      chart.innerHTML = '<div class="margin-chart-empty">融资余额读取失败，请检查 Tushare token 或稍后重试。</div>';
    }
  };

  const openMarginBalanceModal = async () => {
    const modal = document.getElementById('margin-balance-modal');
    const status = document.getElementById('margin-balance-modal-status');
    const body = document.getElementById('margin-balance-modal-body');
    setMotionVisibility(modal, true);
    body.innerHTML = '<div class="margin-chart-empty">正在读取最近一年融资余额。</div>';
    if (!isLocalProxyLocation()) {
      status.textContent = '请通过“启动面板.cmd”打开面板后查看融资余额。';
      body.innerHTML = '<div class="margin-chart-empty">本地代理未连接，无法读取 Tushare 融资数据。</div>';
      return;
    }
    try {
      const rangeEnd = new Date().toISOString().slice(0, 10);
      const rangeStart = new Date();
      rangeStart.setFullYear(rangeStart.getFullYear() - 1);
      status.textContent = `正在读取 ${rangeStart.toISOString().slice(0, 10)} 至 ${rangeEnd} 的融资余额。`;
      const { points, cached } = await loadMarginBuyPoints();
      body.innerHTML = renderMarginBalanceChart(points);
      status.textContent = points.length
        ? `${cached ? '已使用缓存' : '已读取'} ${points.length} 个交易日；口径为 Tushare margin 的 rzye（融资余额）。`
        : '未获取到最近一年融资余额。';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const staleProxy = /HTTP 400/.test(message);
      status.textContent = staleProxy
        ? '融资余额读取失败：本地面板服务版本过旧，请关闭旧面板后重新双击“启动面板.cmd”。'
        : `融资余额读取失败：${message}。`;
      body.innerHTML = staleProxy
        ? '<div class="margin-chart-empty">当前代理仍按旧参数处理 /api/margin。重启面板服务后会切换到 Tushare 近一年数据接口。</div>'
        : '<div class="margin-chart-empty">读取失败，请检查 Tushare token 或稍后重试。</div>';
    }
  };

  const openReviewDiary = item => {
    const modal = document.getElementById('review-diary-modal');
    const form = document.getElementById('review-diary-form');
    form.reset();
    form.elements.trackingTarget.innerHTML = '';
    form.elements.trackingId.value = item.id;
    document.getElementById('review-diary-target-field').hidden = true;
    document.getElementById('review-diary-title').textContent = `复盘日记：${item.name}`;
    const status = document.getElementById('review-diary-status');
    status.className = 'diary-status';
    status.textContent = '提交后会自动写入今天日期，并按标的保存为独立文件。';
    setMotionVisibility(modal, true);
    form.elements.content.focus();
  };

  const reviewDiaryTargets = () => [REVIEW_DIARY_MARKET_TARGET, ...trackingItems];

  const openNewReviewDiary = () => {
    const modal = document.getElementById('review-diary-modal');
    const form = document.getElementById('review-diary-form');
    const targetField = document.getElementById('review-diary-target-field');
    const targets = reviewDiaryTargets();
    form.reset();
    form.elements.trackingTarget.innerHTML = targets.map(item => (
      `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name || '未命名标的')}${item.code ? `（${escapeHtml(item.code)}）` : ''}</option>`
    )).join('');
    form.elements.trackingId.value = form.elements.trackingTarget.value;
    targetField.hidden = false;
    document.getElementById('review-diary-title').textContent = '新增复盘日记';
    const diaryStatus = document.getElementById('review-diary-status');
    diaryStatus.className = 'diary-status';
    diaryStatus.textContent = '提交后会自动写入今天日期，并按标的保存为独立文件。';
    setMotionVisibility(modal, true);
    form.elements.trackingTarget.focus();
  };

  const saveReviewDiary = async item => {
    if (reviewDiarySaving) return;
    const form = document.getElementById('review-diary-form');
    const status = document.getElementById('review-diary-status');
    const submitButton = form.querySelector('button[type="submit"]');
    const content = form.elements.content.value.trim();
    if (!content) {
      status.className = 'diary-status is-error';
      status.textContent = '先写一点复盘内容再保存。';
      return;
    }
    if (!isLocalProxyLocation()) {
      status.className = 'diary-status is-error';
      status.textContent = '请通过“启动面板.cmd”打开本地面板后保存，直接打开 HTML 不能写入文件。';
      return;
    }
    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(() => controller.abort(), REVIEW_DIARY_SAVE_TIMEOUT_MS);
    reviewDiarySaving = true;
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = '正在保存';
    }
    status.className = 'diary-status';
    status.textContent = '正在保存…';
    try {
      const response = await fetch('/api/review-diary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          trackingId: item.id,
          code: item.code,
          name: item.name,
          status: item.status,
          content,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      status.className = 'diary-status is-saved';
      status.textContent = `已保存到 ${payload.path}`;
      form.elements.content.value = '';
      reviewDiariesLoaded = false;
      reviewDiaryCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      refreshReviewDiaries();
      setTimeout(closeReviewDiary, 650);
    } catch (error) {
      status.className = 'diary-status is-error';
      status.textContent = error?.name === 'AbortError'
        ? '保存超时：请确认本地面板服务仍在运行，然后再试一次。'
        : `保存失败：${error instanceof Error ? error.message : String(error)}`;
    } finally {
      globalThis.clearTimeout(timeoutId);
      reviewDiarySaving = false;
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = '保存日记';
      }
    }
  };

  const reviewDiaryHref = item => {
    const path = String(item.path ?? '')
      .replace(/^\/+/, '')
      .replace(/^workbench\/targets\/(.+-复盘日记\.md)$/u, 'workbench/journal/$1');
    return path
      ? `obsidian://open?vault=${encodeURIComponent(OBSIDIAN_VAULT_NAME)}&file=${encodeURIComponent(path)}`
      : item.obsidianUrl || '#';
  };

  const reviewDiaryDateKey = date => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const reviewDiaryEntryItems = items => items.flatMap(item => {
    if (Array.isArray(item.entries) && item.entries.length) {
      return item.entries.map(entry => ({
        ...entry,
        name: entry.name || item.name,
        code: entry.code || item.code,
        path: entry.path || item.path,
        obsidianUrl: entry.obsidianUrl || item.obsidianUrl,
        entryCount: item.entryCount,
      }));
    }
    return item.latestDate ? [{
      name: item.name,
      code: item.code,
      date: item.latestDate,
      time: item.latestTime,
      status: item.latestStatus,
      excerpt: item.excerpt,
      path: item.path,
      obsidianUrl: item.obsidianUrl,
      entryCount: item.entryCount,
    }] : [];
  }).sort((left, right) => `${right.date || ''} ${right.time || ''} ${right.name || ''}`.localeCompare(`${left.date || ''} ${left.time || ''} ${left.name || ''}`, 'zh-Hans-CN'));

  const reviewDiaryCalendarItems = entries => {
    const groups = new Map();
    for (const entry of entries) {
      const key = [entry.date || '', entry.path || '', entry.code || '', entry.name || ''].join('\u0001');
      const existing = groups.get(key);
      if (existing) {
        existing.dailyEntryCount += 1;
        continue;
      }
      groups.set(key, { ...entry, dailyEntryCount: 1 });
    }
    return [...groups.values()];
  };

  const renderReviewDiaries = (items = reviewDiaryItems) => {
    reviewDiaryItems = Array.isArray(items) ? items : [];
    const list = document.getElementById('review-diary-list');
    const empty = document.getElementById('review-diary-empty');
    const title = document.getElementById('review-diary-calendar-title');
    const count = document.getElementById('review-diary-calendar-count');
    if (!list || !empty) return;
    const firstOfMonth = new Date(reviewDiaryCalendarMonth.getFullYear(), reviewDiaryCalendarMonth.getMonth(), 1);
    const monthStart = reviewDiaryDateKey(firstOfMonth);
    const monthEnd = reviewDiaryDateKey(new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth() + 1, 0));
    const entries = reviewDiaryEntryItems(reviewDiaryItems);
    const monthEntries = entries.filter(entry => entry.date && entry.date >= monthStart && entry.date <= monthEnd);
    const monthCalendarItems = reviewDiaryCalendarItems(monthEntries);
    const entriesByDate = new Map();
    const entryCountByDate = new Map();
    for (const entry of monthEntries) {
      entryCountByDate.set(entry.date, (entryCountByDate.get(entry.date) ?? 0) + 1);
    }
    for (const entry of monthCalendarItems) {
      if (!entriesByDate.has(entry.date)) entriesByDate.set(entry.date, []);
      entriesByDate.get(entry.date).push(entry);
    }
    const gridStart = new Date(firstOfMonth);
    gridStart.setDate(firstOfMonth.getDate() - ((firstOfMonth.getDay() + 6) % 7));
    const todayKey = reviewDiaryDateKey(new Date());
    const weekdayHtml = REVIEW_DIARY_WEEKDAYS.map(day => `<div class="review-diary-weekday">${escapeHtml(day)}</div>`).join('');
    const dayHtml = Array.from({ length: 42 }, (_, index) => {
      const cellDate = new Date(gridStart);
      cellDate.setDate(gridStart.getDate() + index);
      const dateKey = reviewDiaryDateKey(cellDate);
      const dayEntries = entriesByDate.get(dateKey) ?? [];
      const dayEntryCount = entryCountByDate.get(dateKey) ?? 0;
      const className = [
        'review-diary-day',
        cellDate.getMonth() === firstOfMonth.getMonth() ? '' : 'is-other-month',
        dateKey === todayKey ? 'is-today' : '',
        dayEntries.length ? 'has-entries' : '',
      ].filter(Boolean).join(' ');
      const entryHtml = dayEntries.slice(0, 3).map(entry => {
        const meta = [entry.time, entry.status].filter(Boolean).join(' · ');
        const label = `打开日记：${entry.name || '未命名标的'} ${entry.date}${entry.dailyEntryCount > 1 ? `，共 ${entry.dailyEntryCount} 条复盘` : ''}`;
        return `<a class="review-diary-calendar-entry" href="${escapeHtml(reviewDiaryHref(entry))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(label)}">
          <span class="review-diary-calendar-entry-head">
            <strong>${escapeHtml(entry.name || '未命名标的')}</strong>
            ${entry.dailyEntryCount > 1 ? `<em>${entry.dailyEntryCount} 条</em>` : ''}
          </span>
          ${meta ? `<span>${escapeHtml(meta)}</span>` : ''}
          <small>${escapeHtml(entry.excerpt || '打开日记查看全文')}</small>
        </a>`;
      }).join('');
      const overflow = dayEntries.length > 3 ? `<span class="review-diary-calendar-more">另有 ${dayEntries.length - 3} 条</span>` : '';
      return `<div class="${className}">
        <div class="review-diary-day-top">
          <span class="review-diary-day-number">${cellDate.getDate()}</span>
          ${dayEntryCount ? `<span class="review-diary-day-count">${dayEntryCount} 条</span>` : ''}
        </div>
        ${entryHtml}${overflow}
      </div>`;
    }).join('');
    list.innerHTML = `${weekdayHtml}${dayHtml}`;
    if (title) title.textContent = `${REVIEW_DIARY_MONTH_LABELS[firstOfMonth.getMonth()]} ${firstOfMonth.getFullYear()}`;
    if (count) count.textContent = `本月 ${monthEntries.length} 条复盘`;
    empty.hidden = entries.length > 0;
    return { totalEntries: entries.length, monthEntries: monthEntries.length };
  };

  const refreshReviewDiaries = async () => {
    const status = document.getElementById('review-diary-page-status');
    const refresh = document.getElementById('refresh-review-diaries');
    if (!status || !refresh) return;
    if (!isLocalProxyLocation()) {
      status.className = 'review-diary-page-status is-error';
      status.textContent = '请通过“启动面板.cmd”打开面板后查看本机复盘日记。';
      renderReviewDiaries([]);
      return;
    }
    refresh.disabled = true;
    refresh.textContent = '读取中…';
    status.className = 'review-diary-page-status';
    status.textContent = '正在读取本机复盘日记…';
    try {
      const response = await fetch('/api/review-diaries', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      const items = Array.isArray(payload.items) ? payload.items : [];
      const summary = renderReviewDiaries(items);
      reviewDiariesLoaded = true;
      const entryCount = Number(payload.entryCount) || summary?.totalEntries || 0;
      status.textContent = entryCount ? `共 ${entryCount} 条复盘，覆盖 ${items.length} 个标的，按月历展示。` : '尚未保存复盘日记。';
    } catch (error) {
      status.className = 'review-diary-page-status is-error';
      status.textContent = `复盘日记读取失败：${error instanceof Error ? error.message : String(error)}。`;
      renderReviewDiaries([]);
    } finally {
      refresh.disabled = false;
      refresh.textContent = '刷新日记';
    }
  };

  const loadProxyPortfolio = async () => {
    if (!isLocalProxyLocation()) return;
    const requestVersion = portfolioVersion;
    try {
      const response = await fetch('/api/portfolio', { cache: 'no-store' });
      if (!response.ok) return;
      const payload = await response.json();
      const proxyPortfolio = normalizePortfolioPayload(payload);
      if (!shouldApplyPortfolioLoad(requestVersion, portfolioVersion)) return;
      if (!proxyPortfolio.holdings.length && !proxyPortfolio.trackingItems.length && (holdings.length || trackingItems.length)) {
        savePortfolio();
        return;
      }
      holdings = proxyPortfolio.holdings;
      trackingItems = proxyPortfolio.trackingItems;
      storage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify({ holdings, trackingItems }));
      renderHoldings();
      renderTrackingItems();
      hydrateIndustryReportRows();
    } catch {
      // Browser storage remains the explicit fallback when the local file endpoint is unavailable.
    }
  };

  const resetHoldingForm = () => {
    const form = document.getElementById('holding-form');
    if (!form) return;
    form.reset();
    form.elements.id.value = '';
    form.elements.status.value = '持有';
    document.getElementById('holding-form-title').textContent = '新增持仓';
    document.getElementById('cancel-holding-edit').hidden = true;
  };

  const openTrackingForm = () => {
    const form = document.getElementById('tracking-form');
    form.hidden = false;
    document.getElementById('cancel-tracking-edit').hidden = false;
    form.scrollIntoView(motionScrollOptions(form, { block: 'start' }));
  };

  const resetTrackingForm = () => {
    const form = document.getElementById('tracking-form');
    form.reset();
    form.elements.id.value = '';
    form.elements.status.value = '观察';
    const status = document.getElementById('tracking-form-status');
    status.textContent = '';
    status.className = 'tracking-form-status';
    document.getElementById('tracking-form-title').textContent = '新增跟踪';
    document.getElementById('cancel-tracking-edit').hidden = true;
    form.hidden = true;
  };

  const renderHoldings = () => {
    const tableBody = document.getElementById('holdings-table-body');
    if (!tableBody) return;
    const summary = summarizeHoldings(holdings);
    document.getElementById('holding-count').textContent = String(summary.items.length);
    document.getElementById('portfolio-cost').textContent = formatMoney(summary.costValue);
    document.getElementById('portfolio-market-value').textContent = formatMoney(summary.marketValue);
    document.getElementById('portfolio-profit').textContent = formatMoney(summary.profit);
    document.getElementById('portfolio-profit-rate').textContent = `${summary.profitRate.toFixed(2)}%`;
    const profitCard = document.getElementById('portfolio-profit-card');
    profitCard.classList.toggle('is-profit', summary.profit > 0);
    profitCard.classList.toggle('is-loss', summary.profit < 0);
    document.getElementById('holdings-empty').hidden = summary.items.length > 0;
    document.getElementById('holdings-updated').textContent = summary.items.length
      ? `最近记录 ${new Date(Math.max(...summary.items.map(item => item.updatedAt))).toLocaleString('zh-CN', { hour12: false })}`
      : '尚未记录';

    tableBody.innerHTML = summary.items.map(item => `<tr>
      <td class="holding-name"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.code)}</small></td>
      <td>${item.quantity.toLocaleString('zh-CN')}</td>
      <td>${formatMoney(item.cost)} / ${formatMoney(item.price)}</td>
      <td>${formatMoney(item.marketValue)}</td>
      <td class="holding-profit ${item.profit > 0 ? 'is-profit' : item.profit < 0 ? 'is-loss' : ''}">${formatMoney(item.profit)}<br>${item.profitRate.toFixed(2)}%</td>
      <td>${item.weight.toFixed(2)}%</td>
      <td><div class="holding-row-actions"><button type="button" data-action="edit" data-id="${escapeHtml(item.id)}">编辑</button><button type="button" data-action="delete" data-id="${escapeHtml(item.id)}">删除</button></div></td>
    </tr>`).join('');
  };

  const renderTrackingAllocation = items => {
    const allocation = summarizeTrackingAllocation(items, holdings);
    const chart = document.getElementById('tracking-allocation-chart');
    const legend = document.getElementById('tracking-allocation-legend');
    let cursor = 0;
    const segments = allocation
      .filter(item => item.percent > 0)
      .map(item => {
        const start = cursor;
        cursor += item.percent;
        return `${item.color} ${start.toFixed(3)}% ${cursor.toFixed(3)}%`;
      });
    chart.style.background = segments.length
      ? `conic-gradient(${segments.join(', ')})`
      : 'conic-gradient(#dfe6eb 0% 100%)';
    chart.innerHTML = `<div class="allocation-center"><small>资产配比</small><strong>${segments.length ? '100%' : '0%'}</strong></div>${allocation.map(item => {
      const angle = (allocation.slice(0, allocation.indexOf(item)).reduce((sum, entry) => sum + entry.percent, 0) + item.percent / 2) / 100 * 360 - 90;
      const radius = 39;
      const left = 50 + Math.cos(angle * Math.PI / 180) * radius;
      const top = 50 + Math.sin(angle * Math.PI / 180) * radius;
      return item.percent > 0
        ? `<span class="allocation-chart-label" style="left:${left.toFixed(2)}%;top:${top.toFixed(2)}%">${item.label}<b>${item.percent.toFixed(0)}%</b></span>`
        : '';
    }).join('')}`;
    legend.innerHTML = allocation.map(item => `<div class="allocation-legend-row">
      <span class="allocation-color" style="background:${item.color}"></span>
      <div class="allocation-legend-copy">
        <strong>${item.label}</strong>
        <div class="allocation-targets">${item.targets.length
          ? item.targets.map(target => `<span><em>${escapeHtml(target.name)}</em><b>${target.percent.toFixed(0)}%</b></span>`).join('')
          : '<span><em>暂无持有标的</em><b>0%</b></span>'}</div>
      </div>
      <b>${item.percent.toFixed(0)}%</b>
    </div>`).join('');
    return allocation.some(item => item.percent > 0);
  };

  async function loadTrackingQuote(secid) {
    if (!isLocalProxyLocation() || !secid) return null;
    const previous = trackingQuoteCache.get(secid);
    trackingQuoteCache.set(secid, { status: 'loading', quote: previous?.quote ?? null, updatedAt: previous?.updatedAt ?? null });
    try {
      const quoteResponse = await fetch(`/api/stock-quote?secid=${encodeURIComponent(secid)}`, { cache: 'no-store' });
      if (!quoteResponse.ok) throw new Error(`HTTP ${quoteResponse.status}`);
      const payload = await quoteResponse.json();
      if (!payload?.data || !Number.isFinite(payload.data.price)) throw new Error('Invalid quote payload');
      const entry = { status: 'loaded', quote: payload.data, proxySource: payload.proxySource, updatedAt: Date.now() };
      trackingQuoteCache.set(secid, entry);
      return entry.quote;
    } catch {
      trackingQuoteCache.set(secid, { status: 'error', quote: previous?.quote ?? null, updatedAt: previous?.updatedAt ?? null });
      return previous?.quote ?? null;
    }
  }

  async function loadTrackingClosePerformance(secid) {
    if (!isLocalProxyLocation() || !secid) return null;
    const previous = trackingClosePerformanceCache.get(secid);
    trackingClosePerformanceCache.set(secid, { status: 'loading', data: previous?.data ?? null, updatedAt: previous?.updatedAt ?? null });
    try {
      const response = await fetch(`/api/stock-close-performance?secid=${encodeURIComponent(secid)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload?.data || !Number.isFinite(payload.data.latestClose)) throw new Error('Invalid close performance payload');
      const entry = { status: 'loaded', data: payload.data, proxySource: payload.proxySource, updatedAt: Date.now() };
      trackingClosePerformanceCache.set(secid, entry);
      return entry.data;
    } catch {
      trackingClosePerformanceCache.set(secid, { status: 'error', data: previous?.data ?? null, updatedAt: previous?.updatedAt ?? null });
      return previous?.data ?? null;
    }
  }

  async function refreshTrackingQuotes() {
    if (!isLocalProxyLocation()) return;
    const secids = new Set();
    for (const item of summarizeTrackingItems(trackingItems).items) {
      const reportHref = reportLinkForTrackingItem(item);
      const report = reportHref ? reportSummaryCache.get(reportHref)?.data ?? {} : {};
      const secid = secidForTrackingItem(item, report);
      if (secid) secids.add(secid);
    }
    if (!secids.size) return;
    await Promise.all([...secids].flatMap(secid => [loadTrackingQuote(secid), loadTrackingClosePerformance(secid)]));
    renderTrackingItems();
  }

  async function refreshTrackingReports() {
    const button = document.getElementById('refresh-tracking-reports');
    if (!button) return;
    const idleLabel = button.textContent;
    if (!trackingItems.length) {
      button.textContent = '暂无标的';
      setTimeout(() => { button.textContent = idleLabel; }, 1400);
      return;
    }
    if (!isLocalProxyLocation()) {
      button.textContent = '需启动面板';
      setTimeout(() => { button.textContent = idleLabel; }, 1800);
      return;
    }
    button.disabled = true;
    button.textContent = '更新中…';
    try {
      const response = await fetch('/api/tracking-rerender-reports', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      console.info('tracking report rerender result', payload);
      const updatedCount = Array.isArray(payload.updated) ? payload.updated.length : 0;
      const skippedCount = (Array.isArray(payload.skipped) ? payload.skipped.length : 0)
        + (Array.isArray(payload.failed) ? payload.failed.length : 0);
      reportSummaryCache.clear();
      threeFactorSummaryCache.clear();
      renderTrackingItems();
      refreshTrackingQuotes();
      button.textContent = skippedCount ? `已更新 ${updatedCount} 份` : '已全部更新';
    } catch (error) {
      console.error('tracking report rerender failed', error);
      button.textContent = '更新失败，看日志';
    } finally {
      setTimeout(() => {
        button.disabled = false;
        button.textContent = idleLabel;
      }, 1800);
    }
  }

  function hydrateIndustryReportRows(section = null) {
    const root = section ?? document.querySelector('.view[data-shell-content="industry"].is-active');
    if (!root) return;
    root.querySelectorAll('.industry-report').forEach(row => {
      const sourceHref = row.dataset.reportHref ?? '';
      const sourceTitle = row.dataset.reportTitle ?? '';
      const sourceLabel = row.dataset.reportLabel ?? '';
      const sourceTime = row.dataset.reportTime ?? '';
      const sourceDirectory = row.dataset.sourceDirectory ?? '';
      const equityReportHref = row.dataset.equityReportHref ?? '';
      const fundFlowHref = row.dataset.fundFlowHref ?? '';
      const name = row.dataset.stockName || sourceTitle;
      const lookupItem = { name, code: stockCodeForTrackingItem({ name }) };
      const primaryReportHref = equityReportHref || reportLinkForTrackingItem(lookupItem) || sourceHref;
      const threeFactorReportHref = row.dataset.threeFactorHref || threeFactorReportLinkForTrackingItem(lookupItem);
      let reportEntry = primaryReportHref ? reportSummaryCache.get(primaryReportHref) : null;
      if (primaryReportHref && !reportEntry) {
        reportEntry = { status: 'loading' };
        reportSummaryCache.set(primaryReportHref, reportEntry);
        loadReportSummary(primaryReportHref);
      }
      let threeFactorEntry = threeFactorReportHref ? threeFactorSummaryCache.get(threeFactorReportHref) : null;
      if (threeFactorReportHref && !threeFactorEntry) {
        threeFactorEntry = { status: 'loading' };
        threeFactorSummaryCache.set(threeFactorReportHref, threeFactorEntry);
        loadThreeFactorSummary(threeFactorReportHref);
      }
      const report = reportEntry?.data ?? {};
      const secid = secidForTrackingItem(lookupItem, report);
      let quoteEntry = secid ? trackingQuoteCache.get(secid) : null;
      if (secid && isLocalProxyLocation() && !quoteEntry) {
        quoteEntry = { status: 'loading' };
        trackingQuoteCache.set(secid, quoteEntry);
        loadTrackingQuote(secid).then(() => hydrateIndustryReportRows(root));
      }
      let closePerformanceEntry = secid ? trackingClosePerformanceCache.get(secid) : null;
      if (secid && isLocalProxyLocation() && !closePerformanceEntry) {
        closePerformanceEntry = { status: 'loading' };
        trackingClosePerformanceCache.set(secid, closePerformanceEntry);
        loadTrackingClosePerformance(secid).then(() => hydrateIndustryReportRows(root));
      }
      const liveQuote = quoteEntry?.quote ?? reportEntry?.quote;
      const riskReward = trackingRiskRewardForQuote({ valueRange: report.valueRange, livePrice: liveQuote?.price });
      const signal = trackingSignalForQuote({
        valueRange: report.valueRange,
        livePrice: liveQuote?.price,
        riskRewardRatio: riskReward.ratio,
      });
      const signalLabel = signal.addStars > 0 ? '★'.repeat(signal.addStars) : signal.reducible ? '可减' : '—';
      const intraday = liveQuote
        ? `${liveQuote.price.toFixed(2)} 元`
        : quoteEntry?.status === 'loading' ? '读取中…' : isLocalProxyLocation() ? '未获取到' : '需启动面板';
      const closePerformanceHtml = Number.isFinite(closePerformanceEntry?.data?.latestClose)
        ? `<div class="tracking-close-performance"><small>近一周 ${Number.isFinite(closePerformanceEntry.data.weekChangePercent) ? `${closePerformanceEntry.data.weekChangePercent >= 0 ? '+' : ''}${formatNumber(closePerformanceEntry.data.weekChangePercent, 2)}%` : '—'}</small></div>`
        : escapeHtml(closePerformanceEntry?.status === 'loading' ? '读取中…' : isLocalProxyLocation() ? '未获取到' : '需启动面板');
      const factorItems = [
        ['格局', threeFactorEntry?.data?.competition],
        ['流动性', threeFactorEntry?.data?.liquidity],
        ['情绪', threeFactorEntry?.data?.emotion],
      ].filter(([, factor]) => factor?.value);
      const threeFactorSummaryHtml = factorItems.length
        ? `<small>${factorItems.map(([label, factor]) => `<span class="${threeFactorToneClass(factor.tone)}"><b>${escapeHtml(label)}</b>${escapeHtml(factor.value)}</span>`).join('')}</small>`
        : `<small class="tracking-three-factor-state">${escapeHtml(threeFactorEntry?.status === 'loading' ? '读取研报…' : '未获取到')}</small>`;
      const threeFactorHtml = threeFactorReportHref
        ? `<div class="tracking-three-factor">${threeFactorSummaryHtml}<a href="${escapeHtml(threeFactorReportHref)}" target="_blank" rel="noopener noreferrer">三要素研报</a></div>`
        : '未关联';
      const pricingDeviation = report.pricingDeviation
        || (reportEntry?.status === 'loading' ? '读取研报…' : '未获取到');
      const fundFlowHtml = fundFlowHref
        ? `<div class="tracking-report-links"><a class="industry-report-link" href="${escapeHtml(fundFlowHref)}" target="_blank" rel="noopener noreferrer">资金面分析</a></div>`
        : '<span class="tracking-three-factor-state">未关联</span>';
      const fundamentalText = report.fundamental
        || (reportEntry?.status === 'loading' ? '读取研报…' : primaryReportHref ? '研报未提供基本面状态' : '未关联研报');
      const fundamentalHtml = `<div class="tracking-fundamental-status ${fundamentalStatusToneClass(fundamentalText)}"><span>${escapeHtml(fundamentalText)}</span>${primaryReportHref ? `<a class="industry-report-link" href="${escapeHtml(primaryReportHref)}" target="_blank" rel="noopener noreferrer">个股研报</a>` : ''}</div>`;
      row.innerHTML = `
        <td class="tracking-target"><strong><a class="industry-report-link" href="${escapeHtml(primaryReportHref || sourceHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a></strong><small>${escapeHtml(sourceTitle)}</small></td>
        <td>${renderValuationListCell(report, reportEntry?.status === 'loading' ? '读取研报…' : '未获取到')}</td>
        <td><span class="tracking-pricing-deviation ${pricingDeviationToneClass(pricingDeviation)}">${escapeHtml(pricingDeviation)}</span></td>
        <td>${escapeHtml(intraday)}</td>
        <td>${closePerformanceHtml}</td>
        <td>${threeFactorHtml}</td>
        <td>${fundFlowHtml}</td>
        <td>${fundamentalHtml}<small class="tracking-updated">${escapeHtml(report.sourceUpdated ? `研报：${report.sourceUpdated}` : `${sourceLabel} · ${sourceTime}`)}<br>${escapeHtml(`来源目录：${sourceDirectory}`)}</small></td>
        <td>${escapeHtml(signalLabel)}</td>`;
    });
    applyIndustryFilter(root);
  }

  const renderTrackingItems = () => {
    const summary = summarizeTrackingItems(trackingItems);
    const enrichedItems = summary.items.map((item, index) => {
      const reportHref = reportLinkForTrackingItem(item);
      const threeFactorReportHref = threeFactorReportLinkForTrackingItem(item);
      let reportEntry = reportHref ? reportSummaryCache.get(reportHref) : null;
      if (reportHref && !reportEntry) {
        reportEntry = { status: 'loading' };
        reportSummaryCache.set(reportHref, reportEntry);
        loadReportSummary(reportHref);
      }
      let threeFactorEntry = threeFactorReportHref ? threeFactorSummaryCache.get(threeFactorReportHref) : null;
      if (threeFactorReportHref && !threeFactorEntry) {
        threeFactorEntry = { status: 'loading' };
        threeFactorSummaryCache.set(threeFactorReportHref, threeFactorEntry);
        loadThreeFactorSummary(threeFactorReportHref);
      }
      const report = reportEntry?.data ?? {};
      const secid = secidForTrackingItem(item, report);
      let quoteEntry = secid ? trackingQuoteCache.get(secid) : null;
      if (secid && isLocalProxyLocation() && !quoteEntry) {
        quoteEntry = { status: 'loading' };
        trackingQuoteCache.set(secid, quoteEntry);
        loadTrackingQuote(secid).then(() => renderTrackingItems());
      }
      let closePerformanceEntry = secid ? trackingClosePerformanceCache.get(secid) : null;
      if (secid && isLocalProxyLocation() && !closePerformanceEntry) {
        closePerformanceEntry = { status: 'loading' };
        trackingClosePerformanceCache.set(secid, closePerformanceEntry);
        loadTrackingClosePerformance(secid).then(() => renderTrackingItems());
      }
      const liveQuote = quoteEntry?.quote ?? reportEntry?.quote;
      const riskReward = trackingRiskRewardForQuote({
        valueRange: report.valueRange,
        livePrice: liveQuote?.price,
      });
      const signal = trackingSignalForQuote({
        valueRange: report.valueRange,
        livePrice: liveQuote?.price,
        riskRewardRatio: riskReward.ratio,
      });
      return {
        item,
        index,
        reportHref,
        threeFactorReportHref,
        threeFactorEntry,
        reportEntry,
        report,
        quoteEntry,
        closePerformanceEntry,
        liveQuote,
        signal,
        riskReward,
        leftEdgeDistance: trackingLeftEdgeDistance({
          valueRange: report.valueRange,
          livePrice: liveQuote?.price,
        }),
      };
    });
    const filteredItems = enrichedItems.filter(({ item, signal }) => {
      if (trackingStatusFilter === 'all') return true;
      if (trackingStatusFilter === 'addable') return signal.addStars > 0;
      if (trackingStatusFilter === 'reducible') return signal.reducible;
      return item.status === trackingStatusFilter;
    });
    const visibleItems = (() => {
      if (trackingSortMode === 'near-left') {
        return [...filteredItems].sort((left, right) =>
          right.riskReward.sortValue - left.riskReward.sortValue
          || right.item.updatedAt - left.item.updatedAt
          || left.index - right.index
        );
      }
      if (['close-desc', 'close-asc', 'midpoint-desc', 'midpoint-asc'].includes(trackingSortMode)) {
        const direction = trackingSortMode.endsWith('-asc') ? 1 : -1;
        const sortByMidpoint = trackingSortMode.startsWith('midpoint-');
        return [...filteredItems].sort((left, right) => {
          const leftValue = sortByMidpoint ? trackingPriceToMidpoint(left.liveQuote?.price, left.report.midpoint)
            : Number.isFinite(left.closePerformanceEntry?.data?.weekChangePercent)
            ? left.closePerformanceEntry.data.weekChangePercent
            : null;
          const rightValue = sortByMidpoint ? trackingPriceToMidpoint(right.liveQuote?.price, right.report.midpoint)
            : Number.isFinite(right.closePerformanceEntry?.data?.weekChangePercent)
            ? right.closePerformanceEntry.data.weekChangePercent
            : null;
          if (leftValue === null && rightValue === null) return left.index - right.index;
          if (leftValue === null) return 1;
          if (rightValue === null) return -1;
          return (leftValue - rightValue) * direction || left.index - right.index;
        });
      }
      return filteredItems;
    })();
    const hasAllocation = renderTrackingAllocation(summary.items);
    const closeDates = visibleItems
      .map(({ closePerformanceEntry }) => closePerformanceEntry?.data?.tradeDate)
      .filter(Boolean)
      .sort();
    const trackingCloseDate = document.getElementById('tracking-close-date');
    if (trackingCloseDate) {
      trackingCloseDate.textContent = closeDates.length ? `${closeDates.at(-1)}收盘` : '';
    }
    const renderTrackingRow = ({ item, reportHref, threeFactorReportHref, threeFactorEntry, reportEntry, report, quoteEntry, closePerformanceEntry, liveQuote, signal, riskReward }) => {
      const signalLabel = signal.addStars > 0
        ? '★'.repeat(signal.addStars)
        : signal.reducible ? '可减' : '—';
      const intraday = liveQuote
        ? `${liveQuote.price.toFixed(2)} 元`
        : '';
      const closePerformanceHtml = Number.isFinite(closePerformanceEntry?.data?.latestClose)
        ? `<div class="tracking-close-performance"><small>近一周 ${Number.isFinite(closePerformanceEntry.data.weekChangePercent) ? `${closePerformanceEntry.data.weekChangePercent >= 0 ? '+' : ''}${formatNumber(closePerformanceEntry.data.weekChangePercent, 2)}%` : '—'}</small></div>`
        : escapeHtml(closePerformanceEntry?.status === 'loading' ? '读取中…' : '未获取到');
      const nameHtml = reportHref
        ? `<a href="${escapeHtml(reportHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.name)}</a>`
        : escapeHtml(item.name);
      const reportLinksHtml = reportHref
        ? `<a href="${escapeHtml(reportHref)}" target="_blank" rel="noopener noreferrer">个股研报</a>`
        : '';
      const threeFactor = threeFactorEntry?.data ?? {};
      const factorItems = [
        ['格局', threeFactor.competition],
        ['流动性', threeFactor.liquidity],
        ['情绪', threeFactor.emotion],
      ].filter(([, factor]) => factor?.value);
      const threeFactorSummaryHtml = factorItems.length
        ? `<small>${factorItems.map(([label, factor]) => `<span class="${threeFactorToneClass(factor.tone)}"><b>${escapeHtml(label)}</b>${escapeHtml(factor.value)}</span>`).join('')}</small>`
        : `<small class="tracking-three-factor-state">${escapeHtml(threeFactorEntry?.status === 'loading' ? '读取研报…' : '未获取到')}</small>`;
      const threeFactorHtml = threeFactorReportHref
        ? `<div class="tracking-three-factor">${threeFactorSummaryHtml}<a href="${escapeHtml(threeFactorReportHref)}" target="_blank" rel="noopener noreferrer">三要素研报</a></div>`
        : '未关联';
      const pricingDeviation = report.pricingDeviation
        || (reportEntry?.status === 'loading' ? '读取研报…' : '未获取到');
      const pricingDeviationHtml = `<span class="tracking-pricing-deviation ${pricingDeviationToneClass(pricingDeviation)}">${escapeHtml(pricingDeviation)}</span>`;
      const midpointRatio = trackingPriceToMidpoint(liveQuote?.price, report.midpoint);
      const priceToMidpoint = midpointRatio !== null
        ? `${(midpointRatio * 100).toFixed(1)}%`
        : '—';
      const fundamentalText = report.fundamental
        || (reportEntry?.status === 'loading' ? '读取研报…' : reportHref ? '研报未提供基本面状态' : '未关联研报');
      const fundamentalHtml = `<div class="tracking-fundamental-status ${fundamentalStatusToneClass(fundamentalText)}"><span>${escapeHtml(fundamentalText)}</span>${reportLinksHtml}</div>`;
      return `<tr data-tracking-id="${escapeHtml(item.id)}"${reportHref ? ` data-report-href="${escapeHtml(reportHref)}"` : ''}>
      <td class="tracking-target"><strong>${nameHtml}</strong><small>${escapeHtml(item.code || report.secid || '未填代码')}</small><span class="tracker-status">${escapeHtml(item.status)}</span><div class="tracker-row-actions"><button type="button" data-action="edit-tracking" aria-label="编辑 ${escapeHtml(item.name)}">编辑</button><button type="button" data-action="delete-tracking" aria-label="删除 ${escapeHtml(item.name)}">删除</button></div></td>
      <td>${renderValuationListCell(report, item.thesis || (reportEntry?.status === 'loading' ? '读取研报…' : '未获取到'))}</td>
      <td><div class="tracking-pricing-summary">${pricingDeviationHtml}<strong>${escapeHtml(intraday)}</strong></div></td>
      <td class="tracking-price-to-midpoint">${priceToMidpoint}</td>
      <td>${closePerformanceHtml}</td>
      <td>${threeFactorHtml}</td>
      <td>${fundamentalHtml}<small class="tracking-updated">${escapeHtml(report.sourceUpdated ? `研报：${report.sourceUpdated}` : `记录：${new Date(item.updatedAt).toLocaleString('zh-CN', { hour12: false })}`)}</small></td>
      <td><button class="review-diary-button" type="button" data-action="review-diary">复盘日记</button></td>
      <td>${escapeHtml(signalLabel)}</td>
    </tr>`;
    };
    const groupedRows = () => {
      const groupMetas = [...ALLOCATION_CATEGORIES, UNCATEGORIZED_ALLOCATION_CATEGORY];
      return groupMetas.map(group => {
        const groupItems = visibleItems.filter(({ reportHref }) =>
          (allocationCategoryForReport(reportHref) || UNCATEGORIZED_ALLOCATION_CATEGORY.key) === group.key
        );
        if (!groupItems.length) return '';
        return `<tr class="tracking-group-row"><th colspan="9" style="--group-color:${group.color}"><div class="tracking-group-head"><span>${escapeHtml(group.label)}</span><small>${groupItems.length} 个标的</small></div></th></tr>${groupItems.map(renderTrackingRow).join('')}`;
      }).join('');
    };
    const closeSortButton = document.getElementById('tracking-sort-close-performance');
    const midpointSortButton = document.getElementById('tracking-sort-price-to-midpoint');
    if (midpointSortButton) {
      midpointSortButton.classList.toggle('is-active', trackingSortMode.startsWith('midpoint-'));
      midpointSortButton.classList.toggle('is-desc', trackingSortMode === 'midpoint-desc');
      midpointSortButton.classList.toggle('is-asc', trackingSortMode === 'midpoint-asc');
      midpointSortButton.setAttribute('aria-pressed', String(trackingSortMode.startsWith('midpoint-')));
    }
    if (closeSortButton) {
      closeSortButton.classList.toggle('is-active', trackingSortMode === 'close-desc' || trackingSortMode === 'close-asc');
      closeSortButton.classList.toggle('is-desc', trackingSortMode === 'close-desc');
      closeSortButton.classList.toggle('is-asc', trackingSortMode === 'close-asc');
      closeSortButton.setAttribute('aria-pressed', String(trackingSortMode === 'close-desc' || trackingSortMode === 'close-asc'));
    }
    const allocationModeButton = document.getElementById('tracking-allocation-mode');
    if (allocationModeButton) {
      allocationModeButton.classList.toggle('is-active', trackingAllocationMode);
      allocationModeButton.setAttribute('aria-pressed', String(trackingAllocationMode));
    }
    document.getElementById('tracking-count').textContent = String(summary.count);
    document.getElementById('tracking-holding-count').textContent = String(summary.countByStatus['持有']);
    document.getElementById('tracking-watch-count').textContent = String(summary.countByStatus['观察']);
    document.getElementById('tracking-updated').textContent = summary.latestUpdatedAt
      ? new Date(summary.latestUpdatedAt).toLocaleDateString('zh-CN')
      : '尚未记录';
    const allocationView = document.getElementById('tracking-allocation-view');
    allocationView.hidden = !trackingAllocationMode;
    allocationView.classList.toggle('is-collapsed', trackingAllocationCollapsed);
    const allocationCollapseButton = document.getElementById('tracking-allocation-collapse');
    if (allocationCollapseButton) {
      allocationCollapseButton.setAttribute('aria-expanded', String(!trackingAllocationCollapsed));
      document.getElementById('tracking-allocation-collapse-label').textContent = trackingAllocationCollapsed ? '展开' : '收起';
    }
    document.querySelector('#holding-tracker .tracking-table-wrap').hidden = false;
    const empty = document.getElementById('holding-tracker-empty');
    empty.textContent = trackingAllocationMode && !hasAllocation && !visibleItems.length
      ? '还没有可计算的持有配比。先把跟踪项设为持有，或保留本机持仓数据。'
      : '还没有跟踪标的。先在左侧新增一条观察记录。';
    empty.hidden = visibleItems.length > 0;
    document.getElementById('holding-tracker-list').innerHTML = trackingAllocationMode
      ? groupedRows()
      : visibleItems.map(renderTrackingRow).join('');
  };

  async function loadReportSummary(reportHref) {
    try {
      const response = await fetch(reportHref, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      const data = parseReportSummary(html);
      reportSummaryCache.set(reportHref, { status: 'loaded', data });
      if (data.secid && isLocalProxyLocation()) {
        try {
          const quoteResponse = await fetch(`/api/stock-quote?secid=${encodeURIComponent(data.secid)}`, { cache: 'no-store' });
          if (quoteResponse.ok) {
            const payload = await quoteResponse.json();
            if (payload?.data && Number.isFinite(payload.data.price)) {
              reportSummaryCache.set(reportHref, { status: 'loaded', data, quote: payload.data });
            }
          }
        } catch {
          reportSummaryCache.set(reportHref, { status: 'loaded', data });
        }
      }
    } catch {
      reportSummaryCache.set(reportHref, { status: 'error', data: {} });
    }
    renderTrackingItems();
    hydrateIndustryReportRows();
  }

  async function loadThreeFactorSummary(reportHref) {
    try {
      const response = await fetch(reportHref, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = parseThreeFactorSummary(await response.text());
      threeFactorSummaryCache.set(reportHref, { status: 'loaded', data });
    } catch {
      threeFactorSummaryCache.set(reportHref, { status: 'error', data: {} });
    }
    renderTrackingItems();
    hydrateIndustryReportRows();
  }

  async function refreshDividendIndexHistory(force = false) {
    if (!isLocalProxyLocation() || dividendIndexLoading || (!force && Date.now() - dividendIndexLoadedAt < 60_000)) return;
    dividendIndexLoading = true;
    dividendIndexLoadedAt = Date.now();
    state.dividendIndexStatus = 'loading';
    state.dividendIndexError = '';
    state.dividendCalendarLiveState = { ...state.dividendCalendarLiveState, status: 'loading', error: '' };
    render();
    try {
      const result = await loadDividendLiveReturns({ snapshot: state.dividendReturnHistory, baseHistory: state.dividendIndexHistory });
      // A full-history request may finish while the live request is in flight.
      state.dividendIndexHistory = mergeDividendIndexHistory(state.dividendIndexHistory, result.indexHistory);
      state.dividendReturnHistory = result.history;
      if (result.monthlyQuote && (!state.dividendMonthlyQuote || result.monthlyQuote.data?.quoteTimestamp >= state.dividendMonthlyQuote.data?.quoteTimestamp)) state.dividendMonthlyQuote = result.monthlyQuote;
      state.dividendMonthlyQuoteError = result.warnings.join('；');
      state.dividendCalendarLiveState = { status: 'loaded', warnings: result.warnings, fetchedAt: result.fetchedAt };
      for (const row of result.history.rows) dividendMonthlyHistory.delete(dividendMonthKey(row));
      state.dividendIndexStatus = 'loaded';
    } catch (error) {
      state.dividendIndexStatus = 'error';
      state.dividendIndexError = error instanceof Error ? error.message : String(error);
      state.dividendMonthlyQuoteError = `报价更新失败：${state.dividendIndexError}`;
      state.dividendCalendarLiveState = { ...state.dividendCalendarLiveState, status: 'error', error: state.dividendIndexError };
    } finally {
      dividendIndexLoading = false;
    }
    render();
  }

  async function refreshDividendSignalFromSource() {
    if (!isLocalProxyLocation()) return null;
    if (dividendMetricsLoading) return state.dividendSignal;
    if (Date.now() - dividendSignalLoadedAt < 15_000) return state.dividendSignal;
    dividendSignalLoadedAt = Date.now();
    const request = ++dividendSignalRequest;
    try {
      let signal;
      let signalPayload = null;
      try {
        const response = await fetch('/api/dividend-signal?code=000922', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const view = dividendViewFromData(await response.json());
        if (request !== dividendSignalRequest) return state.dividendSignal;
        state.dividendSignal = view.signal;
        state.dividendSignalError = dividendMetricsError;
        state.dividendPayload = view.payload;
        state.dividendYieldHistory = view.yieldHistory;
        state.dividendIndexHistory = mergeDividendIndexHistory(view.indexHistory, state.dividendIndexHistory);
        state.dividendIndexHistoryMeta = view.indexHistoryMeta ?? state.dividendIndexHistoryMeta;
        render();
        return view.signal;
      } catch { /* An older local service can still expose the existing signal file. */ }
      try {
        const scored = await fetch(CSI_DIVIDEND_SCORE_SOURCE_URL, { cache: 'no-store' });
        if (!scored.ok) throw new Error(`HTTP ${scored.status}`);
        const payload = await scored.json();
        signal = signalFromDividendPayload(payload);
        signalPayload = payload;
      } catch {
      const response = await fetch(CSI_DIVIDEND_SIGNAL_SOURCE_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const markdown = await response.text();
      signal = parseDividendSignalMarkdown(markdown);
      }
      if (!signal) throw new Error('Invalid dividend signal markdown');
      if (request !== dividendSignalRequest) return state.dividendSignal;
      state.dividendPayload = signalPayload;
      state.dividendSignal = signal;
      state.dividendSignalError = dividendMetricsError;
      render();
      return signal;
    } catch (error) {
      if (request !== dividendSignalRequest) return state.dividendSignal;
      state.dividendSignalError = `股息率与国债更新失败：${error.message ?? error}。${state.dividendSignal ? '保留最近记录，请以各自日期为准。' : '暂无可用记录。'}`;
      render();
      return null;
    }
  }

  const renderMarketSources = (derived = deriveDashboard(state.snapshot, state.windowYears)) => {
    const content = document.getElementById('market-source-content');
    if (content) content.innerHTML = renderMarketSourceDetails(state, derived);
  };

  let vxnCloses = new Map(VXN_DAILY_SNAPSHOT);
  let vxnRanks = vxnHistoricalPercentiles(VXN_DAILY_SNAPSHOT);
  let renderedVxnRanks, renderedNasdaqIndicator, renderedCloseHistory, activeEnhancement, renderedEnhancement;
  let temperatureConfig = NDX_TEMPERATURE_DEFAULTS, renderedTemperatureConfig;
  function renderSignalChart() {
    updateRotationComparison();
    const qqqIndicators = document.getElementById('qqq-weekly-rsi');
    const retracement = document.getElementById('qqq-retracement');
    const closeHistory = retracement.ndxWave?.rows;
    if (renderedEnhancement !== activeEnhancement || renderedNasdaqIndicator !== state.nasdaq100 || renderedTemperatureConfig !== temperatureConfig || renderedCloseHistory !== closeHistory || renderedVxnRanks !== vxnRanks) {
      const expanded = new Set([...qqqIndicators.querySelectorAll('details[open][data-dividend-disclosure]')]
        .map(node => node.dataset.dividendDisclosure));
      qqqIndicators.innerHTML = renderQqqWeeklyIndicator(state.nasdaq100, {temperatureConfig, vxnRanks, vxnCloses, enhancement:activeEnhancement, closeHistory, indexSource:retracement.ndxHistory?.source});
      qqqIndicators.querySelectorAll('details[data-dividend-disclosure]').forEach(node => {
        node.open = expanded.has(node.dataset.dividendDisclosure);
      });
      renderedVxnRanks = vxnRanks;
      renderedEnhancement = activeEnhancement;
      renderedCloseHistory = closeHistory;
      renderedTemperatureConfig = temperatureConfig;
      renderedNasdaqIndicator = state.nasdaq100;
    }
  }
  document.addEventListener('qqq-strategy-rules-loaded', ({detail}) => {
    if (!detail || JSON.stringify(activeEnhancement) === JSON.stringify(detail.activeEnhancement)) return;
    activeEnhancement = detail.activeEnhancement;
    renderSignalChart();
  });
  document.addEventListener('ndx-temperature-config', event => {
    temperatureConfig = event.detail;
    renderSignalChart();
  });
  const render = () => {
    const derived = deriveDashboard(state.snapshot, state.windowYears);
    renderMarketSources(derived);
    temperatureController?.setSignal(state.dividendSignal,state.dividendSignalError);
    renderDerived(derived, state.youzhiyouxingTemperature, state.nasdaq100, state.dividendSignal, { strategy: dividendDraftStrategy, storageNotice: dividendStorageNotice, yieldHistory: state.dividendYieldHistory, indexHistory: state.dividendIndexHistory, indexStatus: state.dividendIndexStatus, indexError: state.dividendIndexError, monthlyQuote: state.dividendMonthlyQuote, monthlyQuoteError: state.dividendMonthlyQuoteError, indexHistoryMeta: state.dividendIndexHistoryMeta, returnHistory: state.dividendReturnHistory, annualError: state.dividendAnnualHistoryError, calendarLiveState: state.dividendCalendarLiveState, dailyOptions: { ready: Boolean(dividendDailySettings), notice: dividendDailyNotice } });
    if (document.querySelector('#dividend-history-view.is-active')) void ensureDividendDrawdown();
    updateDividendParameterValidation();
    renderAlternateDividendInstrument();
    renderTaskMonitor(state.dividendIndexHistory);
    updateQqqRetracement(document.getElementById('qqq-retracement'),state.nasdaqEtf,state.nasdaq100,document.getElementById('qqq-fib-editor'),NDX_DAILY_SNAPSHOT,document.getElementById('qqq-rate-scenarios'),derived.usTreasury10y,domain(state.snapshot,'damodaranErp'),vxnRanks,vxnCloses,domain(state.snapshot,'fedPolicyTarget'));
    monetaryCycle.update(document.getElementById('qqq-retracement').ndxWave.rows, state.nasdaq100, domain(state.snapshot,'fedPolicyTarget'));
    renderSignalChart();
    document.querySelectorAll('[data-window]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.window) === state.windowYears)));
  };

  async function refreshDividendMetrics(force = false) {
    if (!isLocalProxyLocation()) {
      dividendMetricsNotice = '请通过本地面板启动服务更新股息率与国债；当前显示已保存值。';
      renderAlternateDividendInstrument();
      return null;
    }
    if (dividendMetricsLoading || !force && Date.now() - dividendMetricsCheckedAt < 15 * 60_000) return state.dividendSignal;
    dividendMetricsLoading = true;
    dividendMetricsNotice = '正在通过AKShare采集股息率与国债，完成后保存到现有Excel…';
    const request = ++dividendSignalRequest;
    renderAlternateDividendInstrument();
    try {
      const response = await fetch('/api/dividend-metrics/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }), signal: AbortSignal.timeout(55_000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      if (result.metrics?.status !== 'success') throw new Error('采集或Excel保存未得到成功确认');
      const view = dividendViewFromData(result.view);
      if (request !== dividendSignalRequest) return state.dividendSignal;
      state.dividendSignal = view.signal;
      state.dividendPayload = view.payload;
      state.dividendYieldHistory = view.yieldHistory;
      state.dividendIndexHistory = mergeDividendIndexHistory(view.indexHistory, state.dividendIndexHistory);
      state.dividendIndexHistoryMeta = view.indexHistoryMeta ?? state.dividendIndexHistoryMeta;
      state.dividendSignalError = '';
      dividendSignalLoadedAt = Date.now();
      dividendMetricsCheckedAt = Date.now();
      dividendMetricsError = '';
      const stamp = new Date(result.metrics.checkedAt);
      const checked = Number.isFinite(stamp.getTime()) ? stamp.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '时间待核对';
      dividendMetricsNotice = `AKShare · ${result.metrics.message || '已保存到现有Excel'} · 核对时间 ${checked}${result.metrics.cacheHit ? '（15分钟内缓存）' : ''}`;
      render();
      return view.signal;
    } catch (error) {
      dividendMetricsCheckedAt = Date.now() - 14 * 60_000;
      dividendMetricsError = `股息率与国债采集／保存失败：${error.message}。保留最近记录及其日期，可点击“刷新数据”重试。`;
      state.dividendSignalError = dividendMetricsError;
      dividendMetricsNotice = '';
      return null;
    } finally {
      dividendMetricsLoading = false;
      renderAlternateDividendInstrument();
    }
  }

  function renderCurrentDividendSummary() {
    const market = calculateDividendPriceRsi(spData?.daily ?? [], { indexCode: '515450', unit: '元',
      monthlyQuote: spMonthlyQuote, monthlyQuoteError: spMonthlyQuoteError,
      unadjustedHistory: spData?.unadjustedDaily, distributions: spData?.distributions });
    renderDividendCurrentSummaryFromStorage(document.getElementById('dividend-current-summary'), dividendPlanController?.getData() ?? { signals: [] },
      { loading: spLoading, error: spError || spData?.sourceStatus?.error, job: dividendDailyJob, market, temperature: temperatureController?.getSnapshot() },
      document.getElementById('dividend-signal-card'));
  }
  document.addEventListener('dividend-temperature-changed',renderCurrentDividendSummary);
  window.addEventListener('dividend-plan-changed', renderCurrentDividendSummary);
  window.addEventListener('storage', renderCurrentDividendSummary);

  async function readSavedDividendDashboard() {
    const result = await fetchJson(buildLocalProxyUrl('/api/dividend-dashboard'), requestTimeout());
    const view = dividendViewFromData(result.view);
    if (!dividendMetricsLoading) {
      state.dividendSignal = view.signal;
      state.dividendPayload = view.payload;
      state.dividendYieldHistory = view.yieldHistory;
      state.dividendIndexHistory = mergeDividendIndexHistory(view.indexHistory, state.dividendIndexHistory);
      state.dividendIndexHistoryMeta = view.indexHistoryMeta ?? state.dividendIndexHistoryMeta;
      dividendMetricsNotice = result.metrics?.checkedAt ? `AKShare · 已保存到现有Excel · 核对时间 ${result.metrics.checkedAt.replace('T', ' ').slice(0, 19)}` : '显示最近保存的数据';
      if (result.metrics?.status === 'failed') dividendMetricsError = `股息率与国债更新失败：${result.metrics.error || '请查看任务记录'}`;
      else if (result.metrics?.status === 'success') dividendMetricsError = '';
      state.dividendSignalError = dividendMetricsError;
    }
    dividendDailyJob = result.job;
    return normalizeDividendInstrumentData(result.etf, '515450');
  }

  function renderAlternateDividendInstrument(forceGrowth = false) {
    updateRotationComparison();
    updateDividendTrend(spData?.daily, state.dividendYieldHistory, state.dividendSignal, {
      loading:spLoading, error:spError || spData?.sourceStatus?.error, signalError:state.dividendSignalError,
    });
    updateDividendGrowth(forceGrowth);
    temperatureController?.setInstrument(spData,{loading:spLoading,error:spError});
    temperatureController?.setSignal(state.dividendSignal,state.dividendSignalError);
    renderInstrumentPickers();
    dividendPlanController?.setData(spData?.daily ?? SP_DIVIDEND_BOOTSTRAP?.daily ?? [], { loading: spLoading, error: spError || spData?.sourceStatus.error });
    dividendMonthlyBacktest.setData(spData?.daily ?? [], { loading: spLoading, error: spError || spData?.sourceStatus.error });
    renderCurrentDividendSummary();
    const market = document.getElementById('dividend-price-dashboard');
    const expanded = new Set([...market.querySelectorAll('details[open][data-dividend-disclosure]')].map(node => node.dataset.dividendDisclosure));
    market.innerHTML = renderDividendMarketIndicators(spData?.daily ?? [], {
      namespace: 'spdividend', indexName: '南方红利低波50ETF', indexCode: '515450', unit: '元', decimals: 3,
      csiSignal: state.dividendSignal ?? null, csiSignalError: state.dividendSignalError,
      csiRefreshNotice: dividendMetricsNotice, csiRefreshing: dividendMetricsLoading,
      monthlyQuote: spMonthlyQuote, monthlyQuoteError: spMonthlyQuoteError, unadjustedHistory: spData?.unadjustedDaily, distributions: spData?.distributions,
      indexSource: spData?.source || '已保存ETF前复权日线', indexFetchedAt: spData?.fetchedAt,
      indexStatus: spError || spData?.sourceStatus.error ? 'error' : spLoading ? 'loading' : 'snapshot',
      indexError: spError || spData?.sourceStatus.error,
    });
    market.querySelectorAll('[data-dividend-disclosure]').forEach(node => { node.open = expanded.has(node.dataset.dividendDisclosure); });
    if (selectedDividendInstrument === '000922') return;
    const model = spDividendModel(spData, spStrategy, { value: state.dividendSignal?.bond10yYield, date: state.dividendSignal?.bondDate });
    document.querySelector('[data-dividend-alternate-content="view"]').innerHTML = renderSpDividendIndexView(model, { calendar: spCalendar, error: spError, loading: spLoading });
    const management = document.querySelector('[data-dividend-alternate-content="management"]');
    if (!management.contains(document.activeElement) || !document.activeElement?.matches('[data-sp-param]')) {
      management.innerHTML = renderSpDividendManagement(model, spNotice, spBacktest);
    }
    document.querySelector('[data-dividend-alternate-content="monitor"]').innerHTML = renderSpDividendMonitor(spData, { error: spError, loading: spLoading });
  }

  async function refreshAlternateDividendInstrument(force = false, poll = false) {
    if (spLoading || (!force && !poll && Date.now() - spLoadedAt < 60_000)) return;
    spLoading = true;
    spError = '';
    spMonthlyQuoteError = '';
    renderAlternateDividendInstrument();
    try {
      const [daily, quote] = await Promise.allSettled([
        !force && isLocalProxyLocation() ? readSavedDividendDashboard() : loadDividendInstrumentData('515450'),
        isLocalProxyLocation() ? fetchJson(buildLocalProxyUrl('/api/stock-quote', { secid: '1.515450' }), requestTimeout()) : Promise.reject(new Error('请通过本地面板读取参考报价')),
      ]);
      if (quote.status === 'fulfilled') {
        const next = quote.value?.data;
        if (next?.code !== '515450' || !Number.isFinite(next.price) || next.price <= 0 || !Number.isFinite(next.quoteTimestamp)
            || next.quoteTimestamp <= 0 || next.quoteTimestamp * 1000 > Date.now() + 60_000) spMonthlyQuoteError = '报价代码、价格或时间无效，保留已有值及时间。';
        else if (!spMonthlyQuote || next.quoteTimestamp >= spMonthlyQuote.data?.quoteTimestamp) spMonthlyQuote = quote.value;
        else spMonthlyQuoteError = '报价时间早于上次结果，保留原报价时间。';
      } else spMonthlyQuoteError = `报价更新失败：${quote.reason.message ?? quote.reason}；保留已有值及时间。`;
      if (daily.status === 'rejected') throw daily.reason;
      spData = daily.value;
      spBacktest = null;
    } catch (error) { spError = `515450 ETF资料读取失败：${error.message}；保留已核验的资料。`; }
    finally {
      spLoading = false;
      spLoadedAt = Date.now();
      renderAlternateDividendInstrument(force);
    }
  }

  document.addEventListener('change', event => {
    const select = event.target.closest('[data-dividend-instrument-select]');
    if (select) {
      selectedDividendInstrument = dividendInstrument(select.value).id;
      try { instrumentStorage.setItem(DIVIDEND_INSTRUMENT_STORAGE_KEY, selectedDividendInstrument); }
      catch { spNotice = '浏览器存储不可用，标的选择仅保留本次会话。'; }
      render();
      if (selectedDividendInstrument === '515450') void refreshAlternateDividendInstrument();
      else { dividendTaskRendered = ''; renderTaskMonitor(); void refreshDividendIndexHistory(); }
      select.focus();
      return;
    }
    const year = event.target.closest('[data-spdividend-calendar-year]');
    if (year) { spCalendar.year = year.value; renderAlternateDividendInstrument(); }
  });
  document.addEventListener('input', event => {
    const input = event.target.closest('[data-sp-param]');
    if (!input || input.readOnly) return;
    const keys = input.dataset.spParam.split('.');
    let target = spStrategy;
    for (const key of keys.slice(0, -1)) target = target[key];
    target[keys.at(-1)] = input.value === '' ? NaN : Number(input.value);
    const errors = validateDividendStrategy(spStrategy);
    const container = input.closest('[data-dividend-alternate-content]');
    container.querySelector('[data-sp-settings-notice]').textContent = errors.length ? errors.map(error => error.message).join('；') : '本标的参数已修改，尚未保存。';
    container.querySelector('[data-sp-save]').disabled = errors.length > 0;
    container.querySelectorAll('[data-sp-backtest]').forEach(button => button.disabled = errors.length > 0 || !spData?.records.length || !spData?.daily.length || hasIncompleteSpHistory(spData));
    spBacktest = null;
  });
  document.addEventListener('click', event => {
    if (selectedDividendInstrument !== '515450') return;
    if (event.target.closest('[data-sp-source-refresh]')) { void refreshAlternateDividendInstrument(true); return; }
    if (event.target.closest('[data-sp-reset], [data-sp-undo]')) {
      spStrategy = event.target.closest('[data-sp-reset]') ? structuredClone(DIVIDEND_DEFAULT_STRATEGY) : readInstrumentStrategy(instrumentStorage, '515450');
      spBacktest = null; renderAlternateDividendInstrument(); return;
    }
    if (event.target.closest('[data-sp-save]')) {
      try { saveInstrumentStrategy(instrumentStorage, '515450', spStrategy); spNotice = '已保存515450 ETF独立参数。'; }
      catch (error) { spNotice = `保存失败：${error.message}`; }
      renderAlternateDividendInstrument();
      return;
    }
    if (event.target.closest('[data-sp-backtest]')) {
      try {
        if (hasIncompleteSpHistory(spData)) throw new Error('不完整行情不能用于完整历史回测');
        spBacktest = runDividendBacktest({ records: spData.records, tradingDates: spData.daily.map(point => point.date) }, spData.daily, spStrategy);
        spNotice = '本标的回测完成；使用515450 ETF历史输入及前复权日线。';
      } catch (error) { spBacktest = null; spNotice = `回测未完成：${error.message}`; }
      renderAlternateDividendInstrument();
      return;
    }
    const metric = event.target.closest('[data-spdividend-calendar-metric]');
    const mode = event.target.closest('[data-spdividend-calendar-mode]');
    const step = event.target.closest('[data-spdividend-calendar-step]');
    const year = event.target.closest('[data-spdividend-year]');
    if (metric) spCalendar.metric = metric.dataset.spdividendCalendarMetric;
    else if (mode) spCalendar.mode = mode.dataset.spdividendCalendarMode;
    else if (step && !step.disabled) spCalendar.year = Number(document.querySelector('[data-spdividend-calendar-year]')?.value) + Number(step.dataset.spdividendCalendarStep);
    else if (year) { spCalendar.year = year.dataset.spdividendYear; spCalendar.mode = 'month'; }
    else return;
    renderAlternateDividendInstrument();
  });

  const loadYouzhiyouxingTemperature = async () => {
    if (!isLocalProxyLocation()) {
      state.youzhiyouxingTemperature = {
        status: 'missing',
        error: '稳定联网请双击“启动面板.cmd”。',
        sourceUrl: YOUZHIYOUXING_TEMPERATURE_URL,
      };
      render();
      return;
    }
    state.youzhiyouxingTemperature = { status: 'loading', sourceUrl: YOUZHIYOUXING_TEMPERATURE_URL };
    render();
    try {
      const response = await fetch('/api/youzhiyouxing-temperature', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      state.youzhiyouxingTemperature = {
        status: 'latest',
        data: payload.data,
        proxySource: payload.proxySource,
        sourceUrl: payload.data?.sourceUrl ?? YOUZHIYOUXING_TEMPERATURE_URL,
      };
    } catch (error) {
      state.youzhiyouxingTemperature = {
        status: 'missing',
        error: `有知有行温度计读取失败：${error instanceof Error ? error.message : String(error)}`,
        sourceUrl: YOUZHIYOUXING_TEMPERATURE_URL,
      };
    }
    render();
  };

  const fetchNasdaq100 = async () => {
    const previousData = state.nasdaq100.data;
    if (!isLocalProxyLocation()) {
      state.nasdaq100 = {
        status: 'missing', data: previousData,
        error: '稳定联网请双击“启动面板.cmd”。',
        sourceUrl: NASDAQ100_SOURCE_URL,
      };
      render();
      return;
    }
    state.nasdaq100 = { status: 'loading', data: previousData, sourceUrl: NASDAQ100_SOURCE_URL };
    render();
    try {
      const response = await fetch('/api/nasdaq100', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      state.nasdaq100 = {
        status: 'latest',
        data: payload.data,
        proxySource: payload.proxySource,
        sourceUrl: payload.data?.sourceUrl ?? NASDAQ100_SOURCE_URL,
      };
    } catch (error) {
      state.nasdaq100 = {
        status: 'missing', data: previousData,
        error: `纳斯达克100读取失败：${error instanceof Error ? error.message : String(error)}`,
        sourceUrl: NASDAQ100_SOURCE_URL,
      };
    }
    render();
  };

  let loadedVxnDaily = VXN_DAILY_SNAPSHOT;
  let vxnPending, vxnLastAttempt = -Infinity;
  const fetchVxnHistory = async () => {
    if (!isLocalProxyLocation()) return;
    const setVxnStatus = message => document.querySelectorAll('[data-ndx-vxn-status]').forEach(node => { node.textContent = message; });
    try {
      const response = await fetch('/api/vxn-history', {cache:'no-store', signal:AbortSignal.timeout(30_000)});
      if (!response.ok) throw new Error('VXN HTTP ' + response.status);
      const data = await response.json();
      if (data.symbol !== 'VXN' || !data.daily?.length) throw new Error('VXN 收盘数据缺失');
      setVxnStatus(data.warning || '');
      if (loadedVxnDaily.length === data.daily.length && data.daily.every(([date, close], i) =>
        loadedVxnDaily[i][0] === date && loadedVxnDaily[i][1] === close)) return;
      vxnCloses = new Map(data.daily);
      vxnRanks = vxnHistoricalPercentiles(data.daily);
      loadedVxnDaily = data.daily;
      render();
    } catch {
      setVxnStatus('VXN 更新失败，已保留原有记录。');
    }
  };
  const refreshVxnHistory = () => {
    vxnLastAttempt = Date.now();
    vxnPending ??= fetchVxnHistory().finally(() => { vxnPending = null; });
    return vxnPending;
  };
  const checkVisibleVxn = () => {
    if (document.hidden || !isLocalProxyLocation() || Date.now() - vxnLastAttempt < 5 * 60_000) return;
    // Same-day home cache can restore newer index closes than the embedded VXN series.
    const date = document.getElementById('qqq-retracement').ndxWave?.current?.date;
    const missingHomeRank = date && !vxnRanks.has(date) && document.querySelector('#market-summary.is-active');
    if (missingHomeRank || document.querySelector('#nasdaq-grid-view.is-active #nasdaq-signals-panel:not([hidden])')) {
      void refreshVxnHistory();
    }
  };
  let nasdaq100Pending;
  const loadNasdaq100 = () => {
    nasdaq100Pending ??= Promise.all([fetchNasdaq100(), refreshVxnHistory()]).finally(() => { nasdaq100Pending = null; });
    return nasdaq100Pending;
  };

  let marketTurnoverLoading = false;
  let marketTurnoverData = state.marketTurnover.data ?? null;
  const turnoverCard = document.getElementById('market-turnover-card');
  const turnoverController = initMarketTurnoverCard(turnoverCard, () => state.marketTurnover);
  const loadMarketTurnover = async () => {
    if (marketTurnoverLoading) return;
    marketTurnoverLoading = true;
    state.marketTurnover = { status: 'loading', data: marketTurnoverData };
    turnoverController.render();
    renderMarketSources();
    try {
      if (!isLocalProxyLocation()) throw new Error('请通过本地看板服务读取');
      const response = await fetch(buildLocalProxyUrl('/api/market-turnover'), { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
      const payload = await response.json();
      if (!response.ok) throw new Error(marketTurnoverRequestError(payload, response.status));
      marketTurnoverData = parseMarketTurnover(payload);
      state.marketTurnover = { status: 'latest', data: marketTurnoverData };
    } catch (error) {
      state.marketTurnover = { status: 'missing', data: marketTurnoverData, error: error instanceof Error ? error.message : String(error) };
    } finally {
      marketTurnoverLoading = false;
      turnoverController.render();
      renderMarketSources();
    }
  };
  document.getElementById('liquidity-refresh').addEventListener('click', loadMarketTurnover);
  const broadEtfController = initBroadEtf(document.getElementById('broad-etf-card'));
  const etfRatioController = initEtfRatio(document.getElementById('broad-etf-ratio-card'));
  const loadBroadEtfPanels = async (force=false) => {
    await broadEtfController.load(force);
    await etfRatioController.load(force);
  };
  document.getElementById('liquidity-refresh').addEventListener('click', () => loadBroadEtfPanels(true));


  const loadNasdaqEtfDaily = createQqqDailyLoader('159941', () => storage);
  let nasdaqEtfLoading = false;
  const loadNasdaqEtf = async () => {
    if (nasdaqEtfLoading) return;
    nasdaqEtfLoading = true;
    const previousData = state.nasdaqEtf.data;
    state.nasdaqEtf = { status: 'loading', data: previousData };
    render();
    try {
      if (!isLocalProxyLocation()) throw new Error('请通过本地看板服务读取 ETF 行情');
      const data = await loadNasdaqEtfDaily(async () => {
        const payload = await fetchJson(buildLocalProxyUrl('/api/eastmoney-kline', { secid: '0.159941', limit: 4000 }), 60_000);
        return parseNasdaqEtfHistory(payload);
      });
      state.nasdaqEtf = { status: 'latest', data };
    } catch (error) {
      state.nasdaqEtf = { status: 'missing', data: previousData, error: `ETF 行情读取失败：${error instanceof Error ? error.message : String(error)}` };
    } finally {
      nasdaqEtfLoading = false;
      render();
    }
  };

  const refreshLive = async (domainIds = null, reportProgress = () => {}) => {
    if (state.busy) return;
    state.busy = true;
    refreshButton.disabled = true;
    refreshButton.textContent = '刷新中…';
    notice.className = 'notice';
    notice.textContent = `正在独立刷新行情、估值、国债、成交额与融资数据；失败项不会阻塞其他指标。${launcherHint}`;
    try {
      const definitions = createDefaultDomainDefinitions().filter(definition => !domainIds || domainIds.includes(definition.id));
      const labels = {
        shanghaiHistory: '上证指数', csi300History: '沪深300', csiAllHistory: '中证全指',
        csi300Stats: '估值', turnoverHistory: '成交额历史', forwardPe: '预测市盈率',
        damodaranErp: '美国月度股权风险溢价', fedPolicyTarget: '美联储政策利率', treasury: '中国国债', usTreasury10y: '美国国债', usDollarIndex: '美元指数',
        usdJpy: '美元兑日元', market: '全市场行情', margin: '融资余额',
      };
      const pending = new Set(definitions.map(definition => definition.id));
      const issues = [];
      const domains = state.snapshot.mode === 'live' ? { ...state.snapshot.domains } : {};
      for (const { id } of definitions) {
        domains[id] = { id, status: 'loading', data: null, errors: [] };
      }
      refreshButton.textContent = `刷新中 0/${definitions.length}`;
      const refreshed = await refreshDomains(definitions, {
        storage,
        now: Date.now,
        concurrency: definitions.length,
        onProgress: ({ id, result, completed, total }) => {
          pending.delete(id);
          domains[id] = result;
          reportProgress(`已核对 ${completed} / ${total} 项。\n${marketStartupResult({ mode: 'live', domains }, definitions).detail}`);
          const timedOut = result.errors.some(error => /timed out|timeout|aborted/i.test(error));
          if (timedOut || !['latest', 'snapshot'].includes(result.status)) {
            issues.push(`${labels[id] ?? id}（${timedOut ? '超时' : result.status === 'expired' ? '缓存过期' : '待验证'}）`);
          }
          state.snapshot = { mode: 'live', generatedAt: new Date().toISOString(), domains: { ...domains } };
          exampleToggle.checked = false;
          render();
          refreshButton.textContent = `刷新中 ${completed}/${total}`;
          notice.textContent = `已完成 ${completed}/${total}，结果已逐项更新。${pending.size ? `等待：${[...pending].map(key => labels[key] ?? key).join('、')}。` : ''}${issues.length ? `异常：${issues.join('、')}。` : ''}${launcherHint}`;
        },
      });
      Object.assign(domains, refreshed);
      const usableCount = Object.values(domains).filter(entry => ['latest', 'snapshot'].includes(entry.status)).length;
      state.snapshot = { mode: 'live', generatedAt: new Date().toISOString(), domains };
      exampleToggle.checked = false;
      if (!usableCount) {
        notice.className = 'notice is-error';
        notice.textContent = `刷新结束：暂无可用市场数据，缺失项保留待验证。${issues.join('、')}。${launcherHint}`;
      } else {
        notice.className = usableCount === Object.keys(domains).length ? 'notice is-live' : 'notice';
        notice.textContent = `联网刷新完成：${usableCount} / ${Object.keys(domains).length} 个数据域可用。缺失项已退出评分并重算有效权重。${issues.length ? `异常：${issues.join('、')}。` : ''}${launcherHint}`;
      }
      render();
    } catch (error) {
      notice.className = 'notice is-error';
      notice.textContent = `刷新失败：${error instanceof Error ? error.message : String(error)}。当前显示保持不变。${launcherHint}`;
    } finally {
      state.busy = false;
      refreshButton.disabled = false;
      refreshButton.textContent = '刷新数据';
    }
  };

  const closeSidebar = () => {
    document.getElementById('sidebar').classList.remove('is-open');
    document.getElementById('nav-toggle').setAttribute('aria-expanded', 'false');
  };

  const shellForButton = button =>
    button.dataset.treeDomain
    ?? button.closest('[data-tree-group]')?.dataset.treeGroup
    ?? 'thermometer';

  const labelForView = button => button?.textContent.replace(/^\d+/, '').trim() ?? '';

  const readStoredActiveView = () => {
    const [domain, savedView] = String(storage.getItem(ACTIVE_VIEW_STORAGE_KEY) ?? '').split(':');
    if (!domain || !savedView) return null;
    const { viewId } = resolveTreeNavigation(activeViewByShell, domain, savedView);
    const button = [...document.querySelectorAll('[data-view]')].find(item => item.dataset.view === menuViewFor(viewId));
    if (!button && !['nasdaq-grid-view', 'dividend-task-monitor-view', 'dividend-history-view', 'liquidity-view'].includes(viewId)) return null;
    return { domain: button ? shellForButton(button) : 'thermometer', viewId };
  };

  const applyIndustryFilter = section => {
    const activeFilter = section.querySelector('.industry-filter-tabs button.is-active')?.dataset.filter ?? 'all';
    const query = section.querySelector('.industry-search input')?.value.trim().toLocaleLowerCase('zh-CN') ?? '';
    let visibleCount = 0;
    section.querySelectorAll('.industry-research-list').forEach(list => {
      let visibleBoardCount = 0;
      list.querySelectorAll('.industry-research-item').forEach(board => {
        const filters = (board.dataset.filters ?? '').split(',').map(item => item.trim()).filter(Boolean);
        const matchesFilter = activeFilter === 'all' || filters.includes(activeFilter);
        const matchesQuery = !query || board.textContent.toLocaleLowerCase('zh-CN').includes(query);
        const visible = matchesFilter && matchesQuery;
        board.hidden = !visible;
        if (visible) visibleBoardCount += 1;
      });
      list.hidden = visibleBoardCount === 0;
      visibleCount += visibleBoardCount;
    });
    section.querySelectorAll('.industry-report-panel').forEach(panel => {
      let visibleReportCount = 0;
      panel.querySelectorAll('.industry-report').forEach(row => {
        const filters = (row.dataset.filters ?? '').split(',').map(item => item.trim()).filter(Boolean);
        const matchesFilter = activeFilter === 'all' || filters.includes(activeFilter);
        const matchesQuery = !query || row.textContent.toLocaleLowerCase('zh-CN').includes(query);
        const visible = matchesFilter && matchesQuery;
        row.hidden = !visible;
        if (visible) visibleReportCount += 1;
      });
      panel.hidden = visibleReportCount === 0;
      visibleCount += visibleReportCount;
    });
    const empty = section.querySelector('.industry-empty-results');
    if (empty) empty.hidden = visibleCount > 0;
  };

  const indexFeaturedDays = panel => [...panel.querySelectorAll('[data-featured-date]')].map(day => ({
    node: day, month: day.dataset.featuredDate.slice(0, 7),
    preview: day.querySelector('.featured-day-preview'),
    cards: [...day.querySelectorAll('[data-featured-filters]')].map(node => ({
      node, id: node.dataset.featuredId,
      title: node.querySelector('h3')?.textContent.trim() ?? '',
    })),
  }));
  const featuredReaders = [...document.querySelectorAll('[data-featured-author-panel]')]
    .map(panel => ({panel, reader:initFeaturedReader(panel), days:indexFeaturedDays(panel)}));
  const featuredTags = initFeaturedTags(document.getElementById('featured-digest'), featuredReaders);
  const applyFeaturedFilter = () => {
    for (const { panel, reader, days } of featuredReaders) {
      let visibleCount = 0;
      for (const day of days) {
        const inMonth = !panel.dataset.featuredMonth || day.month === panel.dataset.featuredMonth;
        let dayCount = 0;
        let firstTitle = '';
        let firstArticleTitle = '';
        for (const { node, id, title } of day.cards) {
          const visible = node.isConnected && !featuredDeletedIds.has(id) && inMonth;
          if (node.hidden === visible) node.hidden = !visible;
          if (visible) {
            dayCount++;
            firstTitle ||= title;
            if (!node.classList.contains('featured-summary-card')) firstArticleTitle ||= title;
          }
        }
        const previewTitle = firstArticleTitle || firstTitle;
        if (day.preview && day.preview.textContent !== previewTitle) day.preview.textContent = previewTitle;
        if (day.node.hidden === (dayCount > 0)) day.node.hidden = !dayCount;
        visibleCount += dayCount;
      }
      const empty = panel.querySelector('.featured-empty-results');
      if (empty) {
        if (empty.hidden !== !!visibleCount) empty.hidden = !!visibleCount;
        if (empty.textContent !== '该月暂无文章。') empty.textContent = '该月暂无文章。';
      }
      reader.sync();
      if (!panel.hidden) requestMotion(panel.querySelector('.featured-list'));
    }
    featuredTags.sync();
  };

  const refreshQuotes = initQuoteCollection(document.getElementById('featured-digest'), featuredReaders);
  const featuredCalendar = initFeaturedMonths(document.getElementById('featured-digest'), applyFeaturedFilter);
  const featuredSync = initFeaturedSync({root:document.getElementById('featured-digest'), readers:featuredReaders,
    calendar:featuredCalendar, applyFilter:applyFeaturedFilter, indexDays:indexFeaturedDays});

  const setTodoItemBusy = (card, busy) => {
    card?.classList.toggle('is-busy', busy);
    if (card) card.draggable = !busy;
    card?.querySelectorAll('.todo-action-button, .todo-status-button').forEach(control => {
      control.disabled = busy;
    });
  };

  const resetTodoButton = button => {
    if (!button) return;
    button.disabled = false;
    button.textContent = button.dataset.originalText ?? button.textContent;
  };

  const todoActionErrorMessage = (actionLabel, error) => {
    if (error?.name === 'AbortError') {
      return `${actionLabel}超时：本地面板服务没有响应，页面状态已恢复。请关闭旧面板后重新双击“启动面板.cmd”。`;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/HTTP 404/.test(message) && /todo item not found/.test(message)) {
      return `${actionLabel}失败：这条待办已不存在，请刷新页面。`;
    }
    if (/HTTP 404/.test(message)) {
      return `${actionLabel}失败：本地面板服务版本过旧，请关闭旧面板后重新双击“启动面板.cmd”。`;
    }
    if (/HTTP 500/.test(message)) {
      return `${actionLabel}失败：todo.json 写入失败，请稍后重试或检查本地面板服务。`;
    }
    return `${actionLabel}失败：${message || '请确认通过“启动面板.cmd”打开看板。'}`;
  };

  const todoItemChildren = quadrant => [...(quadrant?.children ?? [])].filter(child => child.classList.contains('todo-item'));

  const findTodoQuadrantElement = quadrantLabel => (
    [...document.querySelectorAll('#todo-matrix .todo-quadrant')]
      .find(quadrant => quadrant.dataset.todoQuadrant === quadrantLabel)
  );

  const setTodoQuadrantCollapsed = (quadrant, collapsed) => {
    if (!quadrant) return;
    quadrant.classList.toggle('is-collapsed', collapsed);
    const button = quadrant.querySelector('[data-action="toggle-todo-quadrant"]');
    if (!button) return;
    button.setAttribute('aria-expanded', String(!collapsed));
    button.textContent = collapsed ? '展开' : '收起';
  };

  const toggleTodoQuadrant = button => {
    const quadrant = button?.closest('.todo-quadrant');
    if (!quadrant) return;
    setTodoQuadrantCollapsed(quadrant, !quadrant.classList.contains('is-collapsed'));
  };

  const todoDateInBeijing = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());

  const todoStatusButtonLabel = status => `状态 · ${status}`;

  const todoArchiveSortKey = item => item.archivedAt || item.completedAt || item.updatedAt || item.createdAt || '';

  const renderTodoCardHtml = item => {
    const title = String(item.title ?? '').trim();
    const status = TODO_STATUSES.includes(item.status) ? item.status : TODO_STATUSES[0];
    const detail = String(item.detail ?? '').trim();
    const createdAt = item.createdAt || item.updatedAt || '';
    const createdAtText = createdAt ? `创建 ${createdAt}` : '创建时间未记录';
    return `<article class="todo-item" draggable="true" data-todo-id="${escapeHtml(item.id)}" data-todo-quadrant="${escapeHtml(item.quadrant)}" aria-label="拖动 ${escapeHtml(title)} 到其他象限">
      <div class="todo-item-kicker"><span>${escapeHtml(item.id)}</span><span class="todo-item-time">${escapeHtml(createdAtText)}</span></div>
      <div class="todo-item-head"><strong>${escapeHtml(title)}</strong></div>
      ${detail && detail !== 'User' ? `<p>${escapeHtml(detail)}</p>` : ''}
      <div class="todo-item-actions">
        <button class="todo-action-button is-status todo-status-button" type="button" data-action="cycle-todo-status" data-todo-id="${escapeHtml(item.id)}" data-todo-status="${escapeHtml(status)}" aria-label="修改 ${escapeHtml(title)} 状态">${escapeHtml(todoStatusButtonLabel(status))}</button>
        <button class="todo-action-button is-danger" type="button" data-action="delete-todo" data-todo-id="${escapeHtml(item.id)}">删除</button>
      </div>
    </article>`;
  };

  const todoItemsFromPayload = payload => {
    if (!Array.isArray(payload?.items)) return [];
    return payload.items.flatMap(item => {
      const id = String(item?.id ?? '').trim();
      const title = String(item?.title ?? '').trim();
      const quadrant = String(item?.quadrant ?? '').trim();
      if (!id || !title || !TODO_QUADRANTS.includes(quadrant)) return [];
      const status = TODO_STATUSES.includes(item.status) ? item.status : TODO_STATUSES[0];
      if (status === '已完成') return [];
      return [{
        id,
        title,
        detail: String(item.detail ?? '').trim(),
        quadrant,
        status,
        createdAt: String(item.createdAt ?? '').trim(),
        updatedAt: String(item.updatedAt ?? '').trim(),
      }];
    }).sort((left, right) => {
      const dateOrder = (right.createdAt || right.updatedAt).localeCompare(left.createdAt || left.updatedAt);
      return dateOrder || right.id.localeCompare(left.id, 'en', { numeric: true });
    });
  };

  const todoArchiveItemsFromPayload = payload => {
    const rawArchive = Array.isArray(payload?.archive) ? payload.archive : Array.isArray(payload?.archivedItems) ? payload.archivedItems : [];
    return rawArchive.flatMap(item => {
      const id = String(item?.id ?? '').trim();
      const title = String(item?.title ?? '').trim();
      if (!id || !title) return [];
      const quadrant = TODO_QUADRANTS.includes(item.quadrant) ? item.quadrant : '';
      return [{
        id,
        title,
        detail: String(item.detail ?? '').trim(),
        quadrant,
        status: '已完成',
        createdAt: String(item.createdAt ?? '').trim(),
        updatedAt: String(item.updatedAt ?? '').trim(),
        completedAt: String(item.completedAt ?? item.updatedAt ?? '').trim(),
        archivedAt: String(item.archivedAt ?? item.completedAt ?? item.updatedAt ?? '').trim(),
      }];
    }).sort((left, right) => {
      const dateOrder = todoArchiveSortKey(right).localeCompare(todoArchiveSortKey(left));
      return dateOrder || right.id.localeCompare(left.id, 'en', { numeric: true });
    });
  };

  const renderTodoArchiveItemHtml = item => {
    const detail = String(item.detail ?? '').trim();
    const completedAt = item.completedAt ? `完成 ${item.completedAt}` : '完成时间未记录';
    const archivedAt = item.archivedAt ? `归档 ${item.archivedAt}` : '归档时间未记录';
    return `<article class="todo-archive-item" data-todo-archive-id="${escapeHtml(item.id)}">
      <div class="todo-archive-row">
        <span class="todo-archive-id">${escapeHtml(item.id)}</span>
        <div class="todo-item-head todo-archive-title"><strong>${escapeHtml(item.title)}</strong></div>
        <div class="todo-archive-meta"><span class="todo-archive-completed">${escapeHtml(completedAt)}</span>${item.quadrant ? `<span class="todo-archive-quadrant">${escapeHtml(item.quadrant)}</span>` : ''}</div>
        <span class="todo-item-time">${escapeHtml(archivedAt)}</span>
      </div>
      ${detail && detail !== 'User' ? `<p>${escapeHtml(detail)}</p>` : ''}
    </article>`;
  };

  const renderTodoArchiveList = payload => {
    const list = document.getElementById('todo-archive-list');
    const toggle = document.getElementById('todo-archive-toggle');
    if (!list) return;
    const archiveItems = todoArchiveItemsFromPayload(payload);
    list.innerHTML = archiveItems.length
      ? archiveItems.map(renderTodoArchiveItemHtml).join('')
      : '<p class="todo-empty">暂无归档任务</p>';
    if (toggle) toggle.textContent = archiveItems.length ? `已归档 ${archiveItems.length}` : '已归档';
  };

  const renderTodoList = payload => {
    const matrix = document.getElementById('todo-matrix');
    const summary = document.getElementById('todo-summary');
    if (!matrix || !summary) return;
    const items = todoItemsFromPayload(payload);
    const collapsedQuadrants = new Set(
      [...matrix.querySelectorAll('.todo-quadrant.is-collapsed')].map(quadrant => quadrant.dataset.todoQuadrant),
    );
    summary.innerHTML = TODO_QUADRANT_DEFINITIONS.map(quadrant => {
      const count = items.filter(item => item.quadrant === quadrant.label).length;
      return `<article class="todo-summary-card ${quadrant.className}" data-todo-summary-quadrant="${escapeHtml(quadrant.label)}">
        <small>${quadrant.shortLabel}</small><strong>${count}</strong><span>${escapeHtml(quadrant.label)}</span>
      </article>`;
    }).join('');
    matrix.innerHTML = TODO_QUADRANT_DEFINITIONS.map(quadrant => {
      const quadrantItems = items.filter(item => item.quadrant === quadrant.label);
      const body = quadrantItems.length
        ? quadrantItems.map(renderTodoCardHtml).join('')
        : '<p class="todo-empty">暂无事项</p>';
      return `<section class="todo-quadrant ${quadrant.className}" data-todo-quadrant="${escapeHtml(quadrant.label)}" tabindex="0" aria-label="${escapeHtml(quadrant.label)}，${quadrantItems.length}项任务，可滚动查看">
        <header class="todo-quadrant-header">
          <div class="todo-quadrant-heading"><span class="todo-quadrant-index">${quadrant.shortLabel}</span><div><h3>${escapeHtml(quadrant.label)}</h3><p class="todo-quadrant-guide">${escapeHtml(quadrant.description)}</p></div></div>
          <div class="todo-quadrant-meta"><strong>${quadrantItems.length}项</strong><button class="todo-quadrant-toggle" type="button" data-action="toggle-todo-quadrant" aria-expanded="true">收起</button></div>
        </header>${body}
      </section>`;
    }).join('');
    collapsedQuadrants.forEach(label => setTodoQuadrantCollapsed(findTodoQuadrantElement(label), true));
    updateTodoCounts();
    const sourceStatus = document.getElementById('todo-source-status');
    if (sourceStatus) {
      const updatedAt = String(payload.updatedAt ?? '').trim();
      const archive = Array.isArray(payload.archive) ? payload.archive : Array.isArray(payload.archivedItems) ? payload.archivedItems : [];
      const archiveCount = archive.length;
      sourceStatus.textContent = `${updatedAt ? `来源：data/需求清单/todo.json · 更新：${updatedAt}` : '来源：data/需求清单/todo.json'}${archiveCount ? ` · 已归档${archiveCount}项` : ''}`;
    }
    renderTodoArchiveList(payload);
  };

  const setTodoArchiveCountText = count => {
    const toggle = document.getElementById('todo-archive-toggle');
    if (toggle) toggle.textContent = count ? `已归档 ${count}` : '已归档';
    const sourceStatus = document.getElementById('todo-source-status');
    if (!sourceStatus) return;
    const baseText = sourceStatus.textContent.replace(/\s*·\s*已归档\d+项$/, '');
    sourceStatus.textContent = `${baseText}${count ? ` · 已归档${count}项` : ''}`;
  };

  const insertTodoArchiveItem = (item, archiveTotal = null) => {
    const list = document.getElementById('todo-archive-list');
    if (!list || !item?.id || !item?.title) return;
    list.querySelector('.todo-empty')?.remove();
    const existing = [...list.querySelectorAll('.todo-archive-item')]
      .find(node => node.dataset.todoArchiveId === item.id);
    existing?.remove();
    const archiveItems = [
      item,
      ...[...list.querySelectorAll('.todo-archive-item')].map(node => ({
        id: node.dataset.todoArchiveId ?? '',
        title: node.querySelector('.todo-item-head strong')?.textContent?.trim() ?? '',
        detail: node.querySelector('p')?.textContent?.trim() ?? '',
        archivedAt: node.querySelector('.todo-item-time')?.textContent?.replace(/^归档\s*/, '').trim() ?? '',
        completedAt: node.querySelector('.todo-archive-completed')?.textContent?.replace(/^完成\s*/, '').trim() ?? '',
        quadrant: node.querySelector('.todo-archive-quadrant')?.textContent?.trim() ?? '',
      })),
    ].sort((left, right) => {
      const dateOrder = todoArchiveSortKey(right).localeCompare(todoArchiveSortKey(left));
      return dateOrder || right.id.localeCompare(left.id, 'en', { numeric: true });
    });
    list.innerHTML = archiveItems.map(renderTodoArchiveItemHtml).join('');
    const count = Number.isFinite(Number(archiveTotal)) ? Number(archiveTotal) : archiveItems.length;
    setTodoArchiveCountText(count);
  };

  const refreshTodoList = async () => {
    if (!isLocalProxyLocation()) return;
    const requestVersion = ++todoLoadVersion;
    const matrix = document.getElementById('todo-matrix');
    const sourceStatus = document.getElementById('todo-source-status');
    matrix?.setAttribute('aria-busy', 'true');
    if (sourceStatus) sourceStatus.textContent = '正在读取 data/需求清单/todo.json...';
    try {
      const payload = await fetchTodoAction(todoActionUrl('/api/todos'));
      if (requestVersion !== todoLoadVersion) return;
      if (!Array.isArray(payload?.items)) throw new Error('todo data invalid');
      renderTodoList(payload);
    } catch {
      if (requestVersion === todoLoadVersion && sourceStatus) {
        sourceStatus.textContent = '实时读取失败，当前显示上次生成的快照';
      }
    } finally {
      if (requestVersion === todoLoadVersion) matrix?.removeAttribute('aria-busy');
    }
  };

  const createTodoCard = item => {
    const template = document.createElement('template');
    template.innerHTML = renderTodoCardHtml(item).trim();
    return template.content.firstElementChild;
  };

  const setTodoCardId = (card, todoId) => {
    if (!card || !todoId) return;
    card.dataset.todoId = todoId;
    card.querySelectorAll('[data-todo-id]').forEach(node => {
      node.dataset.todoId = todoId;
    });
  };

  const updateTodoCounts = () => {
    const counts = new Map();
    let total = 0;
    document.querySelectorAll('#todo-matrix .todo-quadrant').forEach(quadrant => {
      const count = todoItemChildren(quadrant).length;
      const quadrantLabel = quadrant.dataset.todoQuadrant ?? '';
      counts.set(quadrantLabel, count);
      total += count;
      const countNode = quadrant.querySelector('header strong');
      if (countNode) countNode.textContent = `${count}项`;
      quadrant.setAttribute('aria-label', `${quadrantLabel}，${count}项任务，可滚动查看`);
      const empty = quadrant.querySelector('.todo-empty');
      if (count > 0) empty?.remove();
      else if (!empty) quadrant.insertAdjacentHTML('beforeend', '<p class="todo-empty">暂无事项</p>');
    });
    document.querySelectorAll('.todo-summary-card[data-todo-summary-quadrant]').forEach(card => {
      const count = counts.get(card.dataset.todoSummaryQuadrant ?? '');
      const countNode = card.querySelector('strong');
      if (Number.isFinite(count) && countNode) countNode.textContent = String(count);
    });
    const totalCount = document.getElementById('todo-total-count');
    if (totalCount) totalCount.textContent = `${total}项`;
  };

  const insertTodoCard = (card, quadrantLabel) => {
    const target = findTodoQuadrantElement(quadrantLabel);
    if (!card || !target) return false;
    setTodoQuadrantCollapsed(target, false);
    target.querySelector('.todo-empty')?.remove();
    moveWithMotion(card, () => target.insertBefore(card, todoItemChildren(target)[0] ?? null));
    card.dataset.todoQuadrant = quadrantLabel;
    updateTodoCounts();
    return true;
  };

  const snapshotTodoCardPlacement = card => ({
    quadrant: card?.closest('.todo-quadrant') ?? null,
    nextElement: card?.nextElementSibling ?? null,
    quadrantLabel: card?.dataset.todoQuadrant ?? '',
  });

  const restoreTodoCardPlacement = (card, placement) => {
    const quadrant = placement?.quadrant;
    if (!card || !quadrant) return;
    quadrant.querySelector('.todo-empty')?.remove();
    if (placement.nextElement?.parentElement === quadrant) {
      quadrant.insertBefore(card, placement.nextElement);
    } else {
      quadrant.appendChild(card);
    }
    card.dataset.todoQuadrant = placement.quadrantLabel;
    updateTodoCounts();
  };

  const moveTodoCardImmediately = (card, targetQuadrant) => {
    const target = findTodoQuadrantElement(targetQuadrant);
    if (!card || !target || target === card.closest('.todo-quadrant')) return null;
    const placement = snapshotTodoCardPlacement(card);
    setTodoQuadrantCollapsed(target, false);
    target.querySelector('.todo-empty')?.remove();
    moveWithMotion(card, () => target.insertBefore(card, todoItemChildren(target)[0] ?? null));
    card.dataset.todoQuadrant = targetQuadrant;
    updateTodoCounts();
    return placement;
  };

  const moveTodoCard = (card, targetQuadrant) => {
    const todoId = card?.dataset.todoId ?? '';
    if (!todoId || !TODO_QUADRANTS.includes(targetQuadrant)) return;
    if (!isLocalProxyLocation()) {
      globalThis.alert('移动待办需要通过“启动面板.cmd”打开看板。');
      return;
    }
    if (targetQuadrant === card.dataset.todoQuadrant) return;

    const previousPlacement = moveTodoCardImmediately(card, targetQuadrant);
    if (!previousPlacement) return;
    todoLoadVersion += 1;
    setTodoItemBusy(card, true);
    fetchTodoAction(todoActionUrl('/api/todo-item'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: todoId, action: 'move', quadrant: targetQuadrant }),
    }).then(payload => {
      if (TODO_QUADRANTS.includes(payload?.quadrant)) card.dataset.todoQuadrant = payload.quadrant;
      setTodoItemBusy(card, false);
    }).catch(error => {
      restoreTodoCardPlacement(card, previousPlacement);
      setTodoItemBusy(card, false);
      globalThis.alert(todoActionErrorMessage('移动', error));
    });
  };

  const nextTodoStatus = currentStatus => {
    const index = TODO_STATUSES.indexOf(currentStatus);
    return TODO_STATUSES[(index + 1) % TODO_STATUSES.length] ?? TODO_STATUSES[0];
  };

  const setTodoCardStatus = (card, status) => {
    const button = card?.querySelector('.todo-status-button');
    if (!button) return '';
    const previousStatus = button.dataset.todoStatus || button.textContent.trim();
    button.dataset.todoStatus = status;
    button.textContent = todoStatusButtonLabel(status);
    button.setAttribute('aria-label', `${status}，点击切换状态`);
    return previousStatus;
  };

  const updateTodoStatus = button => {
    const card = button.closest('.todo-item');
    const todoId = card?.dataset.todoId ?? button.dataset.todoId ?? '';
    if (!todoId) return;
    if (!isLocalProxyLocation()) {
      globalThis.alert('修改待办状态需要通过“启动面板.cmd”打开看板。');
      return;
    }

    const currentStatus = button.dataset.todoStatus || button.textContent.trim() || TODO_STATUSES[0];
    const status = nextTodoStatus(currentStatus);
    const previousStatus = setTodoCardStatus(card, status);
    todoLoadVersion += 1;
    setTodoItemBusy(card, true);
    fetchTodoAction(todoActionUrl('/api/todo-item'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: todoId, action: 'status', status }),
    }).then(payload => {
      if (payload?.archived) {
        card?.remove();
        updateTodoCounts();
        insertTodoArchiveItem(payload.item ?? payload, payload.archiveTotal);
      } else if (TODO_STATUSES.includes(payload?.status)) {
        setTodoCardStatus(card, payload.status);
      }
      setTodoItemBusy(card, false);
    }).catch(error => {
      setTodoCardStatus(card, previousStatus || currentStatus);
      setTodoItemBusy(card, false);
      globalThis.alert(todoActionErrorMessage('状态修改', error));
    });
  };

  const setTodoCreateFormBusy = (form, busy) => {
    form?.querySelectorAll('input, select, textarea, button').forEach(control => {
      control.disabled = busy;
    });
  };

  const setTodoCreateStatus = (message, isError = false) => {
    const status = document.getElementById('todo-create-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  };

  const setTodoCreateFormOpen = open => {
    const form = document.getElementById('todo-create-form');
    if (!form) return;
    form.hidden = !open;
    setTodoCreateStatus('');
    if (open) form.elements.title?.focus();
  };

  const handleTodoCreate = form => {
    if (!isLocalProxyLocation()) {
      globalThis.alert('新增需求需要通过“启动面板.cmd”打开看板。');
      return;
    }
    const data = new FormData(form);
    const title = String(data.get('title') ?? '').trim();
    if (!title) {
      setTodoCreateStatus('请填写需求事项。', true);
      form.elements.title?.focus();
      return;
    }
    const quadrantValue = String(data.get('quadrant') ?? '').trim();
    const statusValue = String(data.get('status') ?? '').trim();
    const quadrant = TODO_QUADRANTS.includes(quadrantValue) ? quadrantValue : TODO_QUADRANTS[0];
    const status = TODO_STATUSES.includes(statusValue) ? statusValue : TODO_STATUSES[0];
    const detail = String(data.get('detail') ?? '').trim().slice(0, 150);
    const pendingId = `TODO-PENDING-${Date.now()}`;
    const card = createTodoCard({ id: pendingId, title, detail, quadrant, status, createdAt: todoDateInBeijing() });
    if (!insertTodoCard(card, quadrant)) {
      setTodoCreateStatus('新增失败：未找到目标象限。', true);
      return;
    }

    setTodoItemBusy(card, true);
    setTodoCreateFormBusy(form, true);
    setTodoCreateStatus('保存中...');
    todoLoadVersion += 1;
    fetchTodoAction(todoActionUrl('/api/todo-item'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', title, detail, quadrant, status }),
    }).then(payload => {
      setTodoCardId(card, payload.id || pendingId);
      if (payload?.archived) {
        card.remove();
        updateTodoCounts();
        insertTodoArchiveItem(payload.item ?? payload, payload.archiveTotal);
      } else {
        if (TODO_STATUSES.includes(payload?.status)) setTodoCardStatus(card, payload.status);
        if (TODO_QUADRANTS.includes(payload?.quadrant)) card.dataset.todoQuadrant = payload.quadrant;
        const timeNode = card.querySelector('.todo-item-time');
        if (timeNode && payload.updatedAt) timeNode.textContent = `创建 ${payload.updatedAt}`;
      }
      setTodoItemBusy(card, false);
      setTodoCreateFormBusy(form, false);
      form.reset();
      setTodoCreateFormOpen(false);
    }).catch(error => {
      card.remove();
      updateTodoCounts();
      setTodoCreateFormBusy(form, false);
      setTodoCreateStatus(todoActionErrorMessage('新增', error), true);
      globalThis.alert(todoActionErrorMessage('新增', error));
    });
  };

  const handleTodoDelete = button => {
    const card = button.closest('.todo-item');
    const todoId = card?.dataset.todoId ?? button.dataset.todoId ?? '';
    const title = card?.querySelector('.todo-item-head strong')?.textContent?.trim() || '这条待办';
    if (!todoId) return;
    if (!isLocalProxyLocation()) {
      globalThis.alert('删除待办需要通过“启动面板.cmd”打开看板。');
      return;
    }
    if (!globalThis.confirm(`确认删除「${title}」？`)) return;

    button.dataset.originalText = button.dataset.originalText || button.textContent;
    button.textContent = '删除中...';
    const previousPlacement = snapshotTodoCardPlacement(card);
    setTodoItemBusy(card, true);
    card.remove();
    updateTodoCounts();
    todoLoadVersion += 1;
    fetchTodoAction(todoActionUrl('/api/todo-item'), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: todoId, action: 'delete' }),
    }).catch(error => {
      restoreTodoCardPlacement(card, previousPlacement);
      setTodoItemBusy(card, false);
      resetTodoButton(button);
      globalThis.alert(todoActionErrorMessage('删除', error));
    });
  };

  const applyTopicFilter = () => {
    const activeFilter = document.querySelector('.topic-filter-tabs button.is-active')?.dataset.topicFilter ?? 'all';
    let visibleCount = 0;
    document.querySelectorAll('.topic-card').forEach(card => {
      const visible = activeFilter === 'all' || card.dataset.topicCategory === activeFilter;
      card.hidden = !visible;
      if (visible) visibleCount += 1;
    });
    const empty = document.querySelector('.topic-empty-results');
    if (empty) empty.hidden = visibleCount > 0;
  };

  const setActiveView = viewId => {
    const button = [...document.querySelectorAll('[data-view]')].find(item => item.dataset.view === menuViewFor(viewId));
    const shell = button ? shellForButton(button) : 'thermometer';
    activeViewByShell[shell] = viewId;
    if (viewId !== 'pendulum-view' && (button || ['nasdaq-grid-view', 'liquidity-view'].includes(viewId))) storage.setItem(ACTIVE_VIEW_STORAGE_KEY, `${shell}:${viewId}`);
    document.querySelectorAll('[data-view]').forEach(item => {
      const active = item === button;
      item.classList.toggle('is-active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('.view').forEach(view => view.classList.toggle('is-active', view.id === viewId));
    pageTitle.textContent = (['dividend-signal-view', 'dividend-history-view', 'dividend-management-view', 'dividend-task-monitor-view'].includes(viewId) ? '红利信号策略' : viewId === 'liquidity-view' ? '资金面日报' : labelForView(button)) || (viewId === 'nasdaq-grid-view' ? 'QQQ策略' : pageTitle.textContent);
    if (['dividend-signal-view', 'dividend-history-view', 'dividend-task-monitor-view'].includes(viewId)) refreshDividendTaskMonitor();
    if (viewId === 'risk-monitor') { refreshRiskMarginChart(); refreshWindRiskIndicators(); }
    if (viewId === 'indicator-signals-view') void etfRsiController.load();
    if (viewId === 'liquidity-view') { void liquidityController.load(); void loadBroadEtfPanels(); }
    if (viewId === 'market-summary' || viewId === 'nasdaq-grid-view') checkVisibleVxn();
    if (viewId === 'nasdaq-grid-view') {
      if (!startingUp) loadNasdaqEtf();
      if (!document.getElementById('nasdaq-signals-panel').hidden) void refreshQqqFundamentals?.();
    }
    if (viewId === 'review-diary-view' && !reviewDiariesLoaded) refreshReviewDiaries();
    if (viewId === 'position-manager') refreshTodoList();
    if (viewId === 'portfolio-allocation') initPortfolioAllocation(document.getElementById('portfolio-allocation-host'), {
      indexHistory: () => [
        ...(NDX_DAILY_SNAPSHOT.daily ?? []),
        ...(state.nasdaq100.data?.returnHistory?.rows?.flatMap(year => year.daily ?? []) ?? []),
      ],
      loadIndex: () => nasdaq100Pending ?? (state.nasdaq100.status === 'latest' ? Promise.resolve() : fetchNasdaq100()),
    });
    if (viewId === 'featured-digest') void featuredSync.load();
    if (!startingUp) refreshActiveDividendData();
    if (viewId.startsWith('industry-')) hydrateIndustryReportRows(document.getElementById(viewId));
  };

  const pendulumRoute = '#market-pendulum';
  const pendulumCard = document.getElementById('pendulum-card');
  const pendulumBack = document.getElementById('pendulum-back');
  let pendulumReturnTop = null;
  const setShell = (shell, viewId = null) => {
    const navigation = resolveTreeNavigation(activeViewByShell, shell, viewId);
    const targetShell = navigation.domain;
    document.querySelectorAll('[data-tree-group]').forEach(group => {
      const expanded = group.dataset.treeGroup === targetShell;
      group.classList.toggle('is-expanded', expanded);
      group.querySelector('.tree-root')?.setAttribute('aria-expanded', String(expanded));
      const children = group.querySelector('.tree-children');
      if (children) children.hidden = !expanded;
    });
    const isMacroLiquidity = navigation.viewId === MACRO_LIQUIDITY_VIEW;
    const isPendulum = navigation.viewId === 'pendulum-view';
    pendulumBack.hidden = !isPendulum;
    marketActions.hidden = isPendulum || isMacroLiquidity || ['dual-index-rotation-strategy', 'dividend-management-view', 'dividend-task-monitor-view', 'liquidity-view', 'indicator-signals-view', 'source-catalog-view'].includes(navigation.viewId) || (targetShell !== 'thermometer' && targetShell !== 'strategy');
    macroRefreshButton.hidden = !isMacroLiquidity || !/^https?:$/.test(window.location.protocol);
    topbar.hidden = targetShell === 'changelog' || navigation.viewId === 'source-catalog-view';
    notice.hidden = true;
    const marketRefreshDetails = document.getElementById('market-refresh-details');
    const refreshSlot = document.getElementById(navigation.viewId === 'dividend-history-view'
      ? 'dividend-history-refresh-slot' : 'market-refresh-default-slot');
    if (marketRefreshDetails.parentElement !== refreshSlot) refreshSlot.append(marketRefreshDetails);
    marketRefreshDetails.hidden = true;
    marketRefreshDetails.open = navigation.viewId !== 'dividend-signal-view';
    sidebarFooter.hidden = isPendulum || targetShell !== 'thermometer' || ['dividend-signal-view', 'dividend-task-monitor-view', 'liquidity-view', 'indicator-signals-view', 'source-catalog-view'].includes(navigation.viewId);
    pageEyebrow.hidden = isPendulum || ['liquidity-view', 'source-catalog-view', 'dividend-signal-view', 'dividend-history-view', 'dividend-management-view', 'dividend-task-monitor-view', 'nasdaq-grid-view'].includes(navigation.viewId);
    pageEyebrow.textContent = {
      thermometer: 'MARKET VALUATION MONITOR',
      strategy: 'STRATEGY MENU',
      industry: 'INDUSTRY MAP',
      personal: 'MY WORKSPACE',
      changelog: 'CHANGELOG',
    }[targetShell];
    setActiveView(navigation.viewId);
    closeSidebar();
    pendulum.setActive(isPendulum);
    if (isPendulum) {
      window.scrollTo({ top: 0 });
      if (window.location.hash !== pendulumRoute) window.history.replaceState(window.history.state, '', pendulumRoute);
    } else {
      pendulumReturnTop = null;
      if (window.location.hash === pendulumRoute || (!isMacroLiquidity && isMacroLiquidityRoute(window.location.hash))) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      }
      if (isMacroLiquidity) macroLiquidityRisk.sync();
    }
  };

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-dividend-view]');
    if (!button) return;
    const viewId = button.dataset.dividendView;
    event.preventDefault();
    setShell('strategy', viewId);
    if (button.dataset.dividendTarget === 'dividend-growth-trend') {
      const target=document.getElementById('dividend-growth-trend');
      target.scrollIntoView({block:'start'});
      target.focus({preventScroll:true});
      return;
    }
    if (button.dataset.dividendTarget === 'dt-simulator-title') {
      const target=document.getElementById('dt-simulator-title');
      const disclosure=target?.closest('details');
      if(disclosure)disclosure.open=true;
      if (target) {
        target.tabIndex = -1;
        requestAnimationFrame(() => {
          if (!disclosure?.open || !target.closest('.view.is-active')) return;
          target.scrollIntoView({ block: 'start' });
          target.focus({ preventScroll: true });
        });
      }
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById(viewId)?.querySelector('.dividend-page-nav [aria-current="page"]')?.focus({ preventScroll: true });
  });

  document.querySelectorAll('[data-window]').forEach(button => button.addEventListener('click', () => {
    state.windowYears = Number(button.dataset.window);
    render();
  }));
  document.querySelectorAll('.nav-item[data-view]').forEach(button => button.addEventListener('click', () => {
    setShell(shellForButton(button), button.dataset.view);
    if (button.dataset.view === MACRO_LIQUIDITY_VIEW) macroLiquidityRisk.sync({focus: true});
  }));
  document.querySelectorAll('.industry-filter-tabs button').forEach(button => button.addEventListener('click', event => {
    const section = event.currentTarget.closest('.view');
    section.querySelectorAll('.industry-filter-tabs button').forEach(item => {
      const active = item === event.currentTarget;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    applyIndustryFilter(section);
  }));
  document.querySelectorAll('.industry-search').forEach(form => {
    const section = form.closest('.view');
    form.addEventListener('submit', event => {
      event.preventDefault();
      applyIndustryFilter(section);
    });
    form.querySelector('input')?.addEventListener('input', () => applyIndustryFilter(section));
  });
  document.querySelectorAll('.industry-report-panel').forEach(panel => panel.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="review-diary"]');
    if (!button) return;
    const item = trackingItems.find(entry => entry.id === button.dataset.trackingId);
    if (item) openReviewDiary(item);
  }));
  const authorTabs = [...document.querySelectorAll('[data-featured-author]')];
  function selectFeaturedAuthor(tab) {
    authorTabs.forEach(button => {
      const active = button === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    });
    featuredReaders.forEach(({ panel }) => {
      panel.hidden = panel.dataset.featuredAuthorPanel !== tab.dataset.featuredAuthor;
    });
    featuredCalendar?.refresh?.();
    void refreshQuotes();
    applyFeaturedFilter();
  }
  authorTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectFeaturedAuthor(tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? authorTabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : authorTabs.length - 1)) % authorTabs.length;
      selectFeaturedAuthor(authorTabs[next]);
      authorTabs[next].focus();
    });
  });
  applyFeaturedFilter();
  document.getElementById('featured-digest').addEventListener('click', event => {
    const deleteButton = event.target.closest('.featured-delete');
    if (!deleteButton) return;
    const card = deleteButton.closest('.featured-card');
    const featuredId = card?.dataset.featuredId;
    const title = card?.querySelector('h3')?.textContent?.trim() ?? '这条记录';
    if (!featuredId) return;
    if (!globalThis.confirm(`确认删除「${title}」？`)) return;
    if (!isLocalProxyLocation()) {
      globalThis.alert('删除原始 Markdown 需要通过“启动面板.cmd”打开面板。');
      return;
    }
    deleteButton.disabled = true;
    deleteButton.textContent = '删除中...';
    fetch('/api/featured-post', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ href: featuredId }),
    }).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      featuredDeletedIds.add(featuredId);
      storage.setItem(FEATURED_DELETED_STORAGE_KEY, JSON.stringify([...featuredDeletedIds]));
      applyFeaturedFilter();
    }).catch(() => {
      globalThis.alert('删除失败：未能删除原始 Markdown。');
      deleteButton.disabled = false;
      deleteButton.textContent = '删除';
    });
  });
  const todoMatrix = document.getElementById('todo-matrix');
  const todoCreateForm = document.getElementById('todo-create-form');
  document.getElementById('todo-create-open')?.addEventListener('click', () => setTodoCreateFormOpen(true));
  document.getElementById('todo-archive-toggle')?.addEventListener('click', event => {
    const panel = document.getElementById('todo-archive-panel');
    if (!panel) return;
    const expanded = event.currentTarget.getAttribute('aria-expanded') === 'true';
    panel.hidden = expanded;
    event.currentTarget.setAttribute('aria-expanded', String(!expanded));
  });
  document.getElementById('todo-create-cancel')?.addEventListener('click', () => {
    todoCreateForm?.reset();
    setTodoCreateFormOpen(false);
  });
  todoCreateForm?.addEventListener('submit', event => {
    event.preventDefault();
    handleTodoCreate(event.currentTarget);
  });
  if (todoMatrix) {
    let draggedTodoCard = null;
    const clearTodoDropTargets = () => {
      todoMatrix.querySelectorAll('.todo-quadrant.is-drop-target').forEach(quadrant => {
        quadrant.classList.remove('is-drop-target');
      });
    };

    todoMatrix.addEventListener('click', event => {
      const quadrantToggle = event.target.closest('button[data-action="toggle-todo-quadrant"]');
      if (quadrantToggle) {
        toggleTodoQuadrant(quadrantToggle);
        return;
      }
      const statusButton = event.target.closest('button[data-action="cycle-todo-status"]');
      if (statusButton) {
        updateTodoStatus(statusButton);
        return;
      }
      const button = event.target.closest('button[data-action="delete-todo"]');
      if (!button) return;
      handleTodoDelete(button);
    });
    todoMatrix.addEventListener('dragstart', event => {
      const card = event.target.closest('.todo-item');
      if (!card?.dataset.todoId) return;
      if (event.target.closest('button')) {
        event.preventDefault();
        return;
      }
      if (!isLocalProxyLocation()) {
        event.preventDefault();
        globalThis.alert('拖动移动待办需要通过“启动面板.cmd”打开看板。');
        return;
      }
      draggedTodoCard = card;
      card.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-todo-id', card.dataset.todoId);
      event.dataTransfer.setData('text/plain', '');
    });
    document.addEventListener('dragover', event => {
      if (!draggedTodoCard) return;
      event.preventDefault();
    });
    document.addEventListener('drop', event => {
      if (!draggedTodoCard) return;
      event.preventDefault();
    });
    todoMatrix.addEventListener('dragover', event => {
      const quadrant = event.target.closest('.todo-quadrant');
      if (!quadrant || !draggedTodoCard) return;
      const targetQuadrant = quadrant.dataset.todoQuadrant ?? '';
      if (!TODO_QUADRANTS.includes(targetQuadrant)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      clearTodoDropTargets();
      if (targetQuadrant !== draggedTodoCard.dataset.todoQuadrant) {
        quadrant.classList.add('is-drop-target');
      }
    });
    todoMatrix.addEventListener('dragleave', event => {
      const quadrant = event.target.closest('.todo-quadrant');
      if (quadrant && !quadrant.contains(event.relatedTarget)) {
        quadrant.classList.remove('is-drop-target');
      }
    });
    todoMatrix.addEventListener('drop', event => {
      const quadrant = event.target.closest('.todo-quadrant');
      if (!quadrant || !draggedTodoCard) return;
      event.preventDefault();
      event.stopPropagation();
      const card = draggedTodoCard;
      draggedTodoCard = null;
      card.classList.remove('is-dragging');
      clearTodoDropTargets();
      moveTodoCard(card, quadrant.dataset.todoQuadrant ?? '');
    });
    todoMatrix.addEventListener('dragend', () => {
      draggedTodoCard?.classList.remove('is-dragging');
      draggedTodoCard = null;
      clearTodoDropTargets();
    });
  }
  document.querySelectorAll('.topic-filter-tabs button').forEach(button => button.addEventListener('click', event => {
    document.querySelectorAll('.topic-filter-tabs button').forEach(item => {
      const active = item === event.currentTarget;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    applyTopicFilter();
  }));
  document.getElementById('open-featured-digest')?.addEventListener('click', () => {
    setShell('thermometer', 'featured-digest');
  });
  document.getElementById('risk-monitor-card')?.addEventListener('click', () => {
    setShell('thermometer', 'risk-monitor');
  });
  document.getElementById('risk-monitor-card')?.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setShell('thermometer', 'risk-monitor');
    }
  });
  document.getElementById('dividend-management-view')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-open-dividend-source]');
    if (!button || button.disabled) return;
    button.disabled = true;
    button.textContent = '正在打开…';
    try {
      await openDividendSignalSource();
    } catch (error) {
      globalThis.alert(`打开信号源失败：${error.message}。如本地服务版本较旧，请重新启动面板。`);
    } finally {
      button.disabled = false;
      button.textContent = '打开信号源（Excel）';
    }
  });
  const etfRsiController = initEtfRsiPage(document.getElementById('indicator-signals-view'));
  document.querySelectorAll('[data-rotation-view]').forEach(button => {
    button.addEventListener('click', () => setShell('strategy', button.dataset.rotationView));
  });
  pendulumCard.addEventListener('click', () => {
    pendulumReturnTop = window.scrollY;
    setShell('thermometer', 'pendulum-view');
    document.getElementById('p2-year').focus({ preventScroll: true });
  });
  pendulumBack.addEventListener('click', () => {
    const top = pendulumReturnTop;
    setShell('thermometer', 'market-summary');
    window.scrollTo({ top: top ?? 0 });
    const summary = document.querySelector('[data-view="market-summary"]');
    const target = top !== null ? pendulumCard : summary.offsetWidth ? summary : document.getElementById('nav-toggle');
    target.focus({ preventScroll: true });
  });
  const liquidityController = initLiquidityDashboard({ document, openView: view => setShell('thermometer', view) });
  document.querySelector('[data-ndx-refresh]')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    if (state.nasdaq100.status === 'loading') return;
    button.disabled = true;
    try { await loadNasdaq100(); } finally { button.disabled = false; }
  });
  const nasdaqTabStorageKey = 'a-share-market-dashboard:nasdaq-tab:v1';
  const selectNasdaqTab = selected => {
    const tab = selected === 'view' ? 'history' : ['signals', 'history', 'strategy', 'monitor'].includes(selected) ? selected : 'signals';
    document.querySelectorAll('[data-nasdaq-tab]').forEach(button => {
      if (button.dataset.nasdaqTab === tab) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-nasdaq-panel]').forEach(panel => { panel.hidden = panel.dataset.nasdaqPanel !== tab; });
    if (tab === 'signals' && document.getElementById('nasdaq-grid-view').classList.contains('is-active')) void refreshQqqFundamentals?.();
    checkVisibleVxn();
    storage.setItem(nasdaqTabStorageKey, tab);
  };
  document.getElementById('nasdaq100-card')?.addEventListener('click', event => {
    if (!event.target.closest('[data-open-nasdaq-grid]')) return;
    selectNasdaqTab('signals');
    setShell('strategy', 'nasdaq-grid-view');
    window.scrollTo({ top: 0 });
    document.querySelector('[data-nasdaq-tab="signals"]').focus({ preventScroll: true });
  });
  selectNasdaqTab(storage.getItem(nasdaqTabStorageKey));
  document.querySelectorAll('[data-nasdaq-tab]').forEach(button => {
    button.addEventListener('click', () => {
      const changed = button.getAttribute('aria-current') !== 'page';
      selectNasdaqTab(button.dataset.nasdaqTab);
      if (changed) window.scrollTo({top:0});
    });
  });
  document.getElementById('nasdaq-grid-back')?.addEventListener('click', () => {
    setShell('thermometer', 'market-summary');
  });
  document.getElementById('margin-balance-card')?.addEventListener('click', openMarginBalanceModal);
  document.getElementById('margin-balance-card')?.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openMarginBalanceModal();
    }
  });
  document.querySelectorAll('[data-tree-domain]').forEach(button => button.addEventListener('click', () => {
    setShell(button.dataset.treeDomain, button.dataset.view ?? null);
  }));
  document.getElementById('holding-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const id = String(data.get('id') ?? '') || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const next = {
      id,
      code: String(data.get('code') ?? '').trim(),
      name: String(data.get('name') ?? '').trim(),
      quantity: Math.max(0, Number(data.get('quantity')) || 0),
      cost: Math.max(0, Number(data.get('cost')) || 0),
      price: Math.max(0, Number(data.get('price')) || 0),
      status: HOLDING_STATUSES.has(data.get('status')) ? data.get('status') : '持有',
      note: String(data.get('note') ?? '').trim().slice(0, 240),
      updatedAt: Date.now(),
    };
    const existingIndex = holdings.findIndex(item => item.id === id);
    if (existingIndex >= 0) holdings[existingIndex] = next;
    else holdings.push(next);
    savePortfolio();
    renderHoldings();
    resetHoldingForm();
  });
  document.getElementById('cancel-holding-edit')?.addEventListener('click', resetHoldingForm);
  document.getElementById('holdings-table-body')?.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const holding = holdings.find(item => item.id === button.dataset.id);
    if (!holding) return;
    if (button.dataset.action === 'delete') {
      if (!globalThis.confirm(`删除 ${holding.name} 的持仓记录？`)) return;
      holdings = holdings.filter(item => item.id !== holding.id);
      savePortfolio();
      renderHoldings();
      resetHoldingForm();
      return;
    }
    const form = document.getElementById('holding-form');
    for (const key of ['id', 'code', 'name', 'quantity', 'cost', 'price', 'status', 'note']) form.elements[key].value = holding[key];
    document.getElementById('holding-form-title').textContent = `编辑 ${holding.name}`;
    document.getElementById('cancel-holding-edit').hidden = false;
    form.scrollIntoView(motionScrollOptions(form, { block: 'start' }));
  });
  document.getElementById('open-tracking-form').addEventListener('click', () => {
    resetTrackingForm();
    document.getElementById('tracking-form').hidden = false;
    document.getElementById('cancel-tracking-edit').hidden = false;
    document.querySelector('#tracking-form [name="name"]').focus();
  });
  document.getElementById('refresh-tracking-reports')?.addEventListener('click', refreshTrackingReports);
  document.getElementById('tracking-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    await fillTrackingCodeFromName(false);
    const data = new FormData(form);
    const id = String(data.get('id') ?? '') || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const next = {
      id,
      code: String(data.get('code') ?? '').trim(),
      name: String(data.get('name') ?? '').trim(),
      status: HOLDING_STATUSES.has(data.get('status')) ? data.get('status') : '观察',
      thesis: String(data.get('thesis') ?? '').trim().slice(0, 300),
      riskLine: String(data.get('riskLine') ?? '').trim().slice(0, 220),
      nextAction: String(data.get('nextAction') ?? '').trim().slice(0, 80),
      reviewCondition: String(data.get('reviewCondition') ?? '').trim().slice(0, 220),
      updatedAt: Date.now(),
    };
    const existingIndex = trackingItems.findIndex(item => item.id === id);
    const duplicate = findDuplicateTrackingItem(trackingItems, next, existingIndex >= 0 ? id : '');
    const status = document.getElementById('tracking-form-status');
    if (duplicate) {
      status.textContent = `未保存：${duplicate.name}${duplicate.code ? `（${duplicate.code}）` : ''} 已在跟踪清单中。`;
      status.className = 'tracking-form-status is-error';
      return;
    }
    if (existingIndex >= 0) trackingItems[existingIndex] = next;
    else trackingItems.push(next);
    savePortfolio();
    renderTrackingItems();
    resetTrackingForm();
  });
  document.querySelector('#tracking-form [name="name"]').addEventListener('input', () => fillTrackingCodeFromName(true));
  document.querySelector('#tracking-form [name="name"]').addEventListener('change', () => fillTrackingCodeFromName(false));
  document.getElementById('cancel-tracking-edit').addEventListener('click', resetTrackingForm);
  document.getElementById('tracking-filter').addEventListener('click', event => {
    const button = event.target.closest('button[data-status-filter]');
    if (!button) return;
    trackingStatusFilter = button.dataset.statusFilter;
    document.querySelectorAll('#tracking-filter button').forEach(item => {
      const active = item === button;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    renderTrackingItems();
  });
  document.getElementById('tracking-sort-close-performance')?.addEventListener('click', () => {
    trackingSortMode = trackingSortMode === 'close-desc' ? 'close-asc' : 'close-desc';
    renderTrackingItems();
  });
  document.getElementById('tracking-sort-price-to-midpoint')?.addEventListener('click', () => {
    trackingSortMode = trackingSortMode === 'midpoint-asc' ? 'midpoint-desc' : 'midpoint-asc';
    renderTrackingItems();
  });
  document.getElementById('tracking-allocation-mode')?.addEventListener('click', () => {
    trackingAllocationMode = !trackingAllocationMode;
    renderTrackingItems();
  });
  document.getElementById('tracking-allocation-collapse')?.addEventListener('click', () => {
    trackingAllocationCollapsed = !trackingAllocationCollapsed;
    renderTrackingItems();
  });
  document.getElementById('holding-tracker-list').addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) {
      const clickedLink = event.target.closest('a');
      const reportHref = event.target.closest('[data-report-href]')?.dataset.reportHref;
      if (!clickedLink && reportHref) globalThis.open(reportHref, '_blank', 'noopener,noreferrer');
      return;
    }
    const row = button.closest('[data-tracking-id]');
    const item = trackingItems.find(entry => entry.id === row.dataset.trackingId);
    if (!item) return;
    if (button.dataset.action === 'delete-tracking') {
      if (!globalThis.confirm(`删除 ${item.name} 的跟踪记录？`)) return;
      trackingItems = trackingItems.filter(entry => entry.id !== item.id);
      savePortfolio();
      renderTrackingItems();
      resetTrackingForm();
      return;
    }
    if (button.dataset.action === 'review-diary') {
      openReviewDiary(item);
      return;
    }
    const form = document.getElementById('tracking-form');
    for (const key of ['id', 'code', 'name', 'status', 'thesis', 'riskLine', 'nextAction', 'reviewCondition']) {
      form.elements[key].value = item[key];
    }
    document.getElementById('tracking-form-title').textContent = `编辑 ${item.name}`;
    document.getElementById('cancel-tracking-edit').hidden = false;
    openTrackingForm();
  });
  document.getElementById('review-diary-modal').addEventListener('click', event => {
    if (event.target.closest('[data-action="close-review-diary"]')) closeReviewDiary();
  });
  document.getElementById('margin-balance-modal').addEventListener('click', event => {
    if (event.target.closest('[data-action="close-margin-balance"]')) closeMarginBalanceModal();
  });
  document.getElementById('review-diary-form').addEventListener('submit', event => {
    event.preventDefault();
    const item = reviewDiaryTargets().find(entry => entry.id === event.currentTarget.elements.trackingId.value);
    if (item) saveReviewDiary(item);
  });
  document.getElementById('review-diary-form').elements.trackingTarget.addEventListener('change', event => {
    document.getElementById('review-diary-form').elements.trackingId.value = event.currentTarget.value;
  });
  document.getElementById('create-review-diary').addEventListener('click', openNewReviewDiary);
  document.getElementById('refresh-review-diaries').addEventListener('click', refreshReviewDiaries);
  document.getElementById('review-diary-prev-month').addEventListener('click', () => {
    reviewDiaryCalendarMonth = new Date(reviewDiaryCalendarMonth.getFullYear(), reviewDiaryCalendarMonth.getMonth() - 1, 1);
    renderReviewDiaries();
  });
  document.getElementById('review-diary-current-month').addEventListener('click', () => {
    reviewDiaryCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    renderReviewDiaries();
  });
  document.getElementById('review-diary-next-month').addEventListener('click', () => {
    reviewDiaryCalendarMonth = new Date(reviewDiaryCalendarMonth.getFullYear(), reviewDiaryCalendarMonth.getMonth() + 1, 1);
    renderReviewDiaries();
  });
  document.getElementById('nav-toggle').addEventListener('click', event => {
    const open = document.getElementById('sidebar').classList.toggle('is-open');
    event.currentTarget.setAttribute('aria-expanded', String(open));
  });
  const shellSidebar = document.getElementById('sidebar');
  shellSidebar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && shellSidebar.classList.contains('is-open')) {
      closeSidebar();
      document.getElementById('nav-toggle').focus();
    }
  });
  exampleToggle.addEventListener('change', () => {
    if (exampleToggle.checked) {
      state.snapshot = EXAMPLE_SNAPSHOT;
      notice.className = 'notice';
      notice.textContent = '初始化数据已开启；所有数值均为演示，不写入真实数据缓存。';
      render();
    } else {
      refreshLive();
    }
  });
  refreshButton.addEventListener('click', () => {
    if (document.getElementById('market-summary').classList.contains('is-active')) {
      void temperatureController?.refresh(true);
      void refreshAlternateDividendInstrument(false, true);
    }
    if (document.querySelector('#dividend-signal-view.is-active, #dividend-history-view.is-active, #dividend-management-view.is-active')) {
      void temperatureController?.refresh(true);
      void refreshDividendMetrics(true);
      void refreshAlternateDividendInstrument(true);
    }
    void refreshHomeDaily(true);
    refreshTrackingQuotes();
  });
  window.addEventListener('hashchange', () => {
    if (window.location.hash === pendulumRoute) return setShell('thermometer', 'pendulum-view');
    const macroRiskView = document.getElementById(MACRO_LIQUIDITY_VIEW);
    if (isMacroLiquidityRoute(window.location.hash) && !macroRiskView.classList.contains('is-active')) {
      setShell('thermometer', MACRO_LIQUIDITY_VIEW);
    }
    if (macroRiskView.classList.contains('is-active')) macroLiquidityRisk.sync({focus: true});
  });
  const initialView = window.location.hash === pendulumRoute
    ? { domain: 'thermometer', viewId: 'pendulum-view' }
    : isMacroLiquidityRoute(window.location.hash)
      ? { domain: 'thermometer', viewId: MACRO_LIQUIDITY_VIEW }
      : readStoredActiveView() ?? { domain: 'thermometer', viewId: 'market-summary' };
  setShell(initialView.domain, initialView.viewId);
  render();
  renderHoldings();
  renderTrackingItems();
  refreshTrackingQuotes();
  loadProxyPortfolio();
  const checkEntry = (entry, detail, valid = true) => entry?.status === 'latest' && !valid
    ? { status: 'failed', detail: '返回数据缺少有效数值，请进入面板核对数据来源。' }
    : { status: entry?.status === 'latest' ? 'passed' : entry?.data ? 'warning' : 'failed', detail: entry?.status === 'latest' ? detail : entry?.error || '仅有本地快照，最新数据待验证。' };
  const homeChecks = [
    { id: 'service', label: '本地面板服务', run: async () => {
      if (!isLocalProxyLocation()) throw new Error('请通过“启动面板.command”或“启动面板.cmd”打开本地面板。');
      const health = await fetchJson(buildLocalProxyUrl('/health'), 5_000);
      if (health?.ok !== true) throw new Error('本地服务未通过连接检查。');
      return { status: 'passed', detail: '本地服务连接正常。' };
    } },
    { id: 'settings', label: '浏览器设置与界面', run: () => ({ status: dividendPersistentStorage ? 'passed' : 'warning', detail: dividendPersistentStorage ? '本地设置可读写，面板界面已初始化。' : '仅保留本次会话；浏览器设置无法持久保存。' }) },
    { id: 'market', label: '市场数据与风险指标', run: async report => {
      await refreshLive(null, report);
      return marketStartupResult(state.snapshot, createDefaultDomainDefinitions());
    } },
    { id: 'temperature', label: '有知有行市场温度计', run: async () => {
      await loadYouzhiyouxingTemperature();
      const value = state.youzhiyouxingTemperature.data?.temperature;
      return checkEntry(state.youzhiyouxingTemperature, `读取成功；${state.youzhiyouxingTemperature.data?.updatedText || '来源未标注更新时间'}。`, Number.isFinite(value) && value >= 0 && value <= 100);
    } },
    { id: 'dividend', label: '中证红利信号与策略', run: async () => {
      const [signal] = await Promise.all([refreshDividendSignalFromSource(), refreshDailyDividendSettings()]);
      const date = signal?.recordDate || signal?.indexDate || state.dividendSignal?.recordDate || state.dividendSignal?.indexDate;
      return { status: signal && dividendDailySettings ? 'passed' : 'warning', detail: signal ? `信号日期 ${date || '待确认'}；${dividendDailySettings ? '策略配置已读取。' : dividendDailyNotice}` : `最新信号读取失败${date ? `，保留 ${date} 的本地记录` : ''}；请进入红利页面核对。` };
    } },
    { id: 'nasdaq', label: '纳斯达克100行情', run: async () => {
      await loadNasdaq100();
      const value = state.nasdaq100.data?.currentPoint;
      return checkEntry(state.nasdaq100, `${state.nasdaq100.proxySource || '行情已读取'}；${state.nasdaq100.data?.marketDate || state.nasdaq100.data?.updatedText || '日期待确认'}。`, Number.isFinite(value) && value > 0);
    } },
    { id: 'etf', label: 'ETF动态前高与七档计划', run: async () => {
      await loadNasdaqEtf();
      return checkEntry(state.nasdaqEtf, `前高 ¥${state.nasdaqEtf.data?.highPrice?.toFixed(3) ?? '待确认'}；七档参考价已重算。`);
    } },
    { id: 'turnover', label: '沪深每日成交额', run: async () => {
      await loadMarketTurnover();
      return checkEntry(state.marketTurnover, `Tushare；最近交易日 ${state.marketTurnover.data?.points?.at(-1)?.date || '待确认'}。`);
    } },
  ];
  let homeRefreshRunning = false;
  let homeAttemptDay = homeDailyCache?.day ?? '';
  const refreshHomeDaily = async (force = false, showStartup = false) => {
    if (homeRefreshRunning || state.busy || (!force && homeAttemptDay === homeRefreshDay())) return;
    homeRefreshRunning = true;
    void pendulum.refresh(force);
    const startedAt = Date.now();
    homeAttemptDay = homeRefreshDay(startedAt);
    const outcomes = new Array(homeChecks.length);
    let finished = 0;
    const checks = homeChecks.map((check, index) => ({ ...check, run: async report => {
      try {
        const result = await check.run(report);
        outcomes[index] = {id:check.id, label:check.label, ...result};
        return result;
      } catch (error) {
        outcomes[index] = {id:check.id, label:check.label, status:'failed', detail:error.message};
        throw error;
      } finally {
        finished++;
        if (finished === homeChecks.length) {
          // Persist only actual completed requests, never a still-pending startup timeout.
          saveHomeDailyCache(storage, state, outcomes, dividendDailySettings, startedAt);
          homeRefreshRunning = false;
        }
      }
    }}));
    await (showStartup ? startup.run(checks) : runStartupChecks(checks)).catch(error => {
      if (showStartup) startup.fail(error);
    });
  };
  function refreshActiveDividendData() {
    if (document.hidden) return;
    updateDividendGrowth();
    if (document.getElementById('market-summary').classList.contains('is-active')) {
      void temperatureController?.refresh();
      void refreshAlternateDividendInstrument();
      return;
    }
    if(document.querySelector('#dividend-management-view.is-active, #dividend-signal-view.is-active')) {
      temperatureController?.setSignal(state.dividendSignal,state.dividendSignalError);void temperatureController?.refresh();void refreshDividendSignalFromSource();
    }
    const priceVisible = document.getElementById('dividend-signal-view').classList.contains('is-active');
    const signalVisible = priceVisible || document.getElementById('dividend-history-view').classList.contains('is-active');
    if (signalVisible || (selectedDividendInstrument === '000922' && document.getElementById('dividend-management-view').classList.contains('is-active'))) {
      void refreshDividendSignalFromSource();
      if (signalVisible) void refreshDividendIndexHistory();
    }
    if (priceVisible || document.getElementById('dividend-management-view').classList.contains('is-active') || selectedDividendInstrument === '515450' && document.querySelector('#dividend-history-view.is-active, #dividend-task-monitor-view.is-active')) {
      void refreshAlternateDividendInstrument();
    }
  }
  if (homeDailyCache) {
    startingUp = false;
    exampleToggle.checked = false;
    notice.textContent = `今日已刷新（${formatTime(homeDailyCache.savedAt)}），当前显示已保存的数据；缺失与异常标记保留，可手动刷新。`;
    startup.restore(homeDailyCache.checks);
    void pendulum.refresh();
    checkVisibleVxn();
    refreshActiveDividendData();
  } else void refreshHomeDaily(false, true).finally(() => {
    startingUp = false;
    refreshActiveDividendData();
  });
  const refreshHomeOnNewDay = () => {
    if (!document.hidden) {
      pendulum.checkYear();
      void refreshHomeDaily();
    }
    checkVisibleVxn();
  };
  setInterval(refreshHomeOnNewDay, 60_000);
  document.addEventListener('visibilitychange', refreshHomeOnNewDay);
  setInterval(() => {
    if (!document.hidden && state.snapshot.mode === 'live' && document.querySelector('#nasdaq-grid-view.is-active #nasdaq-signals-panel:not([hidden])')) {
      const due = [];
      if (Date.now() - (state.snapshot.domains.usTreasury10y?.fetchedAt ?? 0) >= 15 * 60_000) due.push('usTreasury10y');
      if (Date.now() - (state.snapshot.domains.damodaranErp?.fetchedAt ?? 0) >= 24 * 60 * 60_000) due.push('damodaranErp');
      if (Date.now() - (state.snapshot.domains.fedPolicyTarget?.fetchedAt ?? 0) >= 60 * 60_000) due.push('fedPolicyTarget');
      if (due.length) void refreshLive(due);
    }
    if (!document.hidden && document.querySelector('#market-summary.is-active, #dividend-signal-view.is-active, #dividend-management-view.is-active')) void temperatureController?.refresh();
    if (!document.hidden && document.querySelector('#market-summary.is-active, #dividend-management-view.is-active')) void refreshAlternateDividendInstrument(false, true);
    if (!document.hidden && document.querySelector('#dividend-signal-view.is-active, #dividend-history-view.is-active')) {
      void refreshDividendIndexHistory(true);
      if (selectedDividendInstrument === '515450' || document.getElementById('dividend-signal-view').classList.contains('is-active')) void refreshAlternateDividendInstrument(false, true);
    }
  }, 60_000);
  setInterval(() => {
    if (isTradingSession() && state.snapshot.mode === 'live') {
      refreshTrackingQuotes();
    }
  }, 60_000);
}

if (typeof document !== 'undefined') {
  const bootDashboard = () => {
    try { startApp(); initMotion(document); } catch (error) { createStartupScreen().fail(error); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootDashboard, { once: true });
  else bootDashboard();
}
