import { investmentConfig, qqqDefaultAmounts, editInvestmentFile, reloadInvestmentFile } from './qqq-investment-config.mjs';
import { qqqPreviousUpswing, qqqDeclineFromHigh, qqqYearStart } from './qqq-fibonacci.mjs';
import { initQqqBandSliders } from './qqq-temperature-bands.mjs';
import { pendingInvestmentJournals, coldFiveNextBuyLimit, completeRebalanceRuns, usesColdFiveBudget, buildInvestmentOverview, rollingInvestmentTerms, renderRollingInvestment, renderInvestmentDetail, renderTemperatureHistory, summarizeColdTemperature, ndxMonthlyRsiCrossings, replayNdxEnhancement, ndxSellLabel, ndxSellsPerOrder } from './dividend-price-rsi.mjs';
import { percentileRank } from './core.mjs';
import { DIVIDEND_TEMPERATURE_BANDS, dividendRsiSeries, dividendTemperatureBand, dividendTemperatureScoringRows, temperaturePeriodStart } from './dividend-temperature.mjs';
import { qqqTemperaturePosition, renderQqqGaugeDial, renderQqqTemperatureGauge } from './qqq-temperature-gauge.mjs';
import { renderTemperatureTrack, renderTemperatureScoreLegend, temperatureTimeframeLabel, temperaturePeriodUnit } from './dividend-temperature-view.mjs';
import { nasdaqTradingDay } from './nasdaq-trading-calendar.mjs';
import { initNdxEnhancementDrawdown } from './ndx-enhancement-drawdown.mjs';
import { markNdxPrincipalBuys, replayNdxComparison, ndxEnhancementOrderUnits, renderNdxEnhancementComparison } from './dividend-price-rsi.mjs';

const ndxTemperatureMetrics = [
  {key:'rsi', label:'RSI', unit:'', thresholds:[30, 40, 60, 70]},
  {key:'vxnPercentile', label:'VXN 历史分位', unit:'%', thresholds:[95, 75, 25, 5]},
  {key:'peakDrawdown', label:'历史高点回撤', unit:'%', thresholds:[-30, -20, -10, -5]},
  {key:'threeYearDrawdown', label:'近3年高点回撤', unit:'%', thresholds:[-30, -20, -10, -5]},
  {key:'ma200Percentile', label:'日线 MA200 偏离率历史分位', unit:'%', thresholds:[5, 25, 75, 95]},
];
export const qqqBuyMetrics = [
  {key:'retracement', label:'斐波那契回撤位', defaultCold:78.6},
  {key:'drawdown', label:'距波段高点跌幅', defaultCold:20},
];
const ndxPeriods = [
  {key:'rsi', label:'RSI', max:250},
];
const ndxDefaultPeriods = {rsiPeriod:6, rsiTimeframe:'month'};
const ndxTimeframes = ['day','week','month'];
const ndxBoundaries = ['冷/凉界','凉/平界','平/温界','温/热界'];
const ndxCompositeDefaults = {weights:{rsi:50, vxnPercentile:50, peakDrawdown:0, threeYearDrawdown:0, ma200Percentile:0}, bands:[1.8,2.6,3.4,4.0]};
export const NDX_TEMPERATURE_DEFAULTS = {...ndxDefaultPeriods, ...ndxCompositeDefaults,
  ...Object.fromEntries(ndxTemperatureMetrics.map(m => [m.key, m.thresholds])),
  ...Object.fromEntries(qqqBuyMetrics.map(m => [m.key + 'Cold', m.defaultCold]))};
export const ndxTemperatureKey = 'a-share-market-dashboard:ndx-temperature:thresholds:v1';
const ndxDayMs = 86400000;
const ndxHistoryStart = '1996-01-01';

function ndxPreviousSession(date) {
  let stamp = Date.parse(date + 'T00:00:00Z');
  let day;
  do {
    stamp -= ndxDayMs;
    day = new Date(stamp).toISOString().slice(0, 10);
  } while (nasdaqTradingDay(day) === false);
  return nasdaqTradingDay(day) ? day : null;
}

function ndxDueClose(now) {
  const local = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/New_York', year:'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', hourCycle:'h23'}).format(now);
  const date = local.slice(0, 10);
  return nasdaqTradingDay(date) && Number(local.slice(-2)) >= 16 ? date : ndxPreviousSession(date);
}

function ndxParameterError(config) {
  for (const {key, label, max} of ndxPeriods) {
    const period = config?.[key + 'Period'];
    if (!Number.isInteger(period) || period < 2 || period > max)
      return {field:key + 'Period', message:`${label}周期应为 2 到 ${max} 的整数。`};
    if (!ndxTimeframes.includes(config[key + 'Timeframe']))
      return {field:key + 'Timeframe', message:label + '请选择日线、周线或月线。'};
  }
  for (const {key, label} of ndxTemperatureMetrics) {
    const cuts = config?.[key];
    if (!Array.isArray(cuts) || cuts.length !== 4) return {field:key + '0', message:label + '需要四个分界值。'};
    for (const [i, cut] of cuts.entries()) {
      const field = key + i;
      if (!Number.isFinite(cut)) return {field, message:label + '的每个分界都需要填写有效数值。'};
      if (key === 'vxnPercentile' && i && cut >= cuts[i-1]) return {field, message:'VXN 分界从冷到热须严格递减。'};
      if (key !== 'vxnPercentile' && i && cut <= cuts[i - 1]) return {field, message:label + '的分界值从冷到热须严格递增。'};
      if ((['rsi','vxnPercentile','ma200Percentile'].includes(key)) && (cut < 0 || cut > 100)) return {field, message:label + '分界值应在 0 到 100 之间。'};
      if (['peakDrawdown','threeYearDrawdown'].includes(key) && (cut <= -100 || cut > 0)) return {field, message:label + '分界值须大于 −100% 且不高于 0%。'};
    }
  }
  let total = 0;
  for (const {key,label} of ndxTemperatureMetrics) {
    const weight = config.weights?.[key];
    if (!Number.isInteger(weight) || weight < 0 || weight > 100)
      return {field:key + 'Weight', message:label + '权重应为 0～100 的整数。'};
    total += weight;
  }
  if (total !== 100) return {field:'rsiWeight', message:'指标权重合计须为 100%。'};
  return ndxBandError(config.bands);
}

function ndxBandError(bands) {
  if (!Array.isArray(bands) || bands.length !== 4) return {field:'band0', message:'请填写四个温区上限。'};
  for (const [i,v] of bands.entries()) {
    const field = 'band' + i, name = DIVIDEND_TEMPERATURE_BANDS[i].name;
    if (!Number.isInteger(v * 10) || v < 1.1 || v > 4.9)
      return {field, message:`${name}区上限须在 1.1～4.9 分之间，精确到 0.1 分。`};
    if (i < 3 && v >= bands[i+1])
      return {field, message:`${name}区上限须小于${DIVIDEND_TEMPERATURE_BANDS[i+1].name}区上限。`};
  }
  return null;
}

export function qqqBuyThresholdError(config) {
  for (const {key, label} of qqqBuyMetrics) {
    const field = key + 'Cold', cut = config[field];
    if (key === 'retracement' && (!Number.isFinite(cut) || cut < 0))
      return {field, message:label + '的门槛须为非负百分比。'};
    if (key === 'drawdown' && (!Number.isFinite(cut) || cut <= 0))
      return {field, message:label + '的买入指标门槛须大于 0%。'};
    if (key === 'drawdown' && cut >= 100) return {field, message:'距波段高点跌幅的门槛须小于 100%。'};
  }
  return null;
}

export function ndxTemperatureThresholdError(config) {
  return (ndxParameterError({...ndxCompositeDefaults, ...ndxDefaultPeriods, ...config}) ?? qqqBuyThresholdError(config))?.message ?? '';
}

// The latest period can be provisional. Earlier periods need their actual final Nasdaq close.
function ndxContinuousRows(rows, timeframe, limit = Infinity) {
  const periods = dividendTemperatureScoringRows(rows, timeframe);
  if (!periods.length || !nasdaqTradingDay(periods.at(-1).date)) return [];
  let start = periods.length - 1;
  while (start > 0 && periods.length - start < limit
      && periods[start - 1].date === ndxPreviousSession(temperaturePeriodStart(periods[start].date, timeframe))) start--;
  return periods.slice(start);
}

const ndxRankLookback = 2520;
const ndxRankPeriod = 200;

function ndxDailyDeviationRank() {
  const closes = [], deviations = [];
  return (close, rankToday) => {
    closes.push(close);
    if (closes.length > ndxRankPeriod) closes.shift();
    if (closes.length < ndxRankPeriod) return null;
    const average = closes.reduce((sum, price) => sum + price, 0) / ndxRankPeriod;
    const deviation = close / average - 1;
    deviations.push(deviation);
    if (deviations.length > ndxRankLookback) deviations.shift();
    return rankToday && deviations.length === ndxRankLookback ? percentileRank(deviations, deviation) : null;
  };
}

function ndxMa200Percentile(rows) {
  const required = ndxRankPeriod + ndxRankLookback - 1;
  if (rows.length < required) return null;
  const daily = ndxContinuousRows(rows, 'day', required);
  if (daily.length < required) return null;
  const rank = ndxDailyDeviationRank();
  for (const row of daily.slice(0,-1)) rank(row.close, false);
  return rank(daily.at(-1).close, true);
}

// Rank against observations available through that close, counting ties inclusively.
export function vxnHistoricalPercentiles(daily) {
  const ranks = new Map(), sorted = [];
  for (const [date,close] of [...new Map(daily)].sort(([a],[b])=>a.localeCompare(b))) {
    if (!Number.isFinite(close) || close <= 0) continue;
    let lo = 0, hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sorted[mid] <= close) lo = mid + 1;
      else hi = mid;
    }
    sorted.splice(lo,0,close);
    if (sorted.length >= 252) ranks.set(date,(lo+1)/sorted.length*100);
  }
  return ranks;
}

// Keep the largest closes at the front; a gap invalidates the window until it rolls out.
function ndxThreeYearPeak() {
  const candidates = [];
  let lastMissing;
  return (row, gap, previousSession) => {
    if (gap) lastMissing = previousSession ?? '1995-12-31';
    const year = Number(row.date.slice(0,4)) - 3;
    const monthDay = row.date.slice(5);
    const cutoff = year + '-' + (monthDay === '02-29' ? '02-28' : monthDay);
    while (candidates.length && candidates[0].date <= cutoff) candidates.shift();
    while (candidates.length && candidates.at(-1).close <= row.close) candidates.pop();
    candidates.push(row);
    return lastMissing > cutoff ? null : candidates[0];
  };
}

export function ndxTemperatureTechnicals(history, config = NDX_TEMPERATURE_DEFAULTS, vxnRanks) {
  const rows = history.filter(row => nasdaqTradingDay(row.date));
  const date = rows.at(-1)?.date ?? null;
  const {rsiPeriod, rsiTimeframe} = config;
  const rsiPrices = ndxContinuousRows(rows, rsiTimeframe).map(row => row.close);
  const rsi = dividendRsiSeries(rsiPrices, rsiPeriod).at(-1) ?? null;
  const peak = rows.reduce((best, row) => !best || row.close >= best.close ? row : best, null);
  const peakDrawdown = peak ? (rows.at(-1).close / peak.close - 1) * 100 : null;
  const rollingPeak = ndxThreeYearPeak();
  let threeYearPeak = null, previousDate;
  // At most 1,097 calendar dates fall in a three-year window.
  for (const row of rows.slice(-1098)) {
    const expected = ndxPreviousSession(row.date);
    threeYearPeak = rollingPeak(row, previousDate !== expected, expected);
    previousDate = row.date;
  }
  const threeYearDrawdown = threeYearPeak ? (rows.at(-1).close / threeYearPeak.close - 1) * 100 : null;
  return {date, rsi, peak, peakDrawdown, threeYearPeak, threeYearDrawdown, ma200Percentile:ndxMa200Percentile(rows), vxnPercentile:vxnRanks?.get(date) ?? null};
}

function ndxMetricLabel(metric, config) {
  if (metric.key === 'rsi') return `${temperatureTimeframeLabel(config.rsiTimeframe)} RSI(${config.rsiPeriod}) 动态值`;
  return metric.label;
}

export function calculateQqqBuyIndicators(close, anchors, config) {
  const high = anchors?.high, low = anchors?.low;
  const hasPeak = Number.isFinite(close) && close > 0 && Number.isFinite(high) && high > 0;
  const retracement = hasPeak && Number.isFinite(low) && high > low && low > 0
    ? (high - close) / (high - low) * 100 : null;
  const drawdown = hasPeak ? Math.max(0, (high - close) / high * 100) : null;
  const referenceValues = {retracement, drawdown};
  return qqqBuyMetrics.map(({key, label, defaultCold}) => {
    const value = referenceValues[key], threshold = config[key + 'Cold'] ?? defaultCold;
    return {key, label, value, threshold, reached:value === null ? null : value >= threshold - 1e-10};
  });
}

function ndxBaseTemperature(technical, config) {
  const {weights, bands} = {...ndxCompositeDefaults, ...config};
  const periods = {...ndxDefaultPeriods, ...config};
  const components = ndxTemperatureMetrics.map(metric => {
    const {key, unit, thresholds} = metric;
    const percent = weights[key] ?? 0;
    const weight = percent / 100;
    const label = ndxMetricLabel(metric, periods);
    const value = technical?.[key] ?? null;
    // Ignore floating-point noise when a computed percentage lies exactly on a boundary.
    const tier = Number.isFinite(value) ? (config[key] ?? thresholds).filter(cut => value >= cut - 1e-10).length : null;
    const score = tier === null ? null : key === 'vxnPercentile' ? 5 - tier : 1 + tier;
    return {key, label, unit, value, score, weight, contribution:weight === 0 ? 0 : score === null ? null : score * percent / 100};
  });
  const score = components.every(row => row.contribution !== null) ? Math.round(components.reduce((sum, row) => sum + row.contribution, 0) * 100) / 100 : null;
  return {components, score, rawBand:score === null ? null : dividendTemperatureBand(score, bands)};
}

export function calculateNdxTemperature(technical, close, anchors, config = NDX_TEMPERATURE_DEFAULTS) {
  return {...ndxBaseTemperature(technical, config), references:calculateQqqBuyIndicators(close, anchors, config)};
}

const ndxTempNumber = value => Number.isFinite(value) ? value.toFixed(2) : '—';

// Replace the unfinished period's close each day. Commit it only when the next period starts.
function ndxPeriodHistory(timeframe) {
  let key, lastDate, prices = [];
  return row => {
    const start = temperaturePeriodStart(row.date, timeframe);
    if (start === key) prices[prices.length - 1] = row.close;
    else {
      if (lastDate !== ndxPreviousSession(start)) prices = [];
      prices.push(row.close);
      key = start;
    }
    lastDate = row.date;
    return prices;
  };
}

export function backtestNdxTemperature(rows, config = NDX_TEMPERATURE_DEFAULTS, vxnRanks) {
  const sessions = rows.filter(row => row.date >= ndxHistoryStart && nasdaqTradingDay(row.date));
  if (!sessions.length) return {points:[], limited:true};
  const rsiHistory = ndxPeriodHistory(config.rsiTimeframe);
  const rollingPeak = ndxThreeYearPeak();
  let peak = 0, previousSession, rank = ndxDailyDeviationRank();
  const points = [];
  for (const row of sessions) {
    peak = Math.max(peak, row.close);
    const rsiPrices = rsiHistory(row);
    const expected = ndxPreviousSession(row.date);
    const gap = previousSession !== expected;
    const threeYearPeak = rollingPeak(row, gap, expected);
    previousSession = row.date;
    if (gap) rank = ndxDailyDeviationRank();
    const ma200Percentile = rank(row.close, true);
    const technical = {
      rsi: dividendRsiSeries(rsiPrices, config.rsiPeriod).at(-1) ?? null,
      vxnPercentile:vxnRanks?.get(row.date) ?? null,
      peakDrawdown: (row.close / peak - 1) * 100,
      threeYearDrawdown: threeYearPeak ? (row.close / threeYearPeak.close - 1) * 100 : null,
      ma200Percentile,
    };
    const {score, rawBand, components} = ndxBaseTemperature(technical, config);
    const point = {date:row.date, close:row.close, score, band:rawBand, gap, peakDrawdown:technical.peakDrawdown,
      componentScores:components.map(c => c.score), componentValues:components.map(c => c.value)};
    points.push(point);
  }
  return {points, limited:ndxPreviousSession(sessions[0].date) >= ndxHistoryStart};
}


export const ndxDefaultTradeMaPeriod = 250;

export const ndxMonthlyBandRule = Object.freeze({type:'monthly-bollinger'});
export const ndxDefaultBuyCycle = Object.freeze({frequency:'cycle', reset:'reclaim-high'});
export const ndxDefaultDrawdownBuyRule = Object.freeze({
  type:'peak-drawdown',
  thresholds:Object.freeze([-20,-35,-50,-65,-80]),
  unitsByTier:Object.freeze([1,1,1,1,1]),
  tolerance:0.5,
});
const ndxDrawdownBuyKeys = ['drawdown-1','drawdown-2','drawdown-3','drawdown-4','drawdown-5'];

export function ndxDrawdownBuyTolerance({thresholds,tolerance}) {
  const preset = ndxDefaultDrawdownBuyRule.tolerance;
  return tolerance === undefined ? (thresholds[0] < -preset ? preset : 0) : tolerance;
}

export function ndxActualDrawdownThreshold(target,tolerance) {
  return Number((target + tolerance).toPrecision(15));
}

export function ndxDrawdownBuyLevels(rule) {
  const {thresholds,unitsByTier} = rule;
  const tolerance = ndxDrawdownBuyTolerance(rule);
  return thresholds.map((threshold,i) => {
    const actualThreshold = ndxActualDrawdownThreshold(threshold,tolerance);
    const percent = '−' + Math.abs(actualThreshold) + '%';
    return {key:ndxDrawdownBuyKeys[i],label:'回撤 ' + percent,triggerLabel:'回撤达到 ' + percent,
      threshold,actualThreshold,units:unitsByTier[i]};
  });
}
export { replayNdxEnhancement };
export const ndxEnhancementBuyLevels = [
  {key:'middle', label:'月线中轨'},
  {key:'lower', label:'月线下轨'},
  {key:'three-year', label:'三年线', period:750},
  {key:'five-year', label:'五年线', period:1250},
];

function markMonthlyBandBuys(points) {
  const monthly = ndxPeriodHistory('month');
  const dailyLevels = ndxEnhancementBuyLevels.filter(({period}) => period);
  const totals = dailyLevels.map(() => 0);
  let previous, consecutive = 0;
  for (const [index, point] of points.entries()) {
    if (point.gap) {
      totals.fill(0);
      consecutive = 0;
    }
    consecutive++;
    const closes = monthly(point).slice(-20);
    const middle = closes.length === 20 ? closes.reduce((sum,close) => sum + close,0) / 20 : null;
    const lower = middle === null ? null : middle - 2 * Math.sqrt(closes.reduce((sum,close) => sum + (close-middle)**2,0) / 20);
    const levels = [middle, lower, ...dailyLevels.map(({period}, i) => {
      totals[i] += point.close;
      if (consecutive > period) totals[i] -= points[index - period].close;
      return consecutive >= period ? totals[i] / period : null;
    })];
    if (previous && !point.gap) {
      const buys = [];
      levels.forEach((level,i) => {
        if (level !== null && previous.levels[i] !== null && previous.close >= previous.levels[i] && point.close < level) {
          const {key,label} = ndxEnhancementBuyLevels[i];
          buys.push({key,label,level});
        }
      });
      if (buys.length) point.tradeSignal = {buys};
    }
    previous = {close:point.close,levels};
  }
}

function markNdxDrawdownBuys(points,rules) {
  const levels = ndxDrawdownBuyLevels(rules).filter(tier=>tier.units > 0);
  let peak = 0, previous;
  for (const point of points) {
    peak = Math.max(peak,point.close);
    if (previous && !point.gap) {
      const buys = [];
      for (const tier of levels) {
        const level = peak * (1 + tier.actualThreshold / 100);
        const margin = peak * 1e-12;
        if (previous.close > level + margin && point.close <= level + margin) buys.push({...tier,level});
      }
      if (buys.length) point.tradeSignal = {buys,referenceHigh:peak};
    }
    previous = point;
  }
}

function markNdxBuyCandidates(points, rules, vxnCloses) {
  if (!points.length) return;
  if (rules.type === ndxDefaultDrawdownBuyRule.type) return markNdxDrawdownBuys(points,rules);
  if (rules.type === ndxMonthlyBandRule.type) return markMonthlyBandBuys(points);
  const maPeriod = rules.maPeriod ?? ndxDefaultTradeMaPeriod;
  const crossings = ndxMonthlyRsiCrossings(points, rules.rsiCrossBelow);
  const band = DIVIDEND_TEMPERATURE_BANDS.findIndex(item => item.name === rules.temperatureBand);
  const byDate = new Map(points.map((point, i) => [point.date, i]));
  for (const signal of crossings) {
    const i = byDate.get(signal.date), point = points[i];
    if (point.band !== band || i + 1 < maPeriod) continue;
    const vxnClose = vxnCloses?.get(point.date);
    if (rules.vxnMin !== undefined && (!Number.isFinite(vxnClose) || vxnClose <= 0 || vxnClose < rules.vxnMin)) continue;
    const window = points.slice(i + 1 - maPeriod, i + 1);
    if (window.slice(1).some(day => day.gap)) continue;
    const difference = window.reduce((sum, day) => sum + (day.close - point.close), 0) / maPeriod;
    if (difference <= 0) continue;
    // Only closes available at the signal date may confirm a historical upswing.
    const {high} = qqqPreviousUpswing({rows:points.slice(0, i + 1), current:point});
    const decline = qqqDeclineFromHigh(high?.close, point.close);
    if (decline !== null && decline >= rules.drawdownCold - 1e-10) {
      point.tradeSignal = {maPeriod, average:point.close + difference, decline, rsi:signal.rsi, previousRsi:signal.previousRsi,
        waveHigh:high.close};
      if (rules.vxnMin !== undefined) point.tradeSignal.vxnClose = vxnClose;
    }
  }
}

function applyNdxBuyCycle(points, reset) {
  const filled = new Set();
  const hotBand = DIVIDEND_TEMPERATURE_BANDS.length - 1;
  let resetHigh = null;
  for (const [index, point] of points.entries()) {
    if (filled.size) {
      const previous = points[index - 1];
      const resetReached = reset === 'enter-hot'
        ? !point.gap && Number.isInteger(previous?.band) && previous.band < hotBand && point.band === hotBand
        : point.close >= resetHigh;
      if (resetReached) {
        filled.clear();
        resetHigh = null;
      }
    }
    if (!point.tradeSignal) continue;
    if (!filled.size && reset === 'reclaim-high') {
      resetHigh = point.tradeSignal.referenceHigh;
      if (resetHigh === undefined) {
        const earliest = qqqYearStart(point.date);
        resetHigh = points[index - 1]?.close ?? point.close;
        for (let i = index - 2; i >= 0 && points[i].date >= earliest; i--) {
          resetHigh = Math.max(resetHigh, points[i].close);
        }
      }
    }
    const buys = point.tradeSignal.buys;
    if (buys) {
      const available = buys.filter(({key}) => !filled.has(key));
      for (const {key} of available) filled.add(key);
      if (available.length) point.tradeSignal.buys = available;
      else delete point.tradeSignal;
    } else if (filled.has('rsi')) {
      delete point.tradeSignal;
    } else {
      filled.add('rsi');
    }
  }
  return filled;
}

function ndxUsesPrincipalReset(rules,buyCycle) {
  // 兼容已保存的回撤方案。收复前高划分下跌周期，各档由实际回款解锁。
  return rules.type === ndxDefaultDrawdownBuyRule.type && buyCycle?.frequency === 'cycle' && buyCycle.reset === 'reclaim-high';
}

export function markNdxTradeDays(points, rules, vxnCloses, buyCycle, sellRule) {
  markNdxBuyCandidates(points,rules,vxnCloses);
  if (sellRule?.type === 'recovery') {
    // 缩放回测时从空仓开始，但仍沿用信号日已知的整轮高低点。
    let high = 0, low = Infinity;
    for (const {close,tradeSignal} of points) {
      if (close >= high) high = low = close;
      else low = Math.min(low,close);
      if (tradeSignal) tradeSignal.rebound = {high,low};
    }
  }
  if (ndxUsesPrincipalReset(rules,buyCycle)) return markNdxPrincipalBuys(points,sellRule);
  return buyCycle?.frequency === 'cycle' ? applyNdxBuyCycle(points,buyCycle.reset) : new Set();
}

function ndxNextBuy({buyThresholds:rule,buyCycle},filled,high,close,open) {
  if (rule.type === ndxMonthlyBandRule.type) return {status:'等待下穿',note:'月线中轨、下轨或长期均线'};
  if (rule.type !== ndxDefaultDrawdownBuyRule.type) {
    return filled.has('rsi') ? {status:'本轮已买入',note:'等待买入条件重置'}
      : {status:'等待组合条件',note:`月线 RSI(6) 下穿 ${rule.rsiCrossBelow} 并满足筛选条件`};
  }
  const tiers = ndxDrawdownBuyLevels(rule).filter(tier=>tier.units > 0);
  if (!tiers.length) return {status:'未启用买入档位'};
  const available = tiers.filter(tier=>!filled.has(tier.key));
  if (!available.length) return {status:'各档已触发',note:buyCycle.reset === 'enter-hot' ? '进入热区后重置'
    : open.length ? '对应本金全额收回后解锁' : '已卖光仍亏损，收复前高后解锁'};
  for (const tier of available) {
    const level = high * (1 + tier.actualThreshold / 100);
    if (close > level + high * 1e-12) return {...tier,level};
  }
  return {status:'等待再次下穿',note:'需先回升至买入线以上'};
}

export function ndxTemperatureHistory(rows, config = NDX_TEMPERATURE_DEFAULTS, vxnRanks) {
  return {...backtestNdxTemperature(rows, config, vxnRanks),
    componentMetrics:ndxTemperatureMetrics.map(metric => ({label:ndxMetricLabel(metric, config), unit:metric.unit}))};
}

export function ndxCurrentEnhancementSignals(points,profile,vxnCloses) {
  if (!profile || !points.length) return {name:null,signals:[]};
  const {name,buyThresholds,buyCycle,sellRule} = profile;
  const history = points.map(({date,close,band,gap})=>({date,close,band,gap}));
  const filled = markNdxTradeDays(history,buyThresholds,vxnCloses,buyCycle,sellRule);
  const replay = replayNdxEnhancement(history,sellRule);
  // Keep the recovery day's sale visible. A trailing stop can also outlive the previous high.
  let peak = history[0];
  for (let i = 1; i < history.length - 1; i++) {
    if (history[i].close >= peak.close) peak = history[i];
  }
  const buys = new Set(), sales = new Map();
  for (const lot of replay.rounds) {
    if (lot.closed && lot.closed <= peak.date) continue;
    for (const order of lot.orders) buys.add(order.date);
    if (lot.closed) {
      if (!sales.has(lot.closed)) sales.set(lot.closed,[]);
      sales.get(lot.closed).push(lot.orders[0].date);
    }
  }
  const signals = [];
  for (const {date,close,tradeSignal} of history) {
    if (sales.has(date)) signals.push({date,close,timeframe:'day',category:'enhance-sell',direction:'up',
      detail:ndxSellsPerOrder(sellRule)
        ? `${ndxSellLabel(sellRule)} · 收回 ${sales.get(date).join('、')} 买入的本金`
        : ndxSellLabel(sellRule)});
    if (buys.has(date)) {
      const tiers = tradeSignal.buys;
      const condition = tiers ? tiers.map(tier=>tier.triggerLabel ?? tier.label).join('、')
        : `月线 RSI(6) 下穿 ${buyThresholds.rsiCrossBelow} · 回撤 ${tradeSignal.decline.toFixed(2)}%`;
      signals.push({date,close,timeframe:'day',category:'enhance-buy',direction:'down',
        detail:`${condition} · 买入 ${ndxEnhancementOrderUnits(tradeSignal)} 份`});
    }
  }
  const last = replay.points.at(-1);
  const open = replay.rounds.filter(lot=>!lot.closed);
  const nextBuy = ndxNextBuy(profile,filled,Math.max(peak.close,last.close),last.close,open);
  return {name,peakDate:peak.date,peakClose:peak.close,signals,nextBuy,open,sellRule};
}

export function ndxTemperatureReplay(rows, config, vxnRanks, trade, vxnCloses, buyCycle, sellRule) {
  const {end} = investmentConfig.backtestRange;
  // 增强策略从首个信号起保留持仓和现金流，普通定投沿用配置的起点。
  const start = trade ? ndxHistoryStart : investmentConfig.backtestRange.start;
  const history = ndxTemperatureHistory(trade ? rows : rows.filter(row => row.date <= end), config, vxnRanks);
  if (trade) markNdxTradeDays(history.points, trade, vxnCloses, buyCycle, sellRule);
  const points = history.points.filter(point => point.date >= start && point.date <= end);
  const limited = !points.length || ndxPreviousSession(points[0].date) >= start;
  return {...history, points, limited, fullPoints:history.points};
}

export function ndxEnhancementPlans(history,profiles,{vxnCloses,selected}) {
  const signals = new Map();
  return profiles.map(plan=>{
    const resetBySale = ndxUsesPrincipalReset(plan.buyThresholds,plan.buyCycle);
    const key = JSON.stringify([plan.buyThresholds,plan.buyCycle,resetBySale ? plan.sellRule : plan.sellRule?.type === 'recovery']);
    if (!signals.has(key)) {
      const all = history.map(({date,close,gap,band})=>({date,close,gap,band}));
      markNdxTradeDays(all,plan.buyThresholds,vxnCloses,plan.buyCycle,plan.sellRule);
      // 每个方案只附带信号日与候选下穿日，图表缩放时共用行情并重算区间持仓。
      const byDate = {};
      for (const point of all) if (point.tradeSignal || point.drawdownCrossing) byDate[point.date] = point;
      signals.set(key,byDate);
    }
    return {name:plan.name,selected:plan.name === selected,sellRule:plan.sellRule,signalsByDate:signals.get(key)};
  });
}

export function compareNdxEnhancements(history,profiles,options) {
  const plans = ndxEnhancementPlans(history,profiles,options);
  const points = history.filter(p=>p.date >= options.start && p.date <= options.end);
  return replayNdxComparison(points,plans,options.unitYuan).columns;
}

export function ndxMonthEndTemperatures(points) {
  if (!points.length) return [];
  const bandsByDate = new Map(points.map(({date,band}) => [date,band]));
  const last = points.at(-1).date;
  const boundary = new Date(temperaturePeriodStart(points[0].date,'month') + 'T00:00:00Z');
  const months = [];
  while (true) {
    boundary.setUTCMonth(boundary.getUTCMonth() + 1);
    const date = ndxPreviousSession(boundary.toISOString().slice(0,10));
    if (!date || date > last) return months;
    months.push({date,band:bandsByDate.get(date) ?? null});
  }
}

const ndxExtremeMonthBands = new Set([0,DIVIDEND_TEMPERATURE_BANDS.length - 1]);

export function ndxTemperatureMonthObservations(points) {
  const monthEnds = ndxMonthEndTemperatures(points).filter(({band}) => !ndxExtremeMonthBands.has(band));
  const extremeDays = points.filter(({band}) => ndxExtremeMonthBands.has(band));
  return [...monthEnds,...extremeDays].sort((a,b) => a.date.localeCompare(b.date))
    .map(({date,band}) => ({time:Date.parse(date), month:date.slice(0,7), band}));
}

export function summarizeNdxTemperatureMonths(observations, start = -Infinity, end = Infinity) {
  const groups = DIVIDEND_TEMPERATURE_BANDS.map(() => new Map());
  const counted = new Set();
  let missing = 0;
  for (const {time,month,band} of observations) {
    if (time < start || time > end) continue;
    if (band === null) { missing++; continue; }
    const group = groups[band];
    group.set(month,(group.get(month) ?? 0) + 1);
    counted.add(month);
  }
  return {monthsByBand:groups.map(months => Array.from(months,([month,days]) => ({month,days}))), total:counted.size, missing};
}

const ndxVisibleMonthRows = 12;
const ndxMonthDistribution = `<section class="ndx-month-distribution" aria-labelledby="ndx-month-title">
  <div class="ndx-month-panel">
    <header class="qqq-fib-card-head">
      <h4 id="ndx-month-title">温区月份分布</h4>
      <button class="button-secondary" type="button" data-ndx-month-fullscreen hidden>全屏</button>
    </header>
    <p data-ndx-month-coverage></p>
    <div class="ndx-month-scroll" role="region" aria-label="按温区排列的年月" tabindex="-1" hidden style="--visible-month-rows:${ndxVisibleMonthRows}">
      <dl class="ndx-month-columns" data-ndx-month-chart></dl>
    </div>
  </div>
  <dialog class="ndx-month-fullscreen" aria-labelledby="ndx-month-title"></dialog>
</section>`;

function initNdxMonthFullscreen(section) {
  const document = section.ownerDocument;
  const win = document.defaultView;
  const panel = section.querySelector('.ndx-month-panel');
  const dialog = section.querySelector('dialog');
  const scroll = section.querySelector('.ndx-month-scroll');
  const button = section.querySelector('[data-ndx-month-fullscreen]');
  let previousScroll, previousPageScroll, opening = false;
  function showState(expanded) {
    button.textContent = expanded ? '退出全屏' : '全屏';
    scroll.scrollTop = previousScroll;
    button.focus({preventScroll:true});
    if (!expanded) win.scrollTo({...previousPageScroll,behavior:'instant'});
  }
  panel.addEventListener('fullscreenchange', () => showState(document.fullscreenElement === panel));
  dialog.addEventListener('close', () => {
    dialog.before(panel);
    showState(false);
  });
  button.addEventListener('click', async () => {
    if (dialog.open) { dialog.close(); return; }
    if (document.fullscreenElement === panel) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (opening) return;
    previousScroll = scroll.scrollTop;
    previousPageScroll = {left:win.scrollX,top:win.scrollY};
    if (document.fullscreenEnabled && panel.requestFullscreen) {
      opening = true;
      try { await panel.requestFullscreen(); return; }
      catch { if (!panel.isConnected) return; }
      finally { opening = false; }
    }
    dialog.append(panel);
    dialog.showModal();
    showState(true);
  });
}

function renderNdxMonthDistribution(section, {monthsByBand,total,missing}) {
  const groups = DIVIDEND_TEMPERATURE_BANDS.map((band,i) => ({...band,months:monthsByBand[i],showDays:ndxExtremeMonthBands.has(i)}));
  const tallest = Math.max(...groups.map(group => group.months.length));
  const scrollable = tallest > ndxVisibleMonthRows;
  const coverage = total ? `${total} 个有效月份` : '所选区间暂无符合条件的月份';
  section.querySelector('[data-ndx-month-coverage]').textContent = '冷、热区按日收盘统计月内命中天数，凉、平、温区按月末收盘'
    + ` · ${coverage} · 同月可计入多区${missing ? ` · ${missing} 个月缺少月末行情或评分` : ''}${scrollable ? ' · 向上滚动查看较早月份' : ''}`;
  const scroll = section.querySelector('.ndx-month-scroll');
  scroll.hidden = !total;
  scroll.tabIndex = scrollable ? 0 : -1;
  section.querySelector('[data-ndx-month-fullscreen]').hidden = !total;
  section.querySelector('[data-ndx-month-chart]').innerHTML = total ? `
    ${groups.map(({name,color,months,showDays}) => `<div class="ndx-month-column">
      <dt>${name}区 <small><span data-ndx-month-count>${months.length} 月</span> <span data-ndx-month-share>${(100 * months.length / total).toFixed(1)}%</span></small></dt>
      <dd>${months.length ? `<ul class="ndx-month-stack" role="list">${months.map(({month,days}) =>
        `<li class="dt-segment-${color}"><time datetime="${month}">${month}</time>${showDays ? ` <span class="ndx-month-days" data-ndx-month-days>${days} 天</span>` : ''}</li>`).join('')}</ul>` : ''}</dd>
    </div>`).join('')}` : '';
}

export function migrateNdxTemperatureConfig(stored) {
  const {deviation,maPeriod,maTimeframe,weights,...saved} = stored;
  const {deviation:oldWeight,...currentWeights} = weights ?? {};
  return {...NDX_TEMPERATURE_DEFAULTS,...saved,weights:{...ndxCompositeDefaults.weights,...currentWeights,
    vxnPercentile:currentWeights.vxnPercentile ?? oldWeight ?? ndxCompositeDefaults.weights.vxnPercentile}};
}

export function initNdxTemperature(root, onBandChange, readStrategyRules, investmentFileError = '') {
  const win = root.ownerDocument.defaultView;
  const dailySignals = root.ownerDocument.querySelectorAll('.qqq-daily-signal');
  const signalFields = root.querySelector('#ndx-daily-signal-fields').content;
  const strategySignal = root.querySelector('.qqq-daily-signal');
  strategySignal.append(signalFields.cloneNode(true));
  const overviewTrack = root.ownerDocument.querySelector('[data-overview-temperature-track]');
  let lastOverviewTrack;
  const output = root.querySelector('[data-ndx-output]');
  const form = root.ownerDocument.querySelector('#ndx-temperature-parameters form');
  const feedback = form.querySelector('[role="status"]');
  let config = NDX_TEMPERATURE_DEFAULTS, technical, rows, current, status, vxnRanks, vxnCloses;
  let historical = false;
  let lastOutput, lastGauge;
  const replayCard = root.ownerDocument.getElementById('ndx-backtest-card');
  const technicalDisclosure = replayCard.closest('details');
  const backtest = replayCard.querySelector('[data-ndx-backtest-result]');
  const replayStatus = replayCard.querySelector('[data-ndx-backtest-status]');
  const returnsCard = root.ownerDocument.getElementById('ndx-returns-card');
  const strategyDisclosure = returnsCard.closest('details');
  const enhancementCard = root.ownerDocument.getElementById('ndx-enhancement-backtest');
  const updateDrawdown = initNdxEnhancementDrawdown(root.ownerDocument.getElementById('ndx-enhancement-drawdown'));
  const enhancementStatus = enhancementCard.querySelector('[data-ndx-enhancement-status]');
  const enhancementResult = enhancementCard.querySelector('[data-ndx-enhancement-result]');
  const comparison = enhancementCard.querySelector('[data-enhancement-comparison]');
  const comparisonTable = comparison.querySelector('[data-comparison-table]');
  const comparisonCaption = comparison.querySelector('[data-comparison-caption]');
  const enhancementAmountForm = enhancementCard.querySelector('[data-ndx-enhancement-amounts]');
  const enhancementUnitInput = enhancementAmountForm.elements.unitYuan;
  const enhancementAmountStatus = enhancementCard.querySelector('#ndx-enhancement-amount-status');
  const enhancementAmountKey = 'a-share-market-dashboard:ndx-enhancement-unit-yuan:v1';
  enhancementUnitInput.value = qqqDefaultAmounts.unitYuan;
  try {
    enhancementUnitInput.value = win.localStorage.getItem(enhancementAmountKey) ?? enhancementUnitInput.value;
  } catch { /* 默认金额仍可用于回测。 */ }
  if (!enhancementUnitInput.validity.valid) enhancementUnitInput.value = qqqDefaultAmounts.unitYuan;
  let enhancementUnitYuan = enhancementUnitInput.valueAsNumber;
  let renderedEnhancement;
  enhancementResult.addEventListener('ndx-enhancement-window-changed', ({detail:{label,start,columns}}) => {
    comparisonCaption.textContent = start
      ? `${label} · 每份 ${enhancementUnitYuan} 元 · ${columns.length} 个增强策略`
      : `${label} · 区间内无交易日`;
    comparisonTable.innerHTML = start ? renderNdxEnhancementComparison(columns) : '';
    comparison.hidden = false;
  });
  enhancementUnitInput.addEventListener('input', () => { enhancementAmountStatus.hidden = true; });
  enhancementAmountForm.addEventListener('submit', event => {
    event.preventDefault();
    let message = '';
    if (!enhancementUnitInput.reportValidity()) {
      message = '每份金额须大于等于 0.01 元，最多两位小数。';
    } else {
      enhancementUnitYuan = enhancementUnitInput.valueAsNumber;
      try {
        win.localStorage.setItem(enhancementAmountKey,String(enhancementUnitYuan));
      } catch {
        message = '已按新金额回测，浏览器未能保存该金额。';
      }
      syncEnhancementReplay();
    }
    enhancementAmountStatus.textContent = message;
    enhancementAmountStatus.hidden = !message;
  });
  const rollingCard = strategyDisclosure.querySelector('#ndx-rolling-card');
  const rollingOutput = rollingCard.querySelector('[data-ndx-rolling-results]');
  const rollingPeriods = rollingCard.querySelector('[data-ndx-rolling-periods]');
  const rollingCache = new Map();
  let rollingTerm = 10;
  rollingPeriods.innerHTML = Object.entries(rollingInvestmentTerms).map(([years,label]) =>
    `<button type="button" data-rolling-years="${years}" aria-pressed="${Number(years) === rollingTerm}" aria-controls="ndx-rolling-results">${label}</button>`
  ).join('');
  rollingPeriods.addEventListener('click',event => {
    const button = event.target.closest('[data-rolling-years]');
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    rollingTerm = Number(button.dataset.rollingYears);
    for (const item of rollingPeriods.children) item.setAttribute('aria-pressed',String(item === button));
    rollingCard.querySelector('h3').textContent = `不同起投年份的${rollingInvestmentTerms[rollingTerm]}定投收益对比`;
    showRollingInvestment();
  });
  const profileSelect = returnsCard.querySelector('[data-ndx-profile]');
  const returnsBody = returnsCard.querySelector('[data-ndx-returns-body]');
  const returnsStatus = returnsCard.querySelector('[data-ndx-returns-status]');
  const returnsButton = returnsCard.querySelector('[data-ndx-returns-backtest]');
  const fundingSelect = returnsCard.querySelector('[data-ndx-funding]');
  const reserveInput = returnsCard.querySelector('[data-ndx-reserve-yuan]');
  const unitInput = returnsCard.querySelector('[data-ndx-unit-yuan]');
  let amounts = investmentConfig.amounts ?? qqqDefaultAmounts;
  reserveInput.value = amounts.reserveYuan;
  unitInput.value = amounts.unitYuan;
  fundingSelect.value = investmentConfig.funding;
  const shareInput = root.ownerDocument.querySelector('[data-investment-profit-share]');
  const shareForm = shareInput.form;
  const shareSave = shareForm.querySelector('button');
  const shareStatus = shareForm.querySelector('[role="status"]');
  function showFileRules() {
    const {rebalanceDay,profitShare,coldBudgetUnits,triggers} = investmentConfig.rules;
    const [month,day] = rebalanceDay.split('-').map(Number);
    root.ownerDocument.querySelector('[data-investment-rebalance-day]').textContent = month + ' 月 ' + day + ' 日';
    shareForm.elements.positiveProfit.checked = triggers.positiveProfit;
    shareForm.elements.lowCashReserve.checked = triggers.lowCashReserve;
    shareForm.querySelector('[data-reserve-threshold]').textContent = Number((triggers.cashReserveThreshold * 100).toPrecision(15)) + '%';
    shareInput.value = Number((profitShare * 100).toPrecision(15));
    shareStatus.textContent = '';
    root.ownerDocument.getElementById('qqq-full-position').textContent = '满仓为 ' + coldBudgetUnits + ' 份。';
  }
  showFileRules();
  shareForm.addEventListener('input', () => { shareStatus.textContent = '尚未保存'; });
  shareForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!shareForm.reportValidity() || shareSave.disabled) return;
    const share = shareInput.valueAsNumber / 100;
    const {positiveProfit,lowCashReserve} = shareForm.elements;
    const selection = {positiveProfit:positiveProfit.checked,lowCashReserve:lowCashReserve.checked};
    shareSave.disabled = shareInput.disabled = positiveProfit.disabled = lowCashReserve.disabled = true;
    try {
      await editInvestmentFile(settings => {
        settings.rules.profitShare = share;
        Object.assign(settings.rules.triggers,selection);
      });
    } catch (error) {
      shareStatus.textContent = error.message;
      return;
    } finally {
      shareSave.disabled = shareInput.disabled = positiveProfit.disabled = lowCashReserve.disabled = false;
    }
    showFileRules();
    shareStatus.textContent = '已保存';
    paint();
    syncReturnReplay();
  });
  root.ownerDocument.addEventListener('qqq-investment-file-loaded', () => {
    amounts = investmentConfig.amounts ?? qqqDefaultAmounts;
    reserveInput.value = amounts.reserveYuan;
    unitInput.value = amounts.unitYuan;
    fundingSelect.value = investmentConfig.funding;
    showFileRules();
    renderedParameters = temperatureInputs = renderedReturns = overviewKey = detailKey = undefined;
    annualSignalHistory = undefined;
    paint();
  });
  let pendingReturnProfile, cycleStops, hasHistoryGap;
  const overview = returnsBody.querySelector('[data-ndx-returns-overview]');
  const detail = returnsBody.querySelector('#ndx-annual-detail');
  let returnsPoints, returnProfiles = [], overviewKey, detailKey, detailWindow, fullAnnual;
  const detailPeriod = returnsBody.querySelector('[data-annual-window]');
  const baselineToggle = returnsBody.querySelector('[data-annual-baseline]');
  function syncBaselineRows() {
    for (const row of detail.querySelectorAll('tr[data-annual-series="fixed"]')) {
      row.hidden = !baselineToggle.checked;
      row.parentElement.querySelector('th[scope="rowgroup"]').rowSpan = baselineToggle.checked ? 2 : 1;
    }
  }
  baselineToggle.addEventListener('change',syncBaselineRows);
  function selectDetail() {
    const profile = returnProfiles.find(p => p.key === profileSelect.value);
    if (!profile || !returnsPoints?.length) {
      detail.replaceChildren();
      detailPeriod.textContent = '';
      detailKey = undefined;
      return;
    }
    const {first,last,label} = detailWindow ?? {first:returnsPoints[0].date,last:returnsPoints.at(-1).date};
    detailPeriod.textContent = label ?? `${first} — ${last}`;
    const nextKey = JSON.stringify([profile.key,profile.label,profile.units,fundingSelect.value,amounts,first,last,detailWindow?.cycles]);
    if (nextKey !== detailKey) {
      const sessions = returnsPoints.filter(p=>p.date >= first && p.date <= last);
      detail.innerHTML = sessions.length < 2 ? '<p>所选区间不足两个交易日。</p>'
        : renderInvestmentDetail(sessions,profile.units,profile.label,fundingSelect.value === 'equal',profile.rebalance,profile.capped,amounts,(detailWindow?.annualByProfile ?? fullAnnual)[profile.key]);
      syncBaselineRows();
      detailKey = nextKey;
    }
    returnsCard.querySelector('[data-profile-amounts]').textContent =
      DIVIDEND_TEMPERATURE_BANDS.map(({name}) => name + ' ' + profile.units[name]).join(' · ') + ' 份';
    for (const button of overview.querySelectorAll('[data-show-investment-profile]'))
      button.setAttribute('aria-pressed',String(button.dataset.showInvestmentProfile === profile.key));
  }
  function showRollingInvestment() {
    const expanded = rollingOutput.querySelector('details')?.open;
    if (!rollingCache.has(rollingTerm)) {
      rollingCache.set(rollingTerm,renderRollingInvestment(returnsPoints,cycleStops,returnProfiles,fundingSelect.value === 'equal',amounts,rollingTerm));
    }
    rollingOutput.innerHTML = rollingCache.get(rollingTerm);
    const breakdown = rollingOutput.querySelector('details');
    if (expanded && breakdown) breakdown.open = true;
  }
  function syncReturns({profiles,investmentUnits,activeProfile,useBaseline,isRebalanceEnabled},preferred = profileSelect.value,traces) {
    const active = profiles.find(p => p.name === activeProfile && DIVIDEND_TEMPERATURE_BANDS.every(({name}) => p.units[name] === investmentUnits?.[name]));
    const strategies = profiles.filter(p => p !== active).map(p => ({...p,label:p.name}));
    if (investmentUnits) strategies.unshift({name:'',units:investmentUnits,label:active ? active.name + (useBaseline ? '' : '（当前使用）') : useBaseline ? '日定投方案' : '当前日定投'});
    const plans = strategies.flatMap(strategy => {
      const original = {...strategy,key:'base:' + strategy.name,rebalance:false,capped:usesColdFiveBudget(strategy.units)};
      if (!isRebalanceEnabled(strategy.name || active?.name || '')) return [original];
      return [original, {...original,key:'rebalance:' + strategy.name,rebalance:true,label:strategy.label + ' · 年再平衡'}];
    });
    returnProfiles = plans;
    const nextKey = JSON.stringify([plans,fundingSelect.value,amounts,investmentConfig.rules]);
    if (nextKey !== overviewKey || traces) {
      profileSelect.replaceChildren(...plans.map(p => new win.Option(p.label,p.key)));
      const result = buildInvestmentOverview(returnsPoints,plans,'ndx-temperature-backtest',fundingSelect.value === 'equal',amounts,cycleStops,traces);
      rollingCache.clear();
      showRollingInvestment();
      fullAnnual = result.annualByProfile;
      detailWindow = detailKey = undefined;
      overview.innerHTML = result.html;
      if (traces) pendingInvestmentJournals.set(overview.querySelector('[data-dividend-price-rsi]'),traces);
      overviewKey = nextKey;
      profileSelect.parentElement.hidden = plans.length < 2;
    }
    const selected = plans.find(p => p.key === preferred) ?? plans.find(p => p.key === preferred.replace(/^rebalance:/, 'base:'));
    profileSelect.value = selected?.key ?? plans[0]?.key ?? '';
    selectDetail();
    returnsBody.hidden = false;
  }
  root.ownerDocument.addEventListener('qqq-investment-profiles-changed', event => {
    syncReturnReplay(false,typeof event.detail === 'string' ? 'base:' + event.detail : profileSelect.value);
  });
  root.ownerDocument.addEventListener('qqq-rebalance-changed', () => { paint(); returnsButton.click(); });
  fundingSelect.addEventListener('change', async () => {
    const funding = fundingSelect.value;
    try { await editInvestmentFile(config => { config.funding = funding; }); }
    catch (error) { fundingSelect.value = investmentConfig.funding; returnsStatus.textContent = error.message; return; }
    paint();
    returnsButton.click();
  });
  overview.addEventListener('qqq-investment-window-changed',event => {
    detailWindow = event.detail;
    selectDetail();
  });
  profileSelect.addEventListener('change',selectDetail);
  overview.addEventListener('click', event => {
    const button = event.target.closest('[data-show-investment-profile]');
    if (!button) return;
    profileSelect.value = button.dataset.showInvestmentProfile;
    selectDetail();
  });
  const replayKey = 'a-share-market-dashboard:ndx-backtest-parameters:v1';
  const returnsKey = 'a-share-market-dashboard:ndx-returns-parameters:v1';
  let acceptedParameters, renderedParameters, previewParameters;
  let acceptedReturns, renderedReturns, previewReturns;
  let temperaturePoints, temperatureInputs;
  let monthObservations = [], renderedMonthWindow;
  function showMonthWindow(start, end) {
    const section = backtest.querySelector('.ndx-month-distribution');
    if (!section) return;
    const distribution = summarizeNdxTemperatureMonths(monthObservations,start,end);
    const key = JSON.stringify(distribution);
    if (key === renderedMonthWindow) return;
    renderNdxMonthDistribution(section,distribution);
    renderedMonthWindow = key;
  }
  backtest.addEventListener('ndx-temperature-window-changed', ({detail:{start,end}}) => showMonthWindow(start,end));
  function rememberParameters(key, parameters) {
    try { win.localStorage.setItem(key, parameters); } catch { /* Keep the baseline for this visit. */ }
  }
  function temperatureParameters(next) {
    return [next.rsiPeriod, next.rsiTimeframe, next.bands,
      ...ndxTemperatureMetrics.map(({key}) => [next[key], next.weights[key]])];
  }
  function syncBacktests() {
    syncReplay();
    syncReturnReplay();
    syncEnhancementReplay();
  }
  function syncEnhancementReplay() {
    if (!strategyDisclosure.open || !enhancementCard.getClientRects().length) return;
    const {enhancement,enhancements} = readStrategyRules();
    const key = JSON.stringify([temperatureParameters(config),enhancement,enhancements,investmentConfig.backtestRange.end,enhancementUnitYuan]);
    if (key === renderedEnhancement) return;
    renderedEnhancement = key;
    comparison.hidden = true;
    if (!enhancement || !rows?.length) {
      enhancementResult.replaceChildren();
      enhancementStatus.textContent = enhancement ? '等待纳指收盘数据。' : '请选择已保存的增强策略。';
      enhancementStatus.hidden = false;
      if (!enhancements?.length || !rows?.length) {
        updateDrawdown([],[],{message:enhancementStatus.textContent});
        return;
      }
    }
    const history = enhancement
      ? ndxTemperatureReplay(rows,config,vxnRanks,enhancement.buyThresholds,vxnCloses,enhancement.buyCycle,enhancement.sellRule)
      : ndxTemperatureHistory(rows,config,vxnRanks);
    const fullPoints = history.fullPoints ?? history.points;
    const enhancementPlans = ndxEnhancementPlans(fullPoints,enhancements,{vxnCloses,selected:enhancement?.name});
    const drawdownPlans = enhancementPlans.map((plan,index)=>{
      const rule = enhancements[index].buyThresholds;
      const levels = rule.type === ndxDefaultDrawdownBuyRule.type
        ? ndxDrawdownBuyLevels(rule).filter(tier=>tier.units > 0) : [];
      return {...plan,levels};
    });
    updateDrawdown(fullPoints,drawdownPlans,{unitYuan:enhancementUnitYuan});
    if (!enhancement) return;
    const coverage = history.limited ? '起始行情不完整，仅显示已载入区间' : '';
    enhancementStatus.hidden = true;
    enhancementResult.innerHTML = renderTemperatureHistory(history.points,{key:'ndx-enhancement-returns',
      showEnhancementReturn:true, enhancementUnitYuan, enhancementPlans, sellRule:enhancement.sellRule, showBandStrip:true,
      coverage});
  }
  root.ownerDocument.addEventListener('qqq-strategy-rules-loaded', () => {
    syncBacktests();
    paint();
  });
  const timeframeOptions = ndxTimeframes.map(frame => `<option value="${frame}">${temperatureTimeframeLabel(frame)} · ${temperaturePeriodUnit(frame)}</option>`).join('');
  form.querySelector('[data-ndx-periods]').innerHTML = ndxPeriods.map(({key,label,max}) => `
    <label><span data-ndx-period-label="${key}">${label}周期</span><input name="${key}Period" type="number" min="2" max="${max}" step="1" required aria-describedby="ndx-parameter-status"></label>
    <label>${label}单位<select name="${key}Timeframe">${timeframeOptions}</select></label>`).join('');
  const thresholdRows = ndxTemperatureMetrics.map(({key,label,unit}) => {
    const cells = ndxBoundaries.map((boundary, index) => {
      return `<td><label><span>${boundary}</span><input type="number" step="any" required name="${key}${index}" aria-label="${label} ${boundary}" aria-describedby="ndx-parameter-status"></label></td>`;
    }).join('');
    return `<tr><th scope="row"><strong data-ndx-parameter-name="${key}">${label}</strong><small>${unit ? unit + ' · ' : ''}${key === 'vxnPercentile' ? '越高越冷' : '越高越热'}</small></th>${cells}</tr>`;
  }).join('');
  form.querySelector('[data-ndx-fields]').innerHTML = `<table class="ndx-thresholds" aria-label="核心指标评分区间">
    <thead><tr><th scope="col">指标</th>${ndxBoundaries.map(name => '<th scope="col">' + name + '</th>').join('')}</tr></thead>
    <tbody>${thresholdRows}</tbody></table>`;
  form.querySelector('[data-ndx-scale]').innerHTML = renderTemperatureScoreLegend();
  form.querySelector('[data-ndx-weights]').innerHTML = ndxTemperatureMetrics.map(({key,label}) =>
    `<label>${label}权重（%）<input name="${key}Weight" type="number" min="0" max="100" step="1" required aria-describedby="ndx-parameter-status"></label>`).join('');
  const {sliders, updateBandScale} = initQqqBandSliders(form.querySelector('[data-ndx-bands]'),'ndx');
  function updateCompositePreview() {
    const total = form.querySelector('[data-ndx-weight-total]');
    const terms = [];
    let sum = 0;
    for (const {key,label} of ndxTemperatureMetrics) {
      const value = form.elements[key + 'Weight'].valueAsNumber;
      sum += value;
      terms.push(`${label}评分 × ${Number.isFinite(value) ? value : '—'}%`);
    }
    total.textContent = `权重合计 ${Number.isFinite(sum) ? sum : '—'}%`;
    total.classList.toggle('dt-error', sum !== 100);
    form.querySelector('[data-ndx-formula]').textContent = terms.join(' ＋ ');
    updateBandScale();
  }
  function updatePeriodLabels() {
    for (const {key,label} of ndxPeriods) {
      const timeframe = form.elements[key + 'Timeframe'].value;
      const unit = temperaturePeriodUnit(timeframe);
      form.querySelector(`[data-ndx-period-label="${key}"]`).textContent = `${label}周期（${unit}）`;
      const period = form.elements[key + 'Period'];
      form.querySelector('[data-ndx-parameter-name="rsi"]').textContent = period.validity.valid
        ? temperatureTimeframeLabel(timeframe) + ' RSI(' + period.value + ')' : 'RSI';
    }
  }
  function fill() {
    for (const name of Object.keys(ndxDefaultPeriods)) form.elements[name].value = config[name];
    for (const {key} of ndxTemperatureMetrics) config[key].forEach((value, i) => { form.elements[key + i].value = value; });
    for (const {key} of ndxTemperatureMetrics) form.elements[key + 'Weight'].value = config.weights[key];
    sliders.forEach((input,i) => {
      input.min = '1';
      input.max = '5';
      input.value = config.bands[i].toFixed(1);
    });
    updateCompositePreview();
    updatePeriodLabels();
    form.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
  }
  function notifyConfig() {
    root.dispatchEvent(new win.CustomEvent('ndx-temperature-config', {bubbles:true, detail:config}));
  }
  function load() {
    try {
      const stored = JSON.parse(win.localStorage.getItem(ndxTemperatureKey));
      const saved = stored && migrateNdxTemperatureConfig(stored);
      config = saved && !ndxParameterError(saved) ? saved : NDX_TEMPERATURE_DEFAULTS;
      if (saved && config === NDX_TEMPERATURE_DEFAULTS) feedback.textContent = '保存的参数无效，当前按默认值试算。';
    } catch { config = NDX_TEMPERATURE_DEFAULTS; feedback.textContent = '无法读取保存的参数，当前按默认值试算。'; }
    fill();
    notifyConfig();
  }
  let lastScale, lastDailyDial;
  let annualSignalHistory;
  function annualSignalLabel(units,useBaseline) {
    const date = current?.date;
    if (!date || !units || !nasdaqTradingDay(date)) return '本年累计已触发 —';
    const start = date.slice(0,4) + '-01-01';
    // The indicator snapshot changes with prices, VXN or saved temperature parameters.
    // Editing only the investment amounts can reuse those daily bands.
    if (annualSignalHistory?.technical !== technical || annualSignalHistory.date !== date) {
      const history = backtestNdxTemperature(rows ?? [],config,vxnRanks);
      const points = history.points.filter(p => p.date >= start && p.date <= date);
      let expected = 0;
      for (let session = date; session && session >= start; session = ndxPreviousSession(session)) expected++;
      annualSignalHistory = {technical,date,points,expected,history:history.points.filter(p=>p.date >= investmentConfig.backtestRange.start && p.date <= date)};
    }
    const {points,expected} = annualSignalHistory;
    if (useBaseline) {
      const missing = expected - points.length;
      return '本年累计已触发 ' + points.length + ' 份' + (missing ? ' · ' + missing + ' 个交易日未计入' : '');
    }
    const [year] = summarizeColdTemperature(points,start,date,units).years;
    const missing = expected - (year?.scored ?? 0);
    const amount = year?.scored ? Number(year.investmentUnits.toPrecision(14)) + ' 份' : '—';
    return '本年累计已触发 ' + amount + (missing ? ' · ' + missing + ' 个交易日未计入' : '');
  }
  function paintDailySignal(result, missing) {
    const rules = readStrategyRules();
    const units = rules.investmentUnits;
    const baseline = rules.useBaseline;
    const annual = annualSignalLabel(units,baseline);
    const band = current && DIVIDEND_TEMPERATURE_BANDS[result.rawBand];
    const signalUnits = baseline ? 1 : units?.[band?.name];
    let amount = signalUnits;
    const capped = !baseline && usesColdFiveBudget(units) && signalUnits > 0;
    if (capped) {
      const history = annualSignalHistory;
      if (history && history.date === current?.date && history.history.at(-1)?.date === current.date) {
        const equalFunding = fundingSelect.value === 'equal';
        const rebalance = rules.isRebalanceEnabled(rules.activeProfile);
        const key = JSON.stringify([units,equalFunding,rebalance,amounts,investmentConfig.rules]);
        if (history.limitKey !== key) {
          history.nextLimit = coldFiveNextBuyLimit(history.history,units,equalFunding,rebalance,amounts);
          history.limitKey = key;
        }
        amount = history.nextLimit == null ? null : Math.min(signalUnits,history.nextLimit);
      } else amount = null;
    }
    const prefix = historical ? '历史试算 · ' : status ? '参考份额 ' : '';
    const action = amount < 0 ? '减仓 ' : prefix ? '' : '定投 ';
    const verdict = units === null ? '未设置当前策略' : !units ? '定投配置待核对' : (!band && !baseline || !current) ? '暂无法判定'
      : amount === null ? '年度额度待核对' : capped && amount === 0 ? '年度额度已用完'
      : prefix + action + Math.abs(amount) + ' 份';
    const basis = units === null ? '可在策略列表将方案设为当前。' : !units ? '请在 QQQ 策略页检查已保存的日定投份额。'
      : baseline ? '基线策略 · 每个交易日 1 份' : !band ? missing.join('；') || '等待有效收盘数据。'
      : '';
    const dial = renderQqqGaugeDial(units && band ? (result.rawBand + .5) / DIVIDEND_TEMPERATURE_BANDS.length : null, '冷', '热');
    const scale = DIVIDEND_TEMPERATURE_BANDS.map(({name,color}) =>
      `<div class="qqq-gauge-${color}"${name === band?.name ? ' aria-current="true"' : ''}><dt>${name}区</dt><dd>${baseline ? '1 份' : units ? units[name] + ' 份' : '—'}</dd></div>`).join('');
    if (dial !== lastDailyDial) strategySignal.querySelector('[data-qqq-daily-dial]').innerHTML = dial;
    if (scale !== lastScale) strategySignal.querySelector('[data-qqq-daily-scale]').innerHTML = scale;
    root.querySelector('[data-ndx-date]').textContent = current ? '收盘 ' + current.date : '收盘数据待取得';
    for (const signal of dailySignals) {
      const reading = signal.querySelector('[data-qqq-daily-verdict]');
      if (signal === strategySignal) reading.className = 'qqq-gauge-value' + (units && band ? ' qqq-gauge-' + band.color : '');
      reading.textContent = verdict;
      signal.querySelector('[data-qqq-year-triggered]').textContent = annual;
      signal.querySelector('[data-qqq-daily-basis]').textContent = basis;
      signal.querySelector('[data-ndx-status]').textContent = status || '';
    }
    lastDailyDial = dial;
    lastScale = scale;
  }
  function paint() {
    if (!technical) return;
    const result = ndxBaseTemperature(technical, config);
    onBandChange?.(DIVIDEND_TEMPERATURE_BANDS[result.rawBand]?.name ?? null);
    const vxnClose = vxnCloses?.get(technical.date);
    const missingVxnClose = technical.date && !(Number.isFinite(vxnClose) && vxnClose > 0);
    const missing = result.components.filter(c => c.contribution === null).map(c => ({
      rsi:`RSI(${config.rsiPeriod}) 需要连续 ${config.rsiPeriod + 1} 个${temperatureTimeframeLabel(config.rsiTimeframe)}收盘`,
      threeYearDrawdown:'近3年高点回撤需要覆盖近三个自然年的完整交易日收盘',
      peakDrawdown:'历史高点回撤需要有效的日收盘数据',
      ma200Percentile:'日线 MA200 偏离率历史分位需要连续 2,719 个交易日收盘',
      vxnPercentile:!technical.date ? '等待纳指收盘日期' : missingVxnClose
        ? `缺少 ${technical.date} 的 VXN 收盘值`
        : 'VXN 历史分位需要至少 252 条有效收盘记录',
    })[c.key]);
    paintDailySignal(result, missing);
    const gauge = renderQqqTemperatureGauge(result.score, result.rawBand, config.bands);
    const technicalGauge = root.querySelector('[data-qqq-technical-gauge]');
    if (gauge !== lastGauge) { technicalGauge.innerHTML = gauge; lastGauge = gauge; }
    if (overviewTrack) {
      const position = qqqTemperaturePosition(result.score, result.rawBand, config.bands);
      const bandName = DIVIDEND_TEMPERATURE_BANDS[result.rawBand]?.name ?? '—';
      const score = position === null ? '—' : result.score.toFixed(2);
      const track = renderTemperatureTrack(position === null ? null : position * 100,
        position === null ? '技术面温度数据待齐' : `技术面温度 ${score} 分，${bandName}区`);
      if (track !== lastOverviewTrack) {
        overviewTrack.innerHTML = track;
        overviewTrack.parentElement.querySelector('[data-overview-temperature-score]').textContent = score;
        overviewTrack.parentElement.querySelector('[data-overview-band]').textContent = bandName;
        lastOverviewTrack = track;
      }
    }
    root.querySelector('[data-qqq-technical-note]').textContent = missing.length ? missing.join('；') : status ? '参考基础温度' : '';
    const metricRows = result.components.map(({key, label, value, unit, score, weight, contribution}) => {
      const available = Number.isFinite(value);
      const actual = available ? ndxTempNumber(value) + unit
        : key === 'vxnPercentile' && !technical.date ? '—'
        : key === 'vxnPercentile' && missingVxnClose ? '缺同日收盘'
        : ['vxnPercentile','ma200Percentile','threeYearDrawdown'].includes(key) ? '样本不足' : '—';
      const calculationDate = available && technical.date ? `<time datetime="${technical.date}">${technical.date}</time>` : '—';
      return `<tr data-ndx-metric="${key}"><th scope="row">${label}</th><td>${actual}</td>
        <td>${calculationDate}</td><td>${score ?? '—'}</td><td>${Math.round(weight * 100)}%</td><td>${ndxTempNumber(contribution)}</td></tr>`;
    }).join('');
    const html = `<div class="dt-indicator-breakdown" tabindex="0" role="region" aria-label="技术面温度指标明细">
        <table><caption>技术面温度计评分</caption>
          <thead><tr><th scope="col">指标</th><th scope="col">实际值</th><th scope="col">计算日期</th><th scope="col">评分</th><th scope="col">权重</th><th scope="col">加权分</th></tr></thead>
          <tbody>${metricRows}</tbody>
          <tfoot><tr><th scope="row" colspan="5">基础温度</th><td>${ndxTempNumber(result.score)}</td></tr></tfoot>
        </table>
      </div>`;
    if (html !== lastOutput) {
      output.innerHTML = html;
      lastOutput = html;
    }
    root.querySelector('[data-ndx-basis]').textContent = technical.peak ? `自 ${rows[0].date} 起，最高收盘为 ${ndxTempNumber(technical.peak.close)} 点（${technical.peak.date}）。` : '';
    if (technical.threeYearPeak) root.querySelector('[data-ndx-basis]').textContent +=
      ` 近3年最高收盘为 ${ndxTempNumber(technical.threeYearPeak.close)} 点（${technical.threeYearPeak.date}）。`;
  }
  function valid(next) {
    const error = ndxParameterError(next);
    if (error) {
      feedback.textContent = error.message;
      form.elements[error.field].setAttribute('aria-invalid', 'true');
      form.closest('details').open = true;
      form.elements[error.field].focus();
      return false;
    }
    return true;
  }
  function save(next, reset = false) {
    if (!valid(next)) return;
    try { win.localStorage.setItem(ndxTemperatureKey, JSON.stringify(next)); }
    catch { feedback.textContent = '未能保存参数，请检查浏览器存储后重试。'; return; }
    config = next;
    notifyConfig();
    fill();
    syncBacktests();
    technical = ndxTemperatureTechnicals(rows ?? [], config, vxnRanks);
    paint();
    feedback.textContent = reset ? '已恢复默认参数并重算。' : '参数已保存并重算。';
  }
  load();
  try {
    acceptedParameters = win.localStorage.getItem(replayKey);
    acceptedReturns = win.localStorage.getItem(returnsKey);
  } catch { /* Use the current settings. */ }
  function migrateReplayKey(raw) {
    try {
      const values = JSON.parse(raw);
      const length = temperatureParameters(config).length;
      if (Array.isArray(values) && values.length >= length)
        return JSON.stringify(values.slice(0,length));
    } catch { /* Use the saved temperature settings if the replay key is unreadable. */ }
    return null;
  }
  const migrated = migrateReplayKey(acceptedParameters) ?? JSON.stringify(temperatureParameters(config));
  if (migrated !== acceptedParameters) {
    acceptedParameters = migrated;
    rememberParameters(replayKey,acceptedParameters);
  }
  if (!acceptedReturns) {
    // Older versions confirmed both cards with one button.
    acceptedReturns = acceptedParameters;
    rememberParameters(returnsKey,acceptedReturns);
  }
  function readForm() {
    const weights = Object.fromEntries(ndxTemperatureMetrics.map(({key}) => [key, form.elements[key + 'Weight'].valueAsNumber]));
    const bands = ndxBoundaries.map((_,i) => form.elements['band' + i].valueAsNumber);
    const next = {...config, weights, bands};
    for (const {key} of ndxTemperatureMetrics) next[key] = [0,1,2,3].map(i => form.elements[key + i].valueAsNumber);
    for (const {key} of ndxPeriods) {
      next[key + 'Period'] = form.elements[key + 'Period'].valueAsNumber;
      next[key + 'Timeframe'] = form.elements[key + 'Timeframe'].value;
    }
    return next;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    save(readForm());
  });
  function syncReplay(manual = false) {
    const next = readForm();
    const parameters = JSON.stringify(temperatureParameters(next));
    let message;
    if (manual && !valid(next)) message = feedback.textContent;
    else if (!manual && parameters !== acceptedParameters && parameters !== previewParameters) message = '参数已修改，请点击「温度计回测」。';
    else if (!rows?.length) message = '等待纳指收盘数据。';
    if (message) {
      backtest.hidden = true;
      replayStatus.textContent = message;
      return;
    }
    if (!manual && (!technicalDisclosure.open || !replayCard.getClientRects().length)) return;
    if (manual || renderedParameters !== parameters) {
      const {points, limited, componentMetrics} = ndxTemperatureReplay(rows,next,vxnRanks);
      temperaturePoints = points;
      temperatureInputs = parameters;
      backtest.innerHTML = renderTemperatureHistory(points,{title:`${investmentConfig.backtestRange.start.slice(0,4)}–${investmentConfig.backtestRange.end.slice(0,4)} 年温度回测`,key:'ndx-temperature-backtest',showBandStrip:true,componentMetrics,
        coverage:limited ? '起始行情不完整，仅显示已载入区间' : ''}) + (points.length >= 2 ? ndxMonthDistribution : '');
      if (points.length >= 2) initNdxMonthFullscreen(backtest.querySelector('.ndx-month-distribution'));
      monthObservations = ndxTemperatureMonthObservations(points);
      renderedMonthWindow = undefined;
      showMonthWindow(-Infinity,Infinity);
      renderedParameters = parameters;
    }
    backtest.hidden = false;
    if (temperaturePoints.length < 2) {
      replayStatus.textContent = '回测数据不足。';
      return;
    }
    if (parameters !== acceptedParameters) {
      if (parameters === JSON.stringify(temperatureParameters(config))) {
        acceptedParameters = parameters;
        rememberParameters(replayKey,parameters);
        previewParameters = null;
      } else previewParameters = parameters;
    }
    replayStatus.textContent = '已按当前参数完成回测试算。';
  }
  function syncReturnReplay(manual = false, preferred) {
    if (investmentFileError) {
      returnsButton.disabled = true;
      returnsStatus.textContent = investmentFileError;
      returnsBody.hidden = true;
      return;
    }
    if (!manual && returnsButton.disabled) {
      if (preferred !== undefined) pendingReturnProfile = preferred;
      return;
    }
    const next = readForm();
    const parameters = JSON.stringify(temperatureParameters(next));
    let message;
    if (manual && !valid(next)) message = feedback.textContent;
    else if (!manual && parameters !== acceptedReturns && parameters !== previewReturns)
      message = '温度参数已修改，请点击「收益率回测」。';
    else if (!rows?.length) message = '等待纳指收盘数据。';
    if (message) {
      returnsBody.hidden = true;
      returnsStatus.textContent = message;
      overviewKey = undefined;
      return;
    }
    if (!manual && (!strategyDisclosure.open || !returnsCard.getClientRects().length)) return;
    if (manual || renderedReturns !== parameters) {
      const history = temperatureInputs === parameters ? temperaturePoints : ndxTemperatureReplay(rows,next,vxnRanks).points;
      const runs = completeRebalanceRuns(history);
      hasHistoryGap = runs.length > 1;
      cycleStops = runs.reduce((best,run) => run.length >= best.length ? run : best,[]);
      const first = new Date(cycleStops[0] ?? 0).toISOString().slice(0,10);
      const last = new Date(cycleStops.at(-1) ?? 0).toISOString().slice(0,10);
      returnsPoints = history.filter(point => point.date >= first && point.date <= last);
      renderedReturns = parameters;
      overviewKey = detailKey = undefined;
    }
    if (returnsPoints.length < 2) {
      returnsBody.hidden = true;
      returnsStatus.textContent = '行情不足一个完整再平衡周期。';
      return;
    }
    if (parameters !== acceptedReturns) {
      if (parameters === JSON.stringify(temperatureParameters(config))) {
        acceptedReturns = parameters;
        rememberParameters(returnsKey,parameters);
        previewReturns = null;
      } else previewReturns = parameters;
    }
    const rules = readStrategyRules();
    const traces = manual ? [] : undefined;
    syncReturns(rules,preferred,traces);
    if (rules.investmentUnits === undefined) returnsStatus.textContent = '当前日定投份额无法读取。';
    else if (hasHistoryGap) returnsStatus.textContent = '历史行情有缺口，已选取最长的连续完整再平衡区间。';
    else if (manual) returnsStatus.textContent = '收益率回测已完成 · ' + new Date().toLocaleTimeString('zh-CN', {hour12:false});
    else returnsStatus.textContent = '';
    if (traces) return {settings:{开始日期:returnsPoints[0].date,结束日期:returnsPoints.at(-1).date,
      入金方式:fundingSelect.selectedOptions[0].textContent,'初始现金储备（元）':amounts.reserveYuan,
      '基线每份金额（元）':amounts.unitYuan,温度计参数:next,再平衡规则:investmentConfig.rules},strategies:traces};
  }
  replayCard.querySelector('[data-ndx-backtest]').addEventListener('click', () => syncReplay(true));
  for (const input of [reserveInput,unitInput]) {
    input.addEventListener('input', () => { returnsStatus.textContent = '金额已修改，点击「收益率回测」应用。'; });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); returnsButton.click(); }
    });
  }
  returnsButton.addEventListener('click', async () => {
    if (returnsButton.disabled) return;
    if (!reserveInput.reportValidity() || !unitInput.reportValidity()) {
      returnsStatus.textContent = '初始现金储备须大于等于 0 元，基线每份金额须大于等于 0.01 元，最多两位小数。';
      return;
    }
    const nextAmounts = {reserveYuan:reserveInput.valueAsNumber,unitYuan:unitInput.valueAsNumber};
    returnsButton.disabled = true;
    if (nextAmounts.reserveYuan !== amounts.reserveYuan || nextAmounts.unitYuan !== amounts.unitYuan) {
      try {
        await editInvestmentFile(config => { config.amounts = nextAmounts; });
      } catch (error) {
        returnsStatus.textContent = error.message;
        returnsButton.disabled = false;
        return;
      }
      amounts = nextAmounts;
      paint();
    }
    returnsButton.textContent = '计算中…';
    returnsStatus.textContent = '正在计算收益率…';
    returnsBody.setAttribute('aria-busy','true');
    try {
      if (await reloadInvestmentFile()) root.ownerDocument.dispatchEvent(new win.Event('qqq-investment-file-loaded'));
    } catch (error) {
      returnsStatus.textContent = '未能读取最新日定投配置。' + error.message;
      returnsButton.textContent = '收益率回测';
      returnsBody.removeAttribute('aria-busy');
      returnsButton.disabled = false;
      returnsBody.hidden = true;
      return;
    }
    // Give the browser a paint between the click and the synchronous backtest.
    win.requestAnimationFrame(() => win.requestAnimationFrame(async () => {
      try {
        const run = syncReturnReplay(true,pendingReturnProfile);
        if (run) {
          const message = returnsStatus.textContent;
          try {
            // The chart's mutation observer restores the selected interval before archiving.
            await Promise.resolve();
            pendingInvestmentJournals.delete(overview.querySelector('[data-dividend-price-rsi]'));
            const days = run.strategies[0].days;
            run.settings.开始日期 = days[0][0];
            run.settings.结束日期 = days.at(-1)[0];
            if (win.location.protocol === 'file:') throw new Error('请通过「启动面板」打开本地服务。');
            const response = await win.fetch('/api/qqq-backtest-records',{method:'POST',
              headers:{'Content-Type':'application/json'},body:JSON.stringify(run)});
            if (!response.ok) throw new Error((await response.json()).error || '本地服务写入失败');
            const saved = await response.json();
            returnsStatus.textContent = message + ' · 已保存 ' + saved.count + ' 份计算记录至 ' + saved.directory;
          } catch (error) {
            returnsStatus.textContent = message + ' · 计算记录未保存。' + error.message;
          }
        }
      } catch (error) {
        console.error('收益率回测失败',error);
        returnsBody.hidden = true;
        returnsStatus.textContent = '收益率回测失败，请重试。';
      } finally {
        pendingReturnProfile = undefined;
        returnsBody.removeAttribute('aria-busy');
        returnsButton.textContent = '收益率回测';
        returnsButton.disabled = false;
      }
    }));
  });
  technicalDisclosure.addEventListener('toggle', () => {
    if (technicalDisclosure.open) syncReplay();
  });
  strategyDisclosure.addEventListener('toggle', () => {
    if (strategyDisclosure.open) {
      syncReturnReplay();
      syncEnhancementReplay();
    }
  });
  const visibleCards = new WeakSet();
  const backtestObserver = new win.ResizeObserver(entries => {
    for (const {target, contentRect} of entries) {
      if (!contentRect.width) visibleCards.delete(target);
      else if (!visibleCards.has(target)) {
        visibleCards.add(target);
        if (target === replayCard) syncReplay();
        else if (target === returnsCard) syncReturnReplay();
        else syncEnhancementReplay();
      }
    }
  });
  backtestObserver.observe(replayCard);
  backtestObserver.observe(returnsCard);
  backtestObserver.observe(enhancementCard);
  form.addEventListener('input', event => {
    syncBacktests();
    if (event.target.closest('.dt-composite-parameters')) updateCompositePreview();
    if (event.target.closest('[data-ndx-periods]')) updatePeriodLabels();
    form.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
    feedback.textContent = '有未保存的修改。';
  });
  form.querySelector('[data-ndx-default]').addEventListener('click', () => {
    const next = {...config, ...ndxDefaultPeriods, ...ndxCompositeDefaults};
    for (const {key, thresholds} of ndxTemperatureMetrics) next[key] = thresholds;
    save(next, true);
  });
  win.addEventListener('storage', event => {
    if (event.key === returnsKey) {
      previewReturns = null;
      acceptedReturns = event.newValue ?? JSON.stringify(temperatureParameters(config));
      syncReturnReplay();
      return;
    }
    if (event.key === replayKey) {
      previewParameters = null;
      acceptedParameters = migrateReplayKey(event.newValue) ?? JSON.stringify(temperatureParameters(config));
      syncReplay();
      return;
    }
    if (event.key !== null && event.key !== ndxTemperatureKey) return;
    feedback.textContent = '';
    load();
    if (event.key === null) {
      acceptedParameters = JSON.stringify(temperatureParameters(config));
      acceptedReturns = JSON.stringify(temperatureParameters(config));
      previewParameters = previewReturns = null;
    }
    syncBacktests();
    technical = ndxTemperatureTechnicals(rows ?? [], config, vxnRanks);
    paint();
  });
  return (wave, sourceStatus) => {
    if (rows !== wave.rows || vxnRanks !== wave.vxnRanks || vxnCloses !== wave.vxnCloses || !technical) {
      renderedParameters = renderedReturns = temperatureInputs = renderedEnhancement = null;
      rows = wave.rows;
      vxnRanks = wave.vxnRanks;
      vxnCloses = wave.vxnCloses;
      technical = ndxTemperatureTechnicals(rows ?? [], config, vxnRanks);
      syncBacktests();
    }
    current = wave.current;
    const expected = ndxDueClose(new Date());
    historical = Boolean(current && expected && current.date < expected);
    const delayed = historical ? '尚缺 ' + expected + ' 的收盘数据。' : '';
    status = [sourceStatus, delayed].filter(Boolean).join(' ');
    paint();
    return status;
  };
}
