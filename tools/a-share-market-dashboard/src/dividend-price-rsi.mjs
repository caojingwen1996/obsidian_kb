import { dividendRsiSeries } from './dividend-temperature.mjs';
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
const priceRsiPreviewCategories = [...priceRsiCategories.slice(0, 3),
  { key: 'watch-80', label: '高位观察' }, { key: 'exit-80', label: '转弱确认' }, priceRsiCategories.at(-1)];
const priceRsiCategoriesFor = data => data?.signalProfile === 'qqq' ? priceRsiQqqCategories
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

function priceRsiSymbol(key) {
  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${key === 'lower'
    ? '<circle class="price-rsi-lower-touch" cx="8" cy="8" r="4.5"/>'
    : `<path class="price-rsi-marker is-${key}" d="${key.startsWith('up') || ['watch-80', 'exit-80', 'macd-death'].includes(key) ? 'M1,12.55 L15,12.55 L8,1 Z' : 'M1,3.45 L15,3.45 L8,15 Z'}"/>`}</svg>`;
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
    const labels = categories.map(category => `<div><span class="price-rsi-event-category">${priceRsiSymbol(category.key)}${category.label}</span></div>`).join('');
    const details = day.events.map(event => {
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
  return `<section class="price-rsi-details" aria-label="触发点位明细"><div class="price-rsi-section-heading"><h4>触发明细</h4><div class="price-rsi-detail-scope" role="group" aria-label="统计与明细时间范围"><button type="button" data-price-rsi-scope="view" aria-pressed="true">当前区间</button><button type="button" data-price-rsi-scope="all" aria-pressed="false">全部历史</button></div></div>
    <div class="price-rsi-statistics" role="group" aria-label="信号分类统计"><p class="price-rsi-statistics-heading"><span>分类统计（次）</span><span data-price-rsi-stat-scope>当前区间</span></p><div class="price-rsi-stats">${summary.categories.map(category => `<button type="button" data-price-rsi-category="${category.key}" aria-pressed="false" aria-label="筛选${category.label}明细"><span>${priceRsiSymbol(category.key)}${category.label}</span><strong data-price-rsi-count="${category.key}">${category.count}</strong></button>`).join('')}</div></div>
    <p class="price-rsi-detail-summary"><span data-price-rsi-detail-summary aria-live="polite">${dates.length} 个日期 · ${summary.events.length} 个信号 · 日期由近到远</span><button type="button" data-price-rsi-clear-filter hidden>清除类别筛选</button></p>
    <div class="price-rsi-detail-table"><table><caption>点击日期，查看该触发点前后约45天</caption><thead><tr><th scope="col">触发日期</th><th scope="col">信号类别</th><th scope="col">收盘价</th><th scope="col">触发数据</th></tr></thead><tbody data-price-rsi-detail-rows>${priceRsiDetailRows(dates.slice(0, priceRsiPageSize), { ...payload, data })}</tbody></table></div>
    <p class="price-rsi-detail-empty" data-price-rsi-detail-empty ${summary.events.length ? 'hidden' : ''}>当前范围内没有此类触发记录。可切换全部历史或清除类别筛选。</p>
    <div class="price-rsi-pagination"><span data-price-rsi-page-label></span><div><button type="button" data-price-rsi-page="prev" disabled>上一页</button><button type="button" data-price-rsi-page="next" ${dates.length <= priceRsiPageSize ? 'disabled' : ''}>下一页</button></div></div></section>`;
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

function priceRsiNavigator(points) {
  const first = priceRsiStamp(points[0].date), last = priceRsiStamp(points.at(-1).date);
  const values = points.map(p => p.close), low = Math.min(...values), span = Math.max(...values) - low || 1;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${((priceRsiStamp(p.date) - first) / (last - first) * 1000).toFixed(2)},${(54 - (p.close - low) / span * 44).toFixed(2)}`).join(' ');
  return `<div class="price-rsi-overview"><div class="price-rsi-overview-header"><p class="price-rsi-overview-hint">全历史预览 · 拖两端调整范围，拖中间平移</p><output data-price-rsi-nav-window>${points[0].date} — ${points.at(-1).date}</output></div><div class="price-rsi-navigator" data-price-rsi-navigator>
    <svg viewBox="0 0 1000 64" preserveAspectRatio="none" aria-hidden="true"><path d="${line}"/></svg>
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

function priceRsiPeriods(rows, timeframe, today, hour) {
  const groups = new Map();
  for (const row of rows) {
    const period = priceRsiPeriod(row.date, timeframe);
    groups.set(period.key, { ...row, ...period });
  }
  const bars = [...groups.values()];
  const values = dividendRsiSeries(bars.map(row => row.close), 6);
  return bars.map((bar, i) => {
    let last = bar.end;
    while (cnTradingDay(priceRsiDate(last)) === false) last -= priceRsiDay;
    const lastDate = priceRsiDate(last);
    // A stale Thursday close must never stand in for a missing Friday/month-end close.
    const confirmed = cnTradingDay(lastDate) === true && bar.date === lastDate
      && (lastDate < today || lastDate === today && hour >= 15);
    const closeStatus = confirmed ? 'confirmed' : cnTradingDay(lastDate) !== true ? 'unknown'
      : lastDate > today || lastDate === today && hour < 15 ? 'partial' : 'missing';
    return { ...bar, rsi: values[i], previousRsi: values[i - 1] ?? null, confirmed, closeStatus };
  });
}

function priceRsiDailyMonthly(points, monthly, { direction, threshold }) {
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
    if (cnTradingDay(point.date) !== true) { previous = null; incomplete = true; continue; }
    // Replace the current month's tentative close each day; never smooth daily changes as monthly changes.
    const rsi = dividendRsiSeries([...completed, point.close], 6).at(-1);
    if (!Number.isFinite(rsi)) { previous = null; continue; }
    through = point.date;
    let adjacent = Boolean(previous);
    if (previous) for (let day = priceRsiStamp(previous.date) + priceRsiDay; day < priceRsiStamp(point.date); day += priceRsiDay) {
      if (cnTradingDay(priceRsiDate(day)) !== false) { adjacent = false; incomplete = true; break; }
    }
    if (adjacent) {
      ready = true;
      const crossed = direction === 'up' ? previous.rsi < threshold && rsi >= threshold : previous.rsi > threshold && rsi <= threshold;
      if (crossed) signals.push({ date: point.date, close: point.close, rsi,
        previousRsi: previous.rsi, previousDate: previous.date, confirmation: 'daily-close',
        timeframe: 'month', direction, threshold });
    }
    series.push({ ...point, rsi, adjacent });
    previous = { date: point.date, rsi };
  }
  return { signals, series, through, incomplete, ready };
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

export function calculateQqqWeeklyMacd(weekly) {
  const signals = [], series = [];
  let fast, slow, smooth, previous = null, lastBar = null, incomplete = false;
  const reset = () => { fast = priceRsiEma(6); slow = priceRsiEma(13); smooth = priceRsiEma(5); previous = null; };
  reset();
  for (const bar of weekly) {
    let gap = false;
    // Entire exchange holidays need no weekly bar; absent trading weeks break the EMA history.
    if (lastBar) for (let time = lastBar.end + priceRsiDay; time < priceRsiStamp(bar.key); time += priceRsiDay) {
      if (cnTradingDay(priceRsiDate(time)) !== false) { gap = true; break; }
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

export function calculateDividendPriceRsi(history = [], options = {}) {
  const isQqq = options.signalProfile === 'qqq';
  const { asOf = new Date() } = options;
  const clock = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(asOf).map(part => [part.type, part.value]));
  const today = `${clock.year}-${clock.month}-${clock.day}`, hour = Number(clock.hour);
  const points = mergeDividendIndexHistory(history).filter(p => cnTradingDay(p.date) !== false
    && (p.date < today || p.date === today && hour >= 15));
  const weekly = priceRsiPeriods(points, 'week', today, hour);
  const monthly = priceRsiPeriods(points, 'month', today, hour);
  const macd = isQqq ? calculateQqqWeeklyMacd(weekly) : null;
  const dynamicMonthly = priceRsiDailyMonthly(points, monthly, isQqq
    ? { direction: 'down', threshold: 39 } : { direction: 'up', threshold: 80 });
  const lowerBand = isQqq ? { touches: [], incomplete: false } : priceRsiLowerTouches(points, weekly);
  const signals = [...dynamicMonthly.signals];
  for (const [i, bar] of weekly.entries()) {
    if (isQqq || !bar.confirmed || !weekly[i - 1]?.confirmed || bar.previousRsi === null || bar.rsi === null) continue;
    const crossed = [30, 25, 20].filter(value => bar.previousRsi > value && bar.rsi <= value);
    if (crossed.length) signals.push({ date: bar.date, close: bar.close, rsi: bar.rsi, previousRsi: bar.previousRsi,
      timeframe: 'week', direction: 'down', threshold: Math.min(...crossed) });
  }
  const incompleteHistory = [...weekly, ...monthly].some(bar => priceRsiDate(bar.end) < today && !bar.confirmed);
  return { ...(isQqq ? { signalProfile: 'qqq', macdSignals: macd.signals, macdThrough: macd.series.at(-1)?.date ?? null, macdIncomplete: macd.incomplete } : {}),
    ...(!isQqq ? { monthlyExitPreview: calculateDividendExitPreview(dynamicMonthly.series) } : {}),
    monthlyDynamicThrough: dynamicMonthly.through, monthlyDynamicIncomplete: dynamicMonthly.incomplete,
    points, signals: signals.sort((a, b) => a.date.localeCompare(b.date)),
    lowerBandTouches: lowerBand.touches, lowerBandIncomplete: lowerBand.incomplete,
    latestWeeklyRsi: priceRsiLatestWithQuote(points, weekly, 'week', options, today, hour, asOf),
    latestMonthlyRsi: priceRsiLatestWithQuote(points, monthly, 'month', options, today, hour, asOf),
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

export function renderDividendPriceRsiSvg(data, { width = 640, unit = '点', decimals = 2, view, pinned } = {}) {
  if (data.points.length < 2) return '';
  width = Math.max(240, width);
  const height = width < 430 ? 320 : 370;
  const left = unit === '元' ? 42 : 54, right = 14, top = 26, bottom = 34;
  const range = clampDividendPriceRsiView(data.points, view);
  const first = range.start, last = range.end;
  const points = data.points.filter(p => priceRsiStamp(p.date) >= first && priceRsiStamp(p.date) <= last);
  const dates = new Set(points.map(p => p.date));
  const signals = [...priceRsiChartSignals(data), ...(data.macdSignals ?? [])].filter(p => dates.has(p.date));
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
  const readouts = points.map(p => ({ x: x(p.date), y: y(p.close), label: priceRsiPointLabel(p, byDate.get(p.date) ?? [], unit, decimals) }));
  const grid = [];
  for (let i = 0; i <= Math.round((yMax - yMin) / step); i++) {
    const value = yMin + i * step, py = y(value);
    grid.push(`<line x1="${left}" x2="${width - right}" y1="${py}" y2="${py}" class="price-rsi-grid"/><text x="${left - 8}" y="${py + 4}" text-anchor="end">${value.toFixed(Math.max(0, -Math.floor(Math.log10(step))))}</text>`);
  }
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
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(3)},${y(p.close).toFixed(3)}`).join(' ');
  const markers = signals.map(signal => {
    const macd = signal.type === 'macd-golden' || signal.type === 'macd-death';
    const px = x(signal.date), py = y(signal.close), r = 7, direction = signal.type === 'macd-death' || !macd && signal.direction === 'up' ? -1 : 1;
    const description = priceRsiEscape(priceRsiPointLabel(signal, [signal], unit, decimals));
    const offset = macd && data.signals.some(other => other.date === signal.date) ? (py + 23 < height - bottom ? 16 : -16) : 0;
    const cy = py + offset;
    return `${offset ? `<line class="price-macd-leader is-${signal.type}" x1="${px}" x2="${px}" y1="${py}" y2="${cy}"/>` : ''}<path class="price-rsi-marker is-${macd ? signal.type : signal.category ?? `${signal.direction}-${signal.threshold}`}" data-chart-readout-index="${points.findIndex(p => p.date === signal.date)}" ${macd ? `data-price-macd-date="${signal.date}"` : `data-price-rsi-date="${signal.date}" data-price-rsi-category-key="${signal.category ?? `${signal.direction}-${signal.threshold}`}" data-price-rsi-threshold="${signal.threshold}" data-price-rsi-timeframe="${signal.timeframe}"`} data-price-rsi-label="${description}" d="M${px - r},${cy - direction * r * .65} L${px + r},${cy - direction * r * .65} L${px},${cy + direction * r} Z"><title>${description}</title></path>`;
  }).join('');
  const circles = touches.map(touch => {
    const px = x(touch.date), py = y(touch.close);
    const offset = [0, 15, -15, 30, -30, 45, -45].find(delta => py + delta >= top + 5 && py + delta <= height - bottom - 5
      && !signals.some(signal => Math.abs(x(signal.date) - px) < 13 && Math.abs(y(signal.close) - py - delta) < 13)) ?? 0;
    const cy = py + offset;
    const label = priceRsiEscape(priceRsiPointLabel(touch, byDate.get(touch.date) ?? [], unit, decimals));
    return `${offset ? `<line class="price-rsi-lower-leader" x1="${px}" y1="${py}" x2="${px}" y2="${cy - Math.sign(offset) * 4.5}"/>` : ''}<circle class="price-rsi-lower-touch" data-chart-readout-index="${points.findIndex(p => p.date === touch.date)}" data-price-bollinger-date="${touch.date}" data-price-bollinger-lower="${touch.lower}" data-price-bollinger-price-y="${py}" cx="${px}" cy="${cy}" r="4.5"><title>${label}</title></circle>`;
  }).join('');
  const selected = points.find(point => point.date === pinned);
  const selection = selected ? `<g class="price-rsi-pinned" aria-hidden="true"><line x1="${x(pinned)}" x2="${x(pinned)}" y1="${top}" y2="${height - bottom}"/><circle cx="${x(pinned)}" cy="${y(selected.close)}" r="10"/></g>` : '';
  return `<svg class="price-rsi-svg${range.zoomed ? ' is-zoomed' : ''}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="价格走势，${data.signalProfile === 'qqq' ? '深红色倒三角标记月线RSI(6)动态下穿39，按日收盘确认；黄色实心倒三角标记周线MACD(6,13,5)零轴下金叉买入；绿色实心正三角标记周线MACD(6,13,5)零轴上死叉卖出' : '周线RSI(6)下穿30、25、20；空心绿色正三角为高位观察，实心深绿色正三角为首次收盘低于80的转弱确认候选；红色空心圆点标记日收盘触及周线布林下轨'}；左右方向键查看每日价格，+或-缩放，Escape恢复全貌" ${chartReadoutAttributes(readouts, top, height - bottom)}>
    <text x="${left}" y="13">${unit === '元' ? '价格 / 元' : '指数 / 点'}</text>${grid.join('')}${ticks.join('')}
    <path class="price-rsi-line" d="${line}"/>${points.length === 1 ? `<circle cx="${x(points[0].date)}" cy="${y(points[0].close)}" r="2" class="price-rsi-single"/>` : ''}${selection}${circles}${markers}</svg>`;
}

function priceRsiQqqMethod(data, options) {
  return `<details class="dividend-bollinger-method" data-dividend-disclosure="qqq-price-rsi-method"><summary>数据来源与计算说明</summary>
    <p class="price-rsi-dates">日收盘数据截至 ${data.priceThrough ?? '暂无数据'}。已确认信号截至：月线动态RSI（日收盘）${data.monthlyDynamicThrough ?? '数据不足'} · 周线MACD ${data.macdThrough ?? '数据不足'}</p>
    <p class="dividend-bollinger-note">标的为广发纳指100 ETF（159941），价格采用前复权日收盘价。RSI采用Wilder(6)，前6次月涨跌的平均涨幅与平均跌幅用于初始化。深红色倒三角按日收盘确认：已完成月份使用真实月末收盘，当月以当天收盘价代入月线RSI；前一交易日动态值大于39、当天小于或等于39即标记，无需等待月底。月内每天替换当月价格，不将每日涨跌作为月涨跌累计。连续低于39不重复标记，回升至39上方后再次下穿可重新触发；之后月末回升不撤销已确认的日信号。缺失交易日不跨缺口判断，缺失月末或整月时重新积累至少7个月价格样本。周线RSI仅作为顶部指标读数展示。</p>
    <p class="dividend-bollinger-note">黄色实心倒三角为周线MACD(6,13,5)零轴下金叉买入标记：前一周DIF严格小于DEA，本周收盘DIF严格大于DEA，且本周DIF与DEA均严格小于0。金叉当周柱值转正；仅负柱缩短不触发。DIF＝EMA6−EMA13，DEA为DIF的EMA5，柱值＝2×(DIF−DEA)。EMA6、EMA13分别以前6、13个周收盘的均值初始化，DEA以前5个有效DIF均值初始化；第17周起有完整读数，第18周起可比较穿越。缺失应有周线或周期末收盘时重新积累样本，全周休市不填价。标记日期为该周最后交易日，不回标到前一周；连续正柱不重复标记。同日不同类别各自保留，明细合并日期。</p>
    <p class="dividend-bollinger-note">绿色实心正三角为周线MACD(6,13,5)零轴上死叉卖出标记：前一周DIF严格大于DEA（正柱），本周收盘DIF严格小于DEA，且本周DIF与DEA均严格大于0。死叉当周柱值由正转负；两线触及零值、跨零轴或零轴下死叉不触发。只在本周最后交易日收盘后确认，不按盘中动态值提前标记，不回标前一周；连续负柱不重复触发。计算参数、初始化及缺失周处理与黄色金叉相同。图表标记不自动记账或执行交易。</p>
    <p class="dividend-bollinger-note">顶部本周、本月RSI读数随最近已保存日收盘变化，读数本身不表示发生下穿。红色标记仅使用已保存日收盘，盘中报价不确认；黄色和绿色MACD标记等待周线收盘。图表与QQQ策略共用已有ETF行情，点击页面“刷新数据”更新；刷新失败保留已有数据及日期。图中和明细价格均为前复权价格，历史实际成交价可能不同。来源：${priceRsiEscape(options.indexSource ?? 'Tushare fund_daily＋fund_adj')}。</p></details>`;
}

export function renderDividendPriceRsiChart(history = [], options = {}) {
  const data = calculateDividendPriceRsi(history, options);
  const isQqq = data.signalProfile === 'qqq';
  const unit = options.unit ?? '点', decimals = isQqq ? 5 : unit === '元' ? 4 : options.decimals ?? 2;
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
    ${status === 'loading' ? '<p class="price-rsi-note" role="status">行情更新中…</p>' : ''}
    <div class="price-rsi-metrics${showYields ? ' has-yields' : ''}"><p class="price-rsi-latest" data-price-rsi-latest role="status"><span>周线 RSI(6)</span><strong data-price-rsi-latest-value>${latestValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(latestNote)}</span></p>
    <p class="price-rsi-latest" data-price-rsi-monthly role="status"><span>月线 RSI(6)</span><strong data-price-rsi-monthly-value>${monthValue}</strong><span class="price-rsi-latest-date">${priceRsiEscape(monthNote)}</span></p>
    ${showYields ? priceRsiYieldMetrics(options.csiSignal) : ''}
    </div>
    ${options.csiSignalError ? `<p class="price-rsi-note is-error" data-price-csi-error role="status">${priceRsiEscape(options.csiSignalError)}</p>` : ''}
    ${!isQqq && month.warning ? `<p class="price-rsi-note" data-price-rsi-quote-status>${priceRsiEscape(month.warning)}</p>` : ''}
    ${data.status === 'ready' ? `${isQqq ? '' : `<p class="price-rsi-subtitle">${subtitle} · 数据截至 ${data.priceThrough}</p>`}
    ${!isQqq ? '<p class="price-rsi-note" data-price-rsi-preview-note><strong>候选规则预览</strong> · 上穿80进入观察，首次收盘低于80确认转弱；仅在图中标记，策略页仍按原规则提示。</p>' : ''}
    <div class="price-rsi-legend"><span><i class="price-rsi-line-key" aria-hidden="true"></i>${unit === '元' ? '价格' : '指数'}</span>${priceRsiCategoriesFor(data).map(({key,label}) => `<span>${priceRsiSymbol(key)}${label}</span>`).join('')}</div>
    <div class="price-rsi-controls" role="group" aria-label="价格图显示范围"><div class="price-rsi-range-buttons">${[[3,'近3月'],[6,'近6月'],[12,'近1年'],[36,'近3年']].map(([months,label]) => `<button type="button" data-price-rsi-range="${months}" aria-pressed="false">${label}</button>`).join('')}<button type="button" data-price-rsi-zoom="reset" aria-pressed="true" disabled>全部</button></div><div class="price-rsi-zoom-buttons"><label class="price-rsi-year">按年<select data-price-rsi-year aria-label="按自然年查看价格走势"><option value="" disabled selected>选择年份</option>${[...new Set(data.points.map(point => point.date.slice(0, 4)))].reverse().map(year => `<option value="${year}">${year}年</option>`).join('')}</select></label><button type="button" data-price-rsi-zoom="in">放大</button><button type="button" data-price-rsi-zoom="out" disabled>缩小</button></div></div>
    <p class="price-rsi-window"><output data-price-rsi-window aria-live="polite">${data.points[0].date} — ${data.priceThrough}</output><span>指向标记滚轮缩放 · 拖动平移 · 双击复原</span></p>
    <div class="price-rsi-anchor"><span data-price-rsi-anchor>点击标记可固定缩放中心</span><button type="button" data-price-rsi-unpin hidden>取消固定</button></div>
    <div class="price-rsi-plot" data-dividend-price-rsi="${priceRsiEscape(JSON.stringify({ data, unit, decimals, key }))}">${renderDividendPriceRsiSvg(data, { unit, decimals })}</div>
    ${priceRsiNavigator(data.points)}
    ${priceRsiDashboardDetails(data, { unit, decimals })}`
      : `<p class="price-rsi-note" role="status">${data.status === 'missing' ? '暂无有效收盘价，请刷新行情后重试。' : '有效收盘价不足2条，暂不能绘制价格走势。'}</p>`}
    ${data.incompleteHistory ? '<p class="price-rsi-note" role="status">部分历史周期末收盘价缺失或交易日历未覆盖，对应穿越点暂不确认。</p>' : ''}
    ${data.macdIncomplete ? '<p class="price-rsi-note" role="status">MACD历史存在缺失周或未确认周收盘，缺口后重新积累完整样本。</p>' : ''}
    ${data.monthlyDynamicIncomplete ? '<p class="price-rsi-note" role="status">动态月线RSI历史存在缺失交易日或月末收盘，缺口处不确认穿越；缺失月末后重新积累月线样本。</p>' : ''}
    ${isQqq && data.points.length && !data.macdThrough ? '<p class="price-rsi-note" role="status">周线MACD样本不足，至少需要17个完整周收盘生成读数，再与下一周比较零轴下金叉。</p>' : ''}
    ${data.lowerBandIncomplete ? '<p class="price-rsi-note" role="status">部分20周窗口存在周收盘缺失或日历未覆盖，对应下轨圆点暂不标记。</p>' : ''}
    ${status === 'error' ? `<p class="price-rsi-note is-error" role="status">更新失败：${priceRsiEscape(options.indexError || '行情暂不可用')}。${data.points.length ? '保留已有数据，请以所示日期为准。' : '请稍后重试。'}</p>` : ''}
    ${isQqq ? priceRsiQqqMethod(data, options) : `<details class="dividend-bollinger-method" data-dividend-disclosure="price-rsi-method"><summary>数据来源与计算说明</summary>${options.csiRefreshNotice ? `<p class="price-rsi-note" data-price-csi-refresh role="status" aria-live="polite" aria-busy="${Boolean(options.csiRefreshing)}">${priceRsiEscape(options.csiRefreshNotice)}</p>` : ''}${showYields ? `<p class="price-rsi-note">中证红利指数股息率2与中国10年国债收益率由面板通过AKShare采集，并同步现有Excel及评分记录。独立程序每天北京时间09:00更新，非交易日跳过；页面可见时每分钟读取保存结果，点击顶部“刷新数据”可主动更新。两项分别保留最新可得的估值日和国债数据日，不随价格图查看区间变化。${priceRsiEscape(options.csiSignal?.sourceNote ?? '')}</p>` : ''}<p class="price-rsi-note" ${month.warning ? '' : 'data-price-rsi-quote-status'}>${priceRsiEscape(`${month.source ?? '最近保存的日收盘数据'} · 页面可见时每分钟刷新`)}</p><p class="price-rsi-dates">已确认RSI信号截至：周线 ${data.weeklyThrough ?? '数据不足'} · 月线动态RSI（日收盘）${data.monthlyDynamicThrough ?? '数据不足'}</p><p class="dividend-bollinger-note">周线、月线均采用Wilder RSI(6)。顶部周线最新值按周一开始分组，每周取最后一个已保存的日收盘价，以完整周线序列计算，至少需要7个周收盘价。周线和月线读数复用同一份参考报价，页面可见时每分钟更新，显示上海时间的报价时刻及可能延迟提示；分别将报价作为本周／本月的末次价格估算RSI，盘中参考报价不确认穿越信号。ETF报价按同日复权／未复权价格比例衔接，除息日、缺失交易日或昨收不一致时等待日线更新；无法采用报价时显示最近收盘值及原因。周线下穿仍在每周最后交易日收盘确认，要求上周高于阈值、本周小于或等于阈值；同周多档下穿仅归入最低阈值。月线候选标记按日收盘计算，无需等待月底：已完成月份采用真实月末收盘，当月每天用当天收盘价替换当月价格重算Wilder RSI(6)，不把每日涨跌作为月涨跌累计。前一交易日动态值小于80、当天大于或等于80时，空心绿色正三角标记高位观察；进入观察后，首次有效日收盘动态月线RSI严格低于80，当天即用实心深绿色正三角标记转弱确认，等于80不触发，无需等待第二个交易日。同一轮仅标记一次转弱；曾回落到70以下、随后再上穿80才进入新一轮，恰好70不重置。首次回落直接低于70时仍确认转弱，并满足后续新轮次的冷却条件；缺失交易日或月末数据中断观察，但保留本轮重置锁；必须已有严格低于70的证据，再次有效上穿80才能启动新观察。之后月底回落不撤销已确认的历史候选点。候选仅用于折线图、分类统计和触发明细；策略页、今日指示和每日任务继续按原动态月线上穿80规则提示，实际卖出仍需手动确认。红色空心圆点按日收盘价判断触及周线布林下轨：下轨＝最近20个周收盘价均值－2倍总体标准差；计算当日以当天收盘作为该周末次价，不引用未来周末价格。收盘价小于或等于下轨的每个日期均标记，盘中短暂触及不计入；不足20周或历史周末收盘缺失时不标记。圆点与RSI三角位置重叠时错开并以细线指回价格点。图例不计次数；悬停、触摸或方向键可查看价格及信号。来源：${priceRsiEscape(options.indexSource ?? 'Tushare指数日线＋已保存历史')}。</p></details>`}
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
    const label = selection.pinned ? `已固定 ${selection.pinned} · 放大／缩小围绕此点`
      : selection.anchor ? `缩放中心 ${selection.anchor} · 点击标记可固定` : '点击标记可固定缩放中心';
    const output = card.querySelector('[data-price-rsi-anchor]');
    if (output.textContent !== label) output.textContent = label;
    card.querySelector('[data-price-rsi-unpin]').hidden = !selection.pinned;
  };
  const updateDetails = element => {
    const { payload, view } = cache.get(element), selection = selectionFor(element), card = element.closest('.dividend-price-rsi');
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
    element.innerHTML = renderDividendPriceRsiSvg(payload.data, { ...payload, width, view, pinned: selectionFor(element).pinned });
    Object.assign(element.dataset, { viewStart: String(view.start), viewEnd: String(view.end), zoomed: String(view.zoomed) });
    const card = element.closest('.dividend-price-rsi');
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
    const ratio = Math.max(0, Math.min(1, (event.clientX - element.getBoundingClientRect().left - left) / (width - left - 14)));
    const time = view.start + (view.end - view.start) * ratio;
    const points = payload.data.points.filter(point => priceRsiStamp(point.date) >= view.start && priceRsiStamp(point.date) <= view.end);
    return points.reduce((best, point) => !best || Math.abs(priceRsiStamp(point.date) - time) < Math.abs(priceRsiStamp(best.date) - time) ? point : best, null)?.date ?? null;
  };
  const resize = new win.ResizeObserver(entries => entries.forEach(({ target }) => draw(target)));
  const scan = () => {
    for (const element of registered) if (!element.isConnected) { resize.unobserve(element); registered.delete(element); }
    document.querySelectorAll('[data-dividend-price-rsi]').forEach(element => {
      if (!registered.has(element)) { registered.add(element); resize.observe(element); draw(element); }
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
      const date = markerAt(event, plot);
      if (date) {
        selection.pinned = selection.anchor = date;
        const svg = plot.querySelector('svg'), point = JSON.parse(svg.dataset.chartReadout).find(point => point.label.startsWith(date));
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
        if (marker || !selection.anchor) {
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
