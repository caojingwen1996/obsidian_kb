import { investmentConfig, qqqInvestmentUnitsByBand, qqqDefaultAmounts } from './qqq-investment-config.mjs';
import { nasdaqTradingDay } from './nasdaq-trading-calendar.mjs';
import { DIVIDEND_TEMPERATURE_BANDS, dividendRsiSeries } from './dividend-temperature.mjs';
import { mergeDividendIndexHistory, DIVIDEND_BOLLINGER_PERIOD, DIVIDEND_BOLLINGER_MULTIPLIER } from './dividend-bollinger.mjs';
import { cnTradingDay } from './cn-trading-calendar.mjs';
import { chartReadoutAttributes } from './chart-readout.mjs';
import { calculateDividendExitPreview } from './dividend-exit-preview.mjs';
import { dividendMonthlyInvestmentErrors, replayDividendMonthlyInvestment } from './dividend-backtest.mjs';

const priceRsiEscape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const priceRsiDay = 86400000;
const enhancementRightMargin = 58;
const priceRsiDate = time => new Date(time).toISOString().slice(0, 10);
const priceRsiStamp = date => Date.parse(`${date}T00:00:00Z`);
export const priceRsiAnnualRanges = [[12,'近1年'],[36,'近3年'],[60,'近5年'],[120,'近10年']];
export const priceRsiAllRangeLabel = '全部区间';
const priceRsiViews = new Map();
const priceRsiSelections = new Map();
const priceRsiCategories = [
  { key: 'down-30', label: '周线下穿30' }, { key: 'down-25', label: '周线下穿25' },
  { key: 'down-20', label: '周线下穿20' }, { key: 'up-80', label: '月线动态上穿80' },
  { key: 'lower', label: '触及周线下轨' },
];
const priceRsiQqqCategories = [
  { key: 'down-39', label: '月线动态下穿39' },
  { key: 'macd-golden', label: '周线MACD零轴下金叉' },
  { key: 'macd-death', label: '周线MACD零轴上死叉' },
];
const ndxMiddleCategory = { key: 'monthly-middle', label: '达到月线中轨' };
const ndxCategories = [priceRsiQqqCategories[0], ndxMiddleCategory, { key: 'pullback-82', label: '月线 RSI(6) 上穿82 / 峰值回落1点' },
  { key: 'macd-golden', label: '周线 MACD 零轴下金叉', shape: 'ring' }];
const priceRsiPreviewCategories = [...priceRsiCategories.slice(0, 3),
  { key: 'watch-80', label: '高位观察' }, { key: 'exit-80', label: '转弱确认' }, priceRsiCategories.at(-1)];
const ndxEnhancementCategories = [{key:'enhance-buy',label:'增强买入'},{key:'enhance-sell',label:'止盈卖出'}];
const priceRsiCategoriesFor = data => data.enhancementCycle ? ndxEnhancementCategories : data.isNdx ? ndxCategories : data?.signalProfile === 'qqq' ? priceRsiQqqCategories
  : data.monthlyExitPreview ? priceRsiPreviewCategories : priceRsiCategories;
const priceRsiChartSignals = data => data.monthlyExitPreview
  ? [...data.signals.filter(signal => signal.timeframe !== 'month'), ...data.monthlyExitPreview] : data.signals;
const priceRsiPageSize = 10;

export function summarizeDividendPriceRsi(data, view, scope = 'view') {
  const events = [...priceRsiChartSignals(data).map(signal => ({ ...signal, category: signal.category ?? `${signal.direction}-${signal.threshold}` })),
    ...(data.macdSignals ?? []).map(signal => ({ ...signal, category: signal.type })),
    ...(data.lowerBandTouches ?? []).map(touch => ({ ...touch, category: 'lower' }))]
    .sort((a, b) => b.date.localeCompare(a.date) || a.category.localeCompare(b.category));
  const visible = events.filter(event => !view || priceRsiStamp(event.date) >= view.start && priceRsiStamp(event.date) <= view.end);
  return { events, visible, categories: priceRsiCategoriesFor(data).map(category => ({ ...category,
    total: events.filter(event => event.category === category.key).length,
    count: (scope === 'all' ? events : visible).filter(event => event.category === category.key).length })) };
}

export function groupDividendPriceRsiEvents(events) {
  const dates = new Map();
  for (const event of events) {
    if (!dates.has(event.date)) dates.set(event.date, { date: event.date, close: event.close, events: [] });
    dates.get(event.date).events.push(event);
  }
  return [...dates.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function focusDividendPriceRsiView(points, date) {
  const center = priceRsiStamp(date);
  return clampDividendPriceRsiView(points, { start: center - 45 * priceRsiDay, end: center + 45 * priceRsiDay });
}

function priceRsiTrianglePath(x, y, pointsUp, size = 7) {
  const tipOffset = pointsUp ? -size : size;
  const baseY = y - tipOffset * .65;
  return `M${x - size},${baseY} L${x + size},${baseY} L${x},${y + tipOffset} Z`;
}

function priceRsiSymbol({ key, shape }, event) {
  if (shape === 'ring') return '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle class="price-macd-ring" cx="8" cy="8" r="5"/></svg>';
  const triangle = (x, pointsUp) => `<path class="price-rsi-marker is-${key}" d="${priceRsiTrianglePath(x, 8, pointsUp)}"/>`;
  if (!event && (key === ndxMiddleCategory.key || key === 'pullback-82')) {
    return `<svg viewBox="0 0 32 16" width="32" height="16" aria-hidden="true">${triangle(8, true)}${triangle(24, false)}</svg>`;
  }
  const pointsUp = event?.middleAction === '上穿' || event?.direction === 'up'
    || key.startsWith('up') || ['watch-80', 'exit-80', 'macd-death', 'enhance-sell'].includes(key);
  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${key === 'lower'
    ? '<circle class="price-rsi-lower-touch" cx="8" cy="8" r="4.5"/>'
    : triangle(8, pointsUp)}</svg>`;
}

function priceRsiYieldMetrics(signal) {
  return [
    { key: 'yield', label: '中证红利指数股息率2', value: signal?.dividendYield2, date: signal?.indexDate, dateLabel: '估值日', suffix: ' · 000922' },
    { key: 'bond', label: '中国10年国债收益率', value: signal?.bond10yYield, date: signal?.bondDate, dateLabel: '数据日', suffix: '' },
  ].map(metric => `<p class="price-rsi-latest" data-price-csi-${metric.key} role="status"><span>${metric.label}</span><strong data-price-csi-${metric.key}-value>${Number.isFinite(metric.value) ? `${metric.value.toFixed(2)}%` : '暂无数据'}</strong><span class="price-rsi-latest-date">${priceRsiEscape(metric.date ? `${metric.dateLabel} ${metric.date}${metric.suffix}` : '数据日期缺失')}</span></p>`).join('');
}

function priceRsiDetailRows(dates, { unit, decimals, data }, pinned) {
  return dates.map(day => {
    const categories = day.events.map(event => priceRsiCategoriesFor(data).find(item => item.key === event.category));
    const labels = categories.map((category, index) => {
      const event = day.events[index];
      const label = category.key === 'pullback-82'
        ? (event.direction === 'up' ? '月线 RSI(6) 上穿82' : '月线 RSI(6) 峰值回落1点') : category.label;
      return `<div><span class="price-rsi-event-category">${priceRsiSymbol(category, event)}${label}</span></div>`;
    }).join('');
    const details = day.events.map(event => {
      if (data.enhancementCycle) return `<div>${priceRsiEscape(event.detail)}</div>`;
      if (event.category === 'pullback-82' && event.direction === 'down') return `<div>月线 RSI(6) ${event.rsi.toFixed(2)}<small>${event.peakDate} 峰值 ${event.peakRsi.toFixed(2)} · 回落 ${event.drop.toFixed(2)} 点</small></div>`;
      if (event.category === 'monthly-middle') return `<div>${event.middleAction}月线中轨 ${event.middle.toFixed(decimals)} ${unit}<small>收盘偏离 ${event.distance.toFixed(2)}%</small></div>`;
      if (event.category === 'watch-80') return `<div>RSI ${event.previousRsi.toFixed(2)} → ${event.rsi.toFixed(2)}<small>动态月线 RSI(6) 上穿80 · 进入高位观察</small><small>候选规则 · 日收盘确认</small></div>`;
      if (event.category === 'exit-80') return `<div>${event.previousDate} RSI ${event.previousRsi.toFixed(2)}<br>${event.date} RSI ${event.rsi.toFixed(2)}<small>首次收盘低于80 · 候选减仓</small><small>观察始于 ${event.watchDate} · 尚未应用到策略</small></div>`;
      if (event.category === 'macd-golden' || event.category === 'macd-death') return `<div>DIF ${event.previousDif.toFixed(6)} → ${event.dif.toFixed(6)}<br>DEA ${event.previousDea.toFixed(6)} → ${event.dea.toFixed(6)}<small>柱值 ${event.previousHistogram.toFixed(6)} → ${event.histogram.toFixed(6)}</small><small>周线 MACD(6,13,5) · ${event.category === 'macd-death' ? '零轴上死叉 · 卖出标记' : '零轴下金叉'} · 已收盘确认</small></div>`;
      const detail = event.category === 'lower' ? `下轨 ${event.lower.toFixed(decimals)} ${unit}`
        : `RSI ${event.previousRsi.toFixed(2)} → ${event.rsi.toFixed(2)}`;
      const note = event.category === 'lower' ? '日收盘 ≤ 当日周线下轨' : event.confirmation === 'daily-close'
        ? `月线 RSI(6) 动态值 · 日收盘确认 · 对比 ${event.previousDate}`
        : `${event.timeframe === 'month' ? '月线' : '周线'} RSI(6) · 已收盘确认`;
      return `<div>${detail}<small>${note}</small></div>`;
    }).join('');
    return `<tr data-price-rsi-event-date="${day.date}" data-price-rsi-event-category="${categories.map(category => category.key).join(' ')}" class="${pinned === day.date ? 'is-selected' : ''}"><th scope="row"><button type="button" data-price-rsi-locate="${day.date}" aria-label="定位 ${day.date} ${categories.map(category => category.label).join('、')}">${day.date}</button></th><td data-label="信号"><div class="price-rsi-event-stack">${labels}</div></td><td data-label="收盘价" class="price-rsi-event-price">${day.close.toFixed(decimals)}<small>${unit}</small></td><td data-label="触发数据"><div class="price-rsi-event-stack">${details}</div></td></tr>`;
  }).join('');
}

function priceRsiDashboardDetails(data, payload) {
  const summary = summarizeDividendPriceRsi(data);
  const dates = groupDividendPriceRsiEvents(summary.events);
  const body = `<div class="price-rsi-section-heading">${data.isNdx ? '' : '<h4>触发明细</h4>'}<div class="price-rsi-detail-scope" role="group" aria-label="统计与明细时间范围"><button type="button" data-price-rsi-scope="view" aria-pressed="true">当前区间</button><button type="button" data-price-rsi-scope="all" aria-pressed="false">${data.enhancementCycle ? '本轮全部' : '全部历史'}</button></div></div>
    <div class="price-rsi-statistics" role="group" aria-label="信号分类统计"><p class="price-rsi-statistics-heading"><span>分类统计（次）</span><span data-price-rsi-stat-scope>当前区间</span></p><div class="price-rsi-stats">${summary.categories.map(category => `<button type="button" data-price-rsi-category="${category.key}" aria-pressed="false" aria-label="筛选${category.label}明细"><span>${priceRsiSymbol(category)}${category.label}</span><strong data-price-rsi-count="${category.key}">${category.count}</strong></button>`).join('')}</div></div>
    <p class="price-rsi-detail-summary"><span data-price-rsi-detail-summary aria-live="polite">${dates.length} 个日期 · ${summary.events.length} 个信号 · 日期由近到远</span><button type="button" data-price-rsi-clear-filter hidden>清除类别筛选</button></p>
    <div class="price-rsi-detail-table"><table><caption>点击日期，查看该触发点前后约45天</caption><thead><tr><th scope="col">触发日期</th><th scope="col">信号类别</th><th scope="col">收盘价</th><th scope="col">触发数据</th></tr></thead><tbody data-price-rsi-detail-rows>${priceRsiDetailRows(dates.slice(0, priceRsiPageSize), { ...payload, data })}</tbody></table></div>
    <p class="price-rsi-detail-empty" data-price-rsi-detail-empty ${summary.events.length ? 'hidden' : ''}>当前范围内没有此类触发记录。可切换${data.enhancementCycle ? '本轮全部' : '全部历史'}或清除类别筛选。</p>
    <div class="price-rsi-pagination"><span data-price-rsi-page-label></span><div><button type="button" data-price-rsi-page="prev" disabled>上一页</button><button type="button" data-price-rsi-page="next" ${dates.length <= priceRsiPageSize ? 'disabled' : ''}>下一页</button></div></div>`;
  if (data.isNdx) {
    return `<details class="price-rsi-details" data-dividend-disclosure="qqq-trigger-details"><summary>触发明细</summary>${body}</details>`;
  }
  return `<section class="price-rsi-details" aria-label="触发点位明细">${body}</section>`;
}

export function clampDividendPriceRsiView(points, view) {
  const first = priceRsiStamp(points[0].date), last = priceRsiStamp(points.at(-1).date);
  const minSpan = Math.min(14 * priceRsiDay, last - first,
    Number.isFinite(view?.minSpan) && view.minSpan > 0 ? view.minSpan : Infinity);
  if (!view || !Number.isFinite(view.start) || !Number.isFinite(view.end) || view.end <= view.start) {
    return { first, last, start: first, end: last, minSpan, zoomed: false };
  }
  if (view.start >= first && view.end <= last && view.end - view.start >= minSpan) {
    return { first, last, start: view.start, end: view.end, minSpan, zoomed: view.start > first || view.end < last };
  }
  const span = Math.min(last - first, Math.max(minSpan, view.end - view.start));
  const start = Math.max(first, Math.min(last - span, (view.start + view.end - span) / 2));
  const end = start + span;
  return { first, last, start, end, minSpan, zoomed: start > first || end < last };
}

export function zoomDividendPriceRsiView(points, view, action, anchor = .5, factor) {
  const current = clampDividendPriceRsiView(points, view);
  if (action === 'reset') return clampDividendPriceRsiView(points);
  anchor = Math.max(0, Math.min(1, anchor));
  const scale = Number.isFinite(factor) && factor > 0 ? factor : action === 'in' ? .8 : 1.25;
  const span = Math.max(current.minSpan, Math.min(current.last - current.first, (current.end - current.start) * scale));
  const center = current.start + (current.end - current.start) * anchor;
  return clampDividendPriceRsiView(points, { start: center - span * anchor, end: center + span * (1 - anchor), minSpan: current.minSpan });
}

export function presetDividendPriceRsiView(points, months) {
  const full = clampDividendPriceRsiView(points);
  if (!Number.isInteger(months) || months <= 0) return full;
  return clampDividendPriceRsiView(points, {start:offsetPriceRsiMonths(full.last,-months),end:full.last});
}

export function offsetPriceRsiMonths(time,months) {
  const date = new Date(time), year = date.getUTCFullYear(), month = date.getUTCMonth() + months;
  const day = Math.min(date.getUTCDate(),new Date(Date.UTC(year,month + 1,0)).getUTCDate());
  return Date.UTC(year,month,day);
}

export function yearDividendPriceRsiView(points, year) {
  const full = clampDividendPriceRsiView(points);
  if (!Number.isInteger(year) || !points.some(point => Number(point.date.slice(0, 4)) === year)) return full;
  const start = Math.max(full.first, Date.UTC(year, 0, 1));
  const end = Math.min(full.last, Date.UTC(year + 1, 0, 1) - 1);
  // A partial listing/current year must not borrow days from another year to meet the zoom minimum.
  return clampDividendPriceRsiView(points, { start, end, minSpan: end - start });
}

export function resizeDividendPriceRsiView(points, view, edge, time) {
  const current = clampDividendPriceRsiView(points, view);
  if (!Number.isFinite(time)) return current;
  return clampDividendPriceRsiView(points, edge === 'start'
    ? { start: Math.max(current.first, Math.min(current.end - current.minSpan, time)), end: current.end, minSpan: current.minSpan }
    : { start: current.start, end: Math.min(current.last, Math.max(current.start + current.minSpan, time)), minSpan: current.minSpan });
}

function priceRsiNavigator(points, compact, series) {
  const first = priceRsiStamp(points[0].date), last = priceRsiStamp(points.at(-1).date);
  const x = date => (priceRsiStamp(date) - first) / (last - first) * 1000;
  let trace;
  if (series) {
    const ticks = returnAxisTicks(points,false,series);
    const low = ticks[0], span = ticks.at(-1) - low;
    trace = dailyReturnPaths(points,x,value => 54 - (value - low) / span * 44,series);
  } else {
    const values = points.map(p => p.close), low = Math.min(...values), span = Math.max(...values) - low || 1;
    const line = points.map((p,i) => `${i && !p.gap ? 'L' : 'M'}${x(p.date).toFixed(2)},${(54 - (p.close - low) / span * 44).toFixed(2)}`).join(' ');
    trace = `<path d="${line}"/>`;
  }
  return `<div class="price-rsi-overview"><div class="price-rsi-overview-header"><p class="price-rsi-overview-hint">全历史预览${compact ? '' : ' · 拖两端调整范围，拖中间平移'}</p><output data-price-rsi-nav-window>${points[0].date} — ${points.at(-1).date}</output></div><div class="price-rsi-navigator" data-price-rsi-navigator>
    <svg viewBox="0 0 1000 64" preserveAspectRatio="none" aria-hidden="true">${trace}</svg>
    <div class="price-rsi-selection" data-price-rsi-brush="move" role="slider" tabindex="0" aria-label="平移查看区间" aria-orientation="horizontal"></div>
    <button type="button" class="price-rsi-handle is-start" data-price-rsi-brush="start" role="slider" aria-label="起始日期" aria-orientation="horizontal"></button>
    <button type="button" class="price-rsi-handle is-end" data-price-rsi-brush="end" role="slider" aria-label="结束日期" aria-orientation="horizontal"></button>
  </div><div class="price-rsi-overview-dates"><span>${points[0].date}</span><span>${points.at(-1).date}</span></div></div>`;
}

function priceRsiPeriod(date, timeframe) {
  const day = new Date(`${date}T00:00:00Z`);
  if (timeframe === 'month') return { key: date.slice(0, 7), end: Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0) };
  const start = day.getTime() - (day.getUTCDay() + 6) % 7 * priceRsiDay;
  return { key: priceRsiDate(start), end: start + 6 * priceRsiDay };
}

function priceRsiPeriods(rows, timeframe, today, hour, tradingDay = cnTradingDay) {
  const groups = new Map();
  for (const row of rows) {
    const period = priceRsiPeriod(row.date, timeframe);
    groups.set(period.key, { ...row, ...period });
  }
  const bars = [...groups.values()];
  const values = dividendRsiSeries(bars.map(row => row.close), 6);
  return bars.map((bar, i) => {
    let last = bar.end;
    while (tradingDay(priceRsiDate(last)) === false) last -= priceRsiDay;
    const lastDate = priceRsiDate(last);
    // A stale Thursday close must never stand in for a missing Friday/month-end close.
    const confirmed = tradingDay(lastDate) === true && bar.date === lastDate
      && (lastDate < today || lastDate === today && hour >= 15);
    const closeStatus = confirmed ? 'confirmed' : tradingDay(lastDate) !== true ? 'unknown'
      : lastDate > today || lastDate === today && hour < 15 ? 'partial' : 'missing';
    return { ...bar, rsi: values[i], previousRsi: values[i - 1] ?? null, confirmed, closeStatus };
  });
}

export function ndxMonthlyRsiCrossings(points, threshold) {
  const monthly = priceRsiPeriods(points, 'month', points.at(-1).date, 24, nasdaqTradingDay);
  return priceRsiDailyMonthly(points, monthly, {direction:'down', threshold}, nasdaqTradingDay).signals;
}

function priceRsiDailyMonthly(points, monthly, { direction, threshold }, tradingDay = cnTradingDay, isNdx = false) {
  const monthByKey = new Map(monthly.map(bar => [bar.key, bar]));
  const completed = [], signals = [], series = [];
  let month = null, previous = null, through = null, incomplete = false, ready = false;
  for (const point of points) {
    const key = point.date.slice(0, 7);
    if (key !== month) {
      if (month) {
        const prior = monthByKey.get(month), next = new Date(`${month}-01T00:00:00Z`);
        next.setUTCMonth(next.getUTCMonth() + 1);
        if (prior?.confirmed && key === next.toISOString().slice(0, 7)) completed.push(prior.close);
        else { completed.length = 0; previous = null; incomplete = true; }
      }
      month = key;
    }
    if (tradingDay(point.date) !== true) { previous = null; incomplete = true; continue; }
    // Replace the current month's tentative close each day; never smooth daily changes as monthly changes.
    const rsi = dividendRsiSeries([...completed, point.close], 6).at(-1);
    if (!Number.isFinite(rsi)) { previous = null; continue; }
    through = point.date;
    let adjacent = Boolean(previous);
    if (previous) for (let day = priceRsiStamp(previous.date) + priceRsiDay; day < priceRsiStamp(point.date); day += priceRsiDay) {
      if (tradingDay(priceRsiDate(day)) !== false) { adjacent = false; incomplete = true; break; }
    }
    let middleSide = null;
    if (isNdx && completed.length >= 19) {
      const middle = (completed.slice(-19).reduce((sum, close) => sum + close, 0) + point.close) / 20;
      const distance = (point.close - middle) / middle * 100;
      // Allow only rounding noise from averaging the 20 closes.
      middleSide = Math.abs(point.close - middle) <= 8 * Number.EPSILON * middle ? 0 : Math.sign(distance);
      const touch = middleSide === 0 && (!adjacent || previous.middleSide !== 0);
      const cross = adjacent && middleSide !== 0 && previous.middleSide === -middleSide;
      if (touch || cross) signals.push({ ...point, category: ndxMiddleCategory.key, middle, distance,
        middleAction:touch ? '触及' : middleSide > 0 ? '上穿' : '下穿', timeframe: 'month' });
    }
    if (adjacent) {
      ready = true;
      const crossed = direction === 'up' ? previous.rsi < threshold && rsi >= threshold : previous.rsi > threshold && rsi <= threshold;
      if (crossed) signals.push({ date: point.date, close: point.close, rsi,
        previousRsi: previous.rsi, previousDate: previous.date, confirmation: 'daily-close',
        timeframe: 'month', direction, threshold });
    }
    series.push({ ...point, rsi, adjacent });
    previous = { date: point.date, rsi, middleSide };
  }
  return { signals, series, through, incomplete, ready };
}

export function calculateNdxRsiPullbacks(series) {
  const signals = [];
  let peak = null, waitingForReset = false;
  for (const [index, point] of series.entries()) {
    const previous = series[index - 1];
    if (point.adjacent && previous?.rsi <= 82 && point.rsi > 82) {
      signals.push({ ...point, category: 'pullback-82', timeframe: 'month', direction: 'up',
        previousDate: previous.date, previousRsi: previous.rsi, threshold: 82, confirmation: 'daily-close' });
    }
    if (!point.adjacent) peak = null;
    if (waitingForReset) {
      if (point.rsi <= 82) waitingForReset = false;
      continue;
    }
    if (point.rsi > 82 && (!peak || point.rsi > peak.rsi)) peak = point;
    if (!peak) continue;
    const drop = peak.rsi - point.rsi;
    if (drop < 1) continue;
    signals.push({ ...point, category: 'pullback-82', timeframe: 'month', direction: 'down',
      peakDate: peak.date, peakRsi: peak.rsi, drop, confirmation: 'daily-close' });
    waitingForReset = point.rsi > 82;
    peak = null;
  }
  return signals;
}

function priceRsiEma(period) {
  let count = 0, sum = 0, value = null;
  return input => {
    if (++count <= period) {
      sum += input;
      if (count === period) value = sum / period;
    } else value += 2 / (period + 1) * (input - value);
    return value;
  };
}

export function calculateQqqWeeklyMacd(weekly, tradingDay = cnTradingDay) {
  const signals = [], series = [];
  let fast, slow, smooth, previous = null, lastBar = null, incomplete = false;
  const reset = () => { fast = priceRsiEma(6); slow = priceRsiEma(13); smooth = priceRsiEma(5); previous = null; };
  reset();
  for (const bar of weekly) {
    let gap = false;
    // Entire exchange holidays need no weekly bar; absent trading weeks break the EMA history.
    if (lastBar) for (let time = lastBar.end + priceRsiDay; time < priceRsiStamp(bar.key); time += priceRsiDay) {
      if (tradingDay(priceRsiDate(time)) !== false) { gap = true; break; }
    }
    if (gap) { incomplete = true; reset(); }
    lastBar = bar;
    if (!bar.confirmed) {
      if (bar.closeStatus !== 'partial') incomplete = true;
      reset();
      continue;
    }
    const short = fast(bar.close), long = slow(bar.close);
    if (long === null) continue;
    const dif = short - long, dea = smooth(dif);
    if (dea === null) continue;
    const point = { date: bar.date, close: bar.close, dif, dea, histogram: 2 * (dif - dea) };
    series.push(point);
    if (previous?.histogram < 0 && point.dif > point.dea && point.dif < 0 && point.dea < 0) signals.push({ ...point, type: 'macd-golden',
      timeframe: 'week', direction: 'up', previousDif: previous.dif, previousDea: previous.dea, previousHistogram: previous.histogram });
    if (previous?.histogram > 0 && point.dif < point.dea && point.dif > 0 && point.dea > 0) signals.push({ ...point, type: 'macd-death',
      timeframe: 'week', direction: 'down', previousDif: previous.dif, previousDea: previous.dea, previousHistogram: previous.histogram });
    previous = point;
  }
  return { signals, series, incomplete };
}

function priceRsiLowerTouches(points, weekly) {
  const confirmed = new Map(weekly.map(bar => [bar.key, bar.confirmed]));
  const bars = [], touches = [];
  let incomplete = false;
  for (const point of points) {
    const week = priceRsiPeriod(point.date, 'week').key;
    const bar = { ...point, week };
    if (bars.at(-1)?.week === week) bars[bars.length - 1] = bar;
    else bars.push(bar);
    if (bars.length < DIVIDEND_BOLLINGER_PERIOD) continue;
    const window = bars.slice(-DIVIDEND_BOLLINGER_PERIOD);
    const ready = window.slice(0, -1).every(row => confirmed.get(row.week)) && window.slice(1).every((row, i) => {
      for (let day = priceRsiStamp(window[i].week) + 7 * priceRsiDay; day < priceRsiStamp(row.week); day += priceRsiDay) {
        if (cnTradingDay(priceRsiDate(day)) !== false) return false;
      }
      return true;
    });
    if (!ready) { incomplete = true; continue; }
    // Replay each daily close as that week's latest close; later Fridays cannot rewrite earlier touches.
    const middle = window.reduce((sum, row) => sum + row.close, 0) / window.length;
    const deviation = Math.sqrt(window.reduce((sum, row) => sum + (row.close - middle) ** 2, 0) / window.length);
    const lower = middle - DIVIDEND_BOLLINGER_MULTIPLIER * deviation;
    if (point.close <= lower + Math.max(1, Math.abs(lower)) * 1e-10) touches.push({ ...point, type: 'bollinger-lower',
      lower, windowStart: window[0].date, period: DIVIDEND_BOLLINGER_PERIOD, multiplier: DIVIDEND_BOLLINGER_MULTIPLIER });
  }
  return { touches, incomplete };
}

function priceRsiLatestWithQuote(points, periods, timeframe, options, today, hour, asOf) {
  const last = periods.at(-1);
  const result = { value: last?.rsi ?? null, date: last?.date ?? null, status: last?.closeStatus ?? null,
    quoteAt: null, source: null, warning: options.monthlyQuoteError || '暂未取得更新报价，按最近收盘计算。' };
  if (!options.monthlyQuote || !points.length) return result;
  try {
    const quote = options.monthlyQuote.data, timestamp = quote?.quoteTimestamp * 1000;
    if (quote?.code !== (options.indexCode ?? '000922') || !Number.isFinite(quote.price) || quote.price <= 0
        || !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > asOf.getTime() + 60_000) throw new Error('报价代码、价格或时间无效');
    const quoteAt = new Date(timestamp).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' });
    const date = quoteAt.slice(0, 10), anchor = points.at(-1);
    if (date < anchor.date || date > today || cnTradingDay(date) !== true) throw new Error('报价日期无效或早于日线');
    if (date === anchor.date) return { ...result, warning: options.monthlyQuoteError || '报价尚未晚于最近收盘，按收盘数据计算。' };
    for (let day = priceRsiStamp(anchor.date) + priceRsiDay; day < priceRsiStamp(date); day += priceRsiDay) {
      if (cnTradingDay(priceRsiDate(day)) !== false) throw new Error('报价与日线之间缺少交易日，等待历史更新');
    }
    let scale = 1, previousClose = anchor.close;
    if (options.unit === '元') {
      const raw = mergeDividendIndexHistory(options.unadjustedHistory ?? []).find(p => p.date === anchor.date);
      if (!raw) throw new Error('缺少同日未复权价格，无法衔接参考报价');
      if ((options.distributions ?? []).some(event => event.exDate > anchor.date && event.exDate <= date)) throw new Error('除息日等待复权日线更新');
      previousClose = raw.close;
      scale = anchor.close / raw.close;
    }
    if (!Number.isFinite(quote.prevClose) || Math.abs(quote.prevClose - previousClose) > Math.max(.002, previousClose * .0001)) throw new Error('报价昨收与历史收盘不一致，等待日线校准');
    const close = quote.price * scale;
    if (!Number.isFinite(close) || close <= 0) throw new Error('报价复权换算无效');
    const rows = mergeDividendIndexHistory(points, [{ date, close }]);
    const bar = priceRsiPeriods(rows, timeframe, today, hour).at(-1);
    return { value: bar?.rsi ?? null, date, status: 'quote', partial: bar?.closeStatus === 'partial', quoteAt,
      source: options.monthlyQuote.proxySource || '参考报价（可能延迟）', warning: options.monthlyQuoteError || null };
  } catch (error) {
    return { ...result, warning: `参考报价未采用：${error.message}；按最近收盘计算。` };
  }
}

function priceRsiDailyChange(points, reading, timeframe) {
  if (!Number.isFinite(reading?.value) || cnTradingDay(reading.date) !== true) return null;
  let stamp = priceRsiStamp(reading.date) - priceRsiDay;
  while (cnTradingDay(priceRsiDate(stamp)) === false) stamp -= priceRsiDay;
  const previousDate = priceRsiDate(stamp);
  if (cnTradingDay(previousDate) !== true) return null;
  const previousPoints = points.filter(point => point.date <= previousDate);
  if (previousPoints.at(-1)?.date !== previousDate) return null;
  // Rebuild the unfinished week/month at the previous daily close, including period boundaries.
  const previousValue = priceRsiPeriods(previousPoints, timeframe, previousDate, 15).at(-1)?.rsi;
  if (!Number.isFinite(previousValue)) return null;
  return { value: reading.value - previousValue, previousValue, previousDate };
}

export function calculateDividendPriceRsi(history = [], options = {}) {
  const isQqq = options.signalProfile === 'qqq';
  const isNdx = isQqq && options.indexCode === 'NDX';
  const tradingDay = isNdx ? nasdaqTradingDay : cnTradingDay;
  const { asOf = new Date() } = options;
  const clock = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: isNdx ? 'America/New_York' : 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(asOf).map(part => [part.type, part.value]));
  const today = `${clock.year}-${clock.month}-${clock.day}`;
  // The NDX feed already excludes the current session until the exchange closing time.
  const hour = isNdx ? (history.some(row => row?.date === today) ? 24 : 0) : Number(clock.hour);
  const points = mergeDividendIndexHistory(history).filter(p => tradingDay(p.date) !== false
    && (p.date < today || p.date === today && hour >= 15));
  const weekly = priceRsiPeriods(points, 'week', today, hour, tradingDay);
  const monthly = priceRsiPeriods(points, 'month', today, hour, tradingDay);
  const enhancementChart = isNdx && options.temperatureHistory;
  const macd = isQqq && !enhancementChart ? calculateQqqWeeklyMacd(weekly, tradingDay) : null;
  const dynamicMonthly = enhancementChart ? {signals:[],ready:false} : priceRsiDailyMonthly(points, monthly, isQqq
    ? { direction: 'down', threshold: 39 } : { direction: 'up', threshold: 80 }, tradingDay, isNdx);
  const lowerBand = isQqq ? { touches: [], incomplete: false } : priceRsiLowerTouches(points, weekly);
  const signals = [...dynamicMonthly.signals];
  if (isNdx && !enhancementChart) signals.push(...calculateNdxRsiPullbacks(dynamicMonthly.series));
  for (const [i, bar] of weekly.entries()) {
    if (isQqq || !bar.confirmed || !weekly[i - 1]?.confirmed || bar.previousRsi === null || bar.rsi === null) continue;
    const crossed = [30, 25, 20].filter(value => bar.previousRsi > value && bar.rsi <= value);
    if (crossed.length) signals.push({ date: bar.date, close: bar.close, rsi: bar.rsi, previousRsi: bar.previousRsi,
      timeframe: 'week', direction: 'down', threshold: Math.min(...crossed) });
  }
  const incompleteHistory = [...weekly, ...monthly].some(bar => priceRsiDate(bar.end) < today && !bar.confirmed);
  const latestWeeklyRsi = priceRsiLatestWithQuote(points, weekly, 'week', options, today, hour, asOf);
  const latestMonthlyRsi = priceRsiLatestWithQuote(points, monthly, 'month', options, today, hour, asOf);
  return { ...(isQqq ? { isNdx, signalProfile: 'qqq' } : {}),
    ...(macd ? { macdSignals: isNdx ? macd.signals.filter(signal => signal.type === 'macd-golden') : macd.signals, macdThrough: macd.series.at(-1)?.date ?? null, macdIncomplete: macd.incomplete } : {}),
    ...(!isQqq ? { monthlyExitPreview: calculateDividendExitPreview(dynamicMonthly.series) } : {}),
    monthlyDynamicThrough: dynamicMonthly.through, monthlyDynamicIncomplete: dynamicMonthly.incomplete,
    weeklyRsiSeries: weekly, monthlyRsiSeries: monthly,
    points, signals: signals.sort((a, b) => a.date.localeCompare(b.date)),
    lowerBandTouches: lowerBand.touches, lowerBandIncomplete: lowerBand.incomplete,
    latestWeeklyRsi, latestMonthlyRsi,
    dailyRsiChanges: isNdx ? {} : { week: priceRsiDailyChange(points, latestWeeklyRsi, 'week'), month: priceRsiDailyChange(points, latestMonthlyRsi, 'month') },
    signalReadiness: {
      weekly: weekly.some(bar => bar.confirmed && Number.isFinite(bar.previousRsi) && Number.isFinite(bar.rsi)),
      monthly: dynamicMonthly.ready,
      lower: weekly.length >= DIVIDEND_BOLLINGER_PERIOD && !lowerBand.incomplete,
    },
    priceThrough: points.at(-1)?.date ?? null,
    weeklyThrough: weekly.filter(p => p.confirmed && p.rsi !== null).at(-1)?.date ?? null,
    monthlyThrough: monthly.filter(p => p.confirmed && p.rsi !== null).at(-1)?.date ?? null,
    incompleteHistory, status: !points.length ? 'missing' : points.length < 2 ? 'insufficient' : 'ready' };
}

function priceRsiPointLabel(point, signals, unit, decimals) {
  const lines = [`${point.date} · 收盘 ${point.close.toFixed(decimals)} ${unit}`];
  for (const signal of signals) {
    if (signal.category === 'enhance-buy' || signal.category === 'enhance-sell') {
      lines.push((signal.category === 'enhance-buy' ? '增强买入' : '止盈卖出') + ' · ' + signal.detail);
      continue;
    }
    if (signal.category === 'pullback-82' && signal.direction === 'down') {
      lines.push(`月线 RSI(6) ${signal.rsi.toFixed(2)} · 较 ${signal.peakDate} 峰值 ${signal.peakRsi.toFixed(2)} 回落 ${signal.drop.toFixed(2)} 点 · 日收盘确认`);
      continue;
    }
    if (signal.category === 'monthly-middle') {
      lines.push(`${ndxMiddleCategory.label} · ${signal.middleAction} · 中轨 ${signal.middle.toFixed(decimals)} ${unit} · 收盘偏离 ${signal.distance.toFixed(2)}%`);
      continue;
    }
    if (signal.type === 'monthly-watch') {
      lines.push(`高位观察 · 动态月线 RSI(6) 上穿80`, `${signal.previousDate} RSI ${signal.previousRsi.toFixed(2)} → ${signal.rsi.toFixed(2)}`, '候选规则 · 日收盘确认');
      continue;
    }
    if (signal.type === 'monthly-exit-preview') {
      lines.push('转弱确认 · 候选减仓', `${signal.previousDate} RSI ${signal.previousRsi.toFixed(2)} · ${signal.date} RSI ${signal.rsi.toFixed(2)}`,
        `首次收盘低于80 · 观察始于 ${signal.watchDate}`, '仅图表预览 · 尚未应用到策略');
      continue;
    }
    if (signal.type === 'macd-golden' || signal.type === 'macd-death') {
      lines.push(`周线 MACD(6,13,5) ${signal.type === 'macd-death' ? '零轴上死叉 · 卖出标记' : '零轴下金叉 · 买入标记'}`, `DIF ${signal.previousDif.toFixed(6)} → ${signal.dif.toFixed(6)}`,
        `DEA ${signal.previousDea.toFixed(6)} → ${signal.dea.toFixed(6)}`, `柱值 ${signal.previousHistogram.toFixed(6)} → ${signal.histogram.toFixed(6)}`);
      continue;
    }
    if (signal.type === 'bollinger-lower') {
      lines.push(`触及周线下轨 · BOLL(${signal.period},${signal.multiplier})`, `下轨 ${signal.lower.toFixed(decimals)} ${unit} · 日收盘≤下轨`);
      continue;
    }
    const monthly = signal.timeframe === 'month';
    const dynamic = signal.confirmation === 'daily-close';
    lines.push(`${monthly ? '月线' : '周线'} RSI(6)${dynamic ? ' 动态值' : ''} ${signal.rsi.toFixed(2)} · ${signal.direction === 'up' ? '上穿' : '下穿'}${signal.threshold}`,
      `${dynamic ? `前一交易日 ${signal.previousDate}` : monthly ? '上月' : '上周'} RSI ${signal.previousRsi.toFixed(2)}${dynamic ? ' · 日收盘确认' : ''}`);
  }
  return lines.join('\n');
}

function temperaturePricePaths(points, readouts) {
  const paths = new Map();
  let previous, previousColor;
  for (const [i, point] of points.entries()) {
    const color = DIVIDEND_TEMPERATURE_BANDS[point.band]?.color ?? 'missing';
    const xy = readouts[i].x.toFixed(2) + ',' + readouts[i].y.toFixed(2);
    if (!paths.has(color)) paths.set(color, []);
    const path = paths.get(color);
    if (!previous || point.gap) path.push('M' + xy + 'l0,0');
    else path.push((previousColor === color ? '' : 'M' + previous) + 'L' + xy);
    previous = xy;
    previousColor = color;
  }
  return [...paths].map(([color,path]) => `<path class="dt-segment-${color}" d="${path.join('')}" vector-effect="non-scaling-stroke"/>`).join('');
}

function temperatureBandStrip(points, readouts, left, y) {
  const runs = [];
  for (let start = 0; start < points.length;) {
    let end = start;
    const band = DIVIDEND_TEMPERATURE_BANDS[points[start].band];
    while (end + 1 < points.length && !points[end + 1].gap && points[end + 1].band === points[start].band) end++;
    if (band) {
      // Match the price line: each incoming segment takes its closing day's band.
      const x = readouts[start > 0 && !points[start].gap ? start - 1 : start].x;
      const width = Math.max(0.8, readouts[end].x - x);
      runs.push(`<rect class="dt-segment-${band.color}" x="${x.toFixed(2)}" y="${y}" width="${width.toFixed(2)}" height="8"/>`);
    }
    start = end + 1;
  }
  return `<g class="temperature-band-strip" aria-hidden="true"><text x="${left - 8}" y="${y + 8}" text-anchor="end">温区</text>${runs.join('')}</g>`;
}

function priceRsiDateTicks(first, last, width, height, left, right, x) {
  const yearStart = new Date(first).getUTCFullYear(), yearEnd = new Date(last).getUTCFullYear();
  const tickCount = width < 430 ? 4 : 6;
  const stride = Math.max(1, Math.ceil((yearEnd - yearStart + 1) / tickCount));
  const ticks = [];
  if (last - first > 730 * priceRsiDay) {
    let previousTick = -Infinity;
    for (let year = yearStart; year <= yearEnd; year += stride) {
      const px = year === yearStart ? left : x(`${year}-01-01`);
      if (px - previousTick < 56) continue;
      ticks.push(`<text x="${px}" y="${height - 9}" text-anchor="${year === yearStart ? 'start' : 'middle'}">${year}</text>`);
      previousTick = px;
    }
  } else {
    for (let i = 0; i < tickCount; i++) {
      const date = priceRsiDate(first + (last - first) * i / (tickCount - 1));
      const label = last - first > 120 * priceRsiDay ? date.slice(0, 7) : date.slice(5);
      const px = left + (width - left - right) * i / (tickCount - 1);
      ticks.push(`<text x="${px}" y="${height - 9}" text-anchor="${i === 0 ? 'start' : i === tickCount - 1 ? 'end' : 'middle'}">${label}</text>`);
    }
  }
  return ticks;
}

function visibleChartPoints(data, range) {
  const points = data.points.filter(p => priceRsiStamp(p.date) >= range.start && priceRsiStamp(p.date) <= range.end);
  if (data.signalProfile !== 'market-comparison' || !points.length) return points;
  const first = points[0];
  return points.map(p => ({...p,
    dividendEtf: (1 + p.dividendEtf) / (1 + first.dividendEtf) - 1,
    nasdaq100: (1 + p.nasdaq100) / (1 + first.nasdaq100) - 1,
  }));
}

const priceRsiYields = [
  {field:'dividendYield', label:'515450 跟踪指数股息率（TTM）'},
  {field:'bondYield', label:'中国10年期国债收益率'},
];
export function renderDividendPriceRsiSvg(data, { width = 640, unit = '点', decimals = 2, view, pinned, rsiVisibility = {}, visiblePoints, enhancementSeries } = {}) {
  if (data.points.length < 2) return '';
  width = Math.max(240, width);
  const height = width < 430 ? 320 : 370;
  const temperature = data.signalProfile === 'temperature';
  const showRsi = !temperature && data.signalProfile !== 'qqq' && (rsiVisibility.week !== false || rsiVisibility.month !== false);
  const left = unit === '元' ? 42 : 54, right = data.showEnhancementReturn ? enhancementRightMargin : showRsi ? 42 : 14;
  const top = 26, bottom = data.showBandStrip ? 54 : 34;
  const range = clampDividendPriceRsiView(data.points, view);
  const first = range.start, last = range.end;
  const replay = visiblePoints ? null : investmentWindow(data,range);
  const points = visiblePoints ?? replay?.points ?? visibleChartPoints(data, range);
  const strategies = enhancementSeries ?? replay?.series;
  const selectedName = strategies?.find(series=>series.selected)?.name;
  const returnSeries = chartReturnSeries(data);
  if (returnSeries) return dailyReturnSvg(points,range,width,height,pinned,returnSeries,
    data.signalProfile === 'investment-units');
  const dates = new Map(points.map((point, index) => [point.date, index]));
  const visibleSignal = signal => !data.isNdx || rsiVisibility[signal.category ?? signal.type ?? `${signal.direction}-${signal.threshold}`] !== false;
  const signals = [...priceRsiChartSignals(data), ...(data.macdSignals ?? [])].filter(signal => dates.has(signal.date) && visibleSignal(signal));
  const touches = (data.lowerBandTouches ?? []).filter(p => dates.has(p.date));
  if (!points.length) return `<svg class="price-rsi-svg is-zoomed" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" tabindex="0" role="img" aria-label="当前区间暂无已保存行情；缩小或恢复全貌继续查看"><text x="${width / 2}" y="${height / 2}" text-anchor="middle">当前区间暂无已保存行情</text></svg>`;
  const values = points.map(p => p.close), low = Math.min(...values), high = Math.max(...values);
  const span = high - low || high * .1;
  const magnitude = 10 ** Math.floor(Math.log10(span / 5));
  const step = [1, 2, 5, 10].find(n => n * magnitude >= span / 5) * magnitude;
  const yMin = Math.max(0, Math.floor(low / step) * step - (low === high ? step : 0));
  const yMax = Math.ceil(high / step) * step + (low === high ? step : 0);
  const x = date => left + (priceRsiStamp(date) - first) / (last - first) * (width - left - right);
  const y = value => top + (yMax - value) / (yMax - yMin) * (height - top - bottom);
  const byDate = new Map();
  for (const signal of signals) byDate.set(signal.date, [...(byDate.get(signal.date) ?? []), signal]);
  for (const touch of touches) byDate.set(touch.date, [...(byDate.get(touch.date) ?? []), touch]);
  const rsiSeries = showRsi ? [
    { key: 'week', label: '周线 RSI(6)', bars: data.weeklyRsiSeries ?? [] },
    { key: 'month', label: '月线 RSI(6)', bars: data.monthlyRsiSeries ?? [] },
  ].filter(series => rsiVisibility[series.key] !== false) : [];
  const rsiY = value => top + (100 - value) / 100 * (height - top - bottom);
  const statusLabel = bar => bar.confirmed ? '已收盘' : bar.closeStatus === 'partial' ? '未收盘暂估' : '周期收盘待核验';
  const readouts = points.map((p,day) => {
    if (temperature || data.temperatureLine) {
      const band = DIVIDEND_TEMPERATURE_BANDS[p.band];
      const score = band ? band.name + ' · ' + p.score.toFixed(2) + ' 分' : '温度样本不足';
      const heading = data.temperatureLine ? priceRsiPointLabel(p, byDate.get(p.date) ?? [], unit, decimals)
        : p.date + ' · ' + p.close.toFixed(decimals) + ' ' + unit;
      const lines = [heading, score];
      if (data.showYieldReadouts) {
        for (const {field,label} of priceRsiYields) {
          const value = p[field];
          lines.push(`${label} ${Number.isFinite(value) ? value.toFixed(2) + '%' : '无当日数据'}`);
        }
      }
      if (data.showEnhancementReturn) {
        if (strategies) {
          for (const {name,values} of strategies) lines.push(`${name}　${qqqReturnPercent(values[day])}`);
        } else lines.push('区间累计收益率 ' + qqqReturnPercent(p.enhancementReturn ?? 0));
        if (p.enhancementRecovered && (!strategies || selectedName)) {
          const reason = !data.sellRule || data.sellRule.type === 'reclaim-high' ? '收复前高' : ndxSellLabel(data.sellRule);
          lines.push((selectedName ? selectedName + ' · ' : '') + reason + ' · 收回本金 ' + ndxEnhancementAmountText(p.enhancementRecovered,data.enhancementUnitYuan ?? qqqDefaultAmounts.unitYuan));
        }
      }
      for (const [i, metric] of (data.componentMetrics ?? []).entries()) {
        const value = p.componentValues?.[i];
        const detail = Number.isFinite(value) ? value.toFixed(2) + metric.unit + ' · ' + p.componentScores[i] + ' 分' : '样本不足';
        lines.push(metric.label + '　' + detail);
      }
      return {x:x(p.date), y:y(p.close), label:lines.join('\n')};
    }
    const labels = rsiSeries.map(series => {
      const bar = series.bars.findLast(bar => bar.date <= p.date);
      return `${series.label} ${Number.isFinite(bar?.rsi) ? `${bar.rsi.toFixed(2)} · ${bar.date} · ${statusLabel(bar)}` : '数据不足'}`;
    });
    return { x: x(p.date), y: y(p.close), label: [priceRsiPointLabel(p, byDate.get(p.date) ?? [], unit, decimals), ...labels].join('\n') };
  });
  const rsiLines = rsiSeries.map(series => {
    let active = false;
    const path = series.bars.map(bar => {
      if (!Number.isFinite(bar.rsi) || !bar.confirmed && bar.closeStatus !== 'partial') { active = false; return ''; }
      const command = active ? 'L' : 'M'; active = true;
      return `${command}${x(bar.date).toFixed(3)},${rsiY(bar.rsi).toFixed(3)}`;
    }).join(' ');
    const dots = series.bars.filter(bar => dates.has(bar.date) && Number.isFinite(bar.rsi)
      && (bar.confirmed || bar.closeStatus === 'partial')).map(bar => `<circle class="price-rsi-series-point is-${series.key}" cx="${x(bar.date)}" cy="${rsiY(bar.rsi)}" r="${bar.confirmed ? 2 : 3.5}" data-chart-readout-index="${points.findIndex(p => p.date === bar.date)}"><title>${series.label} ${bar.date} · ${bar.rsi.toFixed(2)} · ${statusLabel(bar)}</title></circle>`).join('');
    return `<path class="price-rsi-series is-${series.key}" d="${path}"/>${dots}`;
  }).join('');
  const rsiAxis = showRsi ? `<text x="${width - right}" y="13" text-anchor="end">RSI(6) / 右轴</text>${[0,20,50,80,100].map(value => `<text x="${width - right + 8}" y="${rsiY(value) + 4}">${value}</text>`).join('')}` : '';
  const priceTickX = data.showEnhancementReturn ? width - right + 6 : left - 8;
  const priceAnchor = data.showEnhancementReturn ? 'start' : 'end';
  const grid = [];
  for (let i = 0; i <= Math.round((yMax - yMin) / step); i++) {
    const value = yMin + i * step, py = y(value);
    grid.push(`<line x1="${left}" x2="${width - right}" y1="${py}" y2="${py}" class="price-rsi-grid"/><text x="${priceTickX}" y="${py + 4}" text-anchor="${priceAnchor}">${value.toFixed(Math.max(0, -Math.floor(Math.log10(step))))}</text>`);
  }
  const ticks = priceRsiDateTicks(first, last, width, height, left, right, x);
  const priceLine = temperature || data.temperatureLine ? temperaturePricePaths(points, readouts)
    : `<path class="price-rsi-line" d="${points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(3)},${y(p.close).toFixed(3)}`).join(' ')}"/>`;
  const markers = signals.map(signal => {
    const macd = signal.type === 'macd-golden' || signal.type === 'macd-death';
    const px = x(signal.date), py = y(signal.close);
    const pointsUp = signal.middleAction === '上穿' || signal.type === 'macd-death' || (!macd && signal.direction === 'up');
    const description = priceRsiEscape(priceRsiPointLabel(signal, [signal], unit, decimals));
    const overlaps = macd ? data.signals.some(other => other.date === signal.date && visibleSignal(other))
      : (signal.category === 'monthly-middle' || signal.category === 'enhance-sell') && data.signals.some(other => other !== signal && other.date === signal.date && visibleSignal(other));
    const offset = overlaps ? (py + 23 < height - bottom ? 16 : -16) : 0;
    const cy = py + offset;
    const leader = offset ? `<line class="price-macd-leader is-${signal.type ?? signal.category}" x1="${px}" x2="${px}" y1="${py}" y2="${cy}"/>` : '';
    if (data.isNdx && signal.type === 'macd-golden') {
      return `${leader}<circle class="price-macd-ring" cx="${px}" cy="${cy}" r="5" data-chart-readout-index="${dates.get(signal.date)}" data-price-macd-date="${signal.date}" data-price-rsi-label="${description}"><title>${description}</title></circle>`;
    }
    return `${leader}<path class="price-rsi-marker is-${macd ? signal.type : signal.category ?? `${signal.direction}-${signal.threshold}`}" data-chart-readout-index="${dates.get(signal.date)}" ${macd ? `data-price-macd-date="${signal.date}"` : `data-price-rsi-date="${signal.date}" data-price-rsi-category-key="${signal.category ?? `${signal.direction}-${signal.threshold}`}" ${signal.threshold == null ? '' : `data-price-rsi-threshold="${signal.threshold}"`} data-price-rsi-timeframe="${signal.timeframe}"`} data-price-rsi-label="${description}" d="${priceRsiTrianglePath(px, cy, pointsUp)}"><title>${description}</title></path>`;
  }).join('');
  const circles = touches.map(touch => {
    const px = x(touch.date), py = y(touch.close);
    const offset = [0, 15, -15, 30, -30, 45, -45].find(delta => py + delta >= top + 5 && py + delta <= height - bottom - 5
      && !signals.some(signal => Math.abs(x(signal.date) - px) < 13 && Math.abs(y(signal.close) - py - delta) < 13)) ?? 0;
    const cy = py + offset;
    const label = priceRsiEscape(priceRsiPointLabel(touch, byDate.get(touch.date) ?? [], unit, decimals));
    return `${offset ? `<line class="price-rsi-lower-leader" x1="${px}" y1="${py}" x2="${px}" y2="${cy - Math.sign(offset) * 4.5}"/>` : ''}<circle class="price-rsi-lower-touch" data-chart-readout-index="${dates.get(touch.date)}" data-price-bollinger-date="${touch.date}" data-price-bollinger-lower="${touch.lower}" data-price-bollinger-price-y="${py}" cx="${px}" cy="${cy}" r="4.5"><title>${label}</title></circle>`;
  }).join('');
  const enhancementOverlay = data.showEnhancementReturn
    ? ndxEnhancementReturnOverlay(points, x, top, height - bottom, left, strategies) : '';
  const selected = points.find(point => point.date === pinned);
  const selection = selected ? `<g class="price-rsi-pinned" aria-hidden="true"><line x1="${x(pinned)}" x2="${x(pinned)}" y1="${top}" y2="${height - bottom}"/><circle cx="${x(pinned)}" cy="${y(selected.close)}" r="10"/></g>` : '';
  const readoutTheme = data.showEnhancementReturn ? ' data-readout-theme="enhancement"' : '';
  const readoutFocus = data.showEnhancementReturn && selected ? ` data-readout-focus-index="${dates.get(pinned)}"` : '';
  return `<svg class="price-rsi-svg${range.zoomed ? ' is-zoomed' : ''}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="价格走势，${showRsi ? `${rsiSeries.map(series => series.label).join('、')}折线使用右轴0至100；` : ''}${temperature ? (unit === '元' ? 'ETF 每日收盘与温度评分' : 'NDX 每日收盘与温度评分') + (data.showEnhancementReturn ? '，左轴为增强策略累计收益率，右轴为指数点位' : '') : data.enhancementCycle ? 'NDX 每日收盘与综合温度，本轮增强买入和止盈卖出' : data.isNdx ? (ndxCategories.filter(({key}) => rsiVisibility[key] !== false).map(({label}) => label).join('、') || '仅显示指数') : data.signalProfile === 'qqq' ? '深红色倒三角标记月线RSI(6)动态下穿39，按日收盘确认；黄色实心倒三角标记周线MACD(6,13,5)零轴下金叉买入；绿色实心正三角标记周线MACD(6,13,5)零轴上死叉卖出' : '周线RSI(6)下穿30、25、20；空心绿色正三角为高位观察，实心深绿色正三角为首次收盘低于80的转弱确认候选；红色空心圆点标记日收盘触及周线布林下轨'}；左右方向键查看每日价格，+或-缩放，Escape恢复全貌"${readoutTheme}${readoutFocus} ${chartReadoutAttributes(readouts, top, height - bottom)}>
    <text x="${data.showEnhancementReturn ? priceTickX : left}" y="13">${unit === '元' ? '价格 / 元' : '指数 / 点'}</text>${grid.join('')}${ticks.join('')}${rsiAxis}
    <svg x="${left}" y="${top - 4}" width="${width-left-right}" height="${height-top-bottom+8}" viewBox="${left} ${top - 4} ${width-left-right} ${height-top-bottom+8}" overflow="hidden">${rsiLines}</svg>
    ${data.showBandStrip ? temperatureBandStrip(points, readouts, left, height - bottom + 10) : ''}${priceLine}${enhancementOverlay}${!temperature && points.length === 1 ? `<circle cx="${x(points[0].date)}" cy="${y(points[0].close)}" r="2" class="price-rsi-single"/>` : ''}${selection}${circles}${markers}</svg>`;
}

const ndxReturnColors = ['#2758ce','#007e71','#8a43b5','#bc3454','#886412','#28576b'];
function ndxReturnColor(index) {
  return ndxReturnColors[index] ?? `hsl(${Math.round(index * 137.508) % 360} 62% 38%)`;
}

function ndxReturnLegend(plans) {
  if (!plans?.length) return '<div class="ndx-bt-legend"><span><span class="ndx-enhancement-return-key"></span>区间累计收益率（左轴）</span></div>';
  const buttons = plans.map(({name,sellRule},i)=>`<button type="button" data-ndx-line="${i}"${sellRule?.type === 'trailing' ? ' data-trailing' : ''} aria-pressed="true" style="--line-color:${ndxReturnColor(i)}">
    <span>${priceRsiEscape(name)}</span><strong></strong></button>`).join('');
  return `<div class="ndx-return-legend" role="group" aria-label="显示或隐藏各策略累计收益率">
    <span class="ndx-legend-label">累计收益率（左轴）</span>${buttons}</div>`;
}

function ndxEnhancementReturnOverlay(points, x, top, bottom, left, strategies) {
  const series = strategies ?? [{values:points.map(p=>p.enhancementReturn ?? 0)}];
  if (!series.length) return '';
  let low = 0, high = .01;
  for (const {values} of series) {
    low = Math.min(low,...values);
    high = Math.max(high,...values);
  }
  const step = 10 ** Math.floor(Math.log10((high - low) / 5));
  const interval = [1, 2, 2.5, 5, 10].map(factor => step * factor).find(value => value >= (high - low) / 5);
  const min = Math.floor(low / interval) * interval, max = Math.ceil(high / interval) * interval;
  const y = value => bottom - (value - min) / (max - min) * (bottom - top);
  const xs = points.map(p=>x(p.date).toFixed(2));
  const paths = series.map(({name,index,values,selected,trailing})=>{
    const path = points.map((p,i)=>`${i && !p.gap ? 'L' : 'M'}${xs[i]},${y(values[i]).toFixed(2)}`).join(' ');
    const style = strategies ? ` data-ndx-series="${index}"${trailing ? ' data-trailing' : ''} aria-label="${priceRsiEscape(name)}" style="--line-color:${ndxReturnColor(index)};stroke-width:${selected ? 2.1 : 1.65}"` : '';
    return `<path class="ndx-enhancement-return-line" d="${path}"${style}/>`;
  }).join('');
  const first = Math.round(min / interval), last = Math.round(max / interval);
  const percent = new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:2});
  const ticks = Array.from({length:last - first + 1}, (_, i) => {
    const value = (first + i) * interval;
    return `<text x="${left - 6}" y="${y(value) + 4}">${percent.format(value)}</text>`;
  }).join('');
  return `<g class="ndx-enhancement-return-axis" text-anchor="end"><text x="${left - 6}" y="13">收益率</text>${ticks}</g>
    ${paths}`;
}

function renderNdxCycleSummary({enhancementCycle,points,signals},options) {
  const {name,peakDate,peakClose,nextBuy,open,sellRule = ndxDefaultSellRule} = enhancementCycle;
  if (!points.length) return '';
  if (!name) return '<p class="price-rsi-note">未设置当前增强策略</p>';
  const {date,close} = points.at(-1);
  const quote = value => investmentCurrency.format(value) + ' 点';
  const metric = (label,value,note) => `<div><dt>${label}</dt><dd>${priceRsiEscape(value)}</dd><dd>${priceRsiEscape(note ?? '')}</dd></div>`;
  const drawdown = Math.min(0,close / peakClose - 1);
  const buy = nextBuy.level
    ? metric(`下一档买入 · ${nextBuy.units} 份`,quote(nextBuy.level),
      `${nextBuy.label} · 还需下跌 ${((1 - nextBuy.level / close) * 100).toFixed(2)}%`)
    : metric('下一档买入',nextBuy.status,nextBuy.note);
  const rule = ndxSellLabel(sellRule);
  const sell = open.length ? open.map(lot=>{
    const target = ndxSellTarget(sellRule,lot);
    const trailing = sellRule.type === 'trailing';
    const label = ndxSellsPerOrder(sellRule) ? `止盈参考位 · ${lot.orders[0].date} 买入`
      : trailing && !lot.trailingHigh ? '移动止盈启动位' : '止盈参考位';
    const distance = (target / close - 1) * 100;
    const remaining = lot.trailingHigh ? `还需回落 ${Math.abs(distance).toFixed(2)}%`
      : distance > 0 ? `还需上涨 ${distance.toFixed(2)}%` : '下个交易日收盘判断';
    const basis = sellRule.type === 'recovery'
      ? ` · 低点 ${quote(lot.referenceLow)}${target === lot.buyPrice && close < target ? ' · 等待回本' : ''}` : '';
    return metric(label,quote(target),`${rule}${basis} · ${remaining}`);
  }).join('') : metric('止盈条件','等待买入',rule);
  const triggered = ndxEnhancementCategories.filter(category=>signals.some(s=>s.date === date && s.category === category.key));
  const counts = ndxEnhancementCategories.map(category => {
    const count = signals.filter(s=>s.category === category.key).length;
    return count ? `<span>${priceRsiSymbol(category)}${category.label} ${count} 次</span>` : '';
  }).join('');
  const recent = signals.at(-1);
  return `<section class="ndx-cycle-summary" aria-label="本轮增强信号">
    <div class="ndx-cycle-heading"><span>当前方案 <strong>${priceRsiEscape(name)}</strong></span>
      <span>${options.snapshotDate ? '本地快照 · ' : ''}${date} 收盘 ${quote(close)}</span>
      <strong role="status">${triggered.length ? '当日触发' + triggered.map(c=>c.label).join('、') : '当日未触发'}</strong></div>
    ${points.some(p=>p.gap && p.date > peakDate) ? '<p class="price-rsi-note" role="status">本轮日线存在缺口，跨缺口的买入信号不予确认。</p>' : ''}
    <dl>${metric('本轮回撤',`${(drawdown * 100).toFixed(2)}%`,`本轮前高 ${peakDate} · ${quote(peakClose)}`)}${buy}${sell}</dl>
    <div class="price-rsi-legend ndx-cycle-legend">${recent ? `${counts}
      <button type="button" data-price-rsi-locate="${recent.date}">最近信号 ${recent.date}</button>
      <span>${recent.category === 'enhance-sell' ? '止盈卖出 · ' : ''}${priceRsiEscape(recent.detail)}</span>`
      : '<span>本轮尚未触发信号</span>'}</div>
  </section>`;
}

function priceRsiQqqMethod(data, options) {
  if (data.enhancementCycle) return `<details class="dividend-bollinger-method" data-dividend-disclosure="qqq-price-rsi-method"><summary>图表操作与计算说明</summary>
    <p>纳斯达克100指数（NDX） · 日收盘指数点位 · 截至 ${data.priceThrough ?? '暂无数据'}。来源：${priceRsiEscape(options.indexSource ?? '暂无数据')}。</p>
    <p>按当前方案和完整日线模拟买卖，持仓仅指尚未止盈的模拟持仓。下一档按含容差的实际触发线计算，跳过停用或尚未解锁的档位。按本金回收解锁时，已回本的档位可在同一轮下跌中再次下穿买入。红色倒三角标记买入，绿色正三角标记止盈卖出。同日多档买入合为一笔。</p>
    <p>本轮从最近一次历史最高收盘开始，收复前高当天仍显示本轮信号。跨过前高仍未卖出的持仓继续跟踪至止盈。缩放仅改变显示区间，点击标记可固定缩放中心。</p></details>`;

  if (data.isNdx) return `<details class="dividend-bollinger-method" data-dividend-disclosure="qqq-price-rsi-method"><summary>图表操作与计算说明</summary>
    <p>纳斯达克100指数（NDX） · 日收盘指数点位 · 截至 ${data.priceThrough ?? '暂无数据'}。来源：${priceRsiEscape(options.indexSource ?? '暂无数据')}。</p>
    <p>收盘上穿月线中轨用黄色正三角（▲），下穿或触及用黄色倒三角（▼）。中轨取前19个完整月的月末收盘与当日收盘的均值。日收盘触及中轨，或相邻交易日的收盘从各自中轨的一侧穿到另一侧时，标记当日。连续收在中轨上只标记首日。</p>
    <p>周线和月线读数采用 Wilder RSI(6)。红色倒三角标记动态月线 RSI 从39上方向下穿至39或以下的交易日。每个交易日以当日收盘点位作为当月暂定收盘。相邻交易日的动态月线 RSI(6) 从82或以下升至82以上时，标记绿色正三角（▲）。超过82后跟踪本轮最高值，首次从峰值回落至少1点时标记绿色倒三角（▼）。两种标记均按日收盘确认。触发日可低于82。触发后回到82或以下，再次超过82时开启下一轮；触发日已在82或以下时，当日即满足重置条件。</p>
    <p>红色空心圆标记周线 MACD(6,13,5) 零轴下金叉。上周 DIF 低于 DEA，本周收盘 DIF 上穿 DEA，且两线均低于零。金叉当周柱值转正。</p>
    <p>点击标记可固定缩放中心，双击图表可恢复全貌。</p></details>`;

  return `<details class="dividend-bollinger-method" data-dividend-disclosure="qqq-price-rsi-method"><summary>图表操作与计算说明</summary><p>滚轮缩放，拖动平移，双击复原。点击标记固定缩放中心。拖动全历史预览的两端调整范围，拖动中间平移。</p>
    <p class="price-rsi-dates">日收盘数据截至 ${data.priceThrough ?? '暂无数据'}。已确认信号截至：月线动态RSI（日收盘）${data.monthlyDynamicThrough ?? '数据不足'} · 周线MACD ${data.macdThrough ?? '数据不足'}</p>
    <p class="dividend-bollinger-note">标的为广发纳指100 ETF（159941），价格采用前复权日收盘价。RSI采用Wilder(6)，前6次月涨跌的平均涨幅与平均跌幅用于初始化。深红色倒三角按日收盘确认：已完成月份使用真实月末收盘，当月以当天收盘价代入月线RSI；前一交易日动态值大于39、当天小于或等于39即标记，无需等待月底。月内每天替换当月价格，不将每日涨跌作为月涨跌累计。连续低于39不重复标记，回升至39上方后再次下穿可重新触发；之后月末回升不撤销已确认的日信号。缺失交易日不跨缺口判断，缺失月末或整月时重新积累至少7个月价格样本。周线RSI仅作为顶部指标读数展示。</p>
    <p class="dividend-bollinger-note">黄色实心倒三角为周线MACD(6,13,5)零轴下金叉买入标记：前一周DIF严格小于DEA，本周收盘DIF严格大于DEA，且本周DIF与DEA均严格小于0。金叉当周柱值转正；仅负柱缩短不触发。DIF＝EMA6−EMA13，DEA为DIF的EMA5，柱值＝2×(DIF−DEA)。EMA6、EMA13分别以前6、13个周收盘的均值初始化，DEA以前5个有效DIF均值初始化；第17周起有完整读数，第18周起可比较穿越。缺失应有周线或周期末收盘时重新积累样本，全周休市不填价。标记日期为该周最后交易日，不回标到前一周；连续正柱不重复标记。同日不同类别各自保留，明细合并日期。</p>
    <p class="dividend-bollinger-note">绿色实心正三角为周线MACD(6,13,5)零轴上死叉卖出标记：前一周DIF严格大于DEA（正柱），本周收盘DIF严格小于DEA，且本周DIF与DEA均严格大于0。死叉当周柱值由正转负；两线触及零值、跨零轴或零轴下死叉不触发。只在本周最后交易日收盘后确认，不按盘中动态值提前标记，不回标前一周；连续负柱不重复触发。计算参数、初始化及缺失周处理与黄色金叉相同。图表标记不自动记账或执行交易。</p>
    <p class="dividend-bollinger-note">顶部本周、本月RSI读数随最近已保存日收盘变化，读数本身不表示发生下穿。红色标记仅使用已保存日收盘，盘中报价不确认；黄色和绿色MACD标记等待周线收盘。图表与QQQ策略共用已有ETF行情，点击页面“刷新数据”更新；刷新失败保留已有数据及日期。图中和明细价格均为前复权价格，历史实际成交价可能不同。来源：${priceRsiEscape(options.indexSource ?? 'Tushare fund_daily＋fund_adj')}。</p></details>`;
}

function temperatureLegend() {
  return DIVIDEND_TEMPERATURE_BANDS.map(b => `<span><i class="dt-segment-${b.color}"></i>${b.name}</span>`).join('');
}



export function summarizeColdTemperature(points, first, last, unitsByBand = qqqInvestmentUnitsByBand, cycles = false) {
  const years = new Map(), ranges = [];
  let active;
  for (const point of points) {
    if (point.date < first) continue;
    if (point.date > last) break;
    if (cycles && point.date === last) break; // The closing signal belongs to the following cycle.
    const calendarYear = point.date.slice(0,4);
    const year = cycles && point.date >= annualInvestmentPlan(calendarYear).executionDate ? String(+calendarYear+1) : calendarYear;
    if (!years.has(year)) years.set(year, {year, scored:0, cold:0, investmentUnits:0, total:0});
    const annual = years.get(year);
    annual.total++;
    const units = unitsByBand[DIVIDEND_TEMPERATURE_BANDS[point.band]?.name];
    if (Number.isFinite(units)) {
      annual.scored++;
      annual.investmentUnits += units;
    }
    if (point.band !== 0) {
      active = null;
      continue;
    }
    annual.cold++;
    if (!active || point.gap) {
      active = {start:point.date, end:point.date, days:0};
      ranges.push(active);
    }
    active.end = point.date;
    active.days++;
  }
  return {years:[...years.values()].reverse(), ranges:ranges.reverse()};
}

// Purchases are negative flows and the final close values all accumulated shares.
function qqqPurchaseXirr(days, amountKey, periodYears = 1) {
  const last = days.at(-1);
  const lots = [];
  let terminal = 0, invested = 0, low = Infinity, high = -Infinity;
  for (const day of days) {
    const amount = day[amountKey];
    invested += amount;
    if (!amount || day.date === last.date) continue; // The last purchase nets out at valuation.
    const years = (last.stamp - day.stamp) / (365 * priceRsiDay);
    const growth = (last[amountKey + 'Close'] ?? last.close) / (day[amountKey + 'Close'] ?? day.close);
    terminal += amount * growth;
    lots.push({amount, years});
    const lotLogRate = Math.log(growth) / years;
    low = Math.min(low, lotLogRate);
    high = Math.max(high, lotLogRate);
  }
  if (!lots.length) return {invested, rate:null};
  // The portfolio root lies between the slowest and fastest individual lot growth.
  for (let i = 0; i < 64 && high - low > 1e-13; i++) {
    const mid = (low + high) / 2;
    const value = lots.reduce((sum, lot) => sum + lot.amount * Math.exp(mid * lot.years), 0);
    if (value < terminal) low = mid;
    else high = mid;
  }
  const rate = Math.expm1((low + high) / 2 * periodYears);
  return {invested, rate:Number.isFinite(rate) ? rate : null};
}

// Solve the same dated cash-flow equation as qqqPurchaseXirr, starting at yesterday's
// log rate. This avoids bisecting the entire history on every trading day.
function accountRateAtClose(priorDays, day, key, previousRate, valueBeforeDeposit) {
  if (!valueBeforeDeposit) return null;
  let logRate = Number.isFinite(previousRate) && previousRate > -1 ? Math.log1p(previousRate) : 0;
  for (let i = 0; i < 10; i++) {
    let futureValue = 0, slope = 0;
    for (const prior of priorDays) {
      const years = (day.stamp - prior.stamp) / (365 * priceRsiDay);
      const value = prior[key] * Math.exp(logRate * years);
      futureValue += value;
      slope += years * value;
    }
    const error = futureValue - valueBeforeDeposit;
    if (Math.abs(error) <= valueBeforeDeposit * 1e-12 && Number.isFinite(Math.expm1(logRate))) return Math.expm1(logRate);
    logRate -= error / slope;
    if (!Number.isFinite(logRate)) break;
  }
  return qqqPurchaseXirr([...priorDays,day],key).rate;
}

export { qqqInvestmentUnitsByBand, qqqDefaultAmounts };

const annualInvestmentPlans = new Map();

function annualInvestmentPlan(year) {
  const key = year + '-' + investmentConfig.rules.rebalanceDay;
  if (annualInvestmentPlans.has(key)) return annualInvestmentPlans.get(key);
  let budget = 0, executionDate, firstSession;
  const end = priceRsiStamp(year + '-12-31');
  for (let t = priceRsiStamp(year + '-01-01'); t <= end; t += priceRsiDay) {
    const date = priceRsiDate(t);
    if (!nasdaqTradingDay(date)) continue;
    firstSession ??= date;
    budget++;
    if (!executionDate && date >= year + '-' + investmentConfig.rules.rebalanceDay) executionDate = date;
  }
  const plan = {year, budget, executionDate, firstSession};
  annualInvestmentPlans.set(key,plan);
  return plan;
}

const rebalanceCycles = new Map();

function rebalanceCycle(year) {
  const key = year + '-' + investmentConfig.rules.rebalanceDay;
  if (rebalanceCycles.has(key)) return rebalanceCycles.get(key);
  const start = annualInvestmentPlan(String(Number(year)-1)).executionDate;
  const end = annualInvestmentPlan(year).executionDate;
  const sessions = [];
  for (let t = priceRsiStamp(start) + priceRsiDay; t <= priceRsiStamp(end); t += priceRsiDay) {
    const date = priceRsiDate(t);
    if (nasdaqTradingDay(date)) sessions.push(date);
  }
  const cycle = {year,start,executionDate:end,budget:sessions.length,sessions};
  rebalanceCycles.set(key,cycle);
  return cycle;
}

// Only consecutive, fully observed trading years are eligible as drag stops.
export function completeRebalanceRuns(points) {
  const runs = [];
  let run, previous, indexAtPrevious;
  for (const [i,point] of points.entries()) {
    const year = point.date.slice(0,4);
    if (point.date !== annualInvestmentPlan(year).executionDate) continue;
    const cycle = rebalanceCycle(year);
    if (previous && previous === cycle.start && i - indexAtPrevious === cycle.budget &&
        cycle.sessions.every((date,k) => points[indexAtPrevious+k+1].date === date)) {
      if (!run) runs.push(run = [priceRsiStamp(previous)]);
      run.push(priceRsiStamp(point.date));
    } else run = null;
    previous = point.date;
    indexAtPrevious = i;
  }
  return runs;
}

function snapRebalanceWindow(runs,requested,mode,original) {
  let best, distance = Infinity;
  const move = mode === 'move' || mode === 'plot';
  const span = original.end - original.start;
  const years = Math.max(1,Math.round(span / (365.25 * priceRsiDay)));
  for (const run of runs) {
    for (let i = 0; i < run.length-1; i++) {
      for (let j = i+1; j < run.length; j++) {
        if (move && j-i !== Math.min(years,run.length-1)) continue;
        const score = Math.abs(run[i]-requested.start) + Math.abs(run[j]-requested.end);
        if (score < distance) {
          best = {start:run[i],end:run[j]};
          distance = score;
        }
      }
    }
  }
  return best;
}

export function usesColdFiveBudget(units) {
  return units?.冷 === investmentConfig.rules.coldBudgetUnits;
}

function qqqInvestmentDays(points, unitsByBand, equalFunding = false, rebalance = false, capped = false, amounts = qqqDefaultAmounts, aligned = false, traceDays) {
  let indexShares = 0, cash = 0, accountShares = 0, reserve = 0;
  const openingReserve = amounts.reserveYuan / amounts.unitYuan;
  let cashReserve = openingReserve;
  let annual;
  return points.map((point,i) => {
    const previousBand = i > 0 && !point.gap ? DIVIDEND_TEMPERATURE_BANDS[points[i - 1].band] : null;
    const day = {date:point.date, stamp:priceRsiStamp(point.date), close:point.close,
      temperature:previousBand ? unitsByBand[previousBand.name] : 0, fixed:i > 0 ? 1 : 0};
    const calendarYear = point.date.slice(0,4);
    const year = aligned && (!i || point.date > annualInvestmentPlan(calendarYear).executionDate)
      ? String(Number(calendarYear)+1) : calendarYear;
    if (aligned) day.cycleYear = year;
    if (annual?.year !== year) {
      const plan = aligned ? rebalanceCycle(year) : annualInvestmentPlan(year);
      annual = {...plan, settleBudget:aligned || (i > 0 && point.date === plan.firstSession), buyLimit:capped ? plan.budget + cashReserve : Infinity,
        opening:indexShares * (points[i-1]?.close ?? day.close) + cash + cashReserve, bought:0, deposits:0, scheduled:0};
    }
    const requestedUnits = day.temperature;
    const openingCashReserve = cashReserve;
    const marketValue = indexShares * day.close;
    const remaining = Math.max(0,annual.buyLimit - annual.bought);
    const requested = Math.min(remaining,Math.max(day.temperature, -marketValue));
    const coreRemaining = capped || annual.settleBudget ? Math.max(0,annual.budget - annual.bought) : Infinity;
    const coreRequest = Math.min(requested,coreRemaining);
    const coreTrade = equalFunding ? Math.min(coreRequest,cash + day.fixed) : coreRequest;
    const reserveBuy = coreTrade === coreRequest ? Math.min(cashReserve,requested - coreRequest) : 0;
    const extra = !capped && !equalFunding ? requested - coreTrade - reserveBuy : 0;
    const trade = coreTrade + reserveBuy + extra;
    // Value each account unit before today's trade. Internal sales and cash
    // reinvestment change the allocation, while XIRR uses only outside deposits.
    day.temperatureClose = accountShares > 0 ? (marketValue + cash + cashReserve) / accountShares : day.close;
    cashReserve = Math.max(0,cashReserve - reserveBuy);
    day.temperatureTrade = trade;
    day.temperature = equalFunding ? day.fixed : Math.max(0, coreTrade + extra - cash);
    cash = Math.max(0, cash + day.temperature - coreTrade - extra);
    annual.bought += Math.max(0,trade);
    annual.scheduled += day.fixed;
    if (capped) day.remainingBuyUnits = Math.max(0,annual.buyLimit - annual.bought);
    // Settle once the full budget period has elapsed. An intermediate quote
    // must not release next month's budget or change an earlier day's NAV.
    let unused = 0;
    if (annual.settleBudget && annual.scheduled === annual.budget) {
      unused = Math.max(0,annual.budget - annual.bought);
      cashReserve += unused;
      if (equalFunding) cash -= unused;
      else day.temperature += unused;
    }
    day.temperatureDeposit = day.temperature;
    if (i === 0) day.temperature += openingReserve;
    accountShares += day.temperature / day.temperatureClose;
    indexShares = (marketValue + trade) / day.close;
    if (rebalance) {
      annual.deposits += day.temperatureDeposit;
      if (point.date === annual.executionDate) {
        const holding = marketValue + trade;
        const accountValue = holding + cash + cashReserve;
        const profit = accountValue - annual.opening - annual.deposits;
        const {triggers,profitShare} = investmentConfig.rules;
        // Use the same allocation basis as the annual table, before moving sale proceeds.
        const allocation = holding + cashReserve;
        const reserveRatio = allocation > 0 ? cashReserve / allocation : null;
        let skipReason = '';
        if (!triggers.positiveProfit && !triggers.lowCashReserve) skipReason = '未勾选减仓触发规则';
        else if (triggers.positiveProfit && profit <= 1e-9) skipReason = '本年纯利润未大于零';
        else if (triggers.lowCashReserve && (reserveRatio === null || reserveRatio >= triggers.cashReserveThreshold))
          skipReason = reserveRatio === null ? '无可计量的仓位' : '现金储备仓位占比未低于设定阈值';
        const sale = !skipReason && profit > 1e-9 ? Math.min(holding,profit * profitShare) : 0;
        indexShares = (holding - sale) / day.close;
        reserve += sale;
        cashReserve += sale;
        day.rebalance = {date:point.date,budget:annual.budget,bought:annual.bought,
          accountValue,opening:annual.opening,deposits:annual.deposits,holding,profit,sale,reserve,reserveRatio,skipReason};
      }
      day.reserve = reserve;
    }
    day.holdingValue = indexShares * day.close;
    day.cashReserve = cashReserve;
    if (traceDays) {
      const u = amounts.unitYuan;
      traceDays.push([day.date, point.close, previousBand ? points[i-1].date : null, previousBand?.name ?? null,
        requestedUnits, annual.budget*u, capped ? remaining*u : null, openingCashReserve*u,
        day.temperature*u, Math.max(0,trade)*u, Math.max(0,-trade)*u, reserveBuy*u, unused*u,
        (day.rebalance?.sale ?? 0)*u, cashReserve*u, cash*u, day.holdingValue*u,
        (day.holdingValue + cash + cashReserve)*u]);
    }
    return day;
  });
}

export function coldFiveNextBuyLimit(points, units, equalFunding, rebalance, amounts = qqqDefaultAmounts) {
  const last = qqqInvestmentDays(points,units,equalFunding,rebalance,true,amounts).at(-1);
  if (!last) return null;
  let stamp = last.stamp;
  let date;
  do {
    date = priceRsiDate(stamp += priceRsiDay);
  } while (nasdaqTradingDay(date) === false);
  if (!nasdaqTradingDay(date)) return null;
  const year = date.slice(0,4);
  return year === last.date.slice(0,4) ? last.remainingBuyUnits : annualInvestmentPlan(year).budget + last.cashReserve;
}

function investmentPeriodReturn(periodDays,key) {
  const firstFunded = periodDays.find(row => row[key] > 0);
  if (!firstFunded) return null;
  const duration = (periodDays.at(-1).stamp - firstFunded.stamp) / (365 * priceRsiDay);
  return qqqPurchaseXirr(periodDays,key,duration).rate;
}

// Flows are measured at the position boundary: buys pay in, sales pay out.
function holdingFlowReturn(trades, endStamp, holdingValue, annualize) {
  const flows = trades.slice();
  const last = flows.at(-1);
  if (last?.stamp === endStamp) {
    flows.pop();
    holdingValue += last.amount;
  }
  if (holdingValue) flows.push({stamp:endStamp,amount:holdingValue});
  if (flows.length < 2) return null;
  const start = flows[0].stamp, end = flows.at(-1).stamp;
  const duration = end - start;
  if (!duration) return null;
  const scale = flows.reduce((total,flow) => total + Math.abs(flow.amount),0);
  const npv = logGrowth => {
    // A common positive scale keeps both positive and negative rates finite.
    const origin = logGrowth < 0 ? end : start;
    let value = 0;
    for (const {stamp,amount} of flows) {
      value += amount * Math.exp(-logGrowth * ((stamp-origin)/duration));
    }
    return value;
  };
  const atZero = npv(0);
  if (Math.abs(atZero) <= scale * 1e-13) return 0;
  let bound = atZero > 0 ? 0.125 : -0.125;
  while (Math.sign(npv(bound)) === Math.sign(atZero)) {
    bound *= 2;
    if (Math.abs(bound) > 1024) return null;
  }
  let low = Math.min(0,bound), high = Math.max(0,bound);
  for (let i = 0; i < 64; i++) {
    const mid = (low+high)/2;
    if (npv(mid) > 0) low = mid;
    else high = mid;
  }
  const logGrowth = (low+high)/2;
  const rate = Math.expm1(annualize ? logGrowth * (365*priceRsiDay/duration) : logGrowth);
  return Number.isFinite(rate) ? rate : null;
}

function holdingPerformance(flows, endStamp, holdingValue, bought, sold) {
  const profit = holdingValue + sold - bought;
  return {profit,cumulative:bought ? profit / bought : null,
    annualized:holdingFlowReturn(flows,endStamp,holdingValue,true)};
}

export function qqqInvestmentReturns(points, unitsByBand = qqqInvestmentUnitsByBand, equalFunding = false, rebalance = false, {includeDaily = true, capped = usesColdFiveBudget(unitsByBand), amounts = qqqDefaultAmounts} = {}) {
  const sessions = qqqInvestmentDays(points,unitsByBand,equalFunding,rebalance,capped,amounts);
  const {daily,annualAccounts,days,byYear} = investmentAccounts(points,sessions,amounts,includeDaily);
  const compare = rows => ({temperature:qqqPurchaseXirr(rows,'temperature'), fixed:qqqPurchaseXirr(rows,'fixed')});
  return {daily, annualAccounts, full:compare(days), annual:[...byYear].reverse().map(([year,rows]) => ({
    year,...compare(rows),netTemperatureTrade:rows.reduce((sum, day) => sum + (day.temperatureTrade ?? day.temperature) - (day.rebalance?.sale ?? 0),0)
  }))};
}

function investmentAccounts(points,sessions,amounts,includeDaily,onClose) {
  const byYear = new Map(), daily = [];
  const days = [];
  const accounts = Object.fromEntries(dailyReturnSeries.map(({key}) =>
    [key,{shares:0,invested:0,annualized:null}]));
  const annualAccounts = [];
  const holdingFlows = [];
  const baselineCashReserve = amounts.reserveYuan / amounts.unitYuan;
  let cumulativeBuys = 0, cumulativeSales = 0;
  let cumulativeDeposits = 0;
  let opening, executionDate, review;
  for (const [i,day] of sessions.entries()) {
    const point = points[i];
    const year = day.cycleYear ?? point.date.slice(0,4);
    if (!byYear.has(year)) {
      byYear.set(year, []);
      executionDate = annualInvestmentPlan(year).executionDate;
      review = undefined;
      const previous = days.at(-1);
      opening = previous && {...previous, temperature:accounts.temperature.shares * (previous.temperatureClose ?? previous.close),
        fixed:accounts.fixed.shares * previous.close};
    }
    const cohort = byYear.get(year);
    cohort.push(day);
    const yearEnd = (sessions[i+1]?.cycleYear ?? points[i+1]?.date.slice(0,4)) !== year;
    const cumulative = {}, annualized = {};
    for (const {key} of dailyReturnSeries) {
      const account = accounts[key];
      const accountClose = day[key + 'Close'] ?? day.close;
      const valueBeforeDeposit = account.shares * accountClose;
      if (includeDaily || yearEnd) {
        annualized[key] = accountRateAtClose(days,day,key,account.annualized,valueBeforeDeposit);
        account.annualized = annualized[key];
      }
      account.invested += day[key];
      account.shares += day[key] / accountClose;
      cumulative[key] = account.invested ? (valueBeforeDeposit + day[key] - account.invested) / account.invested : null;
    }
    if (day.date === executionDate) {
      const previous = annualAccounts.at(-1);
      const strategyValue = accounts.temperature.shares * (day.temperatureClose ?? day.close);
      const fixedValue = accounts.fixed.shares * day.close;
      const strategyDeposits = cohort.reduce((sum,d)=>sum + (d.temperatureDeposit ?? d.temperature),0);
      const fixedDeposits = cohort.reduce((sum,d)=>sum + d.fixed,0);
      review = {
        temperature:day.rebalance ?? {date:day.date,accountValue:strategyValue,opening:previous?.accountValue.temperature ?? (sessions[0].cashReserve ?? 0),
          deposits:strategyDeposits,holding:day.holdingValue ?? strategyValue,sale:0},
        fixed:{date:day.date,accountValue:fixedValue + baselineCashReserve,opening:previous?.accountValue.fixed ?? baselineCashReserve,
          deposits:fixedDeposits,holding:fixedValue,sale:0}
      };
    }
    const fixedFunding = accounts.fixed.invested + baselineCashReserve;
    const fixedAccountReturn = fixedFunding ? (cumulative.fixed ?? 0) * accounts.fixed.invested / fixedFunding : null;
    onClose?.(i,day,cumulative,fixedAccountReturn,accounts.fixed.shares * day.close);
    if (includeDaily) daily.push({date:day.date, gap:Boolean(point.gap || cohort.length === 1), marketGap:Boolean(point.gap), cumulative, annualized,
      temperature:qqqPurchaseXirr(cohort,'temperature').rate, fixed:qqqPurchaseXirr(cohort,'fixed').rate});
    days.push(day);
    if (yearEnd) {
      const periodDays = opening ? [opening,...cohort] : cohort;
      const period = {}, principal = {}, accountValue = {};
      for (const {key} of dailyReturnSeries) {
        period[key] = investmentPeriodReturn(periodDays,key);
        principal[key] = accounts[key].invested;
        accountValue[key] = accounts[key].shares * (day[key + 'Close'] ?? day.close);
      }
      const bought = {temperature:0,fixed:0}, signalSold = {temperature:0,fixed:0}, deposits = {temperature:0,fixed:0};
      const yearFlows = [];
      const previousYear = annualAccounts.at(-1);
      if (previousYear?.holdingValue > 0) yearFlows.push({stamp:opening.stamp,amount:-previousYear.holdingValue});
      for (const session of cohort) {
        const trade = session.temperatureTrade ?? session.temperature;
        const proceeds = (session.rebalance?.sale ?? 0) - trade;
        if (proceeds) {
          const flow = {stamp:session.stamp,amount:proceeds};
          yearFlows.push(flow);
          holdingFlows.push(flow);
        }
        bought.temperature += Math.max(0,trade);
        signalSold.temperature += Math.max(0,-trade);
        deposits.temperature += session.temperatureDeposit ?? session.temperature;
        bought.fixed += session.fixed;
      }
      deposits.fixed = bought.fixed;
      cumulativeDeposits += deposits.temperature;
      const rebalance = cohort.find(session => session.rebalance)?.rebalance;
      const sold = {...signalSold, temperature:signalSold.temperature + (rebalance?.sale ?? 0)};
      cumulativeBuys += bought.temperature;
      cumulativeSales += sold.temperature;
      const holdingValue = day.holdingValue ?? accountValue.temperature;
      const holdingReturns = {
        period:holdingFlowReturn(yearFlows,day.stamp,holdingValue,false),
        ...holdingPerformance(holdingFlows,day.stamp,holdingValue,cumulativeBuys,cumulativeSales)
      };
      const cashReserve = day.cashReserve ?? 0;
      const baselineHoldingValue = accountValue.fixed;
      accountValue.fixed = baselineHoldingValue + baselineCashReserve;
      const totals = {
        temperature:{rate:holdingReturns.cumulative, annualized:holdingReturns.annualized,
          holdingValueYuan:holdingValue * amounts.unitYuan,accountValueYuan:accountValue.temperature * amounts.unitYuan,
          profitYuan:holdingReturns.profit * amounts.unitYuan,netPrincipalYuan:(principal.temperature - cashReserve) * amounts.unitYuan,
          bought:cumulativeBuys,sold:cumulativeSales},
        fixed:{rate:cumulative.fixed,annualized:annualized.fixed,profitYuan:(baselineHoldingValue - principal.fixed) * amounts.unitYuan,
          holdingValueYuan:baselineHoldingValue * amounts.unitYuan,accountValueYuan:accountValue.fixed * amounts.unitYuan,
          netPrincipalYuan:principal.fixed * amounts.unitYuan,bought:principal.fixed,sold:0}
      };
      annualAccounts.push({date:day.date,cycle:!!day.cycleYear,startDate:cohort[0].date,executionDate,review,totals,holdingReturns,period,cumulative,annualized,bought,sold,signalSold,deposits,cumulativeDeposits,principal,accountValue,holdingValue,cashReserve,baselineHoldingValue,baselineCashReserve,reserve:day.reserve ?? 0,rebalance});
    }
  }
  return {daily,annualAccounts:annualAccounts.reverse(),days,byYear};
}

const qqqReturnPercent = rate => rate === null ? '—' : (rate * 100).toFixed(2) + '%';

const dailyReturnSeries = [{key:'temperature', label:'温度计定投'}, {key:'fixed', label:'每日 1 份'}];

const marketComparisonSeries = [{key:'dividendEtf',label:'南方红利低波50ETF'}, {key:'nasdaq100',label:'纳斯达克100指数'}];

function investmentSeries(name) {
  return name ? [{key:'temperature',label:name}, dailyReturnSeries[1]] : dailyReturnSeries;
}

function investmentLineStyle(key) {
  const match = /^plan(\d+)$/.exec(key);
  if (!match) return '';
  const index = Number(match[1]);
  const palette = ['#ac5719','#2469b0','#b34461','#616e20','#455477'];
  const color = palette[index] ?? `hsl(${(24 + index * 137.5) % 360} 64% 36%)`;
  return ` style="--series-color:${color}"`;
}

const investmentUnitNumber = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});

const investmentCurrency = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'negative'});

const ndxReturnSeries = {key:'ndxChange',label:'纳斯达克100指数'};

function setIndexMovements(points) {
  if (!points.length) return '区间内无指数收盘记录';
  const base = points[0].close;
  let high = base, low = base, maxDrawdown = 0, maxRise = 0;
  for (const point of points) {
    high = Math.max(high,point.close);
    low = Math.min(low,point.close);
    point.ndxChange = point.close/base - 1;
    maxDrawdown = Math.min(maxDrawdown,point.close/high - 1);
    maxRise = Math.max(maxRise,point.close/low - 1);
  }
  return `指数区间涨跌幅 ${qqqReturnPercent(points.at(-1).ndxChange)} · 最大回撤 ${qqqReturnPercent(maxDrawdown)} · 最大上涨 ${qqqReturnPercent(maxRise)}`;
}

function markRebalanceSale(point,key,record,unitYuan) {
  if (record?.sale > 0) {
    point.rebalanceSales ??= {};
    point.rebalanceSales[key] = record.sale * unitYuan;
  }
}

const investmentTraceColumns = ['日期','指数收盘点位','信号日期','信号温区','计划交易份数（卖出为负）',
  '年度核心额度（元）','成交前剩余买入上限（元）','期初现金储备（元）','外部入金（元，含初始储备）',
  '实际买入（元）','温区卖出（元）','储备支付买入（元）','未用额度转储备（元）','再平衡出金（元）',
  '期末现金储备（元）','期末交易现金（元）','期末持仓市值（元）','期末账户总值（元）','账户累计收益率'];

function investmentTraceYears(accounts,key,unit) {
  const fixed = key === 'fixed';
  return accounts.slice().reverse().map(row => {
    const review = row.review?.[key];
    const total = row.totals[key];
    return {日期:row.date, 周期起始记录:row.startDate, '投入金额（元）':row.bought[key]*unit,
      '累计净投入（元）':total.netPrincipalYuan, '累计收益金额（元）':total.profitYuan,
      '期末现金储备（元）':(fixed ? row.baselineCashReserve : row.cashReserve)*unit,
      '期末持仓市值（元）':(fixed ? row.baselineHoldingValue : row.holdingValue)*unit,
      '期末账户总值（元）':row.accountValue[key]*unit, 当年持仓收益率:fixed ? row.period.fixed : row.holdingReturns.period,
      持仓累计收益率:total.rate, 持仓年化XIRR:total.annualized,
      再平衡核算:review ? {日期:review.date, '期初账户总值（元）':review.opening*unit,
        '减仓前账户总值（元）':review.accountValue*unit, '周期新增本金（元）':review.deposits*unit,
        '纯利润（元）':(review.profit ?? review.accountValue-review.opening-review.deposits)*unit,
        ...(review.skipReason !== undefined ? {减仓前现金储备仓位占比:review.reserveRatio,触发条件满足:!review.skipReason,未触发原因:review.skipReason} : {}),
        '实际出金（元）':review.sale*unit} : null};
  });
}

function investmentView(history,config,zoomed = false,aligned = false,traces) {
  const {series,replayPlans,equalFunding,amounts = qqqDefaultAmounts} = config;
  const points = history.map(({date,close,band,gap}) => ({date,close,band,gap:Boolean(gap)}));
  const summary = {}, annualByProfile = Object.create(null);
  const strategies = series.filter(item => item.key !== 'fixed');
  const plans = strategies.length ? strategies : [{key:'fixed'}];
  const unitsOnly = config.signalProfile === 'investment-units';
  for (const [index,{key,profileKey,label}] of plans.entries()) {
    const traceDays = traces && key !== 'fixed' ? [] : undefined;
    const fixedDays = traces && !index ? [] : undefined;
    const days = qqqInvestmentDays(history,replayPlans[key] ?? qqqInvestmentUnitsByBand,equalFunding,
      config.rebalanceKeys?.includes(key),config.cappedKeys?.includes(key),amounts,aligned,traceDays);
    let bought = 0;
    const {annualAccounts} = investmentAccounts(history,days,amounts,false,(i,day,cumulative,fixedAccountReturn,fixedHolding) => {
      if (traceDays) traceDays[i].push(cumulative.temperature);
      if (fixedDays) {
        const {unitYuan,reserveYuan} = amounts;
        const budget = (aligned ? rebalanceCycle(day.cycleYear) : annualInvestmentPlan(day.date.slice(0,4))).budget * unitYuan;
        fixedDays.push([day.date,day.close,null,null,day.fixed,budget,null,reserveYuan,
          day.fixed*unitYuan + (i ? 0 : reserveYuan),day.fixed*unitYuan,0,0,0,0,reserveYuan,0,
          fixedHolding*unitYuan,fixedHolding*unitYuan+reserveYuan,fixedAccountReturn]);
      }
      if (key !== 'fixed') {
        if (unitsOnly) bought += Math.max(0,day.temperatureTrade ?? day.temperature);
        points[i][key] = unitsOnly ? bought : zoomed && !i ? 0 : cumulative.temperature;
        if (!unitsOnly) markRebalanceSale(points[i],key,day.rebalance,amounts.unitYuan);
      }
      if (!index) points[i].fixed = unitsOnly ? i : zoomed && !i ? 0 : fixedAccountReturn;
    });
    if (traceDays) traces.push({name:label, profileKey, units:replayPlans[key], rebalance:config.rebalanceKeys.includes(key),
      capped:config.cappedKeys.includes(key),columns:investmentTraceColumns,days:traceDays,
      years:investmentTraceYears(annualAccounts,'temperature',amounts.unitYuan)});
    if (fixedDays) traces.push({name:'每日 1 份（基线）',profileKey:'fixed',units:{每日:1},rebalance:false,capped:false,
      columns:investmentTraceColumns,days:fixedDays,years:investmentTraceYears(annualAccounts,'fixed',amounts.unitYuan)});
    const totals = annualAccounts[0]?.totals;
    const empty = {rate:null,annualized:null,holdingValueYuan:0,accountValueYuan:0,profitYuan:0,netPrincipalYuan:0,bought:0,sold:0};
    if (!index) summary.fixed = totals?.fixed ?? empty;
    if (key !== 'fixed') {
      summary[key] = totals?.temperature ?? empty;
      annualByProfile[profileKey ?? key] = annualAccounts;
    }
  }
  return {points,summary,annualByProfile,indexSummary:setIndexMovements(points)};
}

// A manual run collects the first rendered window. Later chart gestures are previews.
export const pendingInvestmentJournals = new WeakMap();

export function ndxEnhancementOrderUnits(tradeSignal) {
  return tradeSignal ? tradeSignal.buys?.at(-1)?.units ?? 1 : 0;
}

export function ndxEnhancementAmountText(units,unitYuan,showUnit = true) {
  return investmentCurrency.format(units * unitYuan) + (showUnit ? ' 元' : '');
}

export const ndxDefaultSellRule = Object.freeze({type:'reclaim-high',gain:15,recovery:80,trail:5});

export const ndxSellRuleNames = Object.freeze({
  'reclaim-high':'前高止盈','fixed-return':'固定收益止盈',recovery:'反弹比例止盈',
  trailing:'前高后移动止盈',
});

export function ndxSellLabel(rule = ndxDefaultSellRule,profileName = '') {
  const name = ndxSellRuleNames[rule.type];
  const title = name === profileName ? '' : name;
  switch (rule.type) {
    case 'reclaim-high': return title;
    case 'fixed-return': return `${title} ${rule.gain}%`.trim();
    case 'recovery': return `${title} ${rule.recovery}%`.trim();
    case 'trailing': return `${title} ${rule.trail}%`.trim();
    default: throw new RangeError('未知的增强卖出规则');
  }
}

export function qqqReboundPrice(low, high, ratio) {
  return low + (high - low) * ratio;
}

export function ndxSellsPerOrder(rule) {
  return rule?.type === 'fixed-return' || rule?.type === 'recovery';
}

function ndxSellTarget(rule,lot) {
  switch (rule.type) {
    case 'reclaim-high': return lot.referenceHigh;
    case 'fixed-return': return lot.buyPrice * (1 + rule.gain / 100);
    case 'recovery': {
      const rebound = qqqReboundPrice(lot.referenceLow,lot.referenceHigh,rule.recovery / 100);
      return Math.max(lot.buyPrice,rebound);
    }
    case 'trailing': return lot.trailingHigh ? lot.trailingHigh * (1 - rule.trail / 100) : lot.referenceHigh;
    default: throw new RangeError('未知的增强卖出规则');
  }
}

function ndxSellTriggered(rule,lot,close) {
  if (rule.type === 'recovery') lot.referenceLow = Math.min(lot.referenceLow,close);
  const margin = rule.type === 'reclaim-high' ? 0 : close * 1e-12;
  if (rule.type === 'trailing') {
    if (!lot.trailingHigh && close < lot.referenceHigh) return false;
    lot.trailingHigh = Math.max(lot.trailingHigh ?? 0,close);
    return close <= ndxSellTarget(rule,lot) + margin;
  }
  const target = ndxSellTarget(rule,lot);
  return close + margin >= target;
}

function ndxPrincipalRecovered(lot) {
  return lot.proceeds >= lot.principal * (1 - 1e-12);
}

function ndxEnhancementBook(sellRule) {
  const perOrder = ndxSellsPerOrder(sellRule);
  const open = new Map(), byTier = new Map(), traded = new Set(), rounds = [];
  let peak = 0, low = Infinity;
  function step(point) {
    const {close,date,drawdownCrossing} = point;
    let {tradeSignal} = point;
    if (drawdownCrossing) {
      // 首次买入沿用完整历史的档位状态。区间内买过后，以区间实际回款为准。
      // 先检查昨日持仓，避免卖出当天用同一次下穿重新买回该档。
      const buys = drawdownCrossing.buys.filter(({key})=>{
        return traded.has(key) ? !byTier.has(key) : tradeSignal?.buys.some(tier=>tier.key === key);
      });
      tradeSignal = buys.length ? {...drawdownCrossing,buys} : undefined;
    }
    peak = Math.max(peak,close,drawdownCrossing?.referenceHigh ?? 0);
    if (sellRule.type === 'recovery') low = close >= peak ? close : Math.min(low,close);
    let recovered = 0;
    for (const [lotKey,lot] of open) {
      // Mark existing shares before a same-close sale or additional purchase changes the cost basis.
      lot.maxFloatingLoss = Math.min(lot.maxFloatingLoss,lot.shares * close / lot.principal - 1);
      if (!ndxSellTriggered(sellRule,lot,close)) continue;
      const proceeds = Math.min(lot.principal,lot.shares * close);
      lot.closed = date;
      lot.proceeds = proceeds;
      lot.retained = Math.max(0,lot.shares - proceeds / close);
      recovered += proceeds;
      open.delete(lotKey);
    }
    // 卖光仍亏损的档位只锁到本轮结束。收复前高不解除未卖持仓的锁定。
    if (recovered > 0 || close >= peak) {
      for (const [key,lot] of byTier) {
        if (lot.proceeds !== undefined && (ndxPrincipalRecovered(lot) || close >= peak)) byTier.delete(key);
      }
    }
    const bought = ndxEnhancementOrderUnits(tradeSignal);
    if (bought > 0) {
      const referenceHigh = tradeSignal.referenceHigh ?? tradeSignal.waveHigh ?? peak;
      const quantity = bought / close;
      // 同日跨档只成交一笔。逐笔止盈按买入日建仓，前高类规则按前高合并。
      const lotKey = perOrder ? date : referenceHigh;
      let lot = open.get(lotKey);
      if (!lot) {
        lot = {referenceHigh,principal:0,shares:0,orders:[],maxFloatingLoss:0};
        if (perOrder) lot.buyPrice = close;
        if (sellRule.type === 'recovery') {
          lot.referenceHigh = tradeSignal.rebound?.high ?? tradeSignal.referenceHigh ?? peak;
          lot.referenceLow = tradeSignal.rebound?.low ?? low;
        }
        open.set(lotKey,lot);
        rounds.push(lot);
      }
      lot.orders.push({date,units:bought});
      lot.principal += bought;
      lot.shares += quantity;
      if (drawdownCrossing) {
        for (const {key} of tradeSignal.buys) {
          traded.add(key);
          byTier.set(key,lot);
        }
      }
    }
    return {tradeSignal,bought,recovered};
  }
  return {step,rounds,byTier};
}

export function markNdxPrincipalBuys(points,sellRule = ndxDefaultSellRule) {
  const book = ndxEnhancementBook(sellRule);
  for (const point of points) {
    if (point.tradeSignal) point.drawdownCrossing = point.tradeSignal;
    const {tradeSignal} = book.step(point);
    if (tradeSignal) point.tradeSignal = tradeSignal;
    else if (point.drawdownCrossing) delete point.tradeSignal;
  }
  return new Set(book.byTier.keys());
}

export function replayNdxEnhancement(points,sellRule = ndxDefaultSellRule,{signalsByDate} = {}) {
  const {step,rounds} = ndxEnhancementBook(sellRule);
  const flows = [];
  let peakPrincipal = 0;
  let shares = 0, buys = 0, sales = 0, boughtUnits = 0, recoveredUnits = 0;
  const results = points.map((point, index) => {
    const {close,date} = point;
    const input = signalsByDate ? signalsByDate[date] ?? {date,close} : point;
    const {tradeSignal,bought,recovered} = step(input);
    if (recovered > 0) {
      shares -= recovered / close;
      recoveredUnits += recovered;
      sales++;
    }
    if (bought > 0) {
      shares += bought / close;
      boughtUnits += bought;
      buys++;
    }
    if (bought !== recovered) flows.push({stamp:priceRsiStamp(date),amount:recovered - bought});
    peakPrincipal = Math.max(peakPrincipal,boughtUnits - recoveredUnits);
    const enhancementProfit = shares * close + recoveredUnits - boughtUnits;
    const enhancementReturn = boughtUnits ? (index ? enhancementProfit / boughtUnits : 0) : null;
    return {...point,...(signalsByDate || point.drawdownCrossing ? {tradeSignal} : {}),enhancementProfit,enhancementReturn,enhancementRecovered:recovered};
  });
  const end = results.at(-1);
  const {profit,annualized} = end
    ? holdingPerformance(flows,priceRsiStamp(end.date),shares * end.close,boughtUnits,recoveredUnits)
    : {profit:0,annualized:null};
  return {points:results,buys,sales,boughtUnits,recoveredUnits,profit,annualized,netPrincipal:boughtUnits - recoveredUnits,rounds,peakPrincipal};
}

export function ndxEnhancementMetrics(replay,unitYuan) {
  const {points,rounds,profit,boughtUnits,peakPrincipal} = replay;
  const last = points.at(-1);
  let retained = 0, completed = 0, weightedDays = 0, longestDays = 0, maxFloatingLoss = 0;
  for (const lot of rounds) {
    maxFloatingLoss = Math.min(maxFloatingLoss,lot.maxFloatingLoss);
    if (lot.closed && ndxPrincipalRecovered(lot)) {
      completed++;
      retained += lot.retained;
    }
    const end = priceRsiStamp(lot.closed ?? last.date);
    for (const order of lot.orders) {
      const days = (end - priceRsiStamp(order.date)) / priceRsiDay;
      weightedDays += days * order.units;
      longestDays = Math.max(longestDays,days);
    }
  }
  return {
    retained:retained * unitYuan,profit:profit * unitYuan,annualized:replay.annualized,
    rate:boughtUnits ? profit / boughtUnits : null,buys:replay.buys,sales:replay.sales,
    bought:boughtUnits * unitYuan,recovered:replay.recoveredUnits * unitYuan,
    netPrincipal:replay.netPrincipal * unitYuan,
    averageDays:boughtUnits ? weightedDays / boughtUnits : null,
    completed,rounds:rounds.length,completionRate:rounds.length ? completed / rounds.length : null,
    longestDays:boughtUnits ? longestDays : null,peakCapital:peakPrincipal * unitYuan,
    maxFloatingLoss:rounds.length ? maxFloatingLoss : null,
  };
}

export const ndxEnhancementCoreRows = [
  ['累计留存份额','份','retained',value=>value.toLocaleString('zh-CN',{maximumFractionDigits:6})],
  ['累计增强收益','元','profit',investmentCurrency.format],
  ['本金平均占用天数','天','averageDays',value=>value.toFixed(1)],
  ['年化收益率','XIRR','annualized',qqqReturnPercent],
  ['最大资金占用量','元','peakCapital',investmentCurrency.format],
];

export function renderNdxEnhancementComparison(columns,{coreOnly = false} = {}) {
  const number = value => investmentCurrency.format(value);
  const groups = [
    ['核心指标',ndxEnhancementCoreRows],
    ['次要指标',[
      ['已完成交易轮次','','completed',String],
      ['最长本金占用天数','天','longestDays',String],
      ['单轮持仓最大浮亏率','','maxFloatingLoss',qqqReturnPercent],
      ['本金回收完成率','','completionRate',qqqReturnPercent],
    ]],
    ['辅助指标',[
      ['区间累计收益率','','rate',qqqReturnPercent],
    ]],
    ['交易对账',[
      ['累计买入笔数','','buys',String],
      ['累计卖出次数','','sales',String],
      ['累计买入金额','元','bought',number],
      ['累计回收本金','元','recovered',number],
      ['当前占用本金','元','netPrincipal',number],
      ['增强交易总轮次','','rounds',String],
    ]],
  ];
  const heads = columns.map(({name,rule,selected,metrics}) => {
    const note = metrics.rounds ? '' : '无买入';
    return `<th scope="col"${selected ? ' class="is-selected"' : ''}>${priceRsiEscape(name)}
      ${rule ? `<small>${priceRsiEscape(rule)}</small>` : ''}${note ? `<small>${note}</small>` : ''}</th>`;
  }).join('');
  const renderRow = ([label,unit,key,format]) => {
    const values = columns.map(({metrics,selected}) =>
      `<td${selected ? ' class="is-selected"' : ''}>${metrics[key] == null ? '—' : format(metrics[key],metrics)}</td>`).join('');
    return `<tr><th scope="row">${label}${unit ? ` <small>${unit}</small>` : ''}</th>${values}</tr>`;
  };
  const body = coreOnly ? `<tbody>${ndxEnhancementCoreRows.map(renderRow).join('')}</tbody>`
    : groups.map(([title,rows])=>`<tbody aria-label="${title}">
    <tr><th scope="rowgroup" colspan="${columns.length + 1}"><span>${title}</span></th></tr>
    ${rows.map(renderRow).join('')}</tbody>`).join('');
  const label = coreOnly ? '本轮增强策略核心指标对比' : '增强策略指标对比';
  return `<table aria-label="${label}"><thead><tr><th scope="col">评价指标</th>${heads}</tr></thead>${body}</table>`;
}

export function replayNdxComparison(points,plans,unitYuan) {
  let active;
  const series = [];
  const columns = plans.map(({name,selected,sellRule,signalsByDate},index)=>{
    const replay = replayNdxEnhancement(points,sellRule,{signalsByDate});
    if (selected || !active) active = replay;
    const metrics = ndxEnhancementMetrics(replay,unitYuan);
    series.push({name,index,selected,trailing:sellRule?.type === 'trailing',values:replay.points.map(p=>p.enhancementReturn ?? 0)});
    return {name,selected,rule:ndxSellLabel(sellRule,name),metrics};
  });
  return {...active,columns,series};
}

function investmentWindow(data,range,traces) {
  if (data.showEnhancementReturn && data.enhancementPlans?.length)
    return replayNdxComparison(visibleChartPoints(data,range),data.enhancementPlans,data.enhancementUnitYuan);
  if (data.showEnhancementReturn)
    return replayNdxEnhancement(visibleChartPoints(data,range),data.sellRule);
  if (data.signalProfile === 'dividend-monthly-investment') {
    const start = Math.ceil(range.start / priceRsiDay) * priceRsiDay;
    return replayDividendMonthlyInvestment(data.points, priceRsiDate(start), priceRsiDate(range.end), data.monthlySettings);
  }
  if (!data.replayPlans || (!range.zoomed && (data.cycleStops || !range.cycles))) return null;
  if (traces) traces.length = 0;
  return investmentView(visibleChartPoints(data,range),data,true,range.cycles,traces);
}

const rebalanceSaleTriangle = '-6,-10 6,-10 0,0';
const investmentComparisonColumns = [
  {key:'rate',label:'持仓累计收益率',attribute:'data-holding-return',format:qqqReturnPercent},
  {key:'holdingValueYuan',label:'期末持仓市值（元）',attribute:'data-ending-holding-value',format:value=>investmentCurrency.format(value)},
  {key:'accountValueYuan',label:'期末账户总值（元）',attribute:'data-ending-account-value',format:value=>investmentCurrency.format(value)},
  {key:'netPrincipalYuan',label:'累计净投入（元）',attribute:'data-net-principal-yuan',format:value=>investmentCurrency.format(value)},
  {key:'annualized',label:'区间年化（XIRR）',attribute:'data-holding-xirr',format:qqqReturnPercent},
  {key:'bought',label:'区间投入（份）',attribute:'data-units-bought',format:value=>investmentUnitNumber.format(value)},
  {key:'sold',label:'区间出金（元）',attribute:'data-outflow-yuan',format:(value,unitYuan)=>investmentCurrency.format(value * unitYuan)},
];

export function renderInvestmentOverview(...args) {
  return buildInvestmentOverview(...args).html;
}

export function buildInvestmentOverview(points,profiles,key,equalFunding = false,amounts = qqqDefaultAmounts,cycleStops,traces) {
  const {unitYuan} = amounts;
  if (points.length < 2) return {html:'<p>有效日收盘不足两条，暂不能计算收益率。</p>',annualByProfile:{}};
  const replayPlans = {}, rebalanceKeys = [], cappedKeys = [];
  const series = profiles.map(({name,key = name,units,label,rebalance,capped = usesColdFiveBudget(units)},i) => {
    const lineKey = name || rebalance ? 'plan'+i : 'temperature';
    if (rebalance) rebalanceKeys.push(lineKey);
    if (capped) cappedKeys.push(lineKey);
    replayPlans[lineKey] = units;
    return {key:lineKey,profileKey:key,label:label || name || '当前日定投'};
  });
  series.push({key:'fixed',label:'每日 1 份'});
  const config = {series,replayPlans,rebalanceKeys,cappedKeys,equalFunding,amounts,cycleStops,signalProfile:'investment-returns'};
  const {points:cumulative,summary,annualByProfile,indexSummary} = investmentView(points,config,Boolean(cycleStops),Boolean(cycleStops),traces);
  const rows = series.map(({key,profileKey,label}) => {
    const escaped = priceRsiEscape(label);
    const heading = key === 'fixed' ? escaped : `<button type="button" data-show-investment-profile="${priceRsiEscape(profileKey)}">${escaped}</button>`;
    const values = summary[key];
    const cells = investmentComparisonColumns.map(({key,attribute,format}) => `<td ${attribute}>${format(values[key],unitYuan)}</td>`).join('');
    return {rate:values.rate,html:`<tr data-investment-series="${key}"><th scope="row">${heading}</th>${cells}</tr>`};
  });
  rows.sort((a,b) => (b.rate ?? -Infinity) - (a.rate ?? -Infinity));
  function lineLabel({key,label}) {
    const unfunded = summary[key]?.bought === 0;
    return `<span class="${key}"${investmentLineStyle(key)}>${priceRsiEscape(label)}${unfunded ? '（无投入）' : ''}</span>`;
  }
  const strategies = series.slice(0,-1).map(lineLabel).join('');
  const benchmarks = [series.at(-1),ndxReturnSeries].map(item =>
    `<div class="return-reading">${lineLabel(item)}<bdi data-period-return="${item.key}">${qqqReturnPercent(cumulative.at(-1)[item.key])}</bdi></div>`
  ).join('');
  const data = {...config,indexSummary,points:cumulative,summary};
  const html = `<div class="dividend-price-rsi is-qqq investment-window">${priceHistoryControls(data,true)}
    <figure class="qqq-return-chart investment-performance"><figcaption>账户累计收益率走势</figcaption>
    <output class="return-period" data-price-rsi-window aria-live="polite">${points[0].date} — ${points.at(-1).date}</output>
    <div class="return-legend" aria-label="收益率图例"><div class="return-references">${strategies}<strong>参考</strong>${benchmarks}${rebalanceKeys.length ? `<small class="rebalance-legend"><svg viewBox="-7 -11 14 12" width="14" height="12" aria-hidden="true"><polygon points="${rebalanceSaleTriangle}"/></svg>再平衡减仓</small>` : ''}</div></div>
    ${priceHistoryPlot(data,{key:key+'-returns',unit:'%',decimals:2,compact:true})}</figure></div>
    <div class="ndx-cold-ranges qqq-profile-comparison"><div class="ndx-cold-scroll" role="region" aria-label="策略收益与区间份额" tabindex="0"><table>
    <caption>日定投方案收益对比<small>${equalFunding ? '每个交易日入金' : '每份'} ${unitYuan} 元${equalFunding ? ` · 各方案累计日常入金 <span data-common-principal>${investmentCurrency.format(summary.fixed.netPrincipalYuan)}</span> 元` : ''} · 回测区间 <span data-investment-window>${points[0].date} — ${points.at(-1).date}</span></small></caption>
    <thead><tr><th scope="col">查看年度明细</th>${investmentComparisonColumns.map(({key,label}) => `<th scope="col"${key === 'rate' ? ' aria-sort="descending"' : ''}>${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => row.html).join('')}</tbody></table></div></div>`;
  return {html,annualByProfile};
}

export const rollingInvestmentTerms = Object.freeze({3:'三年',5:'五年',10:'十年'});

// Every cohort starts with fresh balances on a complete December cycle boundary.
export function renderRollingInvestment(history, stops, plans, equalFunding, amounts, term = 10) {
  if (!Number.isInteger(term) || !rollingInvestmentTerms[term]) throw new RangeError('定投年限须为 3、5 或 10 年');
  const duration = rollingInvestmentTerms[term];
  const firstYear = Number(investmentConfig.backtestRange.start.slice(0,4));
  const lastYear = Number(investmentConfig.backtestRange.end.slice(0,4)) - term;
  const count = lastYear - firstYear + 1;
  const dates = new Map(stops.map(stamp => {
    const date = priceRsiDate(stamp);
    return [Number(date.slice(0,4)),date];
  }));
  const series = plans.map((plan,i) => ({key:'plan'+i,label:plan.label}));
  series.push({key:'fixed',label:'每日 1 份'});
  const cohorts = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const start = dates.get(year), end = dates.get(year+term);
    if (!start || !end) continue;
    const points = history.filter(point => point.date >= start && point.date <= end);
    const cohort = {date:year,start,end};
    const runners = plans.length ? plans : [{units:qqqInvestmentUnitsByBand}];
    for (const [i,plan] of runners.entries()) {
      const sessions = qqqInvestmentDays(points,plan.units,equalFunding,plan.rebalance,plan.capped,amounts,true);
      const {annualAccounts} = investmentAccounts(points,sessions,amounts,false);
      const {temperature,fixed} = annualAccounts[0].totals;
      if (plans.length) cohort['plan'+i] = temperature.rate;
      if (i === 0) cohort.fixed = fixed.rate;
    }
    cohorts.push(cohort);
  }
  if (!cohorts.length) return `<p class="qqq-details-caption">暂无可计算的完整${duration}行情。</p>`;
  const qualified = cohorts.filter(row => series.every(s => Number.isFinite(row[s.key])));
  const tied = (a,b) => Math.abs(a-b) < 1e-10;
  for (const row of qualified) {
    const best = Math.max(...series.map(s => row[s.key]));
    row.leaders = series.filter(s => tied(row[s.key],best)).map(s => s.key);
  }
  const stats = series.map(({key,label}) => {
    const first = qualified.filter(row => row.leaders.length === 1 && row.leaders.includes(key)).length;
    const joint = qualified.filter(row => row.leaders.length > 1 && row.leaders.includes(key)).length;
    const wins = qualified.filter(row => row[key] > row.fixed && !tied(row[key],row.fixed)).length;
    const rates = cohorts.map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b);
    const mid = Math.floor(rates.length/2);
    const median = rates.length ? (rates[mid]+rates[Math.floor((rates.length-1)/2)])/2 : null;
    return `<tr><th scope="row">${priceRsiEscape(label)}</th><td>${first}</td><td>${joint}</td><td>${key === 'fixed' ? '基线' : qualified.length ? wins+'/'+qualified.length+'（'+(100*wins/qualified.length).toFixed(1)+'%）' : '—'}</td><td>${qqqReturnPercent(median)}</td></tr>`;
  }).join('');
  const ticks = returnAxisTicks(cohorts,true,series,0.1);
  const x = year => count === 1 ? 382 : 62+(year-firstYear)*640/(count-1);
  const y = rate => 170 - (rate-ticks[0])/(ticks.at(-1)-ticks[0])*153;
  const grid = ticks.map(t => `<line class="price-rsi-grid" x1="62" x2="702" y1="${y(t)}" y2="${y(t)}"/><text x="54" y="${y(t)+4}" text-anchor="end">${Number((t*100).toFixed(2))}%</text>`).join('');
  const years = Array.from({length:count},(_,i)=>`<text text-anchor="middle" x="${x(firstYear+i)}" y="192">${firstYear+i}</text>`).join('');
  const dots = series.map(({key}) => cohorts.filter(row=>Number.isFinite(row[key])).map(row=>
    `<circle class="${key}"${investmentLineStyle(key)} cx="${x(row.date)}" cy="${y(row[key])}" r="2.5"><title>${row.date} 年 · ${qqqReturnPercent(row[key])}</title></circle>`).join('')).join('');
  const legend = series.map(({key,label})=>`<span class="${key}"${investmentLineStyle(key)}>${priceRsiEscape(label)}</span>`).join('');
  const matrix = series.map(({label,key})=>`<tr><th scope="row">${priceRsiEscape(label)}</th>${cohorts.map(row=>`<td>${row.leaders?.includes(key) ? '<strong>'+qqqReturnPercent(row[key])+'</strong>' : qqqReturnPercent(row[key])}</td>`).join('')}</tr>`).join('');
  return `<p class="qqq-details-caption">${firstYear}–${lastYear} 年分别起投，每组持有${duration} · 完整区间 ${cohorts.length}/${count}${qualified.length < cohorts.length ? ' · 有效胜率比较 '+qualified.length+' 组' : ''}</p>
    <figure class="qqq-return-chart rolling-returns${count > 12 ? ' is-dense' : ''}"><figcaption>${duration}持仓累计收益率</figcaption><div class="return-legend">${legend}</div>
    <div class="rolling-scroll" role="region" aria-label="持仓累计收益率曲线" tabindex="0"><svg viewBox="0 0 730 202" role="img" aria-label="按起投年份比较${duration}持仓累计收益率，精确值见下方逐年收益率表">${grid}${years}${dailyReturnPaths(cohorts,x,y,series)}${dots}</svg></div></figure>
    <div class="rolling-scroll" role="region" aria-label="策略胜率" tabindex="0"><table><caption>策略胜率</caption><thead><tr><th>策略</th><th>单独第一</th><th>并列第一</th><th>跑赢每日 1 份</th><th>收益率中位数</th></tr></thead><tbody>${stats}</tbody></table></div>
    <details><summary>查看各起投年份的收益率</summary><div class="rolling-scroll" role="region" aria-label="各起投年份的收益率" tabindex="0"><table><thead><tr><th>策略</th>${cohorts.map(row=>`<th scope="col" title="${row.start} 至 ${row.end}">${row.date} 年</th>`).join('')}</tr></thead><tbody>${matrix}</tbody></table></div></details>`;
}

function chartReturnSeries(data) {
  if (data.signalProfile === 'market-comparison') return marketComparisonSeries;
  if (data.signalProfile === 'dividend-monthly-investment') return data.series;
  if (data.indexSummary) return [...data.series,ndxReturnSeries];
  if (data.signalProfile === 'investment-units') return data.series;
  return data.signalProfile === 'investment-returns' ? data.series ?? investmentSeries(data.investmentName) : null;
}

function returnAxisTicks(points, includeZero = false, series = dailyReturnSeries, flatZeroMax) {
  let low = includeZero ? 0 : Infinity, high = includeZero ? 0 : -Infinity;
  for (const point of points) for (const {key} of series) {
    const rate = point[key];
    if (Number.isFinite(rate)) { low = Math.min(low,rate); high = Math.max(high,rate); }
  }
  if (!Number.isFinite(low)) low = high = 0;
  if (low === 0 && high === 0 && flatZeroMax !== undefined) return [0,flatZeroMax];
  if (low === high) {
    const padding = Math.max(.01, Math.abs(low) * .01);
    low -= padding;
    high += padding;
  }
  const interval = Math.max(.0001,(high - low) / 5);
  const magnitude = 10 ** Math.floor(Math.log10(interval));
  const step = [1,2,5,10].find(n => n * magnitude >= interval) * magnitude;
  const ticks = [];
  for (let i = Math.floor(low / step); i <= Math.ceil(high / step); i++) ticks.push(i * step);
  return ticks;
}

function dailyReturnPaths(points,x,y,series) {
  // Benchmarks follow the strategies in series order so overlapping dashes remain visible.
  return series.map(({key}) => {
    let line = '', connected = false;
    for (const point of points) {
      const rate = point[key];
      if (rate === null) { connected = false; continue; }
      const next = connected && !point.gap;
      line += (next ? 'L' : 'M') + x(point.date).toFixed(2) + ',' + y(rate).toFixed(2) + (next ? '' : 'h0');
      connected = true;
    }
    return `<path class="return-line ${key}"${investmentLineStyle(key)} d="${line}"/>`;
  }).join('');
}

function dailyReturnSvg(points,range,width,height,pinned,series,units) {
  const left = 54, right = 14, top = 26, bottom = height - 34;
  const x = date => left + (priceRsiStamp(date) - range.start) / (range.end - range.start) * (width - left - right);
  const comparison = series === marketComparisonSeries;
  const axisLabel = units ? (range.zoomed ? '区间累计投入份额（份）' : '累计投入份额（份）')
    : comparison ? '较区间起点涨跌幅' : series.includes(ndxReturnSeries) ? '账户累计收益率 / 指数涨跌幅' : range.zoomed ? '区间账户累计收益率' : '账户累计收益率';
  const name = series.map(item => item.label).join('与') + '的' + axisLabel;
  const ticks = comparison ? returnAxisTicks(points,false,series) : returnAxisTicks(points,true,series,units ? 1 : 0.01);
  const min = ticks[0], max = ticks.at(-1);
  const y = value => bottom - (value - min) / (max - min) * (bottom - top);
  const grid = ticks.map(t => {
    const percent = t * 100;
    const percentLabel = Math.abs(percent) >= 100000 ? percent.toExponential(0) : Number(percent.toFixed(2));
    const text = units ? investmentUnitNumber.format(t) : percentLabel + '%';
    return `<line class="price-rsi-grid${t === 0 ? ' zero' : ''}" x1="${left}" x2="${width-right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left-6}" y="${y(t)+4}" text-anchor="end">${text}</text>`;
  });
  const dates = priceRsiDateTicks(range.start,range.end,width,height,left,right,x);
  const saleMarkers = [];
  const rankedReturns = series.includes(ndxReturnSeries);
  const seriesIndices = series.map((_,index) => index);
  const readouts = points.map((p,i) => {
    const first = series.find(({key}) => Number.isFinite(p[key]));
    const order = rankedReturns ? [...seriesIndices].sort((a,b) =>
      (p[series[b].key] ?? -Infinity) - (p[series[a].key] ?? -Infinity)) : seriesIndices;
    const lines = order.map(index => {
      const {key,label} = series[index];
      const value = units ? investmentUnitNumber.format(p[key]) + ' 份' : qqqReturnPercent(p[key]);
      const sale = p.rebalanceSales?.[key];
      if (!sale) return label + ' ' + value;
      const description = '再平衡出金 ' + investmentCurrency.format(sale) + ' 元';
      saleMarkers.push(`<polygon class="rebalance-sale ${key}" points="${rebalanceSaleTriangle}" transform="translate(${x(p.date)} ${y(p[key])})" data-chart-readout-index="${i}"><title>${p.date} · ${priceRsiEscape(label)} · ${description}</title></polygon>`);
      return label + ' ' + value + ' · ' + description;
    });
    return {x:x(p.date), y:y(first ? p[first.key] : min),label:[p.date,...lines].join('\n'),seriesOrder:rankedReturns ? order : undefined};
  });
  const selected = points.find(p => p.date === pinned);
  const marker = selected ? `<g class="price-rsi-pinned"><line x1="${x(pinned)}" x2="${x(pinned)}" y1="${top}" y2="${bottom}"/></g>` : '';
  const empty = points.every(p => series.every(({key}) => p[key] === null))
    ? `<text x="${width / 2}" y="${height / 2 - 10}" text-anchor="middle">当前区间暂无可计算的${units ? '投入份额' : '收益率'}</text>` : '';
  const readoutSeries = rankedReturns ? ` data-readout-series="${series.map(({key}) => key).join(' ')}"` : '';
  return `<svg class="price-rsi-svg${range.zoomed ? ' is-zoomed' : ''}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${priceRsiEscape(name)}"${readoutSeries} ${chartReadoutAttributes(readouts,top,bottom)}>
    <text x="${left}" y="14">${axisLabel}</text>${grid.join('')}${dates.join('')}${dailyReturnPaths(points,x,y,series)}${saleMarkers.join('')}${marker}${empty}</svg>`;
}

export function renderRotationComparison(etfHistory, ndxHistory) {
  const ndx = new Map(mergeDividendIndexHistory(ndxHistory).map(row => [row.date,row.close]));
  const points = [];
  let baseEtf, baseNdx, previousTime;
  for (const {date,close} of mergeDividendIndexHistory(etfHistory)) {
    if (date < '2020-01-01' || date > '2026-12-31' || !cnTradingDay(date) || !nasdaqTradingDay(date) || !ndx.has(date)) continue;
    const index = ndx.get(date), time = priceRsiStamp(date);
    baseEtf ??= close;
    baseNdx ??= index;
    let gap = false;
    for (let t = (previousTime ?? time) + priceRsiDay; t < time; t += priceRsiDay) {
      const day = priceRsiDate(t);
      if (cnTradingDay(day) && nasdaqTradingDay(day)) { gap = true; break; }
    }
    points.push({date,dividendEtf:close/baseEtf-1,nasdaq100:index/baseNdx-1,gap});
    previousTime = time;
  }
  const title = '<h2>南方红利低波50ETF 与纳斯达克100指数走势</h2>';
  if (points.length < 2) return title + '<p role="status">2020–2026 年区间内，两地共同收盘记录不足两天。</p>';
  const first = points[0], last = points.at(-1);
  return title + `<div class="qqq-return-chart dividend-price-rsi is-qqq"><p class="rotation-period" data-comparison-base>基准日 ${first.date}（0%）</p>
    <div class="return-legend">${marketComparisonSeries.map(({key,label}) => `<span class="${key}">${label} <bdi data-comparison-return="${key}">${qqqReturnPercent(last[key])}</bdi></span>`).join('')}</div>
    ${renderPriceHistoryViewport({points,signalProfile:'market-comparison'},{key:'rotation-dividend-ndx',unit:'%',compact:true})}</div>
    <details class="plan-method"><summary>数据口径</summary><p>515450 使用人民币前复权收盘价，NDX 使用美元价格指数。两条线均以所选区间内首个共同收盘日为 0%，按各自本币计算涨跌幅。调整日期范围时同步更新基准日。</p></details>`;
}

function renderRebalanceTransfer(row,key,enabled,yuan) {
  const record = row.review?.[key];
  const sale = record?.sale ?? 0;
  const amount = `<span data-rebalance-transfer>${yuan(sale)}</span>`;
  const summary = `<details class="annual-transfer-detail"><summary aria-label="${record?.date ?? row.date} 再平衡出金 ${yuan(sale)} 元，查看计算明细">${amount}</summary>`;
  if (!record) {
    const date = row.executionDate;
    let reason = '核算日缺少收盘行情';
    if (!date) reason = '缺少核算交易日';
    else if (row.date < date) reason = '区间未到核算日';
    else if (row.startDate > date) reason = '核算日在回测区间之前';
    return `${summary}<small class="annual-transfer-work">${reason}${date ? ' · '+date : ''}</small></details>`;
  }
  const {date,accountValue,opening,deposits,holding} = record;
  const profit = record.profit ?? (accountValue - opening - deposits);
  const calculated = Math.max(0,profit) * investmentConfig.rules.profitShare;
  let reason = '';
  if (!enabled) reason = key === 'fixed' ? '基线不执行再平衡' : '策略未启用再平衡';
  else if (record.skipReason) reason = record.skipReason;
  else if (profit <= 1e-9) reason = '本年纯利润未大于零';
  else if (sale < calculated) reason = `以可卖持仓 ${yuan(holding)} 元为限`;
  const difference = `（${yuan(accountValue)} − ${yuan(opening)} − ${yuan(deposits)}）`;
  const formula = `${profit < 0 ? 'max(0, '+difference+')' : difference} × ${Number((investmentConfig.rules.profitShare * 100).toPrecision(15))}% = ${yuan(calculated)} 元`;
  return `${summary}
    <div><small>核算日 ${date} · 单位：元</small>
      <dl><dt>执行日账户总值（减仓前）</dt><dd>${yuan(accountValue)}</dd>
        <dt>${row.cycle ? '上次再平衡日账户总值' : '上年末账户总值'}</dt><dd>${yuan(opening)}</dd>
        <dt>${row.cycle ? '本周期新增的外部本金' : '本年截至执行日新增的外部本金'}</dt><dd>${yuan(deposits)}</dd>
        <dt>本年纯利润</dt><dd>${yuan(profit)}</dd>
        ${enabled && investmentConfig.rules.triggers.lowCashReserve ? '<dt>减仓前现金储备仓位占比</dt><dd>' + qqqReturnPercent(record.reserveRatio) + '</dd>' : ''}</dl></div>
    <small class="annual-transfer-work">${enabled ? '' : '按规则测算 '}${formula}${reason ? `<br>${reason}，实际出金 ${yuan(sale)} 元。` : ''}</small></details>`;
}

function renderAnnualAllocation({holdingValue,cashReserve},yuan) {
  const total = holdingValue + cashReserve;
  if (!total) return '—';
  const holdingPct = Math.round(holdingValue / total * 1000) / 10;
  const cashPct = (100 - holdingPct).toFixed(1);
  return `<div class="annual-allocation" title="持仓市值 ${yuan(holdingValue)} 元 · 现金储备 ${yuan(cashReserve)} 元"><span>${holdingPct.toFixed(1)}% / ${cashPct}%</span><span class="annual-allocation-track" aria-hidden="true"><i style="width:${holdingPct}%"></i></span></div>`;
}

function renderAnnualAccountReturns(rows,investmentName,unitYuan,rebalance) {
  const yuan = units => investmentCurrency.format(units * unitYuan);
  const strategy = priceRsiEscape(investmentName || '当前日定投');
  const returnColumns = [
    ['period','当年收益率'],
    ['cumulative','累计收益率'],
    ['annualized','截至当年年化（XIRR）']
  ];
  function accountRow(row,key) {
    const baseline = key === 'fixed';
    const cashReserve = baseline ? row.baselineCashReserve : row.cashReserve;
    const holdingValue = baseline ? row.baselineHoldingValue : row.holdingValue;
    const year = baseline ? '' : `<th scope="rowgroup" rowspan="2">${row.date.slice(0,4)}</th>`;
    return `<tr data-annual-series="${key}">${year}<th scope="row">${baseline ? '每日 1 份（基线）' : strategy}</th>
      <td><span>${yuan(row.bought[key])}</span></td><td>${renderRebalanceTransfer(row,key,!baseline && rebalance,yuan)}</td>
      <td data-ending-cash-reserve><span>${yuan(cashReserve)}</span></td><td data-net-principal><span>${investmentCurrency.format(row.totals[key].netPrincipalYuan)}</span></td>
      <td data-ending-holding-value><span>${yuan(holdingValue)}</span></td><td data-ending-account-value><span>${yuan(row.accountValue[key])}</span></td>
      <td data-annual-allocation>${renderAnnualAllocation({holdingValue,cashReserve},yuan)}</td>${returnColumns.map(([metric]) =>
        `<td><span>${qqqReturnPercent(baseline ? row[metric].fixed : row.holdingReturns[metric])}</span></td>`).join('')}</tr>`;
  }
  return `<div class="ndx-cold-ranges"><div class="ndx-cold-scroll" role="region" aria-label="年度资金与持仓收益" tabindex="0">
    <table class="qqq-account-returns"><caption>年度资金与持仓收益（${rows[0]?.cycle ? '按再平衡周期' : '含历年持仓'}）</caption>
    <thead><tr><th scope="col">年份</th><th scope="col">方案</th><th scope="col">投入金额（元）</th><th scope="col">本年再平衡出金（元）</th><th scope="col">期末现金储备（元）</th><th scope="col">累计净投入（元）</th><th scope="col">期末持仓市值（元）</th><th scope="col">期末账户总值（元）</th><th scope="col">仓位比<small>持仓市值 / 现金储备</small></th>${returnColumns.map(([,label]) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    ${rows.map(row => `<tbody>${accountRow(row,'temperature')}${accountRow(row,'fixed')}</tbody>`).join('')}</table></div></div>`;
}

function renderAverageInvestmentUnits(years) {
  const scored = years.filter(year => year.scored > 0);
  if (!scored.length) return '年均定投份额 —（无可评分年份）';
  const mean = scored.reduce((sum, year) => sum + year.investmentUnits, 0) / scored.length;
  return `年均定投份额 <strong>${mean.toLocaleString('zh-CN',{maximumFractionDigits:2})} 份</strong> · ${scored.length} 个有评分年份`;
}

export function renderTemperatureHistory(points, {title, key, unit, decimals, coverage, showBandStrip = false, showAnnualInvestments = false, investmentUnits, investmentName = '', profiles = [], showEnhancementReturn = false, enhancementUnitYuan, enhancementPlans, sellRule, componentMetrics, showYieldReadouts = false}) {
  if (points.length < 2) return '<p>有效日收盘不足两条，暂不能绘制回测图。</p>';
  const first = points[0].date, last = points.at(-1).date;
  const missing = points.filter(p => p.band === null).length;

  let investmentHtml = '';
  if (showAnnualInvestments) {
    const plans = profiles.length ? profiles : [{name:investmentName,units:investmentUnits ?? qqqInvestmentUnitsByBand}];
    const overview = buildInvestmentOverview(points,plans,key);
    const selected = plans.find(profile => profile.name === investmentName);
    investmentHtml = overview.html + renderInvestmentDetail(points,investmentUnits,investmentName,false,false,
      usesColdFiveBudget(investmentUnits),qqqDefaultAmounts,overview.annualByProfile[selected?.key ?? investmentName]);
  }
  const gaps = points.slice(1).some(p => p.gap);
  const viewport = renderPriceHistoryViewport({points, signals:[], signalProfile:'temperature', showBandStrip,
    showEnhancementReturn, enhancementUnitYuan, enhancementPlans, sellRule, componentMetrics, showYieldReadouts}, {key, unit, decimals, compact:true});
  const temperatureKeys = temperatureLegend() + (missing ? '<span>虚线 · 温度样本不足 ' + missing + ' 天</span>' : '');
  const heading = `${title ? `<h4>${title}</h4>` : ''}<p>${first} 至 ${last} · ${points.length} 个交易日${coverage ? ' · ' + coverage : ''}${gaps ? ' · 缺失交易日处断线' : ''}</p>`;
  if (showEnhancementReturn) return `${heading}
    <div class="dividend-price-rsi is-qqq">
      <div class="ndx-enhancement-viewport">
        <div class="ndx-enhancement-legend">
          <div class="ndx-bt-legend"><span class="ndx-legend-label">温区</span>${temperatureKeys}</div>
          ${ndxReturnLegend(enhancementPlans)}
        </div>
        ${viewport}
      </div>
    </div>${investmentHtml}`;
  return `${heading}<div class="ndx-bt-legend">${temperatureKeys}</div>
    <div class="dividend-price-rsi is-qqq">${viewport}</div>${investmentHtml}`;
}

export function renderInvestmentDetail(points,investmentUnits = qqqInvestmentUnitsByBand,investmentName = '',equalFunding = false,rebalance = false,capped = usesColdFiveBudget(investmentUnits),amounts = qqqDefaultAmounts,annualAccounts) {
  if (points.length < 2) return '';
  const rows = annualAccounts ?? qqqInvestmentReturns(points,investmentUnits,equalFunding,rebalance,{includeDaily:false,capped,amounts}).annualAccounts;
  const cold = summarizeColdTemperature(points,points[0].date,points.at(-1).date,investmentUnits,rows[0]?.cycle);
  return `${renderAnnualAccountReturns(rows,investmentName,amounts.unitYuan,rebalance)}<p class="ndx-investment-average">${equalFunding ? '按温区信号计算的' : ''}${renderAverageInvestmentUnits(cold.years)}</p>
        <details class="qqq-fib-notes"><summary>定投收益率计算口径</summary>
          <p>每份为固定金额，按纳指100价格指数收盘点位模拟买入，可持有小数份指数。首日观察，次日起普通方案每个有行情的交易日投入 1 份；温度计方案按前一交易日收盘温区投入，缺评分或交易日断档时跳过本次投入。负份额按固定金额卖出，最多卖出现有持仓。卖出资金留在账户，下次买入优先使用现金。年度触发份额按原信号汇总，实际净买入按成交日统计。</p>
          <p>区间投入按每份 ${amounts.unitYuan} 元折算买入份额，包含使用账户现金再次买入的部分。区间出金以元合计温区减仓和再平衡实际卖出的金额。所有方案与基线在所选区间首日各计入 ${amounts.reserveYuan.toLocaleString('zh-CN')} 元初始现金储备。${capped ? `冷区买入 ${investmentConfig.rules.coldBudgetUnits} 份方案的全年买入上限为核心仓年定投额度（当年交易日数 × ${amounts.unitYuan} 元）加增强仓额度（年初现金储备）。当年买入超过核心仓额度的部分由现金储备支付，储备支付单独记账。` : ''}拖动收益图或全历史选区时，起止日期对齐到再平衡日。完整周期从上次核算日收盘到本次核算日收盘，按结束年份列示。年度明细、快捷区间和缩放均按完整周期计算。投入金额为当年实际买入份额 × 每份 ${amounts.unitYuan} 元。本年再平衡出金按当年因再平衡卖出持仓的实际金额统计。期末现金储备＝期初现金储备＋本期应定投额度－本期实际买入金额＋本期再平衡出金。首期使用设置的初始现金储备，后续各期承接上期余额。累计净投入＝累计外部定投入金＋储备实际转入定投仓的金额－定投仓转回储备的金额。仓内卖出款再次买入不重复计入。期末持仓市值＝期末持有份额 × 区间内该年最后一个收盘价。期末账户总值＝期末持仓市值＋可用交易现金＋现金储备。每日 1 份基线从区间首日持有设定的初始现金储备，每日买入由定投入金支付。仓位比分别按策略、基线各自的持仓市值和现金储备计算。${equalFunding ? `首日观察，次日起每个有收盘价的交易日先入金 ${amounts.unitYuan} 元，即使没有买入信号也留在账户。买入以可用现金为限，现金和持仓跨年结转。` : '新增本金只统计当年从账户外追加的资金，买入时先使用账户中结余的卖出款，包括上年结转的现金。'}</p>
          <p>指数走势以所选区间首个交易日的收盘点位为基准。每日回撤和上涨分别与区间内截至当天的最高、最低收盘点位比较。最大回撤取期间最深跌幅，最大上涨取期间最大涨幅。</p>
          <p>账户累计收益率＝（持仓市值＋账户现金－累计外部投入本金）÷累计外部投入本金。选取区间后，各方案从空仓开始回测。首日观察温区，次日起按前一交易日温区执行。首次投入前收益率无读数，起点标为 0%。账户平均年化按首次投入至估值日的现金流计算 XIRR。年度明细的三项收益率按持仓计算。累计收益率＝（期末持仓市值＋累计卖出回款－累计买入金额）÷累计买入金额。持仓 XIRR 按成交日期将买入记为支出，温区减仓和再平衡回款记为收入，期末按剩余持仓市值结算，以 365 天年化。当年收益率另将上年末持仓市值作为期初投入，按年内现金流折算为实际期间收益率。闲置现金和未使用的储备不参与计算，缺少有效现金流时显示“—”。结果未计股息、税费、滑点及闲置现金利息。</p></details>`;
}

function priceHistoryControls(data,compact) {
  const returns = chartReturnSeries(data);
  const metric = data.signalProfile === 'investment-units' ? '累计投入份额' : returns ? '收益率' : '价格';
  const periods = [[3,'近3月'],[6,'近6月'],...priceRsiAnnualRanges];
  const periodButton = ([months,label]) => `<button type="button" data-price-rsi-range="${months}" aria-pressed="false">${label}</button>`;
  const dividendInvestment = data.signalProfile === 'dividend-monthly-investment';
  const performance = dividendInvestment || data.signalProfile === 'investment-returns' && Boolean(data.summary);
  const reset = `<button type="button" data-price-rsi-zoom="reset" aria-pressed="true" disabled>${performance ? priceRsiAllRangeLabel : '全部'}</button>`;
  const years = data.cycleStops ? data.cycleStops.slice(1).map(t=>priceRsiDate(t).slice(0,4)) : [...new Set(data.points.map(point=>point.date.slice(0,4)))];
  const zoom = `<div class="price-rsi-zoom-buttons"><label class="price-rsi-year">按年<select data-price-rsi-year aria-label="按${data.cycleStops ? '再平衡年度' : '自然年'}查看${metric}走势"><option value="" disabled selected>选择年份</option>${years.reverse().map(year => `<option value="${year}">${year}年</option>`).join('')}</select></label><button type="button" data-price-rsi-zoom="in">放大</button><button type="button" data-price-rsi-zoom="out" disabled>缩小</button></div>`;
  const anchor = `<div class="price-rsi-anchor"><span data-price-rsi-anchor>${compact ? '' : '点击标记可固定缩放中心'}</span><button type="button" data-price-rsi-unpin hidden>取消固定</button></div>`;
  const windowDate = `<p class="price-rsi-window"><output data-price-rsi-window aria-live="polite">${data.points[0].date} — ${data.points.at(-1).date}</output>${compact ? '' : '<span>指向标记滚轮缩放 · 拖动平移 · 双击复原</span>'}</p>`;
  return performance
    ? `<div class="price-rsi-controls return-tools" role="group" aria-label="收益率图显示范围">
        <span class="return-tool-label">区间工具</span>
        <div class="return-tool-body"><div class="price-rsi-range-buttons">${(data.cycleStops || dividendInvestment ? priceRsiAnnualRanges : periods.filter(([months])=>months !== 12 && months !== 36)).map(periodButton).join('')}${reset}</div>
          ${zoom}${dividendInvestment ? '' : `<p class="rotation-period" data-index-summary>${data.indexSummary}</p>`}${anchor}
        </div>
      </div>`
    : `<div class="price-rsi-controls" role="group" aria-label="${metric}图显示范围"><div class="price-rsi-range-buttons">${periods.map(periodButton).join('')}${reset}</div>${zoom}</div>
       ${data.showEnhancementReturn ? `<div class="ndx-enhancement-window">${windowDate}${anchor}</div>` : windowDate + anchor}`;
}

function priceHistoryPlot(data,{unit,decimals,key,compact}) {
  return `<div class="price-rsi-plot" data-dividend-price-rsi="${priceRsiEscape(JSON.stringify({ data, unit, decimals, key }))}">${renderDividendPriceRsiSvg(data, { unit, decimals })}</div>
    ${priceRsiNavigator(data.points,compact,chartReturnSeries(data))}`;
}

export function renderPriceHistoryViewport(data,{unit = '点',decimals = 2,key,compact = false}) {
  return priceHistoryControls(data,compact) + priceHistoryPlot(data,{unit,decimals,key,compact});
}

export function initDividendMonthlyBacktest(card) {
  const form = card.querySelector('[data-dividend-monthly-form]');
  const day = form.elements.namedItem('day'), amount = form.elements.namedItem('amount');
  const name = form.elements.namedItem('profileName');
  const list = card.querySelector('[data-dividend-monthly-list]');
  const saveStatus = card.querySelector('[data-dividend-monthly-save-status]');
  const storageKey = 'a-share-market-dashboard:515450-monthly-profiles:v1';
  const storage = card.ownerDocument.defaultView;
  const defaultProfile = { name: '默认月定投', day: 15, amount: 1000 };
  let profiles = [defaultProfile], selected = 0, editing = 0;
  const run = card.querySelector('[data-dividend-monthly-run]');
  const status = card.querySelector('[data-dividend-monthly-status]');
  const error = card.querySelector('[data-dividend-monthly-error]');
  const result = card.querySelector('[data-dividend-monthly-result]');
  let history = [], loading = false, sourceError = '', renderedDate, applied;
  const readSettings = () => ({ day: day.valueAsNumber, amount: amount.valueAsNumber });

  try {
    const saved = JSON.parse(storage.localStorage.getItem(storageKey));
    if (saved?.profiles?.length && saved.profiles.every(profile => typeof profile?.name === 'string'
      && profile.name.trim() && !Object.values(dividendMonthlyInvestmentErrors(profile)).some(Boolean))) {
      profiles = saved.profiles;
      selected = Number.isInteger(saved.selected) && profiles[saved.selected] ? saved.selected : 0;
    }
  } catch {
    saveStatus.textContent = '无法读取已保存的方案。';
  }

  function loadProfile(index) {
    editing = index;
    const profile = profiles[index] ?? { ...defaultProfile, name: '' };
    name.value = profile.name;
    day.value = profile.day;
    amount.value = profile.amount;
    name.removeAttribute('aria-invalid');
    name.removeAttribute('aria-describedby');
    validateSettings(profile);
    list.innerHTML = profiles.map((item, i) => `<li><button class="dividend-monthly-profile button-secondary" type="button" data-monthly-profile="${i}"${i === index ? ' aria-current="true"' : ''}>
      <strong>${priceRsiEscape(item.name)}</strong><span>每月 ${item.day} 日 · ${investmentCurrency.format(item.amount)} 元</span>
    </button></li>`).join('');
    updateStatus();
  }

  function validateSettings(settings) {
    const errors = dividendMonthlyInvestmentErrors(settings);
    for (const field of [day, amount]) {
      const invalid = Boolean(errors[field.name]);
      field.setAttribute('aria-invalid', String(invalid));
      if (invalid) field.setAttribute('aria-describedby', error.id);
      else field.removeAttribute('aria-describedby');
    }
    error.textContent = [errors.day, errors.amount].filter(Boolean).join(' ');
    return errors.day ? day : errors.amount ? amount : null;
  }

  function updateStatus() {
    const through = history.at(-1)?.date;
    run.disabled = loading && history.length < 2;
    let note;
    if (history.length < 2) note = loading ? '正在读取 ETF 日线…' : '有效 ETF 日线不足两条，请在交易策略与信号中刷新。';
    else if (sourceError) note = `日线更新失败，可使用截至 ${through} 的已保存行情回测。`;
    else if (renderedDate && renderedDate !== through) note = `日线已更新至 ${through}，可重新运行回测。`;
    else note = renderedDate ? `回测行情截至 ${renderedDate}` : `可用日线截至 ${through}`;
    const settings = readSettings();
    if (applied && (applied.day !== settings.day || applied.amount !== settings.amount)) {
      note += ' · 参数已修改，点击「收益率回测」应用。';
    }
    if (status.textContent !== note) status.textContent = note;
  }

  form.addEventListener('input', () => {
    saveStatus.textContent = '';
    name.removeAttribute('aria-invalid');
    name.removeAttribute('aria-describedby');
    if (error.textContent) validateSettings(readSettings());
    updateStatus();
  });

  list.addEventListener('click', event => {
    const button = event.target.closest('[data-monthly-profile]');
    if (!button) return;
    selected = Number(button.dataset.monthlyProfile);
    saveStatus.textContent = '';
    loadProfile(selected);
    list.querySelector('[aria-current="true"]').focus();
  });
  card.querySelector('[data-dividend-monthly-new]').addEventListener('click', () => {
    saveStatus.textContent = '';
    loadProfile(-1);
    name.focus();
  });
  card.querySelector('[data-dividend-monthly-cancel]').addEventListener('click', () => {
    saveStatus.textContent = '';
    loadProfile(selected);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const settings = readSettings();
    const invalidField = validateSettings(settings);
    if (invalidField) { invalidField.focus(); return; }
    const title = name.value.trim();
    if (!title || title.length > 40 || profiles.some((item, i) => i !== editing && item.name === title)) {
      name.setAttribute('aria-invalid', 'true');
      name.setAttribute('aria-describedby', error.id);
      error.textContent = !title || title.length > 40 ? '请填写 1 至 40 个字符的方案名称。' : '已有同名方案，请更换名称。';
      name.focus();
      return;
    }
    const next = [...profiles];
    const index = editing < 0 ? next.length : editing;
    next[index] = { name: title, ...settings };
    try {
      storage.localStorage.setItem(storageKey, JSON.stringify({ profiles: next, selected: index }));
    } catch {
      error.textContent = '保存失败，请检查浏览器存储后重试。';
      return;
    }
    profiles = next;
    selected = index;
    loadProfile(index);
    saveStatus.textContent = '方案已保存。';
  });

  run.addEventListener('click', () => {
    const settings = readSettings();
    const invalidField = validateSettings(settings);
    if (invalidField) { invalidField.focus(); return; }
    if (history.length < 2) { updateStatus(); return; }
    const { points } = replayDividendMonthlyInvestment(history, undefined, undefined, settings);
    const series = [
      { key: 'monthlyInvestment', label: `每月 ${settings.day} 日 · ${settings.amount.toLocaleString('zh-CN')} 元` },
      { key: 'dividendBuyHold', label: 'ETF 买入持有' },
    ];
    const data = { points, series, monthlySettings: settings,
      signalProfile: 'dividend-monthly-investment' };
    result.innerHTML = `<div class="dividend-price-rsi is-qqq investment-window">
      ${priceHistoryControls(data, true)}
      <figure class="qqq-return-chart investment-performance"><figcaption>账户累计收益率走势</figcaption>
        <output class="return-period" data-price-rsi-window aria-live="polite"></output>
        <div class="return-legend"><div class="return-references">${data.series.map(({ key, label }) =>
          `<div class="return-reading"><span class="${key}">${label}</span><bdi data-dividend-monthly-value="${key}">—</bdi></div>`).join('')}</div></div>
        ${priceHistoryPlot(data, { unit: '%', decimals: 2, key: 'dividend-515450-monthly-returns', compact: true })}
      </figure>
      <dl class="dividend-monthly-totals">${[['principal', '累计投入（元）'], ['value', '期末市值（元）'], ['profit', '累计收益（元）'], ['purchases', '买入次数']].map(([key, label]) =>
        `<div><dt>${label}</dt><dd data-dividend-monthly-value="${key}">—</dd></div>`).join('')}</dl>
      <p class="dividend-monthly-note" data-dividend-monthly-coverage role="status"></p>
    </div>`;
    result.hidden = false;
    renderedDate = history.at(-1).date;
    applied = settings;
    updateStatus();
  });

  loadProfile(selected);
  return { setData(points, options) {
    history = points;
    ({ loading, error: sourceError } = options);
    updateStatus();
  } };
}

function updateDividendMonthlyResults(card, replay) {
  const last = replay.points.at(-1);
  const values = {
    monthlyInvestment: qqqReturnPercent(last?.monthlyInvestment ?? null),
    dividendBuyHold: qqqReturnPercent(last?.dividendBuyHold ?? null),
    principal: investmentCurrency.format(last?.principal ?? 0),
    value: investmentCurrency.format(last?.value ?? 0),
    profit: investmentCurrency.format((last?.value ?? 0) - (last?.principal ?? 0)),
    purchases: replay.purchases.length,
  };
  for (const [key, value] of Object.entries(values)) card.querySelector(`[data-dividend-monthly-value="${key}"]`).textContent = value;
  card.querySelector('[data-dividend-monthly-coverage]').textContent = [
    !replay.purchases.length && '所选区间没有可执行的定投日',
    replay.skippedDates.length && `${replay.skippedDates.length} 个计划成交日缺少收盘价，已跳过`,
    replay.unknownMonths.length && `${replay.unknownMonths.length} 个月无法确认成交日，已跳过`,
    replay.missingSessions.length && `${replay.missingSessions.length} 个交易日缺少收盘价，曲线在断档处留空`,
  ].filter(Boolean).join(' · ');
}

export function renderDividendPriceRsiChart(history = [], options = {}) {
  const data = calculateDividendPriceRsi(history, options);
  if (data.isNdx && options.temperatureHistory) {
    const history = options.temperatureHistory(data.points);
    const byDate = new Map(history.points.map(p => [p.date,p]));
    data.points = data.points.map(p => byDate.get(p.date) ?? {...p, band:null, score:null});
    data.componentMetrics = history.componentMetrics;
    if (history.enhancementCycle) {
      const {signals,...cycle} = history.enhancementCycle;
      data.enhancementCycle = cycle;
      data.signals = signals;
    }
    data.temperatureLine = true;
    data.showBandStrip = true;
  }
  const isQqq = data.signalProfile === 'qqq';
  const unit = options.unit ?? '点', decimals = data.isNdx ? 2 : isQqq ? 5 : unit === '元' ? 4 : options.decimals ?? 2;
  const subtitle = unit === '元' ? '前复权日收盘价 · 元' : '日收盘指数 · 点';
  const status = options.indexStatus ?? 'snapshot';
  const key = options.namespace ?? options.indexCode ?? 'dividend';
  const latest = data.latestWeeklyRsi;
  const latestValue = latest.value === null ? (data.points.length ? '数据不足' : '暂无数据') : latest.value.toFixed(2);
  const latestStatus = { confirmed: '该周已收盘', partial: '本周未收盘（动态值）', missing: '周末收盘数据缺失（暂估）', unknown: '周末交易日待核验（暂估）' }[latest.status];
  const latestNote = latest.value === null ? '至少需要7个周收盘价' : latest.quoteAt
    ? `报价 ${latest.quoteAt} · ${latest.partial ? '本周未收盘' : '周线未确认'}（报价估算，可能延迟）` : `收盘日 ${latest.date} · ${latestStatus}`;
  const month = data.latestMonthlyRsi;
  const monthValue = month.value === null ? (data.points.length ? '数据不足' : '暂无数据') : month.value.toFixed(2);
  const monthStatus = { confirmed: '该月已收盘', partial: '本月未收盘（动态值）', missing: '月末收盘数据缺失（暂估）', unknown: '月末交易日待核验（暂估）' }[month.status];
  const monthNote = month.value === null ? '至少需要7个月收盘价' : month.quoteAt
    ? `报价 ${month.quoteAt} · ${month.partial ? '本月未收盘' : '月线未确认'}（报价估算，可能延迟）` : `收盘日 ${month.date} · ${monthStatus}`;
  const showYields = Object.hasOwn(options, 'csiSignal');
  return `<div class="dividend-price-rsi${isQqq ? ' is-qqq' : ''}" data-status="${data.status}">
    ${data.isNdx && !data.enhancementCycle && options.snapshotDate ? `<p class="price-rsi-note">本地快照 · 截至 ${priceRsiEscape(options.snapshotDate)}</p>` : ''}
    ${status === 'loading' ? '<p class="price-rsi-note" role="status">行情更新中…</p>' : ''}
    ${data.enhancementCycle ? renderNdxCycleSummary(data,options) : `<div class="price-rsi-metrics${showYields ? ' has-yields' : ''}"><p class="price-rsi-latest" data-price-rsi-latest role="status"><span>周线 RSI(6)</span><strong data-price-rsi-latest-value>${latestValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(latestNote)}</span></p>
    <p class="price-rsi-latest" data-price-rsi-monthly role="status"><span>月线 RSI(6)</span><strong data-price-rsi-monthly-value>${monthValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(monthNote)}</span></p>
    ${showYields ? priceRsiYieldMetrics(options.csiSignal) : ''}
    </div>`}
    ${options.csiSignalError ? `<p class="price-rsi-note is-error" data-price-csi-error role="status">${priceRsiEscape(options.csiSignalError)}</p>` : ''}
    ${data.status === 'ready' ? `
    ${data.temperatureLine ? `<div class="ndx-bt-legend"><span>指数 · 综合温度</span>${temperatureLegend()}${data.points.some(p => p.band === null) ? '<span>虚线 · 温度样本不足</span>' : ''}</div>` : ''}
    ${data.enhancementCycle ? '' : `<div class="price-rsi-legend">${!data.temperatureLine ? `<span><i class="price-rsi-line-key" aria-hidden="true"></i>${unit === '元' ? '价格' : '指数'}</span>` : ''}${!isQqq ? [['week','周线'],['month','月线']].map(([period,label]) => `<button type="button" class="price-rsi-series-toggle" data-price-rsi-toggle="${period}" aria-pressed="true" aria-label="显示${label} RSI(6)折线"><i class="price-rsi-line-key is-${period}" aria-hidden="true"></i>${label} RSI(6) · 右轴 <span data-price-rsi-toggle-status>显示</span></button>`).join('') : ''}${priceRsiCategoriesFor(data).map(category => data.isNdx
      ? `<button type="button" class="price-rsi-series-toggle" data-price-rsi-toggle="${category.key}" aria-label="显示${category.label}标记" aria-pressed="true">${priceRsiSymbol(category)}${category.label}<span data-price-rsi-toggle-status>显示</span></button>`
      : `<span>${priceRsiSymbol(category)}${category.label}</span>`).join('')}</div>`}
    ${renderPriceHistoryViewport(data, {unit, decimals, key, compact:isQqq})}
    ${data.enhancementCycle && !data.signals.length ? '' : priceRsiDashboardDetails(data, { unit, decimals })}`
      : `<p class="price-rsi-note" role="status">${data.status === 'missing' ? '暂无有效收盘价，请刷新行情后重试。' : '有效收盘价不足2条，暂不能绘制价格走势。'}</p>`}
    ${!data.enhancementCycle && data.incompleteHistory ? `<p class="price-rsi-note" role="status">部分历史周期末收盘价缺失或交易日历未覆盖，对应穿越点暂不确认。</p>` : ''}
    ${!data.enhancementCycle && data.macdIncomplete ? '<p class="price-rsi-note" role="status">MACD历史存在缺失周或未确认周收盘，缺口后重新积累完整样本。</p>' : ''}
    ${!data.enhancementCycle && data.monthlyDynamicIncomplete ? '<p class="price-rsi-note" role="status">动态月线RSI历史存在缺失交易日或月末收盘，缺口处不确认穿越；缺失月末后重新积累月线样本。</p>' : ''}
    ${isQqq && !data.enhancementCycle && data.points.length && !data.macdThrough ? '<p class="price-rsi-note" role="status">周线MACD样本不足，至少需要17个完整周收盘生成读数，再与下一周比较交叉。</p>' : ''}
    ${data.lowerBandIncomplete ? '<p class="price-rsi-note" role="status">部分20周窗口存在周收盘缺失或日历未覆盖，对应下轨圆点暂不标记。</p>' : ''}
    ${status === 'error' ? `<p class="price-rsi-note is-error" role="status">更新失败：${priceRsiEscape(options.indexError || '行情暂不可用')}。${data.points.length ? '保留已有数据，请以所示日期为准。' : '请稍后重试。'}</p>` : ''}
    ${isQqq ? priceRsiQqqMethod(data, options) : `<details class="dividend-bollinger-method" data-dividend-disclosure="price-rsi-method"><summary>数据来源与计算说明</summary>
    <p class="price-rsi-subtitle">${subtitle} · 数据截至 ${data.priceThrough ?? '暂无数据'}</p>
    ${!isQqq && month.warning ? `<p class="price-rsi-note" data-price-rsi-quote-status>${priceRsiEscape(month.warning)}</p>` : ''}
    ${!isQqq ? '<p class="price-rsi-note" data-price-rsi-preview-note><strong>候选规则预览</strong> · 上穿80进入观察，首次收盘低于80确认转弱；仅在图中标记，策略页仍按原规则提示。</p>' : ''}
    ${!isQqq ? '<p class="price-rsi-note">RSI折线按周／月末收盘取点，最新未收盘周期取最近日收盘暂估；缺失周期末数据断线。悬停显示截至所选日期最近一期读数及其日期；顶部报价估算不写入历史折线。</p>' : ''}
    ${options.csiRefreshNotice ? `<p class="price-rsi-note" data-price-csi-refresh role="status" aria-live="polite" aria-busy="${Boolean(options.csiRefreshing)}">${priceRsiEscape(options.csiRefreshNotice)}</p>` : ''}${showYields ? `<p class="price-rsi-note">中证红利指数股息率2与中国10年国债收益率由面板通过AKShare采集，并同步现有Excel及评分记录。独立程序每天北京时间09:00更新，非交易日跳过；页面可见时每分钟读取保存结果，点击顶部“刷新数据”可主动更新。两项分别保留最新可得的估值日和国债数据日，不随价格图查看区间变化。${priceRsiEscape(options.csiSignal?.sourceNote ?? '')}</p>` : ''}<p class="price-rsi-note" ${month.warning ? '' : 'data-price-rsi-quote-status'}>${priceRsiEscape(`${month.source ?? '最近保存的日收盘数据'} · 页面可见时每分钟刷新`)}</p><p class="price-rsi-dates">已确认RSI信号截至：周线 ${data.weeklyThrough ?? '数据不足'} · 月线动态RSI（日收盘）${data.monthlyDynamicThrough ?? '数据不足'}</p><p class="dividend-bollinger-note">周线、月线均采用Wilder RSI(6)。顶部周线最新值按周一开始分组，每周取最后一个已保存的日收盘价，以完整周线序列计算，至少需要7个周收盘价。周线和月线读数复用同一份参考报价，页面可见时每分钟更新，显示上海时间的报价时刻及可能延迟提示；分别将报价作为本周／本月的末次价格估算RSI，盘中参考报价不确认穿越信号。ETF报价按同日复权／未复权价格比例衔接，除息日、缺失交易日或昨收不一致时等待日线更新；无法采用报价时显示最近收盘值及原因。周线下穿仍在每周最后交易日收盘确认，要求上周高于阈值、本周小于或等于阈值；同周多档下穿仅归入最低阈值。月线候选标记按日收盘计算，无需等待月底：已完成月份采用真实月末收盘，当月每天用当天收盘价替换当月价格重算Wilder RSI(6)，不把每日涨跌作为月涨跌累计。前一交易日动态值小于80、当天大于或等于80时，空心绿色正三角标记高位观察；进入观察后，首次有效日收盘动态月线RSI严格低于80，当天即用实心深绿色正三角标记转弱确认，等于80不触发，无需等待第二个交易日。同一轮仅标记一次转弱；曾回落到70以下、随后再上穿80才进入新一轮，恰好70不重置。首次回落直接低于70时仍确认转弱，并满足后续新轮次的冷却条件；缺失交易日或月末数据中断观察，但保留本轮重置锁；必须已有严格低于70的证据，再次有效上穿80才能启动新观察。之后月底回落不撤销已确认的历史候选点。候选仅用于折线图、分类统计和触发明细；策略页、今日指示和每日任务继续按原动态月线上穿80规则提示，实际卖出仍需手动确认。红色空心圆点按日收盘价判断触及周线布林下轨：下轨＝最近20个周收盘价均值－2倍总体标准差；计算当日以当天收盘作为该周末次价，不引用未来周末价格。收盘价小于或等于下轨的每个日期均标记，盘中短暂触及不计入；不足20周或历史周末收盘缺失时不标记。圆点与RSI三角位置重叠时错开并以细线指回价格点。图例不计次数；悬停、触摸或方向键可查看价格及信号。来源：${priceRsiEscape(options.indexSource ?? 'Tushare指数日线＋已保存历史')}。</p></details>`}
  </div>`;
}

export function initDividendPriceRsiCharts(document) {
  if (document.documentElement.dataset.priceRsiBound) return;
  document.documentElement.dataset.priceRsiBound = 'true';
  const win = document.defaultView, registered = new Set(), cache = new WeakMap();
  const payloadFor = element => cache.get(element)?.payload ?? JSON.parse(element.dataset.dividendPriceRsi);
  const selectionFor = element => {
    const key = payloadFor(element).key;
    if (!priceRsiSelections.has(key)) priceRsiSelections.set(key, { anchor: null, pinned: null, scope: 'view', category: 'all', page: 0 });
    return priceRsiSelections.get(key);
  };
  const updateAnchor = element => {
    const selection = selectionFor(element), card = element.closest('.dividend-price-rsi');
    const compact = card.classList.contains('is-qqq');
    let label = compact ? '' : '点击标记可固定缩放中心';
    if (selection.pinned) label = `已固定 ${selection.pinned}${compact ? '' : ' · 放大／缩小围绕此点'}`;
    else if (selection.anchor) label = `缩放中心 ${selection.anchor}${compact ? '' : ' · 点击标记可固定'}`;
    const output = card.querySelector('[data-price-rsi-anchor]');
    if (output.textContent !== label) output.textContent = label;
    card.querySelector('[data-price-rsi-unpin]').hidden = !selection.pinned;
  };
  const updateDetails = element => {
    const { payload, view } = cache.get(element), selection = selectionFor(element), card = element.closest('.dividend-price-rsi');
    if (!card.querySelector('[data-price-rsi-stat-scope]')) return;
    const summary = summarizeDividendPriceRsi(payload.data, view, selection.scope);
    const scopeLabel = selection.scope === 'all' ? (payload.data.enhancementCycle ? '本轮全部' : '全部历史') : '当前区间';
    card.querySelector('[data-price-rsi-stat-scope]').textContent = scopeLabel;
    for (const category of summary.categories) {
      card.querySelector(`[data-price-rsi-count="${category.key}"]`).textContent = category.count;
      const button = card.querySelector(`[data-price-rsi-category="${category.key}"]`);
      button.setAttribute('aria-pressed', String(selection.category === category.key));
      button.setAttribute('aria-label', `筛选${category.label}明细，${scopeLabel} ${category.count} 次`);
    }
    const events = (selection.scope === 'all' ? summary.events : summary.visible).filter(event => selection.category === 'all' || event.category === selection.category);
    const dates = groupDividendPriceRsiEvents(events);
    const pages = Math.ceil(dates.length / priceRsiPageSize);
    selection.page = Math.max(0, Math.min(selection.page, pages - 1));
    const offset = selection.page * priceRsiPageSize;
    card.querySelector('[data-price-rsi-detail-rows]').innerHTML = priceRsiDetailRows(dates.slice(offset, offset + priceRsiPageSize), payload, selection.pinned);
    card.querySelector('[data-price-rsi-detail-empty]').hidden = events.length > 0;
    card.querySelector('[data-price-rsi-clear-filter]').hidden = selection.category === 'all';
    const category = summary.categories.find(item => item.key === selection.category)?.label ?? '全部类别';
    card.querySelector('[data-price-rsi-detail-summary]').textContent = `${category} · ${dates.length} 个日期 · ${events.length} 个信号 · 日期由近到远`;
    card.querySelector('[data-price-rsi-page-label]').textContent = dates.length ? `${offset + 1}–${Math.min(offset + priceRsiPageSize, dates.length)} / ${dates.length} 个日期` : '0 个日期';
    card.querySelector('[data-price-rsi-page="prev"]').disabled = selection.page === 0;
    card.querySelector('[data-price-rsi-page="next"]').disabled = selection.page + 1 >= pages;
    card.querySelectorAll('[data-price-rsi-scope]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.priceRsiScope === selection.scope)));
  };
  const draw = (element, force = false) => {
    const width = Math.round(element.getBoundingClientRect().width);
    if (width < 1 || !force && cache.get(element)?.width === width) return;
    const payload = payloadFor(element);
    const cycle = payload.data.enhancementCycle;
    const selection = selectionFor(element);
    if (cycle?.peakDate && !selection.manualRange && !cache.has(element)) {
      const first = Math.min(priceRsiStamp(cycle.peakDate),priceRsiStamp(payload.data.signals[0]?.date ?? cycle.peakDate));
      const initial = [3,6,12,36,60,120,0].map(months=>presetDividendPriceRsiView(payload.data.points,months))
        .find(range=>range.start <= first);
      priceRsiViews.set(payload.key,initial);
    }
    const selectedYear = selection.year;
    const view = selectedYear && !payload.data.cycleStops ? yearDividendPriceRsiView(payload.data.points, selectedYear)
      : clampDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key));
    if (selectedYear) {
      if (view.zoomed) priceRsiViews.set(payload.key, view); else priceRsiViews.delete(payload.key);
    }
    const stops = payload.data.cycleStops;
    if (stops) Object.assign(view,clampDividendPriceRsiView(payload.data.points,snapRebalanceWindow([stops],view,'resize',view)));
    view.cycles = Boolean(stops) || selectionFor(element).cycles === true && !!payload.data.replayPlans;
    const focused = element.contains(document.activeElement);
    const previous = cache.get(element);
    const previousView = previous?.view;
    const sameWindow = previousView?.start === view.start && previousView?.end === view.end && previousView?.zoomed === view.zoomed && previousView.cycles === view.cycles;
    const replay = sameWindow ? previous.replay : investmentWindow(payload.data,view,pendingInvestmentJournals.get(element));
    pendingInvestmentJournals.delete(element);
    cache.set(element, { width, payload, view, replay });
    const visiblePoints = replay?.points ?? visibleChartPoints(payload.data, view);
    const card = element.closest('.dividend-price-rsi');
    let enhancementSeries;
    if (replay?.series) {
      const buttons = card.querySelectorAll('[data-ndx-line]');
      if (!sameWindow) buttons.forEach((button,i)=>{
        const rate = replay.columns[i].metrics.rate;
        button.querySelector('strong').textContent = rate == null ? '无买入' : qqqReturnPercent(rate);
      });
      enhancementSeries = replay.series.filter(({index})=>buttons[index]?.getAttribute('aria-pressed') !== 'false');
    }
    element.innerHTML = renderDividendPriceRsiSvg(payload.data, { ...payload, width, view, visiblePoints, enhancementSeries, pinned: selectionFor(element).pinned, rsiVisibility: selectionFor(element).rsiVisibility });
    Object.assign(element.dataset, { viewStart: String(view.start), viewEnd: String(view.end), zoomed: String(view.zoomed) });
    if (payload.data.signalProfile === 'dividend-monthly-investment') updateDividendMonthlyResults(card, replay);
    // 拖动边界可能落在两日之间，首日取区间内第一个日历日，与日线筛选一致。
    const startLabel = priceRsiDate(payload.data.showEnhancementReturn ? Math.ceil(view.start / priceRsiDay) * priceRsiDay : view.start);
    const endLabel = priceRsiDate(view.end);
    const windowLabel = `${startLabel} — ${endLabel}`;
    if (payload.data.showEnhancementReturn && !sameWindow) {
      const {buys,sales,boughtUnits,recoveredUnits,profit,netPrincipal,annualized} = replay;
      element.dispatchEvent(new win.CustomEvent('ndx-enhancement-window-changed',{bubbles:true,
        detail:{label:windowLabel,columns:replay.columns,start:visiblePoints[0]?.date,end:visiblePoints.at(-1)?.date,rate:visiblePoints.at(-1)?.enhancementReturn,buys,sales,boughtUnits,recoveredUnits,profit,netPrincipal,annualized}}));
    }
    if (payload.data.summary) {
      card.querySelector('[data-index-summary]').textContent = replay?.indexSummary ?? payload.data.indexSummary;
      const table = card.nextElementSibling;
      const stats = replay?.summary ?? payload.data.summary;
      for (const {key,label} of [...payload.data.series, ndxReturnSeries]) {
        const reading = card.querySelector(`[data-period-return="${key}"]`);
        const rate = key === ndxReturnSeries.key ? visiblePoints.at(-1)?.ndxChange ?? null : visiblePoints.at(-1)?.[key] ?? null;
        if (reading) reading.textContent = qqqReturnPercent(rate);
        card.querySelector(`.return-legend span.${key}`).textContent = label + (stats[key]?.bought === 0 ? '（无投入）' : '');
      }
      table.querySelector('[data-investment-window]').textContent = windowLabel;
      if (!sameWindow) {
        element.dispatchEvent(new win.CustomEvent('qqq-investment-window-changed',{bubbles:true,
          detail:{first:visiblePoints[0]?.date,last:visiblePoints.at(-1)?.date,label:windowLabel,cycles:view.cycles,annualByProfile:replay?.annualByProfile}}));
      }
      const principal = table.querySelector('[data-common-principal]');
      if (principal) principal.textContent = investmentCurrency.format(stats.fixed.netPrincipalYuan);
      const body = table.querySelector('tbody');
      const rows = new Map([...body.rows].map(row => [row.dataset.investmentSeries,row]));
      const order = Object.keys(stats).sort((a,b) => (stats[b].rate ?? -Infinity) - (stats[a].rate ?? -Infinity));
      const {unitYuan} = payload.data.amounts ?? qqqDefaultAmounts;
      order.forEach((key,i) => {
        const row = rows.get(key), values = stats[key];
        for (const {key,attribute,format} of investmentComparisonColumns) {
          row.querySelector(`[${attribute}]`).textContent = format(values[key],unitYuan);
        }
        if (body.rows[i] !== row) body.insertBefore(row,body.rows[i]);
      });
    }
    if (payload.data.signalProfile === 'market-comparison') {
      const first = visiblePoints[0], last = visiblePoints.at(-1);
      card.querySelector('[data-comparison-base]').textContent = first ? `基准日 ${first.date}（0%）` : '区间内无共同收盘日';
      for (const {key} of marketComparisonSeries) {
        card.querySelector(`[data-comparison-return="${key}"]`).textContent = qqqReturnPercent(last?.[key] ?? null);
      }
    }
    card.querySelectorAll('[data-price-rsi-toggle]').forEach(button => {
      const visible = selectionFor(element).rsiVisibility?.[button.dataset.priceRsiToggle] !== false;
      button.setAttribute('aria-pressed', String(visible));
      button.querySelector('[data-price-rsi-toggle-status]').textContent = visible ? '显示' : '隐藏';
    });
    card.querySelector('[data-price-rsi-year]').value = selectedYear ? String(selectedYear) : '';
    card.querySelector('[data-price-rsi-zoom="in"]').disabled = stops ? stops.indexOf(view.end) - stops.indexOf(view.start) <= 1 : view.end - view.start <= view.minSpan + 1;
    card.querySelector('[data-price-rsi-zoom="out"]').disabled = !view.zoomed;
    const resetButton = card.querySelector('[data-price-rsi-zoom="reset"]');
    if (resetButton) {
      resetButton.disabled = !view.zoomed && (Boolean(stops) || !view.cycles);
      resetButton.setAttribute('aria-pressed', String(!view.zoomed && (Boolean(stops) || !view.cycles)));
    }
    card.querySelectorAll('[data-price-rsi-range]').forEach(button => {
      const preset = presetDividendPriceRsiView(payload.data.points, Number(button.dataset.priceRsiRange));
      if (stops) Object.assign(preset,snapRebalanceWindow([stops],preset,'resize',preset));
      button.setAttribute('aria-pressed', String(view.zoomed && Math.abs(preset.start - view.start) < 1 && Math.abs(preset.end - view.end) < 1));
    });
    card.querySelector('[data-price-rsi-window]').textContent = windowLabel;
    card.querySelector('[data-price-rsi-nav-window]').textContent = windowLabel;
    const navigator = card.querySelector('[data-price-rsi-navigator]'), span = view.last - view.first;
    navigator.style.setProperty('--range-start', `${(view.start - view.first) / span * 100}%`);
    navigator.style.setProperty('--range-end', `${(view.end - view.first) / span * 100}%`);
    navigator.querySelectorAll('[data-price-rsi-brush]').forEach(control => {
      const edge = control.dataset.priceRsiBrush;
      const value = edge === 'end' ? view.end : view.start;
      const min = edge === 'end' ? view.start + view.minSpan : view.first;
      const max = edge === 'start' ? view.end - view.minSpan : edge === 'move' ? view.last - (view.end - view.start) : view.last;
      for (const [name, val] of Object.entries({ valuemin: min, valuemax: max, valuenow: value,
        valuetext: edge === 'move' ? `${startLabel} 至 ${endLabel}` : edge === 'end' ? endLabel : startLabel })) control.setAttribute(`aria-${name}`, String(val));
    });
    updateAnchor(element);
    updateDetails(element);
    if (!sameWindow && payload.key === 'ndx-temperature-backtest') {
      element.dispatchEvent(new win.CustomEvent('ndx-temperature-window-changed',{
        bubbles:true,detail:{start:view.start,end:view.end}
      }));
    }
    if (focused) element.querySelector('svg').focus({ preventScroll: true });
  };
  const setView = (element, view, year = null) => {
    const payload = payloadFor(element), next = clampDividendPriceRsiView(payload.data.points, { minSpan: cache.get(element)?.view.minSpan, ...view });
    const stops = payload.data.cycleStops;
    if (stops) {
      const end = year && stops.findIndex(t=>Number(priceRsiDate(t).slice(0,4)) === year);
      const snapped = end > 0 ? {start:stops[end-1],end:stops[end]} : snapRebalanceWindow([stops],next,'resize',next);
      Object.assign(next,clampDividendPriceRsiView(payload.data.points,snapped));
      const current = cache.get(element)?.view;
      if (current?.start === next.start && current.end === next.end && selectionFor(element).year === year) return;
    }
    if (next.zoomed) priceRsiViews.set(payload.key, next); else priceRsiViews.delete(payload.key);
    const selection = selectionFor(element);
    if (payload.data.enhancementCycle) selection.manualRange = true;
    selection.year = year;
    selection.cycles = view.cycles === true;
    selection.page = 0;
    for (const key of ['pinned', 'anchor']) if (selection[key] && (priceRsiStamp(selection[key]) < next.start || priceRsiStamp(selection[key]) > next.end)) selection[key] = null;
    draw(element, true);
  };
  const zoom = (element, action, anchor, factor) => {
    const payload = payloadFor(element), selection = selectionFor(element);
    const view = clampDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key));
    const date = selection.pinned ?? selection.anchor;
    if (anchor === undefined) anchor = date ? (priceRsiStamp(date) - view.start) / (view.end - view.start) : .5;
    if (payload.data.cycleStops && action !== 'reset') {
      const stops = payload.data.cycleStops, current = cache.get(element).view;
      const start = stops.indexOf(current.start), length = stops.indexOf(current.end)-start;
      const count = Math.max(1,Math.min(stops.length-1,length + (action === 'in' ? -1 : 1)));
      const i = Math.max(0,Math.min(stops.length-1-count,start + Math.round((length-count)*Math.max(0,Math.min(1,anchor)))));
      setView(element,{start:stops[i],end:stops[i+count]});
      return;
    }
    setView(element, zoomDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key), action, anchor, factor));
  };
  const markerAt = (event, element) => {
    const direct = event.target.closest('[data-price-rsi-date],[data-price-bollinger-date]');
    if (direct) return direct.dataset.priceRsiDate ?? direct.dataset.priceBollingerDate;
    let nearest = null, distance = 18;
    for (const marker of element.querySelectorAll('[data-price-rsi-date],[data-price-bollinger-date],[data-price-macd-date]')) {
      const rect = marker.getBoundingClientRect();
      const delta = Math.hypot(event.clientX - rect.x - rect.width / 2, event.clientY - rect.y - rect.height / 2);
      if (delta < distance) { distance = delta; nearest = marker.dataset.priceRsiDate ?? marker.dataset.priceBollingerDate ?? marker.dataset.priceMacdDate; }
    }
    return nearest;
  };
  const dateAt = (event, element) => {
    const marker = markerAt(event, element);
    if (marker) return marker;
    const { payload, width, view } = cache.get(element), left = payload.unit === '元' ? 42 : 54;
    const right = payload.data.showEnhancementReturn ? enhancementRightMargin : 14;
    const ratio = Math.max(0, Math.min(1, (event.clientX - element.getBoundingClientRect().left - left) / (width - left - right)));
    const time = view.start + (view.end - view.start) * ratio;
    const points = payload.data.points;
    let lo = 0, hi = points.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (priceRsiStamp(points[mid].date) < time) lo = mid + 1;
      else hi = mid;
    }
    let nearest = null, distance = Infinity;
    for (const point of [points[lo - 1], points[lo]]) {
      if (!point) continue;
      const stamp = priceRsiStamp(point.date);
      if (stamp >= view.start && stamp <= view.end && Math.abs(stamp - time) < distance) {
        nearest = point.date;
        distance = Math.abs(stamp - time);
      }
    }
    return nearest;
  };
  const resize = new win.ResizeObserver(entries => entries.forEach(({ target }) => draw(target)));
  const scan = () => {
    for (const element of registered) if (!element.isConnected) { resize.unobserve(element); registered.delete(element); }
    document.querySelectorAll('[data-dividend-price-rsi]').forEach(element => {
      if (registered.has(element)) return;
      if (element.closest('[data-ndx-backtest-result],[data-dt-backtest-result]')) {
        const {key} = payloadFor(element);
        priceRsiViews.delete(key);
        priceRsiSelections.delete(key);
      }
      registered.add(element); resize.observe(element); draw(element);
    });
  };
  new win.MutationObserver(records => {
    if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1
      && (node.matches?.('[data-dividend-price-rsi]') || node.querySelector?.('[data-dividend-price-rsi]'))))) scan();
  }).observe(document.body, { childList: true, subtree: true });
  scan();
  document.addEventListener('change', event => {
    const picker = event.target.closest('[data-price-rsi-year]');
    if (!picker || !picker.value) return;
    const element = picker.closest('.dividend-price-rsi').querySelector('[data-dividend-price-rsi]');
    const year = Number(picker.value);
    setView(element, yearDividendPriceRsiView(payloadFor(element).data.points, year), year);
  });
  let suppressClick = false;
  document.addEventListener('click', event => {
    const card = event.target.closest('.dividend-price-rsi'), plot = card?.querySelector('[data-dividend-price-rsi]');
    if (!plot) return;
    const selection = selectionFor(plot);
    const strategy = event.target.closest('[data-ndx-line]');
    if (strategy) {
      strategy.setAttribute('aria-pressed',String(strategy.getAttribute('aria-pressed') !== 'true'));
      draw(plot,true);
      return;
    }
    const toggle = event.target.closest('[data-price-rsi-toggle]');
    if (toggle) {
      const key = toggle.dataset.priceRsiToggle;
      selection.rsiVisibility ??= {};
      selection.rsiVisibility[key] = selection.rsiVisibility[key] === false;
      draw(plot, true);
      return;
    }
    const locate = event.target.closest('[data-price-rsi-locate]');
    if (locate) {
      const previousPage = selection.page;
      const date = locate.dataset.priceRsiLocate;
      selection.pinned = selection.anchor = date;
      setView(plot, focusDividendPriceRsiView(payloadFor(plot).data.points, selection.pinned));
      if (selection.scope === 'all') { selection.page = previousPage; updateDetails(plot); }
      plot.scrollIntoView({ block: 'center', behavior: 'instant' });
      plot.querySelector('svg').focus({ preventScroll: true });
      return;
    }
    if (event.target.closest('[data-price-rsi-unpin]')) {
      selection.pinned = null; selection.anchor = null;
      draw(plot, true);
      plot.querySelector('svg').focus({ preventScroll: true });
      return;
    }
    const category = event.target.closest('[data-price-rsi-category]'), scope = event.target.closest('[data-price-rsi-scope]'), page = event.target.closest('[data-price-rsi-page]');
    if (category || scope || page || event.target.closest('[data-price-rsi-clear-filter]')) {
      if (category) selection.category = selection.category === category.dataset.priceRsiCategory ? 'all' : category.dataset.priceRsiCategory;
      else if (scope) selection.scope = scope.dataset.priceRsiScope;
      else if (!page) selection.category = 'all';
      selection.page = page ? selection.page + (page.dataset.priceRsiPage === 'next' ? 1 : -1) : 0;
      updateDetails(plot);
      return;
    }
    if (event.target.closest('.price-rsi-svg')) {
      if (suppressClick) { suppressClick = false; return; }
      const svg = plot.querySelector('svg');
      const selectDay = ['temperature','investment-returns','investment-units','market-comparison','dividend-monthly-investment'].includes(payloadFor(plot).data.signalProfile);
      const activeIndex = selectDay ? svg.querySelector('.chart-readout-overlay')?.dataset.readoutIndex : undefined;
      const readouts = JSON.parse(svg.dataset.chartReadout ?? '[]');
      const selected = readouts[activeIndex];
      const date = selectDay ? selected?.label.slice(0,10) ?? dateAt(event,plot) : markerAt(event,plot);
      if (date) {
        selection.pinned = selection.anchor = date;
        const point = selected ?? readouts.find(p => p.label.startsWith(date));
        svg.querySelector('.price-rsi-pinned')?.remove();
        if (point) svg.insertAdjacentHTML('beforeend', `<g class="price-rsi-pinned" aria-hidden="true"><line x1="${point.x}" x2="${point.x}" y1="${svg.dataset.readoutTop}" y2="${svg.dataset.readoutBottom}"/><circle cx="${point.x}" cy="${point.y}" r="10"/></g>`);
        updateAnchor(plot); updateDetails(plot);
      }
      return;
    }
    const preset = event.target.closest('[data-price-rsi-range]');
    if (preset) {
      const element = preset.closest('.dividend-price-rsi').querySelector('[data-dividend-price-rsi]');
      setView(element, presetDividendPriceRsiView(payloadFor(element).data.points, Number(preset.dataset.priceRsiRange)));
      return;
    }
    const button = event.target.closest('[data-price-rsi-zoom]');
    if (button && !button.disabled) zoom(button.closest('.dividend-price-rsi').querySelector('[data-dividend-price-rsi]'), button.dataset.priceRsiZoom);
  });
  document.addEventListener('wheel', event => {
    const svg = event.target.closest('.price-rsi-svg'), element = svg?.closest('[data-dividend-price-rsi]');
    if (!element || !event.deltaY) return;
    event.preventDefault();
    const selection = selectionFor(element);
    if (!selection.pinned && (!selection.anchor || selection.pointerX !== event.clientX || selection.pointerY !== event.clientY)) {
      selection.anchor = dateAt(event, element);
      selection.pointerX = event.clientX; selection.pointerY = event.clientY;
    }
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1);
    zoom(element, event.deltaY < 0 ? 'in' : 'out', undefined, Math.exp(Math.max(-100, Math.min(100, delta)) * .002));
  }, { passive: false });
  document.addEventListener('dblclick', event => {
    const element = event.target.closest('.price-rsi-svg')?.closest('[data-dividend-price-rsi]');
    if (element) { event.preventDefault(); zoom(element, 'reset'); }
  });
  document.addEventListener('keydown', event => {
    const brush = event.target.closest('[data-price-rsi-brush]');
    if (brush && ['ArrowLeft','ArrowRight','PageUp','PageDown','Home','End','Escape'].includes(event.key)) {
      event.preventDefault();
      const element = brush.closest('.dividend-price-rsi').querySelector('[data-dividend-price-rsi]');
      const { payload, view } = cache.get(element), edge = brush.dataset.priceRsiBrush;
      if (event.key === 'Escape') { zoom(element, 'reset'); return; }
      const direction = ['ArrowLeft','PageDown'].includes(event.key) ? -1 : 1;
      const stops = payload.data.cycleStops;
      if (stops) {
        const start = stops.indexOf(view.start), end = stops.indexOf(view.end);
        const advance = i => event.key === 'Home' ? 0 : event.key === 'End' ? stops.length-1 : i+direction;
        const i = edge === 'end' ? start : Math.max(0,Math.min(edge === 'move' ? stops.length-1-(end-start) : end-1,advance(start)));
        const j = edge === 'move' ? i+end-start : edge === 'start' ? end : Math.max(start+1,Math.min(stops.length-1,advance(end)));
        setView(element,{start:stops[i],end:stops[j]});
        return;
      }
      const step = (event.key.startsWith('Page') ? 30 : event.shiftKey || edge === 'move' ? 7 : 1) * priceRsiDay;
      const value = edge === 'end' ? view.end : view.start;
      const target = event.key === 'Home' ? view.first : event.key === 'End' ? view.last : value + direction * step;
      setView(element, edge === 'move' ? { start: target, end: target + view.end - view.start }
        : resizeDividendPriceRsiView(payload.data.points, view, edge, target));
      return;
    }
    const element = event.target.closest('.price-rsi-svg')?.closest('[data-dividend-price-rsi]');
    if (element && ['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
      const overlay = element.querySelector('.chart-readout-overlay line');
      const { view, width, payload } = cache.get(element), left = payload.unit === '元' ? 42 : 54;
      if (overlay && !selectionFor(element).pinned) {
        const right = payload.data.showEnhancementReturn ? enhancementRightMargin : 14;
        const time = view.start + (Number(overlay.getAttribute('x1')) - left) / (width - left - right) * (view.end - view.start);
        selectionFor(element).anchor = priceRsiDate(Math.round(time / priceRsiDay) * priceRsiDay);
        updateAnchor(element);
      }
    }
    const action = { '+': 'in', '=': 'in', '-': 'out', '−': 'out', Escape: 'reset' }[event.key];
    if (element && action) { event.preventDefault(); zoom(element, action); }
  });
  let drag = null;
  document.addEventListener('pointerdown', event => {
    suppressClick = false;
    const navigator = event.target.closest('[data-price-rsi-navigator]');
    if (navigator && event.button === 0 && event.isPrimary) {
      const element = navigator.closest('.dividend-price-rsi').querySelector('[data-dividend-price-rsi]');
      let state = cache.get(element);
      if (!state) return;
      const brush = event.target.closest('[data-price-rsi-brush]');
      const mode = brush?.dataset.priceRsiBrush ?? 'move', rect = navigator.getBoundingClientRect();
      if (!brush) {
        const center = state.view.first + Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * (state.view.last - state.view.first);
        const span = state.view.end - state.view.start;
        setView(element, { start: center - span / 2, end: center + span / 2 });
        state = cache.get(element);
      }
      (brush ?? navigator.querySelector('[data-price-rsi-brush="move"]')).focus({ preventScroll: true });
      navigator.setPointerCapture(event.pointerId);
      drag = { ...state, element, capture: navigator, mode, id: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width, moved: false };
      event.preventDefault();
      return;
    }
    const element = event.target.closest('.price-rsi-svg')?.closest('[data-dividend-price-rsi]');
    const state = element && cache.get(element);
    if (!state?.view.zoomed || event.button !== 0 || !event.isPrimary) return;
    drag = { element, capture: element, mode: 'plot', id: event.pointerId, x: event.clientX, y: event.clientY, ...state, moved: false };
  });
  document.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) {
      const element = event.target.closest('.price-rsi-svg')?.closest('[data-dividend-price-rsi]');
      if (element && cache.has(element)) {
        const selection = selectionFor(element);
        const marker = markerAt(event, element);
        // Keep the inspected marker when the pointer crosses the plot on its way to zoom controls.
        if (marker || !selection.anchor || payloadFor(element).data.signalProfile === 'temperature' && !selection.pinned) {
          selection.anchor = marker ?? dateAt(event, element);
          selection.pointerX = event.clientX; selection.pointerY = event.clientY;
        }
        updateAnchor(element);
      }
      return;
    }
    if (!drag.element.isConnected) { drag = null; return; }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 4 || drag.mode === 'plot' && Math.abs(dx) < Math.abs(dy)) return;
      drag.moved = true;
      // Capture the stable plot container: its SVG is replaced as the range moves.
      drag.capture.setPointerCapture(event.pointerId);
      drag.element.classList.add('is-dragging');
    }
    event.preventDefault();
    event.stopPropagation();
    const overview = drag.mode !== 'plot';
    const right = drag.payload.data.showEnhancementReturn ? enhancementRightMargin : 14;
    const shift = overview ? dx / drag.width * (drag.view.last - drag.view.first)
      : -dx / (drag.width - (drag.payload.unit === '元' ? 42 : 54) - right) * (drag.view.end - drag.view.start);
    const requested = drag.mode === 'start' || drag.mode === 'end'
      ? resizeDividendPriceRsiView(drag.payload.data.points,drag.view,drag.mode,drag.view[drag.mode]+shift)
      : {start:drag.view.start+shift,end:drag.view.end+shift};
    if (drag.payload.data.signalProfile === 'investment-returns' && drag.payload.data.replayPlans) {
      drag.runs ??= drag.payload.data.cycleStops ? [drag.payload.data.cycleStops] : completeRebalanceRuns(drag.payload.data.points);
      const snapped = snapRebalanceWindow(drag.runs,requested,drag.mode,drag.view);
      if (!snapped) {
        drag.element.closest('.investment-window').querySelector('[data-price-rsi-anchor]').textContent = '行情不足一个完整再平衡周期';
        return;
      }
      const current = cache.get(drag.element).view;
      if (!current.cycles || current.start !== snapped.start || current.end !== snapped.end) setView(drag.element,{...snapped,cycles:true});
    } else setView(drag.element,requested);
  }, { capture: true, passive: false });
  const stopDrag = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const previous = drag;
    suppressClick = previous.moved;
    drag = null;
    previous.element.classList.remove('is-dragging');
    if (previous.capture.hasPointerCapture(previous.id)) previous.capture.releasePointerCapture(previous.id);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(type, stopDrag);
}
