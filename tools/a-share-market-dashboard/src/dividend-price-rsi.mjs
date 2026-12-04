import { nasdaqTradingDay } from './nasdaq-trading-calendar.mjs';
import { DIVIDEND_TEMPERATURE_BANDS, dividendRsiSeries } from './dividend-temperature.mjs';
import { mergeDividendIndexHistory, DIVIDEND_BOLLINGER_PERIOD, DIVIDEND_BOLLINGER_MULTIPLIER } from './dividend-bollinger.mjs';
import { cnTradingDay } from './cn-trading-calendar.mjs';
import { chartReadoutAttributes } from './chart-readout.mjs';
import { calculateDividendExitPreview } from './dividend-exit-preview.mjs';

const priceRsiEscape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const priceRsiDay = 86400000;
const priceRsiDate = time => new Date(time).toISOString().slice(0, 10);
const priceRsiStamp = date => Date.parse(`${date}T00:00:00Z`);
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
const priceRsiCategoriesFor = data => data.isNdx ? ndxCategories : data?.signalProfile === 'qqq' ? priceRsiQqqCategories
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

function priceRsiTrianglePath(x, y, pointsUp) {
  const tipOffset = pointsUp ? -7 : 7;
  const baseY = y - tipOffset * .65;
  return `M${x - 7},${baseY} L${x + 7},${baseY} L${x},${y + tipOffset} Z`;
}

function priceRsiSymbol({ key, shape }, event) {
  if (shape === 'ring') return '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle class="price-macd-ring" cx="8" cy="8" r="5"/></svg>';
  const triangle = (x, pointsUp) => `<path class="price-rsi-marker is-${key}" d="${priceRsiTrianglePath(x, 8, pointsUp)}"/>`;
  if (!event && (key === ndxMiddleCategory.key || key === 'pullback-82')) {
    return `<svg viewBox="0 0 32 16" width="32" height="16" aria-hidden="true">${triangle(8, true)}${triangle(24, false)}</svg>`;
  }
  const pointsUp = event?.middleAction === '上穿' || event?.direction === 'up'
    || key.startsWith('up') || ['watch-80', 'exit-80', 'macd-death'].includes(key);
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
  const body = `<div class="price-rsi-section-heading">${data.isNdx ? '' : '<h4>触发明细</h4>'}<div class="price-rsi-detail-scope" role="group" aria-label="统计与明细时间范围"><button type="button" data-price-rsi-scope="view" aria-pressed="true">当前区间</button><button type="button" data-price-rsi-scope="all" aria-pressed="false">全部历史</button></div></div>
    <div class="price-rsi-statistics" role="group" aria-label="信号分类统计"><p class="price-rsi-statistics-heading"><span>分类统计（次）</span><span data-price-rsi-stat-scope>当前区间</span></p><div class="price-rsi-stats">${summary.categories.map(category => `<button type="button" data-price-rsi-category="${category.key}" aria-pressed="false" aria-label="筛选${category.label}明细"><span>${priceRsiSymbol(category)}${category.label}</span><strong data-price-rsi-count="${category.key}">${category.count}</strong></button>`).join('')}</div></div>
    <p class="price-rsi-detail-summary"><span data-price-rsi-detail-summary aria-live="polite">${dates.length} 个日期 · ${summary.events.length} 个信号 · 日期由近到远</span><button type="button" data-price-rsi-clear-filter hidden>清除类别筛选</button></p>
    <div class="price-rsi-detail-table"><table><caption>点击日期，查看该触发点前后约45天</caption><thead><tr><th scope="col">触发日期</th><th scope="col">信号类别</th><th scope="col">收盘价</th><th scope="col">触发数据</th></tr></thead><tbody data-price-rsi-detail-rows>${priceRsiDetailRows(dates.slice(0, priceRsiPageSize), { ...payload, data })}</tbody></table></div>
    <p class="price-rsi-detail-empty" data-price-rsi-detail-empty ${summary.events.length ? 'hidden' : ''}>当前范围内没有此类触发记录。可切换全部历史或清除类别筛选。</p>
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
  const end = new Date(full.last), year = end.getUTCFullYear(), month = end.getUTCMonth() - months;
  const day = Math.min(end.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return clampDividendPriceRsiView(points, { start: Date.UTC(year, month, day), end: full.last });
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
  const macd = isQqq ? calculateQqqWeeklyMacd(weekly, tradingDay) : null;
  const dynamicMonthly = priceRsiDailyMonthly(points, monthly, isQqq
    ? { direction: 'down', threshold: 39 } : { direction: 'up', threshold: 80 }, tradingDay, isNdx);
  const lowerBand = isQqq ? { touches: [], incomplete: false } : priceRsiLowerTouches(points, weekly);
  const signals = [...dynamicMonthly.signals];
  if (isNdx) signals.push(...calculateNdxRsiPullbacks(dynamicMonthly.series));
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

export function renderDividendPriceRsiSvg(data, { width = 640, unit = '点', decimals = 2, view, pinned, rsiVisibility = {}, visiblePoints } = {}) {
  if (data.points.length < 2) return '';
  width = Math.max(240, width);
  const height = width < 430 ? 320 : 370;
  const temperature = data.signalProfile === 'temperature';
  const showRsi = !temperature && data.signalProfile !== 'qqq' && (rsiVisibility.week !== false || rsiVisibility.month !== false);
  const left = unit === '元' ? 42 : 54, right = showRsi ? 42 : 14, top = 26, bottom = data.showBandStrip ? 54 : 34;
  const range = clampDividendPriceRsiView(data.points, view);
  const first = range.start, last = range.end;
  const points = visiblePoints ?? visibleChartPoints(data, range);
  const returnSeries = chartReturnSeries(data);
  if (returnSeries) return dailyReturnSvg(points,range,width,height,pinned,returnSeries);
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
  const readouts = points.map(p => {
    if (temperature || data.temperatureLine) {
      const band = DIVIDEND_TEMPERATURE_BANDS[p.band];
      const score = band ? band.name + ' · ' + p.score.toFixed(2) + ' 分' : '温度样本不足';
      const heading = data.temperatureLine ? priceRsiPointLabel(p, byDate.get(p.date) ?? [], unit, decimals)
        : p.date + ' · ' + p.close.toFixed(decimals) + ' ' + unit;
      const lines = [heading, score];
      if (data.showTradeDays && p.tradeSignal) {
        const {rsi, previousRsi, decline, maPeriod, average} = p.tradeSignal;
        lines.push(`交易规则触发 · 月线 RSI(6) ${previousRsi.toFixed(2)} → ${rsi.toFixed(2)}`,
          `距波段高点跌幅 ${decline.toFixed(2)}% · MA${maPeriod} ${average.toFixed(decimals)} 点`);
        if (Number.isFinite(p.tradeSignal.vxnClose)) lines.push('VXN 收盘 ' + p.tradeSignal.vxnClose.toFixed(2) + ' 点');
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
  const grid = [];
  for (let i = 0; i <= Math.round((yMax - yMin) / step); i++) {
    const value = yMin + i * step, py = y(value);
    grid.push(`<line x1="${left}" x2="${width - right}" y1="${py}" y2="${py}" class="price-rsi-grid"/><text x="${left - 8}" y="${py + 4}" text-anchor="end">${value.toFixed(Math.max(0, -Math.floor(Math.log10(step))))}</text>`);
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
      : signal.category === 'monthly-middle' && data.signals.some(other => other !== signal && other.date === signal.date && visibleSignal(other));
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
  const tradeRings = data.showTradeDays ? points.map((p, i) => p.tradeSignal
    ? `<circle class="ndx-trade-ring" cx="${readouts[i].x}" cy="${readouts[i].y}" r="3.5" data-trade-date="${p.date}" data-chart-readout-index="${i}"/>` : '').join('') : '';
  const selected = points.find(point => point.date === pinned);
  const selection = selected ? `<g class="price-rsi-pinned" aria-hidden="true"><line x1="${x(pinned)}" x2="${x(pinned)}" y1="${top}" y2="${height - bottom}"/><circle cx="${x(pinned)}" cy="${y(selected.close)}" r="10"/></g>` : '';
  return `<svg class="price-rsi-svg${range.zoomed ? ' is-zoomed' : ''}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="价格走势，${showRsi ? `${rsiSeries.map(series => series.label).join('、')}折线使用右轴0至100；` : ''}${temperature ? (unit === '元' ? 'ETF 每日收盘与温度评分' : 'NDX 每日收盘与温度评分') : data.isNdx ? (ndxCategories.filter(({key}) => rsiVisibility[key] !== false).map(({label}) => label).join('、') || '仅显示指数') : data.signalProfile === 'qqq' ? '深红色倒三角标记月线RSI(6)动态下穿39，按日收盘确认；黄色实心倒三角标记周线MACD(6,13,5)零轴下金叉买入；绿色实心正三角标记周线MACD(6,13,5)零轴上死叉卖出' : '周线RSI(6)下穿30、25、20；空心绿色正三角为高位观察，实心深绿色正三角为首次收盘低于80的转弱确认候选；红色空心圆点标记日收盘触及周线布林下轨'}；左右方向键查看每日价格，+或-缩放，Escape恢复全貌" ${chartReadoutAttributes(readouts, top, height - bottom)}>
    <text x="${left}" y="13">${unit === '元' ? '价格 / 元' : '指数 / 点'}</text>${grid.join('')}${ticks.join('')}${rsiAxis}
    <svg x="${left}" y="${top - 4}" width="${width-left-right}" height="${height-top-bottom+8}" viewBox="${left} ${top - 4} ${width-left-right} ${height-top-bottom+8}" overflow="hidden">${rsiLines}</svg>
    ${data.showBandStrip ? temperatureBandStrip(points, readouts, left, height - bottom + 10) : ''}${priceLine}${!temperature && points.length === 1 ? `<circle cx="${x(points[0].date)}" cy="${y(points[0].close)}" r="2" class="price-rsi-single"/>` : ''}${tradeRings}${selection}${circles}${markers}</svg>`;
}

function priceRsiQqqMethod(data, options) {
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

export const qqqInvestmentUnitsByBand = Object.freeze({冷:3, 凉:2, 平:1, 温:0.5, 热:9});

export function summarizeColdTemperature(points, first, last, unitsByBand = qqqInvestmentUnitsByBand) {
  const years = new Map(), ranges = [];
  let active;
  for (const point of points) {
    if (point.date < first) continue;
    if (point.date > last) break;
    const year = point.date.slice(0, 4);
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

function qqqInvestmentDays(points, unitsByBand) {
  const allowSales = Object.values(unitsByBand).some(units => units < 0);
  let indexShares = 0, cash = 0, accountShares = 0;
  return points.map((point,i) => {
    const previousBand = i > 0 && !point.gap ? DIVIDEND_TEMPERATURE_BANDS[points[i - 1].band] : null;
    const day = {date:point.date, stamp:priceRsiStamp(point.date), close:point.close,
      temperature:previousBand ? unitsByBand[previousBand.name] : 0, fixed:i > 0 ? 1 : 0};
    if (allowSales) {
      const marketValue = indexShares * day.close;
      const trade = Math.max(day.temperature, -marketValue);
      // Value each account unit before today's trade. Internal sales and cash
      // reinvestment change the allocation, while XIRR uses only outside deposits.
      day.temperatureClose = accountShares > 0
        ? (marketValue + cash) / accountShares : day.close;
      day.temperatureTrade = trade;
      day.temperature = Math.max(0, trade - cash);
      cash = Math.max(0, cash - trade);
      accountShares += day.temperature / day.temperatureClose;
      indexShares = (marketValue + trade) / day.close;
    }
    return day;
  });
}

function investmentPeriodReturn(periodDays,key) {
  const firstFunded = periodDays.find(row => row[key] > 0);
  if (!firstFunded) return null;
  const duration = (periodDays.at(-1).stamp - firstFunded.stamp) / (365 * priceRsiDay);
  return qqqPurchaseXirr(periodDays,key,duration).rate;
}

export function qqqInvestmentReturns(points, unitsByBand = qqqInvestmentUnitsByBand) {
  const byYear = new Map(), daily = [];
  const days = [];
  const accounts = Object.fromEntries(dailyReturnSeries.map(({key}) =>
    [key,{shares:0,invested:0,annualized:null}]));
  const annualAccounts = [];
  let opening;
  for (const [i,day] of qqqInvestmentDays(points,unitsByBand).entries()) {
    const point = points[i];
    const year = point.date.slice(0,4);
    if (!byYear.has(year)) {
      byYear.set(year, []);
      const previous = days.at(-1);
      opening = previous && {...previous, temperature:accounts.temperature.shares * (previous.temperatureClose ?? previous.close),
        fixed:accounts.fixed.shares * previous.close};
    }
    const cohort = byYear.get(year);
    cohort.push(day);
    const cumulative = {}, annualized = {};
    for (const {key} of dailyReturnSeries) {
      const account = accounts[key];
      const accountClose = day[key + 'Close'] ?? day.close;
      const valueBeforeDeposit = account.shares * accountClose;
      annualized[key] = accountRateAtClose(days,day,key,account.annualized,valueBeforeDeposit);
      account.annualized = annualized[key];
      account.invested += day[key];
      account.shares += day[key] / accountClose;
      cumulative[key] = account.invested ? (valueBeforeDeposit + day[key] - account.invested) / account.invested : null;
    }
    daily.push({date:day.date, gap:Boolean(point.gap || cohort.length === 1), marketGap:Boolean(point.gap), cumulative, annualized,
      temperature:qqqPurchaseXirr(cohort,'temperature').rate, fixed:qqqPurchaseXirr(cohort,'fixed').rate});
    days.push(day);
    if (points[i+1]?.date.slice(0,4) !== year) {
      const periodDays = opening ? [opening,...cohort] : cohort;
      const period = {};
      for (const {key} of dailyReturnSeries) {
        period[key] = investmentPeriodReturn(periodDays,key);
      }
      const bought = {temperature:0,fixed:0}, sold = {temperature:0,fixed:0}, deposits = {temperature:0,fixed:0};
      for (const session of cohort) {
        const trade = session.temperatureTrade ?? session.temperature;
        bought.temperature += Math.max(0,trade);
        sold.temperature += Math.max(0,-trade);
        deposits.temperature += session.temperature;
        bought.fixed += session.fixed;
      }
      deposits.fixed = bought.fixed;
      annualAccounts.push({date:day.date, period,cumulative,annualized,bought,sold,deposits});
    }
  }
  const compare = rows => ({temperature:qqqPurchaseXirr(rows,'temperature'), fixed:qqqPurchaseXirr(rows,'fixed')});
  return {daily, annualAccounts:annualAccounts.reverse(), full:compare(days), annual:[...byYear].reverse().map(([year,rows]) => ({
    year,...compare(rows),netTemperatureTrade:rows.reduce((sum, day) => sum + (day.temperatureTrade ?? day.temperature),0)
  }))};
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
  return ` style="--series-color:${color};--series-dash:6 3;--legend-stroke:dashed"`;
}

const investmentUnitNumber = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});

export function renderInvestmentOverview(points,profiles,key,ratioYear) {
  if (points.length < 2) return '<p>有效日收盘不足两条，暂不能计算收益率。</p>';
  const cumulative = points.map(p => ({date:p.date,gap:Boolean(p.gap)}));
  const series = [], rows = [];
  const tradeTotals = {};
  const annual = new Map();
  function addSeries(days,amountKey,lineKey,label,name) {
    let shares = 0, invested = 0;
    const bought = [0], sold = [0];
    let yearStart = 0, opening, yearDeposits = 0;
    days.forEach((day,i) => {
      const close = day[amountKey + 'Close'] ?? day.close;
      const amount = day[amountKey];
      const trade = day[amountKey + 'Trade'] ?? amount;
      bought.push(bought[i] + Math.max(0,trade));
      sold.push(sold[i] + Math.max(0,-trade));
      const before = shares * close;
      shares += amount / close;
      invested += amount;
      yearDeposits += amount;
      cumulative[i][lineKey] = invested ? (before + amount - invested) / invested : null;
      if (day.date.slice(0,4) !== days[i+1]?.date.slice(0,4)) {
        const periodDays = days.slice(yearStart,i+1);
        if (opening) periodDays.unshift(opening);
        if (!annual.has(day.date)) annual.set(day.date,{date:day.date,period:{},units:{},deposits:{}});
        const year = annual.get(day.date);
        year.period[lineKey] = investmentPeriodReturn(periodDays,amountKey);
        year.units[lineKey] = (bought[i+1] - bought[yearStart]) - (sold[i+1] - sold[yearStart]);
        opening = {...day,[amountKey]:shares * close};
        year.deposits[lineKey] = yearDeposits;
        yearDeposits = 0;
        yearStart = i+1;
      }
    });
    tradeTotals[lineKey] = {bought,sold};
    series.push({key:lineKey,label});
    const escaped = priceRsiEscape(label);
    const heading = name === null ? escaped : `<button type="button" data-show-investment-profile="${priceRsiEscape(name)}">${escaped}</button>`;
    rows.push(`<tr data-investment-series="${lineKey}"><th scope="row">${heading}</th><td>${qqqReturnPercent(cumulative.at(-1)[lineKey])}</td><td>${qqqReturnPercent(qqqPurchaseXirr(days,amountKey).rate)}</td><td data-units-bought>${investmentUnitNumber.format(bought.at(-1))}</td><td data-units-sold>${investmentUnitNumber.format(sold.at(-1))}</td></tr>`);
  }
  let firstDays;
  profiles.forEach(({name,units,label},i) => {
    const days = qqqInvestmentDays(points,units);
    firstDays ??= days;
    addSeries(days,'temperature',name ? 'plan'+i : 'temperature',label || name || '当前日定投',name);
  });
  addSeries(firstDays ?? qqqInvestmentDays(points,qqqInvestmentUnitsByBand),'fixed','fixed','每日 1 份',null);
  const legend = series.map(({key,label}) => `<span class="${key}"${investmentLineStyle(key)}>${priceRsiEscape(label)}${cumulative.at(-1)[key] === null ? '（无投入）' : ''}</span>`).join('');
  return `<figure class="qqq-return-chart dividend-price-rsi is-qqq"><figcaption>账户累计收益率走势</figcaption>
    <div class="return-legend">${legend}</div>
    ${renderPriceHistoryViewport({points:cumulative,signalProfile:'investment-returns',series,tradeTotals},{key:key+'-returns',unit:'%',compact:true})}</figure>
    <div class="ndx-cold-ranges qqq-profile-comparison"><div class="ndx-cold-scroll" role="region" aria-label="策略收益与区间份额" tabindex="0"><table>
    <caption>日定投方案收益对比 · 截至 ${points.at(-1).date}<small>份额统计区间 <span data-investment-window>${points[0].date} — ${points.at(-1).date}</span></small></caption>
    <thead><tr><th scope="col">查看年度明细</th><th scope="col">累计收益率</th><th scope="col">全区间年化（XIRR）</th><th scope="col">区间投入（份）</th><th scope="col">区间减仓（份）</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div></div>
    ${renderAnnualReturnBars([...annual.values()],series)}
    ${renderInvestmentRatios([...annual.values()],series,ratioYear)}`;
}

function chartReturnSeries(data) {
  if (data.signalProfile === 'market-comparison') return marketComparisonSeries;
  return data.signalProfile === 'investment-returns' ? data.series ?? investmentSeries(data.investmentName) : null;
}

function returnAxisTicks(points, includeZero = false, series = dailyReturnSeries) {
  let low = includeZero ? 0 : Infinity, high = includeZero ? 0 : -Infinity;
  for (const point of points) for (const {key} of series) {
    const rate = point[key];
    if (Number.isFinite(rate)) { low = Math.min(low,rate); high = Math.max(high,rate); }
  }
  if (!Number.isFinite(low)) low = high = 0;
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
  // Paint saved plans last so their dashes remain visible where a benchmark coincides.
  const ordered = [...series.filter(s => !s.key.startsWith('plan')), ...series.filter(s => s.key.startsWith('plan'))];
  return ordered.map(({key}) => {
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

function dailyReturnSvg(points,range,width,height,pinned,series) {
  const left = 54, right = 14, top = 26, bottom = height - 34;
  const x = date => left + (priceRsiStamp(date) - range.start) / (range.end - range.start) * (width - left - right);
  const comparison = series === marketComparisonSeries;
  const axisLabel = comparison ? '较区间起点涨跌幅' : '账户累计收益率';
  const name = series.map(item => item.label).join('与') + '的' + axisLabel;
  const ticks = returnAxisTicks(points,false,series);
  const min = ticks[0], max = ticks.at(-1);
  const y = value => bottom - (value - min) / (max - min) * (bottom - top);
  const grid = ticks.map(t => {
    const percent = t * 100;
    const text = Math.abs(percent) >= 100000 ? percent.toExponential(0) : Number(percent.toFixed(2));
    return `<line class="price-rsi-grid${t === 0 ? ' zero' : ''}" x1="${left}" x2="${width-right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left-6}" y="${y(t)+4}" text-anchor="end">${text}%</text>`;
  });
  const dates = priceRsiDateTicks(range.start,range.end,width,height,left,right,x);
  const readouts = points.map(p => {
    const first = series.find(({key}) => Number.isFinite(p[key]));
    return {x:x(p.date), y:y(first ? p[first.key] : min),
      label:[p.date,...series.map(({key,label}) => label + ' ' + qqqReturnPercent(p[key]))].join('\n')};
  });
  const selected = points.find(p => p.date === pinned);
  const marker = selected ? `<g class="price-rsi-pinned"><line x1="${x(pinned)}" x2="${x(pinned)}" y1="${top}" y2="${bottom}"/></g>` : '';
  const empty = points.every(p => series.every(({key}) => p[key] === null))
    ? `<text x="${width / 2}" y="${height / 2 - 10}" text-anchor="middle">当前区间暂无可计算的收益率</text>` : '';
  return `<svg class="price-rsi-svg${range.zoomed ? ' is-zoomed' : ''}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${priceRsiEscape(name)}" ${chartReadoutAttributes(readouts,top,bottom)}>
    <text x="${left}" y="14">${axisLabel}</text>${grid.join('')}${dates.join('')}${dailyReturnPaths(points,x,y,series)}${marker}${empty}</svg>`;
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

function renderAnnualReturnBars(years,series) {
  const strategies = series.filter(({key}) => key !== 'fixed');
  const left = 56, top = 28, bottom = 196;
  const unitsTop = 236, unitsBottom = 344;
  const groupWidth = Math.max(44,strategies.length * 11 + 14);
  const width = Math.max(640,left + years.length * groupWidth + 8);
  const spacing = (width-left-8) / years.length;
  const center = i => left + (i+.5) * spacing;
  const ticks = returnAxisTicks(years.map(row => row.period),true,series);
  const y = value => bottom - (value - ticks[0]) / (ticks.at(-1) - ticks[0]) * (bottom - top);
  const zero = y(0);
  const grid = ticks.map(tick => `<line class="price-rsi-grid${tick === 0 ? ' zero' : ''}" x1="${left}" x2="${width-8}" y1="${y(tick)}" y2="${y(tick)}"/><text x="${left-6}" y="${y(tick)+4}" text-anchor="end">${Number((tick*100).toFixed(2))}%</text>`);
  const unitTicks = returnAxisTicks(years.map(row=>row.units),true,series);
  const unitY = value => unitsBottom - (value - unitTicks[0]) / (unitTicks.at(-1) - unitTicks[0]) * (unitsBottom - unitsTop);
  const unitZero = unitY(0);
  const unitGrid = unitTicks.map(tick => `<line class="price-rsi-grid" x1="${left}" x2="${width-8}" y1="${unitY(tick)}" y2="${unitY(tick)}"/><text x="${left-6}" y="${unitY(tick)+4}" text-anchor="end">${Number(tick.toPrecision(10))}</text>`);
  const readouts = [];
  const groups = years.map(({date,period,units},i) => {
    const x = center(i);
    readouts.push({x,y:y(period.fixed ?? 0),label:[date,...series.map(({key,label}) =>
      (key === 'fixed' ? '基准 · ' : '') + label + ' ' + qqqReturnPercent(period[key]) +
      ' · 净买入 ' + investmentUnitNumber.format(units[key]) + ' 份')].join('\n')});
    const bars = strategies.map(({key},j) => {
      const rate = period[key];
      const barX = x + (j - strategies.length/2) * 11 + 1;
      const returnBar = rate === null ? '' : `<rect class="return-bar" x="${barX}" y="${Math.min(y(rate),zero)}" width="9" height="${rate === 0 ? 1 : Math.abs(y(rate)-zero)}"/>`;
      return `<g class="${key}"${investmentLineStyle(key)}>${returnBar}<rect class="units-bar" x="${barX}" y="${Math.min(unitY(units[key]),unitZero)}" width="9" height="${Math.abs(unitY(units[key])-unitZero)}"/></g>`;
    });
    return `<g data-chart-readout-index="${i}">${bars.join('')}<text x="${x}" y="366" text-anchor="middle">${date.slice(0,4)}</text></g>`;
  });
  function benchmark(metric,scale) {
    let path = '', dots = '', connected = false;
    years.forEach((year,i) => {
      const value = year[metric].fixed;
      if (!Number.isFinite(value)) { connected = false; return; }
      const x = center(i), cy = scale(value);
      path += (connected ? 'L' : 'M') + x + ',' + cy;
      dots += `<circle cx="${x}" cy="${cy}" r="2.5"/>`;
      connected = true;
    });
    return `<g class="annual-benchmark fixed"><path d="${path}"/>${dots}</g>`;
  }
  return `<figure class="qqq-return-chart qqq-annual-bars"><figcaption>各策略年度收益率与净买入份额</figcaption>
    <div class="return-legend">${strategies.map(({key,label}) => `<span class="${key}"${investmentLineStyle(key)}>${priceRsiEscape(label)}</span>`).join('')}<span class="fixed">基准 · 每日 1 份</span><span>截至 ${years.at(-1).date}</span></div>
    <div class="annual-bars-scroll"><svg role="img" aria-label="各策略年度收益率和净买入份额，虚线为每日一份基准" viewBox="0 0 ${width} 376" style="min-width:${width}px" ${chartReadoutAttributes(readouts,top,unitsBottom)}>
    <text x="${left}" y="14">账户当年收益率（%）</text>${grid.join('')}
    <text x="${left}" y="219">当年实际净买入（份）</text>${unitGrid.join('')}${groups.join('')}${benchmark('period',y)}${benchmark('units',unitY)}</svg></div></figure>`;
}

function renderInvestmentRatioYear(year,strategies) {
  const multiple = (value,base) => {
    const ratio = Number.isFinite(value) && base ? value/base : NaN;
    return Number.isFinite(ratio) ? ratio : null;
  };
  const rows = strategies.map(({key,label}) => ({
    label, rate:year.period[key], funding:year.deposits[key],
    rateRatio:multiple(year.period[key],year.period.fixed),
    fundingRatio:multiple(year.deposits[key],year.deposits.fixed)
  }));
  const ratios = rows.flatMap(row => [row.rateRatio,row.fundingRatio]).filter(Number.isFinite);
  const min = Math.floor(Math.min(0,...ratios)), max = Math.ceil(Math.max(1,...ratios));
  const position = value => 100 * ((value-min)/(max-min));
  function bar(label,ratio,raw,kind) {
    const mark = ratio === null ? '' : `<i class="${kind}" style="left:${position(Math.min(0,ratio))}%;width:${Math.abs(position(ratio)-position(0))}%"></i>`;
    return `<div class="ratio-row"><span>${label}</span><span class="ratio-track" aria-hidden="true">${mark}</span><span class="ratio-reading"><strong>${ratio === null ? '—' : investmentUnitNumber.format(ratio)+'×'}</strong><small>${raw}</small></span></div>`;
  }
  const base = year.period.fixed;
  let note = '';
  if (base === null || base === 0) note = '基线收益率为'+(base === 0 ? '零' : '缺失值')+'，本年收益率倍数无法计算。';
  else if (base < 0) note = '基线当年亏损。同为亏损时，收益率倍数越大表示亏损幅度越大。负倍数表示策略当年盈利。';
  if (!year.deposits.fixed) note += ' 基线当年新增本金为零，资金占用倍数无法计算。';
  return `<p class="ratio-basis">每日 1 份基线 · 截至 ${year.date} · 收益率 ${qqqReturnPercent(base)} · 新增本金 ${investmentUnitNumber.format(year.deposits.fixed)} 份</p>
    ${note ? `<p class="ratio-note">${note}</p>` : ''}
    <div class="ratio-groups" style="--ratio-zero:${position(0)}%;--ratio-base:${position(1)}%">
    ${rows.map(row => `<section><h5>${priceRsiEscape(row.label)}</h5>
      ${bar('资金占用',row.fundingRatio,investmentUnitNumber.format(row.funding)+' 份','ratio-funding')}
      ${bar('收益率',row.rateRatio,qqqReturnPercent(row.rate),'ratio-return')}</section>`).join('')}
    </div>`;
}

function renderInvestmentRatios(years,series,preferredYear) {
  const strategies = series.filter(s => s.key !== 'fixed');
  if (!strategies.length) return '';
  const selected = years.find(row=>row.date.slice(0,4) === preferredYear) ?? years.at(-1);
  return `<figure class="qqq-return-chart investment-ratios" data-ratio-series="${priceRsiEscape(JSON.stringify(strategies))}">
    <div class="qqq-fib-card-head"><figcaption>收益率与资金占用倍数</figcaption>
      <label>年份 <select data-ratio-year aria-label="收益率与资金占用对比年份">${[...years].reverse().map(row=>
        `<option value="${row.date.slice(0,4)}" data-ratios="${priceRsiEscape(JSON.stringify(row))}"${row===selected ? ' selected' : ''}>${row.date.slice(0,4)} 年</option>`).join('')}</select></label></div>
    <p class="ratio-key"><i aria-hidden="true"></i>1× 基线 · 资金占用按当年新增本金计算</p>
    <div data-ratio-result>${renderInvestmentRatioYear(selected,strategies)}</div></figure>`;
}

function renderAnnualAccountReturns(rows,investmentName) {
  const strategy = priceRsiEscape(investmentName || '当前日定投');
  const columns = [
    ['deposits','当年新增本金（份）',investmentUnitNumber.format],
    ['bought','投入份额（份）',investmentUnitNumber.format],
    ['sold','减仓份额（份）',investmentUnitNumber.format],
    ['period','当年收益率',qqqReturnPercent],
    ['cumulative','累计收益率',qqqReturnPercent],
    ['annualized','截至当年年化（XIRR）',qqqReturnPercent]
  ];
  return `<div class="ndx-cold-ranges"><div class="ndx-cold-scroll" role="region" aria-label="年度资金与账户收益" tabindex="0">
    <table class="qqq-account-returns"><caption>年度资金与账户收益（含历年持仓）<small>策略 / 基线：${strategy} / 每日 1 份</small></caption>
    <thead><tr><th scope="col">截至收盘</th>${columns.map(([,label]) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr><th scope="row">${row.date}</th>${columns.map(([key,,format]) =>
      `<td><span>${format(row[key].temperature)}</span><span class="annual-baseline"> / ${format(row[key].fixed)}</span></td>`
    ).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

function renderAverageInvestmentUnits(years) {
  const scored = years.filter(year => year.scored > 0);
  if (!scored.length) return '年均定投份额 —（无可评分年份）';
  const mean = scored.reduce((sum, year) => sum + year.investmentUnits, 0) / scored.length;
  return `年均定投份额 <strong>${mean.toLocaleString('zh-CN',{maximumFractionDigits:2})} 份</strong> · ${scored.length} 个有评分年份`;
}

export function renderTemperatureHistory(points, {title, key, unit, decimals, coverage, showBandStrip = false, showAnnualInvestments = false, investmentUnits, investmentName = '', profiles = [], showTradeDays = false, componentMetrics}) {
  if (points.length < 2) return '<p>有效日收盘不足两条，暂不能绘制回测图。</p>';
  const first = points[0].date, last = points.at(-1).date;
  const missing = points.filter(p => p.band === null).length;

  const gaps = points.slice(1).some(p => p.gap);
  return `<h4>${title}</h4><p>${first} 至 ${last} · ${points.length} 个交易日${coverage ? ' · ' + coverage : ''}${gaps ? ' · 缺失交易日处断线' : ''}</p>
    <div class="ndx-bt-legend">${temperatureLegend()}${showTradeDays ? `<span class="ndx-trade-key">${priceRsiSymbol({shape:'ring'})}交易规则触发</span>` : ''}${missing ? '<span>虚线 · 温度样本不足 ' + missing + ' 天</span>' : ''}</div>
    <div class="dividend-price-rsi is-qqq">${renderPriceHistoryViewport({points, signals:[], signalProfile:'temperature', showBandStrip, showTradeDays, componentMetrics},
      {key, unit, decimals, compact:true})}</div>
      ${showAnnualInvestments ? renderInvestmentOverview(points,profiles.length ? profiles : [{name:investmentName,units:investmentUnits ?? qqqInvestmentUnitsByBand}],key) + renderInvestmentDetail(points,investmentUnits,investmentName) : ''}`;
}

export function renderInvestmentDetail(points,investmentUnits = qqqInvestmentUnitsByBand,investmentName = '') {
  if (points.length < 2) return '';
  const cold = summarizeColdTemperature(points,points[0].date,points.at(-1).date,investmentUnits);
  const returns = qqqInvestmentReturns(points,investmentUnits);
  return `${renderAnnualAccountReturns(returns.annualAccounts,investmentName)}<p class="ndx-investment-average">${renderAverageInvestmentUnits(cold.years)}</p>
        <details class="qqq-fib-notes"><summary>定投收益率计算口径</summary>
          <p>每份为固定金额，按纳指100价格指数收盘点位模拟买入，可持有小数份指数。首日观察，次日起普通方案每个有行情的交易日投入 1 份；温度计方案按前一交易日收盘温区投入，缺评分或交易日断档时跳过本次投入。负份额按固定金额卖出，最多卖出现有持仓。卖出资金留在账户，下次买入优先使用现金。年度触发份额按原信号汇总，实际净买入按成交日统计。</p>
          <p>区间投入和减仓分别合计图表选中区间内实际买入和卖出的份额。投入含卖出资金的再买入，减仓以正数显示。年度明细按成交日归入自然年。新增本金只统计当年从账户外追加的资金，买入时先使用账户中结余的卖出款，包括上年结转的现金。</p>
          <p>账户累计收益率＝（持仓市值＋账户现金－累计外部投入本金）÷累计外部投入本金。账户平均年化按首次投入至估值日的现金流计算 XIRR。整个账户的当年收益率把上年末持仓市值作为期初投入，加上本年逐笔资金，将资金加权年化折回实际持有天数；未完年份截至表中日期。XIRR 按实际投入日期和 365 天折算，仅期末投入或没有投入时显示“—”。结果未计股息、税费、滑点及闲置现金利息。</p></details>`;
}

export function renderPriceHistoryViewport(data, {unit = '点', decimals = 2, key, compact = false}) {
  const returns = chartReturnSeries(data);
  return `<div class="price-rsi-controls" role="group" aria-label="${returns ? '收益率图' : '价格图'}显示范围"><div class="price-rsi-range-buttons">${[[3,'近3月'],[6,'近6月'],[12,'近1年'],[36,'近3年'],[60,'近5年'],[120,'近10年']].map(([months,label]) => `<button type="button" data-price-rsi-range="${months}" aria-pressed="false">${label}</button>`).join('')}<button type="button" data-price-rsi-zoom="reset" aria-pressed="true" disabled>全部</button></div><div class="price-rsi-zoom-buttons"><label class="price-rsi-year">按年<select data-price-rsi-year aria-label="按自然年查看${returns ? '收益率' : '价格'}走势"><option value="" disabled selected>选择年份</option>${[...new Set(data.points.map(point => point.date.slice(0, 4)))].reverse().map(year => `<option value="${year}">${year}年</option>`).join('')}</select></label><button type="button" data-price-rsi-zoom="in">放大</button><button type="button" data-price-rsi-zoom="out" disabled>缩小</button></div></div>
    <p class="price-rsi-window"><output data-price-rsi-window aria-live="polite">${data.points[0].date} — ${data.points.at(-1).date}</output>${compact ? '' : '<span>指向标记滚轮缩放 · 拖动平移 · 双击复原</span>'}</p>
    <div class="price-rsi-anchor"><span data-price-rsi-anchor>${compact ? '' : '点击标记可固定缩放中心'}</span><button type="button" data-price-rsi-unpin hidden>取消固定</button></div>
    <div class="price-rsi-plot" data-dividend-price-rsi="${priceRsiEscape(JSON.stringify({ data, unit, decimals, key }))}">${renderDividendPriceRsiSvg(data, { unit, decimals })}</div>
    ${priceRsiNavigator(data.points, compact, returns)}`;
}

export function renderDividendPriceRsiChart(history = [], options = {}) {
  const data = calculateDividendPriceRsi(history, options);
  if (data.isNdx && options.temperatureHistory) {
    const history = options.temperatureHistory(data.points);
    const byDate = new Map(history.points.map(p => [p.date,p]));
    data.points = data.points.map(p => byDate.get(p.date) ?? {...p, band:null, score:null});
    data.componentMetrics = history.componentMetrics;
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
    ${data.isNdx && options.snapshotDate ? `<p class="price-rsi-note">本地快照 · 截至 ${priceRsiEscape(options.snapshotDate)}</p>` : ''}
    ${status === 'loading' ? '<p class="price-rsi-note" role="status">行情更新中…</p>' : ''}
    <div class="price-rsi-metrics${showYields ? ' has-yields' : ''}"><p class="price-rsi-latest" data-price-rsi-latest role="status"><span>周线 RSI(6)</span><strong data-price-rsi-latest-value>${latestValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(latestNote)}</span></p>
    <p class="price-rsi-latest" data-price-rsi-monthly role="status"><span>月线 RSI(6)</span><strong data-price-rsi-monthly-value>${monthValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(monthNote)}</span></p>
    ${showYields ? priceRsiYieldMetrics(options.csiSignal) : ''}
    </div>
    ${options.csiSignalError ? `<p class="price-rsi-note is-error" data-price-csi-error role="status">${priceRsiEscape(options.csiSignalError)}</p>` : ''}
    ${data.status === 'ready' ? `
    ${data.temperatureLine ? `<div class="ndx-bt-legend"><span>指数 · 综合温度</span>${temperatureLegend()}${data.points.some(p => p.band === null) ? '<span>虚线 · 温度样本不足</span>' : ''}</div>` : ''}
    <div class="price-rsi-legend">${!data.temperatureLine ? `<span><i class="price-rsi-line-key" aria-hidden="true"></i>${unit === '元' ? '价格' : '指数'}</span>` : ''}${!isQqq ? [['week','周线'],['month','月线']].map(([period,label]) => `<button type="button" class="price-rsi-series-toggle" data-price-rsi-toggle="${period}" aria-pressed="true" aria-label="显示${label} RSI(6)折线"><i class="price-rsi-line-key is-${period}" aria-hidden="true"></i>${label} RSI(6) · 右轴 <span data-price-rsi-toggle-status>显示</span></button>`).join('') : ''}${priceRsiCategoriesFor(data).map(category => data.isNdx
      ? `<button type="button" class="price-rsi-series-toggle" data-price-rsi-toggle="${category.key}" aria-label="显示${category.label}标记" aria-pressed="true">${priceRsiSymbol(category)}${category.label}<span data-price-rsi-toggle-status>显示</span></button>`
      : `<span>${priceRsiSymbol(category)}${category.label}</span>`).join('')}</div>
    ${renderPriceHistoryViewport(data, {unit, decimals, key, compact:isQqq})}
    ${priceRsiDashboardDetails(data, { unit, decimals })}`
      : `<p class="price-rsi-note" role="status">${data.status === 'missing' ? '暂无有效收盘价，请刷新行情后重试。' : '有效收盘价不足2条，暂不能绘制价格走势。'}</p>`}
    ${data.incompleteHistory ? '<p class="price-rsi-note" role="status">部分历史周期末收盘价缺失或交易日历未覆盖，对应穿越点暂不确认。</p>' : ''}
    ${data.macdIncomplete ? '<p class="price-rsi-note" role="status">MACD历史存在缺失周或未确认周收盘，缺口后重新积累完整样本。</p>' : ''}
    ${data.monthlyDynamicIncomplete ? '<p class="price-rsi-note" role="status">动态月线RSI历史存在缺失交易日或月末收盘，缺口处不确认穿越；缺失月末后重新积累月线样本。</p>' : ''}
    ${isQqq && data.points.length && !data.macdThrough ? '<p class="price-rsi-note" role="status">周线MACD样本不足，至少需要17个完整周收盘生成读数，再与下一周比较交叉。</p>' : ''}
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
    const scopeLabel = selection.scope === 'all' ? '全部历史' : '当前区间';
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
    const selectedYear = selectionFor(element).year;
    const view = selectedYear ? yearDividendPriceRsiView(payload.data.points, selectedYear)
      : clampDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key));
    if (selectedYear) {
      if (view.zoomed) priceRsiViews.set(payload.key, view); else priceRsiViews.delete(payload.key);
    }
    const focused = element.contains(document.activeElement);
    cache.set(element, { width, payload, view });
    const visiblePoints = visibleChartPoints(payload.data, view);
    element.innerHTML = renderDividendPriceRsiSvg(payload.data, { ...payload, width, view, visiblePoints, pinned: selectionFor(element).pinned, rsiVisibility: selectionFor(element).rsiVisibility });
    Object.assign(element.dataset, { viewStart: String(view.start), viewEnd: String(view.end), zoomed: String(view.zoomed) });
    const card = element.closest('.dividend-price-rsi');
    if (payload.data.tradeTotals) {
      const comparison = card.nextElementSibling;
      if (comparison?.matches('.qqq-profile-comparison')) {
        const start = visiblePoints.length ? payload.data.points.indexOf(visiblePoints[0]) : 0;
        const end = start + visiblePoints.length;
        comparison.querySelector('[data-investment-window]').textContent = `${priceRsiDate(view.start)} — ${priceRsiDate(view.end)}`;
        for (const row of comparison.querySelectorAll('[data-investment-series]')) {
          const {bought,sold} = payload.data.tradeTotals[row.dataset.investmentSeries];
          row.querySelector('[data-units-bought]').textContent = investmentUnitNumber.format(bought[end] - bought[start]);
          row.querySelector('[data-units-sold]').textContent = investmentUnitNumber.format(sold[end] - sold[start]);
        }
      }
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
    card.querySelector('[data-price-rsi-zoom="in"]').disabled = view.end - view.start <= view.minSpan + 1;
    card.querySelector('[data-price-rsi-zoom="out"]').disabled = !view.zoomed;
    card.querySelector('[data-price-rsi-zoom="reset"]').disabled = !view.zoomed;
    card.querySelector('[data-price-rsi-zoom="reset"]').setAttribute('aria-pressed', String(!view.zoomed));
    card.querySelectorAll('[data-price-rsi-range]').forEach(button => {
      const preset = presetDividendPriceRsiView(payload.data.points, Number(button.dataset.priceRsiRange));
      button.setAttribute('aria-pressed', String(view.zoomed && Math.abs(preset.start - view.start) < 1 && Math.abs(preset.end - view.end) < 1));
    });
    card.querySelector('[data-price-rsi-window]').textContent = `${priceRsiDate(view.start)} — ${priceRsiDate(view.end)}`;
    card.querySelector('[data-price-rsi-nav-window]').textContent = `${priceRsiDate(view.start)} — ${priceRsiDate(view.end)}`;
    const navigator = card.querySelector('[data-price-rsi-navigator]'), span = view.last - view.first;
    navigator.style.setProperty('--range-start', `${(view.start - view.first) / span * 100}%`);
    navigator.style.setProperty('--range-end', `${(view.end - view.first) / span * 100}%`);
    navigator.querySelectorAll('[data-price-rsi-brush]').forEach(control => {
      const edge = control.dataset.priceRsiBrush;
      const value = edge === 'end' ? view.end : view.start;
      const min = edge === 'end' ? view.start + view.minSpan : view.first;
      const max = edge === 'start' ? view.end - view.minSpan : edge === 'move' ? view.last - (view.end - view.start) : view.last;
      for (const [name, val] of Object.entries({ valuemin: min, valuemax: max, valuenow: value,
        valuetext: edge === 'move' ? `${priceRsiDate(view.start)} 至 ${priceRsiDate(view.end)}` : priceRsiDate(value) })) control.setAttribute(`aria-${name}`, String(val));
    });
    updateAnchor(element);
    updateDetails(element);
    if (focused) element.querySelector('svg').focus({ preventScroll: true });
  };
  const setView = (element, view, year = null) => {
    const payload = payloadFor(element), next = clampDividendPriceRsiView(payload.data.points, { minSpan: cache.get(element)?.view.minSpan, ...view });
    if (next.zoomed) priceRsiViews.set(payload.key, next); else priceRsiViews.delete(payload.key);
    const selection = selectionFor(element);
    selection.year = year;
    selection.page = 0;
    for (const key of ['pinned', 'anchor']) if (selection[key] && (priceRsiStamp(selection[key]) < next.start || priceRsiStamp(selection[key]) > next.end)) selection[key] = null;
    draw(element, true);
  };
  const zoom = (element, action, anchor, factor) => {
    const payload = payloadFor(element), selection = selectionFor(element);
    const view = clampDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key));
    const date = selection.pinned ?? selection.anchor;
    if (anchor === undefined) anchor = date ? (priceRsiStamp(date) - view.start) / (view.end - view.start) : .5;
    setView(element, zoomDividendPriceRsiView(payload.data.points, priceRsiViews.get(payload.key), action, anchor, factor));
  };
  const markerAt = (event, element) => {
    const direct = event.target.closest('[data-price-rsi-date],[data-price-bollinger-date],[data-trade-date]');
    if (direct) return direct.dataset.priceRsiDate ?? direct.dataset.priceBollingerDate ?? direct.dataset.tradeDate;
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
    const ratio = Math.max(0, Math.min(1, (event.clientX - element.getBoundingClientRect().left - left) / (width - left - 14)));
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
    if (event.target.matches('[data-ratio-year]')) {
      const figure = event.target.closest('.investment-ratios');
      const year = JSON.parse(event.target.selectedOptions[0].dataset.ratios);
      figure.querySelector('[data-ratio-result]').innerHTML = renderInvestmentRatioYear(year,JSON.parse(figure.dataset.ratioSeries));
      return;
    }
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
      selection.pinned = selection.anchor = locate.dataset.priceRsiLocate;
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
      const selectDay = ['temperature','investment-returns','market-comparison'].includes(payloadFor(plot).data.signalProfile);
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
        const time = view.start + (Number(overlay.getAttribute('x1')) - left) / (width - left - 14) * (view.end - view.start);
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
    if (drag.mode !== 'plot') {
      const shift = dx / drag.width * (drag.view.last - drag.view.first);
      setView(drag.element, drag.mode === 'move'
        ? { start: drag.view.start + shift, end: drag.view.end + shift }
        : resizeDividendPriceRsiView(drag.payload.data.points, drag.view, drag.mode, drag.view[drag.mode] + shift));
      return;
    }
    const left = drag.payload.unit === '元' ? 42 : 54;
    const shift = dx / (drag.width - left - 14) * (drag.view.end - drag.view.start);
    setView(drag.element, { start: drag.view.start - shift, end: drag.view.end - shift });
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
