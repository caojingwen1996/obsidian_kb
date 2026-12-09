import { cnMissingSessions } from './cn-trading-calendar.mjs';

const indexMonthSelection = new Map();
const indexChartViews = new Map();
const indexChartFocus = new Map();
const indexChartMetrics = new Map();
const indexBenchmarkLatest = {benchmark: [], growthBenchmark: []};
let indexBenchmarkAttempt = 0;
let indexBenchmarkLoading = false;
const indexBenchmarkErrors = new Set();


export function indexChartGap(start, end, namespace) {
  if (namespace !== 'dividend' && namespace !== 'spdividend') return Date.parse(end) - Date.parse(start) > 7 * 86400000;
  const { missing, unknown } = cnMissingSessions(start, end, new Set());
  return missing.length > 0 || unknown.length > 0;
}

export function commonBaseReturns(points, benchmark, growthBenchmark, baseRange) {
  const clean = input => [...new Map((input ?? []).filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && Number.isFinite(p.close) && p.close > 0).map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const target = clean(points), reference = clean(benchmark);
  const byDate = new Map(reference.map(p=>[p.date,p.close]));
  const targetDates = new Set(target.map(p=>p.date));
  const growth = clean(growthBenchmark).filter(p=>targetDates.has(p.date));
  const growthByDate = new Map(growth.map(p=>[p.date,p.close]));
  const inRange = p => !baseRange || (p.date >= baseRange[0] && p.date <= baseRange[1]);
  const includeGrowth = growth.filter(inRange).length >= 2;
  const shared = p => byDate.has(p.date) && (!includeGrowth || growthByDate.has(p.date));
  const first = target.find(p=>inRange(p) && shared(p));
  if (!first) return null;
  if (baseRange && [target,reference,...(includeGrowth ? [growth] : [])].some(list=>list.filter(p=>inRange(p) && p.date>=first.date).length<2)) return null;
  const historyStart = target.find(shared).date;
  const last = target.at(-1).date;
  const convert = (list,base) => list.filter(p=>p.date>=historyStart && p.date<=last).map(p=>({date:p.date,close:(p.close/base-1)*100,price:p.close}));
  const primary = convert(target,first.close), secondary = convert(reference,byDate.get(first.date));
  if(primary.length<2 || secondary.length<2)return null;
  return {baseDate:first.date,points:primary,benchmark:secondary,growthBenchmark:includeGrowth ? convert(clean(growthBenchmark),growthByDate.get(first.date)) : []};
}

function chartReturns(data, range) {
  if (data.benchmark) return commonBaseReturns(data.points, data.benchmark, data.growthBenchmark, range);
  if (!data.etf || data.points.length < 2) return null;
  const base = range ? data.points.find(p => p.date >= range[0] && p.date <= range[1]) : data.points[0];
  if (!base) return null;
  return {
    baseDate: base.date,
    points: data.points.map(p => ({ date: p.date, close: (p.close / base.close - 1) * 100, price: p.close })),
  };
}

// Clamp without shrinking the window when panning against either history boundary.
export function clampIndexChartView(start, end, first, last) {
  const span = Math.min(last - first, Math.max(Math.min(86400000, last - first), end - start));
  const left = Math.max(first, Math.min(last - span, start));
  return [left, left + span];
}
const chartEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));


export function indexYearPoints(input, annual) {
  const unique = new Map();
  for (const p of input ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p?.date ?? '') || !Number.isFinite(p.close) || p.close <= 0) continue;
    const date = new Date(`${p.date}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== p.date) continue;
    if (p.date < annual.startDate || p.date > annual.endDate) continue;
    if (unique.has(p.date) && unique.get(p.date).close !== p.close) return [];
    unique.set(p.date, { date: p.date, close: p.close });
  }
  const points = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (points.length < 2 || points[0].date !== annual.startDate || points.at(-1).date !== annual.endDate) return [];
  if (Number.isFinite(annual.annualReturn) && Math.abs((points.at(-1).close / points[0].close - 1) * 100 - annual.annualReturn) > 0.02) return [];
  return points;
}

export function renderMonthlyIndexChart(annual, { namespace, points = [], months, status, error, period = 'month', rows = [], benchmark, growthBenchmark } = {}) {
  const names = { nasdaq: '纳斯达克100指数', dividend: '中证红利指数', spdividend: '南方红利低波50ETF' };
  const etf = namespace === 'spdividend';
  const payload = { etf, year: period === 'year' ? 'all' : annual.year, namespace, points, months: months ?? [], period, rows, benchmark, growthBenchmark };
  const message = status === 'loading' ? '正在读取所选年份指数日线…' : error ? `日线读取失败：${error}` : '可用指数日线不足或与日历区间不一致，请刷新数据后重试。';
  return `<section class="monthly-index-chart" data-index-chart="${chartEscape(JSON.stringify(payload))}" aria-label="${names[namespace]}走势">
    ${benchmark || etf ? `<div class="monthly-index-controls" role="group" aria-label="走势统计口径"><button type="button" data-index-metric="return" aria-pressed="true">累计涨幅</button><button type="button" data-index-metric="price" aria-pressed="false">价格</button></div><p class="monthly-index-benchmark-note"></p>` : ''}
    ${points.length >= 2 ? `<div class="monthly-index-controls" role="group" aria-label="走势图操作"><button type="button" data-index-clear disabled>取消高亮</button><button type="button" data-index-zoom="in">放大</button><button type="button" data-index-zoom="out">缩小</button><button type="button" data-index-zoom="selection" disabled>聚焦所选</button><button type="button" data-index-zoom="reset" disabled>恢复全貌</button>${period === 'year' ? '<button type="button" data-index-month-detail hidden>查看月度</button>' : ''}</div><svg class="monthly-index-svg" tabindex="0" role="img" aria-label="${etf ? 'ETF前复权日收盘价格' : '指数日收盘走势'}；左右方向键查看，+或-缩放，Esc恢复"></svg><div class="monthly-index-readout" aria-live="polite"></div>` : `<p class="monthly-index-empty" role="status">${chartEscape(message)}</p>${namespace === 'dividend' && status !== 'loading' ? '<button type="button" data-dividend-calendar-retry>重新读取日线</button>' : ''}`}
  </section>`;
}

export function initMonthlyIndexCharts(root = document) {
  const registered = new Set();
  const geometry = new WeakMap();
  const payloads = new WeakMap();
  const payloadFor = el => {
    if (!payloads.has(el)) {
      const data=JSON.parse(el.dataset.indexChart);
      for (const field of ['benchmark','growthBenchmark']) if(data[field]) data[field]=[...new Map([...data[field],...indexBenchmarkLatest[field]].map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
      data.comparison=chartReturns(data);
      payloads.set(el,data);
    }
    return payloads.get(el);
  };
  const viewKey = data => `${data.namespace}:${data.period}:${data.year}`;
  const selectionFor = data => {
    const saved = indexMonthSelection.get(data.namespace + ':' + data.period);
    if (!saved || saved.year !== data.year) { indexMonthSelection.set(data.namespace + ':' + data.period, { year: data.year, month: null }); return null; }
    return saved.month;
  };
  const rangeFor = (el, data, selected) => {
    if (selected === null) return null;
    const field = data.period === 'year' ? 'year' : 'month';
    const button = el.closest('.monthly-index-row')?.querySelector(`[data-index-${field}="${selected}"]`);
    if (button?.hasAttribute('data-index-start')) {
      const {indexStart:start, indexEnd:end} = button.dataset;
      return start && end && start <= end ? [start,end] : null;
    }
    const points = data.points.filter(p => Number(data.period === 'year' ? p.date.slice(0,4) : p.date.slice(5,7)) === selected);
    return points.length ? [points[0].date,points.at(-1).date] : null;
  };
  const draw = el => {
    if (!el.isConnected) return;
    const data = payloadFor(el), svg = el.querySelector('svg');
    const returnMode = (data.etf || Boolean(data.benchmark)) && indexChartMetrics.get(viewKey(data)) !== 'price';
    const annualMode = data.period === 'year';
    const field = annualMode ? 'indexYear' : 'indexMonth';
    const valueFor = p => Number(annualMode ? p.date.slice(0, 4) : p.date.slice(5, 7));
    let selected = selectionFor(data);
    if (selected !== null && data.points.filter(p => valueFor(p) === selected).length < 2) selected = null;
    const range = rangeFor(el, data, selected);
    const focusRange = indexChartFocus.has(viewKey(data)) ? range : null;
    const comparison = returnMode ? (focusRange ? chartReturns(data,focusRange) : data.comparison) : null;
    const points = comparison?.points ?? data.points, benchmark = comparison?.benchmark ?? [], growthBenchmark = comparison?.growthBenchmark ?? [];
    const note=el.querySelector('.monthly-index-benchmark-note');
    if(note) {
      el.querySelectorAll('[data-index-metric]').forEach(b=>b.setAttribute('aria-pressed',(b.dataset.indexMetric==='return')===returnMode));
      if (data.etf && !data.benchmark) {
        note.textContent = returnMode && comparison ? `红利低波ETF · 基准日 ${comparison.baseDate} = 0%` : returnMode ? 'ETF 日线不足，无法计算累计涨幅。' : '红利低波ETF · 前复权收盘价（元）';
      } else note.textContent=returnMode ? comparison ? `蓝线：${data.etf?'红利低波ETF':'中证红利'} · 紫线：中证500指数（000905）${growthBenchmark.length?' · 橙线：创业板指数（399006）':''}；${focusRange?'所选区间共同起点':'共同起点'} ${comparison.baseDate} = 0%。中证500截至 ${benchmark.at(-1).date}${growthBenchmark.length?`，创业板截至 ${growthBenchmark.at(-1).date}`:''} · Tushare日线。${focusRange?'已按所选区间归零；放大、缩小不改变基准。':'聚焦所选可按区间归零。'}${data.growthBenchmark&&!growthBenchmark.length?' 所选区间创业板日线不足，暂不显示。':''}` : '对比指数日线不足，暂显示原价格走势。' : '价格模式：原价格／指数点位；切换累计涨幅查看指数对比。';
      if(returnMode && data.benchmark && indexBenchmarkErrors.size)note.textContent+=` ${[...indexBenchmarkErrors].join('、')}刷新失败，保留已保存日线。`;
    }
    if (!svg || !points.length || el.clientWidth === 0) return;
    const monthPoints = range ? points.filter(p => p.date >= range[0] && p.date <= range[1]) : [];
    el.querySelector('[data-index-clear]').disabled = selected === null;
    const row = el.closest('.monthly-index-row');
    row?.querySelectorAll(annualMode ? '[data-index-year]' : '[data-index-month]').forEach(button => {
      button.setAttribute('aria-pressed', Number(button.dataset[field]) === selected);
      button.disabled = data.points.filter(p => valueFor(p) === Number(button.dataset[field])).length < 2;
    });
    const detailButton = el.querySelector('[data-index-month-detail]');
    if (detailButton) {
      detailButton.hidden = selected === null;
      if (selected !== null) detailButton.setAttribute(`data-${data.namespace}-year`, selected);
    }
    const width = svg.clientWidth, height = 290, left = 64, right = 18, top = 20, bottom = 36;
    const first = Date.parse(points[0].date), last = Date.parse(points.at(-1).date);
    if (indexChartFocus.has(viewKey(data)) && range) {
      const rangeKey = range.join(':');
      // Re-focus only when the selected interval changes; redraws retain manual zoom.
      if (indexChartFocus.get(viewKey(data)) !== rangeKey) {
        const a = Date.parse(range[0]), b = Date.parse(range[1]);
        indexChartViews.set(viewKey(data), [a, b === a ? a + 86400000 : b]);
        indexChartFocus.set(viewKey(data), rangeKey);
      }
    }
    const [start, end] = clampIndexChartView(...(indexChartViews.get(viewKey(data)) ?? [first, last]), first, last);
    const allPoints=[...points,...benchmark,...growthBenchmark];
    const visible = allPoints.filter(p => Date.parse(p.date) >= start && Date.parse(p.date) <= end);
    const zoomed = start > first || end < last;
    svg.classList.toggle('is-zoomed', zoomed);
    el.querySelector('[data-index-zoom="in"]').disabled = end - start <= Math.min(86400000, last - first);
    el.querySelector('[data-index-zoom="out"]').disabled = !zoomed;
    el.querySelector('[data-index-zoom="reset"]').disabled = !zoomed && !focusRange;
    el.querySelector('[data-index-zoom="selection"]').disabled = !monthPoints.length;
    const dateLabel = value => new Date(value).toISOString().slice(0, 10);
    // Persist numeric viewport metadata without adding visible explanatory copy.
    Object.assign(svg.dataset, {start:dateLabel(start),end:dateLabel(end),zoom:String((last-first)/(end-start)),
      selectedStart:range?.[0] ?? '',selectedEnd:range?.[1] ?? '',baseDate:comparison?.baseDate ?? ''});
    el.querySelector('.monthly-index-readout').textContent = '';
    // Include viewport-edge intersections only for connected segments.
    const values = visible.map(p => p.close);
    if (zoomed) for (const line of [points,benchmark,growthBenchmark]) for (let i = 1; i < line.length; i++) {
      const a = Date.parse(line[i-1].date), b = Date.parse(line[i].date);
      if (indexChartGap(line[i-1].date, line[i].date, data.namespace)) continue;
      for (const boundary of [start,end]) if (a < boundary && boundary < b) values.push(line[i-1].close+(line[i].close-line[i-1].close)*(boundary-a)/(b-a));
    }
    const prices = zoomed && values.length ? values : allPoints.map(p => p.close);
    const min = Math.min(...prices,...(comparison ? [0] : [])), max = Math.max(...prices,...(comparison ? [0] : []));
    const pad = Math.max((max - min) * 0.08, Math.abs(max) * 0.005, comparison ? 1 : .001), low = comparison ? (min < 0 ? min-pad : 0) : Math.max(0, min - pad), high = max + pad;
    Object.assign(svg.dataset, {low:String(low),high:String(high)});
    const x = date => left + (Date.parse(date) - start) / (end - start) * (width - left - right);
    const y = close => top + (high - close) / (high - low) * (height - top - bottom);
    // Exchange closures connect; missing or unverified sessions break every layer alike.
    const path = list => list.map((p, i) => `${!i || indexChartGap(list[i - 1].date, p.date, data.namespace) ? 'M' : 'L'}${x(p.date).toFixed(2)},${y(p.close).toFixed(2)}`).join(' ');
    svg.setAttribute('aria-label', comparison ? `${benchmark.length ? '红利标的与指数对比' : '红利低波ETF'}累计涨幅；左右键查看，+或-缩放，Esc恢复` : `${data.etf ? 'ETF前复权价格' : '指数日收盘'}走势；左右键查看，+或-缩放，Esc恢复`);
    let content = `<title>${comparison ? (benchmark.length ? '红利标的与指数累计涨幅对比' : '红利低波ETF累计涨幅') : data.etf ? 'ETF前复权价格走势' : '指数日收盘走势'}</title>`;
    if (range) {
      const a = Math.max(start, Date.parse(range[0])), b = Math.min(end, Date.parse(range[1]));
      if (b > a) content += `<rect x="${x(new Date(a).toISOString())}" y="${top}" width="${Math.max(0, x(new Date(b).toISOString()) - x(new Date(a).toISOString()))}" height="${height-top-bottom}" fill="#eaf1fb"/>`;
    }
    for (let i = 0; i < 5; i++) {
      const v = low + (high - low) * i / 4;
      if (comparison && Math.abs(y(v)-y(0)) < 14) continue;
      content += `<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#dfe5e9"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end" font-size="12" fill="#53616c">${comparison ? `${v.toFixed(1)}%` : v.toLocaleString('zh-CN', { minimumFractionDigits: data.etf ? 3 : 0, maximumFractionDigits: data.etf ? 3 : 0 })}</text>`;
    }
    if (comparison) content += `<line data-index-zero x1="${left}" x2="${width-right}" y1="${y(0)}" y2="${y(0)}" stroke="#53616c"/><text x="${left-8}" y="${y(0)+4}" text-anchor="end" font-size="12" fill="#53616c">0%</text>`;
    const tickCount = Math.min(width < 500 ? 3 : 5, Math.max(2, Math.floor((end - start) / 86400000) + 1));
    for (let i = 0; i < tickCount; i++) {
      const time = start + (end - start) * i / (tickCount - 1), date = dateLabel(time);
      const label = end - start > 3 * 365 * 86400000 ? date.slice(0, 4) : end - start > 90 * 86400000 ? date.slice(0, 7) : date.slice(5);
      content += `<text x="${x(new Date(time).toISOString())}" y="${height-10}" text-anchor="${i === 0 ? 'start' : i === tickCount - 1 ? 'end' : 'middle'}" font-size="12" fill="#53616c">${label}</text>`;
    }
    // A nested SVG clips off-screen prices while keeping axis labels readable.
    content += `<svg x="${left}" y="${top}" width="${width-left-right}" height="${height-top-bottom}" viewBox="${left} ${top} ${width-left-right} ${height-top-bottom}" overflow="hidden">`;
    content += `<path class="monthly-index-line" d="${path(points)}" fill="none" stroke="${selected === null ? '#2464bf' : '#7b8da1'}" stroke-width="1.6"/>`;
    if(benchmark.length)content+=`<path class="monthly-index-benchmark" d="${path(benchmark)}" fill="none" stroke="#795bb5" stroke-width="1.8"/>`;
    if(growthBenchmark.length)content+=`<path class="monthly-index-growth-benchmark" d="${path(growthBenchmark)}" fill="none" stroke="#a85c0a" stroke-width="1.8"/>`;
    if (monthPoints.length) {
      content += `<path class="monthly-index-highlight" d="${path(monthPoints)}" fill="none" stroke="#2464bf" stroke-width="3"/>`;
      for (const p of [monthPoints[0], monthPoints.at(-1)]) content += `<circle cx="${x(p.date)}" cy="${y(p.close)}" r="3.5" fill="#2464bf" stroke="white"/>`;
    }
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = content + '</svg><g data-index-cursor visibility="hidden"><line stroke="#53616c" stroke-dasharray="3 3"/><circle r="4" fill="#2464bf" stroke="white"/></g>';
    geometry.set(el, { x, y, width, left, right, start, end, first, last, points, benchmark, growthBenchmark, comparison,
      index: Math.max(0, points.findIndex(p => Date.parse(p.date) >= start)) });
  };
  const resize = new ResizeObserver(entries => entries.forEach(({target}) => draw(target)));
  const refreshBenchmark = async () => {
    if(!['127.0.0.1','localhost'].includes(globalThis.location?.hostname) || indexBenchmarkLoading || Date.now()-indexBenchmarkAttempt<60000) return;
    const charts=[...registered].filter(el=>payloadFor(el).benchmark);
    if(!charts.length)return;
    indexBenchmarkLoading=true;indexBenchmarkAttempt=Date.now();
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    try {
      await Promise.all([['benchmark','000905','中证500'],['growthBenchmark','399006','创业板']].map(async ([field,code,name])=>{
        const relevant=charts.filter(el=>payloadFor(el)[field]);
        if(!relevant.length)return;
        try {
          const saved=relevant.flatMap(el=>payloadFor(el)[field]).sort((a,b)=>a.date.localeCompare(b.date));
          const start=saved.length ? new Date(Date.parse(saved.at(-1).date)-14*86400000).toISOString().slice(0,10) : '2008-05-26';
          const query=new URLSearchParams({indexCode:code,startDate:start.replaceAll('-',''),endDate:today.replaceAll('-','')});
          const response=await fetch(`/api/csindex-performance?${query}`,{cache:'no-store',signal:AbortSignal.timeout(60000)});
          if(!response.ok)throw new Error('benchmark unavailable');
          const payload=await response.json();
          const points=(payload.data??[]).filter(p=>String(p.indexCode)===code).map(p=>({date:String(p.tradeDate).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:Number(p.close)})).filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&p.date<=today&&Number.isFinite(p.close)&&p.close>0);
          if(!points.length)throw new Error('benchmark empty');
          indexBenchmarkLatest[field]=[...new Map([...indexBenchmarkLatest[field],...points].map(p=>[p.date,p])).values()];
          indexBenchmarkErrors.delete(name);
          for(const el of registered) {
            const data=payloadFor(el);if(!data[field])continue;
            data[field]=[...new Map([...data[field],...points].map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
            data.comparison=chartReturns(data);
          }
        } catch { indexBenchmarkErrors.add(name); }
      }));
    } finally {indexBenchmarkLoading=false;for(const el of registered)if(payloadFor(el).benchmark)draw(el);}
  };
  const scan = () => {
    for (const el of registered) if (!el.isConnected) { resize.unobserve(el); registered.delete(el); }
    root.querySelectorAll('[data-index-chart]').forEach(el => { if (!registered.has(el)) { registered.add(el); resize.observe(el); draw(el); } });
    void refreshBenchmark();
  };
  const observer = new MutationObserver(records => { if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 && (node.matches?.('[data-index-chart]') || node.querySelector?.('[data-index-chart]'))))) scan(); });
  observer.observe(root, {childList: true, subtree: true}); scan();
  const setView = (el, start, end, preserveFocus = false) => {
    if (!preserveFocus) indexChartFocus.delete(viewKey(payloadFor(el)));
    const g = geometry.get(el);
    if (!g) return;
    indexChartViews.set(viewKey(payloadFor(el)), clampIndexChartView(start, end, g.first, g.last));
    draw(el);
  };
  const zoom = (el, action, anchor = 0.5) => {
    const g = geometry.get(el);
    if (!g) return;
    if (action === 'reset') return setView(el, g.first, g.last);
    if (action === 'selection') {
      const data = payloadFor(el), range = rangeFor(el, data, selectionFor(data));
      if (range) { indexChartFocus.set(viewKey(data), null); draw(el); }
      return;
    }
    const span = (g.end - g.start) * (action === 'in' ? 0.5 : 2);
    const center = g.start + (g.end - g.start) * anchor;
    setView(el, center - span * anchor, center + span * (1 - anchor), true);
  };
  (root.ownerDocument ?? root).addEventListener('click', event => {
    for (const el of registered) {
      if (el.querySelector('.monthly-index-svg')?.contains(event.target)) continue;
      el.querySelector('[data-index-cursor]')?.setAttribute('visibility', 'hidden');
      const readout = el.querySelector('.monthly-index-readout');
      if (readout) readout.textContent = '';
    }
  });
  root.addEventListener('click', event => {
    const metric=event.target.closest('[data-index-metric]');
    if(metric) { const el=metric.closest('[data-index-chart]');indexChartMetrics.set(viewKey(payloadFor(el)),metric.dataset.indexMetric);draw(el); }
    const zoomButton = event.target.closest('[data-index-zoom]');
    if (zoomButton && !zoomButton.disabled) zoom(zoomButton.closest('[data-index-chart]'), zoomButton.dataset.indexZoom);
    const button = event.target.closest('[data-index-month], [data-index-year], [data-index-clear]');
    if (!button || button.disabled) return;
    const el = button.closest('.monthly-index-row')?.querySelector('[data-index-chart]');
    if (!el) return;
    const data = payloadFor(el), month = button.hasAttribute('data-index-clear') ? null : Number(data.period === 'year' ? button.dataset.indexYear : button.dataset.indexMonth);
    indexMonthSelection.set(data.namespace + ':' + data.period, { year: data.year, month: selectionFor(data) === month ? null : month });
    if (!rangeFor(el, data, selectionFor(data))) indexChartFocus.delete(viewKey(data));
    draw(el);
    if (button.hasAttribute('data-index-clear')) el.querySelector('svg')?.focus({preventScroll:true});
    else if (getComputedStyle(el.closest('.monthly-index-row')).gridTemplateColumns.split(' ').length === 1) el.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start'});
  });
  const inspect = (el, index) => {
    const g = geometry.get(el), data = payloadFor(el);
    if (!g) return;
    const firstVisible = g.points.findIndex(p => Date.parse(p.date) >= g.start);
    const lastVisible = g.points.findLastIndex(p => Date.parse(p.date) <= g.end);
    if (firstVisible < 0 || lastVisible < firstVisible) return;
    g.index = Math.max(firstVisible, Math.min(lastVisible, index));
    const p = g.points[g.index], cursor = el.querySelector('[data-index-cursor]');
    cursor.setAttribute('visibility','visible');
    const line = cursor.querySelector('line'), circle = cursor.querySelector('circle');
    for (const name of ['x1','x2']) line.setAttribute(name,g.x(p.date));
    line.setAttribute('y1',20); line.setAttribute('y2',254);
    circle.setAttribute('cx',g.x(p.date)); circle.setAttribute('cy',g.y(p.close));
    const reference=g.benchmark.find(b=>b.date===p.date), growth=g.growthBenchmark.find(b=>b.date===p.date);
    const readout=el.querySelector('.monthly-index-readout');
    readout.replaceChildren(document.createTextNode(p.date));
    const addReading=(series,selector,text)=>{
      const span=document.createElement('span');
      span.dataset.indexSeries=series;
      span.style.color=el.querySelector(selector)?.getAttribute('stroke') ?? '#53616c';
      span.textContent=text;
      readout.append(document.createTextNode(' · '),span);
    };
    const primaryLine=p.date>=el.querySelector('.monthly-index-svg').dataset.selectedStart && p.date<=el.querySelector('.monthly-index-svg').dataset.selectedEnd ? '.monthly-index-highlight' : '.monthly-index-line';
    if(g.comparison) {
      addReading('primary',primaryLine,`${data.etf?'红利低波ETF':'中证红利'} ${p.close.toFixed(2)}%`);
      if(g.benchmark.length)addReading('benchmark','.monthly-index-benchmark',`中证500 ${reference?reference.close.toFixed(2)+'%':'当日数据缺失'}`);
      if(g.growthBenchmark.length)addReading('growthBenchmark','.monthly-index-growth-benchmark',`创业板 ${growth?growth.close.toFixed(2)+'%':'当日数据缺失'}`);
    } else addReading('primary',primaryLine,`收盘 ${p.close.toLocaleString('zh-CN',{minimumFractionDigits:data.etf ? 3 : 2,maximumFractionDigits:data.etf ? 3 : 2})} ${data.etf ? '元（前复权）' : '点'}`);
  };
  let drag = null;
  root.addEventListener('pointerdown', event => {
    const svg = event.target.closest('.monthly-index-svg'), el = svg?.closest('[data-index-chart]'), g = geometry.get(el);
    if (!g || event.button !== 0 || (g.start === g.first && g.end === g.last)) return;
    drag = { ...g, el, svg, id: event.pointerId, x: event.clientX };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-dragging');
  });
  const stopDrag = event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.svg.classList.remove('is-dragging');
    if (drag.svg.hasPointerCapture(drag.id)) drag.svg.releasePointerCapture(drag.id);
    drag = null;
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(name, stopDrag);
  root.addEventListener('wheel', event => {
    const svg = event.target.closest('.monthly-index-svg');
    if (!svg || !(event.ctrlKey || event.metaKey) || !event.deltaY) return;
    const el = svg.closest('[data-index-chart]'), g = geometry.get(el);
    if (!g) return;
    event.preventDefault();
    const anchor = Math.max(0, Math.min(1, (event.clientX - svg.getBoundingClientRect().left - g.left) / (g.width - g.left - g.right)));
    zoom(el, event.deltaY < 0 ? 'in' : 'out', anchor);
  }, {passive: false});
  root.addEventListener('pointermove', event => {
    if (drag && event.pointerId === drag.id) {
      const shift = (event.clientX - drag.x) / (drag.width - drag.left - drag.right) * (drag.end - drag.start);
      setView(drag.el, drag.start - shift, drag.end - shift, Boolean(drag.comparison));
      return;
    }
    const svg = event.target.closest('.monthly-index-svg'), el = svg?.closest('[data-index-chart]'), g = geometry.get(el);
    if (!g) return;
    const date = g.start + (event.clientX - svg.getBoundingClientRect().left - g.left) / (g.width - g.left - g.right) * (g.end - g.start);
    const points = g.points;
    let index = 0; points.forEach((p, i) => { if (Math.abs(Date.parse(p.date) - date) < Math.abs(Date.parse(points[index].date) - date)) index = i; });
    inspect(el,index);
  });
  root.addEventListener('keydown', event => {
    const svg = event.target.closest('.monthly-index-svg');
    if (!svg) return;
    const action = {'+':'in', '=':'in', '-':'out', '−':'out', Escape:'reset'}[event.key];
    if (action) { event.preventDefault(); zoom(svg.closest('[data-index-chart]'), action); return; }
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault(); const el = svg.closest('[data-index-chart]');
    inspect(el,(geometry.get(el)?.index ?? 0)+(event.key === 'ArrowLeft' ? -1 : 1));
  });
}
