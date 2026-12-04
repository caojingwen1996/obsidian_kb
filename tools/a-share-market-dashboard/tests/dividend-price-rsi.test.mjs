import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDividendWeeklyBollinger } from '../src/dividend-bollinger.mjs';
import { cnTradingDay } from '../src/cn-trading-calendar.mjs';
import { renderRotationComparison, renderInvestmentOverview, qqqInvestmentReturns, renderTemperatureHistory, summarizeColdTemperature, groupDividendPriceRsiEvents, yearDividendPriceRsiView, summarizeDividendPriceRsi, focusDividendPriceRsiView, calculateDividendPriceRsi, clampDividendPriceRsiView, zoomDividendPriceRsiView, presetDividendPriceRsiView, resizeDividendPriceRsiView, renderDividendPriceRsiChart, renderDividendPriceRsiSvg } from '../src/dividend-price-rsi.mjs';

const weekDates = ['2026-03-06','2026-03-13','2026-03-20','2026-03-27','2026-04-03','2026-04-10','2026-04-17','2026-04-24','2026-04-30','2026-05-08','2026-05-15'];
const weekly = prices => prices.map((close, i) => ({ date: weekDates[i], close }));
const monthDates = ['2025-01-27','2025-02-28','2025-03-31','2025-04-30','2025-05-30','2025-06-30','2025-07-31','2025-08-29','2025-09-30','2025-10-31','2025-11-28'];
const monthly = prices => prices.map((close, i) => ({ date: monthDates[i], close }));
// Synthetic daily fixture: unchanged closes between the specified month-end moves.
const dailyFromMonthly = rows => {
  const prices = new Map(rows.map(row => [row.date,row.close])), result = [];
  let close = rows[0].close;
  for (let stamp = Date.parse(rows[0].date); stamp <= Date.parse(rows.at(-1).date); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (cnTradingDay(date) !== true) continue;
    close = prices.get(date) ?? close; result.push({date,close});
  }
  return result;
};
const seed = [100,110,100,110,100,110,100];
const asOf = new Date('2026-11-19T13:00:00+08:00');
test('CSI yield metrics keep their own values and dates independent of ETF prices and chart range', () => {
  const csiSignal={dividendYield2:4.237,bond10yYield:1.586,indexDate:'2026-11-18',bondDate:'2026-11-17',sourceNote:'来源 <核验>'};
  const html=renderDividendPriceRsiChart(weekly(seed),{asOf,unit:'元',indexCode:'515450',csiSignal});
  assert.match(html,/中证红利指数股息率2/);
  assert.match(html,/中国10年国债收益率/);
  assert.match(html,/data-price-csi-yield-value>4\.24%/);
  assert.match(html,/data-price-csi-bond-value>1\.59%/);
  assert.match(html,/估值日 2026-11-18 · 000922/);
  assert.match(html,/数据日 2026-11-17/);
  assert.match(html,/来源 &lt;核验&gt;/);
  assert.doesNotMatch(html,/来源 <核验>/);
});

test('CSI yield metrics distinguish missing, non-finite and real zero values and retain dated values on failure', () => {
  const missing=renderDividendPriceRsiChart([],{asOf,csiSignal:null});
  assert.match(missing,/data-price-csi-yield-value>暂无数据/);
  assert.match(missing,/data-price-csi-bond-value>暂无数据/);
  assert.match(missing,/数据日期缺失/);
  const partial=renderDividendPriceRsiChart([],{asOf,csiSignal:{dividendYield2:NaN,bond10yYield:0}});
  assert.match(partial,/data-price-csi-yield-value>暂无数据/);
  assert.match(partial,/data-price-csi-bond-value>0\.00%/);
  assert.doesNotMatch(partial,/NaN|Infinity/);
  const failed=renderDividendPriceRsiChart([],{asOf,csiSignal:{dividendYield2:4.24,indexDate:'2026-11-18'},csiSignalError:'更新失败：HTTP <503>，保留最近记录'});
  assert.match(failed,/data-price-csi-yield-value>4\.24%/);
  assert.match(failed,/估值日 2026-11-18/);
  assert.match(failed,/更新失败：HTTP &lt;503&gt;/);
});

test('CSI refresh bookkeeping stays in collapsed sources while data dates and errors remain in the main card', () => {
  const html = renderDividendPriceRsiChart(weekly(seed), { asOf, csiSignal: { dividendYield2: 4.26, bond10yYield: 1.5755, indexDate: '2026-11-18', bondDate: '2026-11-17' },
    csiRefreshNotice: 'AKShare · 已保存到现有Excel · 核对时间 <2026-11-20 10:10:27>', csiSignalError: '更新失败，保留最近记录' });
  const [main, sources] = html.split('<details class="dividend-bollinger-method" data-dividend-disclosure="price-rsi-method">');
  assert.ok(sources);
  assert.doesNotMatch(main, /data-price-csi-refresh|已保存到现有Excel|核对时间/);
  assert.match(main, /估值日 2026-11-18/); assert.match(main, /数据日 2026-11-17/);
  assert.match(main, /data-price-csi-error[^>]*>更新失败，保留最近记录/);
  assert.match(sources, /data-price-csi-refresh/);
  assert.match(sources, /核对时间 &lt;2026-11-20 10:10:27&gt;/);
  assert.equal((html.match(/data-price-csi-refresh/g) ?? []).length, 1);
});

test('latest weekly RSI aggregates daily prices before six-change initialization and smoothing', () => {
  assert.deepEqual(calculateDividendPriceRsi(weekly(seed),{asOf}).latestWeeklyRsi,{value:50,date:'2026-04-17',status:'confirmed',quoteAt:null,source:null,warning:'暂未取得更新报价，按最近收盘计算。'});
  const rows=[...weekly([...seed,160]),{date:'2026-04-20',close:999}];
  const result=calculateDividendPriceRsi(rows,{asOf});
  assert.ok(Math.abs(result.latestWeeklyRsi.value-850/11)<1e-10);
  assert.equal(result.latestWeeklyRsi.date,'2026-04-24');
  const html=renderDividendPriceRsiChart(rows,{asOf});
  assert.match(html,/周线 RSI\(6\)/);
  assert.doesNotMatch(html,/日线 RSI\(6\)/);
  assert.match(html,/data-price-rsi-latest-value>77\.27<\/strong>/);
  assert.match(html,/收盘日 2026-04-24 · 该周已收盘/);
});

test('latest weekly RSI shows an unfinished week dynamically and confirms only after its closing session', () => {
  const rows=[...weekly(seed),{date:'2026-04-22',close:160},{date:'2026-04-24',close:200}];
  const before=calculateDividendPriceRsi(rows,{asOf:new Date('2026-04-24T14:59:00+08:00')});
  const after=calculateDividendPriceRsi(rows,{asOf:new Date('2026-04-24T15:00:00+08:00')});
  assert.equal(before.latestWeeklyRsi.date,'2026-04-22');
  assert.equal(before.latestWeeklyRsi.status,'partial');
  assert.ok(Math.abs(before.latestWeeklyRsi.value-850/11)<1e-10);
  assert.equal(before.weeklyThrough,'2026-04-17');
  assert.equal(after.latestWeeklyRsi.date,'2026-04-24');
  assert.equal(after.latestWeeklyRsi.status,'confirmed');
  assert.ok(Math.abs(after.latestWeeklyRsi.value-250/3)<1e-10);
  const html=renderDividendPriceRsiChart(rows,{asOf:new Date('2026-04-24T14:59:00+08:00')});
  assert.match(html,/本周未收盘（动态值）/);
  const missing=renderDividendPriceRsiChart(rows.slice(0,-1),{asOf:new Date('2026-04-27T10:00:00+08:00')});
  assert.match(missing,/周末收盘数据缺失（暂估）/);
  assert.doesNotMatch(missing,/本周未收盘（动态值）/);
  const holiday=calculateDividendPriceRsi([...weekly([...seed,160]),{date:'2026-04-30',close:200}],{asOf:new Date('2026-04-30T15:00:00+08:00')});
  assert.equal(holiday.latestWeeklyRsi.status,'confirmed');
});

test('weekly RSI distinguishes missing, fewer than seven weekly closes, zero and failed refresh', () => {
  assert.deepEqual(calculateDividendPriceRsi([],{asOf}).latestWeeklyRsi,{value:null,date:null,status:null,quoteAt:null,source:null,warning:'暂未取得更新报价，按最近收盘计算。'});
  assert.match(renderDividendPriceRsiChart([],{asOf}),/data-price-rsi-latest-value>暂无数据/);
  const dailyDates=['2026-03-02','2026-03-03','2026-03-04','2026-03-05','2026-03-06','2026-03-09','2026-03-10'];
  const short=renderDividendPriceRsiChart(dailyDates.map((date,i)=>({date,close:seed[i]})),{asOf});
  assert.match(short,/data-price-rsi-latest-value>数据不足/);
  assert.match(short,/至少需要7个周收盘价/);
  assert.match(renderDividendPriceRsiChart(weekly([7,6,5,4,3,2,1]),{asOf}),/data-price-rsi-latest-value>0\.00/);
  const failed=renderDividendPriceRsiChart(weekly(seed),{asOf,indexStatus:'error',indexError:'断网'});
  assert.match(failed,/data-price-rsi-latest-value>50\.00/);
  assert.match(failed,/收盘日 2026-04-17/);
  assert.match(failed,/更新失败：断网/);
});

test('weekly crossings are exclusive, seeded with six changes and do not repeat while below', () => {
  const result = calculateDividendPriceRsi(weekly([...seed,60,50,40,30]), { asOf });
  const down = result.signals.filter(p => p.direction === 'down');
  assert.deepEqual(down.map(p => [p.date,p.threshold]), [['2026-04-24',30],['2026-04-30',25],['2026-05-15',20]]);
  assert.equal(down[0].previousRsi,50);
  assert.ok(Math.abs(down[0].rsi-100*5/18)<1e-10);
  const simultaneous = calculateDividendPriceRsi(weekly([...seed,40,35,30]), { asOf }).signals;
  assert.deepEqual(simultaneous.map(p => p.threshold),[25]);
  assert.equal(simultaneous[0].close,40);
});

test('monthly up80 is a crossing, not every month over80, and no weekly up83 is emitted', () => {
  const result = calculateDividendPriceRsi(dailyFromMonthly(monthly([...seed,230,240,150,500])),{asOf});
  assert.deepEqual(result.signals.filter(p => p.direction==='up').map(p=>[p.date,p.threshold,p.timeframe]),[
    ['2025-08-29',80,'month'],['2025-11-28',80,'month'],
  ]);
  assert.ok(Math.abs(result.signals.find(p=>p.date==='2025-08-29').rsi-100*31/36)<1e-10);
});

test('dynamic monthly crossings confirm at daily close before month-end and survive a later reversal', () => {
  const rows = dailyFromMonthly([...monthly(seed),{date:'2025-08-28',close:230},{date:'2025-08-29',close:100}]);
  const before = calculateDividendPriceRsi(rows,{asOf:new Date('2025-08-28T14:59:00+08:00')});
  assert.equal(before.priceThrough,'2025-08-27');
  assert.equal(before.signals.filter(p=>p.direction==='up').length,0);
  const after = calculateDividendPriceRsi(rows,{asOf:new Date('2025-08-28T15:00:00+08:00')});
  assert.equal(after.monthlyThrough,'2025-07-31');
  assert.equal(after.monthlyDynamicThrough,'2025-08-28');
  assert.deepEqual(after.signals.filter(p=>p.direction==='up').map(p=>p.date),['2025-08-28']);
  const final = calculateDividendPriceRsi(rows,{asOf:new Date('2025-09-01T16:00:00+08:00')});
  assert.ok(final.latestMonthlyRsi.value<80);
  assert.deepEqual(final.signals.filter(p=>p.direction==='up'),after.signals.filter(p=>p.direction==='up'));
  const missing = calculateDividendPriceRsi(rows.filter(p=>p.date!=='2025-08-27'),{asOf:new Date('2025-09-01T16:00:00+08:00')});
  assert.equal(missing.monthlyDynamicIncomplete,true);
  assert.equal(missing.signals.filter(p=>p.direction==='up').length,0);
});

test('Friday holidays use Thursday close; missing Friday and current week are not confirmed', () => {
  const rows = weekly([...seed,60]);
  const before = calculateDividendPriceRsi([...rows,{date:'2026-04-29',close:1},{date:'2026-04-30',close:1}],{asOf:new Date('2026-04-30T14:00:00+08:00')});
  assert.equal(before.weeklyThrough,'2026-04-24');
  const after = calculateDividendPriceRsi([...rows,{date:'2026-04-30',close:1}],{asOf:new Date('2026-04-30T16:00:00+08:00')});
  assert.equal(after.weeklyThrough,'2026-04-30');
  assert.equal(after.signals.find(p=>p.date==='2026-04-30'&&p.timeframe==='week').threshold,20);
  const stale = calculateDividendPriceRsi([...weekly(seed),{date:'2026-04-23',close:1}],{asOf});
  assert.equal(stale.signals.length,0);
  assert.equal(stale.incompleteHistory,true);
});

test('invalid/future/holiday rows are excluded; absent or flat history stays finite', () => {
  const rows=[...weekly(seed),{date:'bad',close:1},{date:'2026-02-30',close:1},{date:'2026-04-18',close:1},{date:'2026-04-20',close:NaN},{date:'2026-04-21',close:0},{date:'2027-01-01',close:999}];
  assert.deepEqual(calculateDividendPriceRsi(rows.reverse(),{asOf}).points,weekly(seed));
  assert.match(renderDividendPriceRsiChart([]),/data-status="missing"/);
  assert.doesNotMatch(renderDividendPriceRsiChart([]),/<svg|NaN|Infinity/);
  assert.match(renderDividendPriceRsiChart(weekly([100]),{asOf}),/data-status="insufficient"/);
  const flat=calculateDividendPriceRsi(weekly(Array(11).fill(100)),{asOf});
  assert.equal(flat.signals.length,0);
  assert.doesNotMatch(renderDividendPriceRsiSvg(flat),/NaN|Infinity/);
});

test('price geometry, marker sizes and accessible readouts survive narrow layout', () => {
  const data=calculateDividendPriceRsi(weekly([...seed,60,50,40,30]),{asOf});
  for(const width of [640,280]) {
    const html=renderDividendPriceRsiSvg(data,{width,unit:'元',decimals:4});
    const markers=[...html.matchAll(/data-price-rsi-date="([^"]+)"[^>]+d="M([\d.]+),([\d.]+) L([\d.]+),([\d.]+) L([\d.]+),([\d.]+) Z"/g)];
    assert.equal(markers.length,3);
    for(const [,date,x1,y1,x2,,x3,y3] of markers) {
      assert.ok(Math.abs(Number(x2)-Number(x1)-14)<1e-8);
      assert.ok(Math.abs(Number(y3)-Number(y1)-11.55)<1e-8);
      assert.ok(Math.abs(Number(x3)-(Number(x1)+Number(x2))/2)<1e-8);
      assert.ok(data.signals.some(p=>p.date===date));
    }
    assert.match(html,/data-chart-readout-index=/);
    assert.match(html,/tabindex="0"/);
    assert.match(html,/价格 \/ 元/);
  }
  const html=renderDividendPriceRsiChart(weekly([...seed,60]),{asOf,indexStatus:'error',indexError:'<断网>',unit:'元'});
  assert.match(html,/前复权日收盘价/);
  assert.match(html,/更新失败：&lt;断网&gt;/);
  assert.match(html,/保留已有数据/);
  assert.doesNotMatch(html,/上穿72|上穿83|data-rsi-range|超买区间/);
  assert.match(html,/候选规则预览/);
});

const zoomDay = 86400000;
const zoomStamp = date => Date.parse(`${date}T00:00:00Z`);
const zoomPoints = [{date:'2026-01-01',close:10},{date:'2026-05-01',close:20}];

test('statistics count exclusive crossings and daily lower touches separately, including same-day triggers', () => {
  const data = calculateDividendPriceRsi(weekly([...seed,40,35,30]), { asOf });
  data.lowerBandTouches = [{date:'2026-04-24',close:40,lower:42,period:20,multiplier:2}, {date:'2026-04-27',close:39,lower:41,period:20,multiplier:2}];
  const summary = summarizeDividendPriceRsi(data, {start:zoomStamp('2026-04-24'),end:zoomStamp('2026-04-24')});
  assert.deepEqual(summary.categories.map(row => [row.key,row.count,row.total]), [
    ['down-30',0,0], ['down-25',1,1], ['down-20',0,0], ['watch-80',0,0], ['exit-80',0,0], ['lower',1,2],
  ]);
  assert.equal(summary.visible.length,2);
  assert.deepEqual(summary.events.map(event => event.date),['2026-04-27','2026-04-24','2026-04-24']);
  const all = summarizeDividendPriceRsi(data, {start:zoomStamp('2026-04-24'),end:zoomStamp('2026-04-24')}, 'all');
  assert.deepEqual(all.categories.map(row => row.count), [0,1,0,0,0,2]);
  assert.deepEqual(all.visible,summary.visible);
  const emptyView = {start:zoomStamp('2026-05-01'),end:zoomStamp('2026-05-31')};
  assert.deepEqual(summarizeDividendPriceRsi(data,emptyView).categories.map(row=>row.count),[0,0,0,0,0,0]);
  assert.deepEqual(summarizeDividendPriceRsi(data,emptyView,'all').categories.map(row=>row.count),[0,1,0,0,0,2]);
  assert.equal(summarizeDividendPriceRsi({signals:[],lowerBandTouches:[]}).events.length,0);
});

test('detail location centers a ninety-day window on the trigger and clamps only at historical boundaries', () => {
  const focused = focusDividendPriceRsiView(zoomPoints,'2026-03-01');
  assert.equal(focused.end-focused.start,90*zoomDay);
  assert.equal((focused.end+focused.start)/2,zoomStamp('2026-03-01'));
  assert.equal(focusDividendPriceRsiView(zoomPoints,'2026-01-01').start,zoomStamp('2026-01-01'));
  assert.equal(focusDividendPriceRsiView(zoomPoints,'2026-05-01').end,zoomStamp('2026-05-01'));
  assert.deepEqual(focusDividendPriceRsiView(zoomPoints,'invalid'),clampDividendPriceRsiView(zoomPoints));
});

test('details merge dates before pagination while retaining every category and its trigger data', () => {
  const events = Array.from({length:11}, (_, i) => ({date:`2026-06-${String(i + 1).padStart(2,'0')}`,close:1.2,category:'lower',lower:1.3}));
  events.push({date:'2026-06-02',close:1.2,category:'down-20',rsi:18.99,previousRsi:26});
  events.push({date:'2026-06-02',close:1.2,category:'up-80',rsi:81,previousRsi:79});
  const before = structuredClone(events);
  const dates = groupDividendPriceRsiEvents(events);
  assert.equal(dates.length,11);
  assert.equal(dates[0].date,'2026-06-11');
  assert.equal(dates.at(-1).date,'2026-06-01');
  assert.equal(dates[9].date,'2026-06-02');
  assert.deepEqual(dates[9].events.map(event=>event.category),['lower','down-20','up-80']);
  assert.deepEqual(dates[9].events.map(event=>event.lower ?? event.rsi),[1.3,18.99,81]);
  assert.equal(dates.slice(0,10).flatMap(day=>day.events).length,12);
  assert.deepEqual(groupDividendPriceRsiEvents(events.filter(event=>event.category==='down-20'))[0].events,[events[11]]);
  assert.deepEqual(groupDividendPriceRsiEvents([]),[]);
  assert.deepEqual(events,before);
});

test('repeated zoom preserves the hovered trigger horizontal position', () => {
  let view=clampDividendPriceRsiView(zoomPoints);
  const date=zoomStamp('2026-02-15'), ratio=(date-view.start)/(view.end-view.start);
  for(let i=0;i<12;i++) {
    view=zoomDividendPriceRsiView(zoomPoints,view,'in',ratio,.85);
    assert.ok(Math.abs(view.start+(view.end-view.start)*ratio-date)<1);
  }
});

test('dashboard details expose date, price and both RSI values while legend stays free of counts', () => {
  const data=weekly([...seed,40,35,30]);
  const html=renderDividendPriceRsiChart(data,{asOf,unit:'元'});
  assert.match(html,/data-price-rsi-locate="2026-04-24"/);
  assert.match(html,/RSI 50\.00 → 22\.73/);
  assert.match(html,/40\.0000<small>元/);
  assert.match(html,/data-price-rsi-scope="all"/);
  assert.match(html,/data-price-rsi-count="down-25">1</);
  assert.doesNotMatch(html.split('class="price-rsi-legend"')[1].split('class="price-rsi-controls"')[0],/次|历史/);
  assert.match(renderDividendPriceRsiSvg(calculateDividendPriceRsi(data,{asOf}),{pinned:'2026-04-24'}),/class="price-rsi-pinned"/);
});

test('zoom is reversible, anchored, bounded to history and limited to a two-week window', () => {
  const full = clampDividendPriceRsiView(zoomPoints);
  const centered = zoomDividendPriceRsiView(zoomPoints, full, 'in');
  assert.equal(centered.end-centered.start, (full.end-full.start)*.8);
  assert.equal((centered.start+centered.end)/2, (full.start+full.end)/2);
  assert.deepEqual(zoomDividendPriceRsiView(zoomPoints, centered, 'out'), full);
  const anchored = zoomDividendPriceRsiView(zoomPoints, full, 'in', .25);
  assert.equal(anchored.start+(anchored.end-anchored.start)*.25, full.start+(full.end-full.start)*.25);
  let smallest = full;
  for (let i=0; i<20; i++) smallest = zoomDividendPriceRsiView(zoomPoints, smallest, 'in');
  assert.equal(smallest.end-smallest.start, 14*zoomDay);
  assert.deepEqual(zoomDividendPriceRsiView(zoomPoints, smallest, 'reset'), full);
  assert.deepEqual(zoomDividendPriceRsiView(zoomPoints, full, 'out'), full);
});

test('panning clamps at both ends and preserves span; invalid or short-history ranges recover safely', () => {
  const full = clampDividendPriceRsiView(zoomPoints);
  const early = clampDividendPriceRsiView(zoomPoints, {start:full.first-30*zoomDay,end:full.first});
  assert.equal(early.start, full.first);
  assert.equal(early.end-early.start, 30*zoomDay);
  const late = clampDividendPriceRsiView(zoomPoints, {start:full.last,end:full.last+30*zoomDay});
  assert.equal(late.end, full.last);
  assert.equal(late.end-late.start, 30*zoomDay);
  assert.deepEqual(clampDividendPriceRsiView(zoomPoints,{start:NaN,end:full.last}),full);
  const short = [{date:'2026-01-01',close:10},{date:'2026-01-03',close:11}];
  assert.deepEqual(zoomDividendPriceRsiView(short,null,'in'),clampDividendPriceRsiView(short));
});

test('zoom displays only visible prices and original signals without recomputing RSI', () => {
  const data = calculateDividendPriceRsi(weekly([...seed,60,50,40,30]),{asOf});
  const before = structuredClone(data);
  const html = renderDividendPriceRsiSvg(data,{width:280,view:{start:zoomStamp('2026-04-27'),end:zoomStamp('2026-05-15')}});
  assert.deepEqual([...html.matchAll(/data-price-rsi-date="([^"]+)"/g)].map(p=>p[1]), ['2026-04-30','2026-05-15']);
  assert.match(html,/data-chart-readout-index="0"/);
  assert.match(html,/下穿25/);
  assert.doesNotMatch(html,/2026-03-06|NaN|Infinity/);
  assert.deepEqual(data,before);
});

test('sparse zoom windows show a finite single point or an explicit empty state', () => {
  const data = {points:zoomPoints,signals:[]};
  const single = renderDividendPriceRsiSvg(data,{view:{start:zoomStamp('2026-01-01'),end:zoomStamp('2026-01-15')}});
  assert.match(single,/class="price-rsi-single"/);
  assert.doesNotMatch(single,/NaN|Infinity/);
  const empty = renderDividendPriceRsiSvg(data,{view:{start:zoomStamp('2026-02-01'),end:zoomStamp('2026-02-15')}});
  assert.match(empty,/当前区间暂无已保存行情/);
  assert.match(empty,/tabindex="0"/);
  assert.doesNotMatch(empty,/NaN|Infinity/);
});

test('ready charts expose zoom controls and dates; unavailable charts do not', () => {
  const html = renderDividendPriceRsiChart(weekly(seed),{asOf,namespace:'spdividend'});
  assert.match(html,/data-price-rsi-zoom="in"/);
  assert.match(html,/data-price-rsi-zoom="out" disabled/);
  assert.match(html,/data-price-rsi-zoom="reset"[^>]* disabled/);
  assert.match(html,/data-price-rsi-window aria-live="polite"/);
  assert.doesNotMatch(renderDividendPriceRsiChart([]),/data-price-rsi-zoom/);
});

test('monthly latest uses monthly closes and distinguishes dynamic, confirmed and missing month-end', () => {
  const rows=[...monthly(seed),{date:'2025-08-28',close:160},{date:'2025-08-29',close:200}];
  const before=calculateDividendPriceRsi(rows,{asOf:new Date('2025-08-29T14:00:00+08:00')}).latestMonthlyRsi;
  assert.ok(Math.abs(before.value-850/11)<1e-10);
  assert.equal(before.date,'2025-08-28');
  assert.equal(before.status,'partial');
  const after=calculateDividendPriceRsi(rows,{asOf:new Date('2025-08-29T15:00:00+08:00')}).latestMonthlyRsi;
  assert.equal(after.status,'confirmed');
  assert.ok(Math.abs(after.value-250/3)<1e-10);
  const missing=calculateDividendPriceRsi(rows.slice(0,-1),{asOf:new Date('2025-09-01T10:00:00+08:00')}).latestMonthlyRsi;
  assert.equal(missing.status,'missing');
  assert.equal(calculateDividendPriceRsi(weekly(seed),{asOf}).latestMonthlyRsi.value,null);
  assert.equal(calculateDividendPriceRsi(monthly([7,6,5,4,3,2,1]),{asOf}).latestMonthlyRsi.value,0);
});

const quoteAsOf = new Date('2025-08-29T14:00:00+08:00');
const quoteHistory = [...monthly(seed),{date:'2025-08-28',close:100}];
const quoteOptions = {asOf:quoteAsOf,monthlyQuote:{data:{code:'000922',price:300,prevClose:100,quoteTimestamp:quoteAsOf.getTime()/1000},proxySource:'参考报价'}};

test('weekly and monthly estimates share quotes without changing prices or confirmed signals', () => {
  const closed=calculateDividendPriceRsi(quoteHistory,{asOf:quoteAsOf});
  const live=calculateDividendPriceRsi(quoteHistory,quoteOptions);
  assert.ok(live.latestMonthlyRsi.value>80);
  assert.equal(live.latestMonthlyRsi.status,'quote');
  assert.equal(live.latestMonthlyRsi.quoteAt,'2025-08-29 14:00:00');
  assert.ok(live.latestWeeklyRsi.value > closed.latestWeeklyRsi.value);
  assert.equal(live.latestWeeklyRsi.status,'quote');
  assert.equal(live.latestWeeklyRsi.quoteAt,live.latestMonthlyRsi.quoteAt);
  assert.equal(live.weeklyThrough,closed.weeklyThrough);
  assert.deepEqual(live.lowerBandTouches,closed.lowerBandTouches);
  assert.deepEqual(live.points,closed.points);
  assert.deepEqual(live.signals,closed.signals);
  assert.equal(live.monthlyThrough,closed.monthlyThrough);
  const html=renderDividendPriceRsiChart(quoteHistory,quoteOptions);
  assert.match(html,/月线 RSI\(6\)/);
  assert.match(html,/本月未收盘（报价估算，可能延迟）/);
  assert.match(html,/本周未收盘（报价估算，可能延迟）/);
  assert.match(html,/报价 2025-08-29 14:00:00/);
});

test('ETF reference quote is aligned to the saved adjusted scale; missing raw anchor and ex-date fall back', () => {
  const options={...quoteOptions,unit:'元',indexCode:'515450',unadjustedHistory:[{date:'2025-08-28',close:200}],
    monthlyQuote:{data:{...quoteOptions.monthlyQuote.data,code:'515450',price:600,prevClose:200}}};
  const result=calculateDividendPriceRsi(quoteHistory,options);
  assert.equal(result.latestMonthlyRsi.value,calculateDividendPriceRsi(quoteHistory,quoteOptions).latestMonthlyRsi.value);
  for(const overrides of [{unadjustedHistory:[]},{distributions:[{exDate:'2025-08-29',cashPerShare:1}]}]) {
    const bad=calculateDividendPriceRsi(quoteHistory,{...options,...overrides}).latestMonthlyRsi;
    assert.equal(bad.quoteAt,null);
    assert.equal(bad.value,50);
    assert.match(bad.warning,/参考报价未采用/);
    const week=calculateDividendPriceRsi(quoteHistory,{...options,...overrides}).latestWeeklyRsi;
    assert.equal(week.quoteAt,null);
    assert.equal(week.value,calculateDividendPriceRsi(quoteHistory,{asOf:quoteAsOf}).latestWeeklyRsi.value);
  }
});

test('wrong, future, stale, unaligned and gapped quotes cannot silently replace the monthly close estimate', () => {
  for (const bad of [{code:'515450'},{price:0},{price:NaN},{prevClose:110},{quoteTimestamp:quoteAsOf.getTime()/1000+600},
    {quoteTimestamp:new Date('2025-08-27T14:00:00+08:00').getTime()/1000}]) {
    const latest=calculateDividendPriceRsi(quoteHistory,{...quoteOptions,monthlyQuote:{data:{...quoteOptions.monthlyQuote.data,...bad}}}).latestMonthlyRsi;
    assert.equal(latest.quoteAt,null);
    assert.equal(latest.value,50);
    assert.match(latest.warning,/参考报价未采用/);
    const week=calculateDividendPriceRsi(quoteHistory,{...quoteOptions,monthlyQuote:{data:{...quoteOptions.monthlyQuote.data,...bad}}}).latestWeeklyRsi;
    assert.equal(week.quoteAt,null);
    assert.equal(week.value,calculateDividendPriceRsi(quoteHistory,{asOf:quoteAsOf}).latestWeeklyRsi.value);
  }
  const gap=calculateDividendPriceRsi(monthly(seed),quoteOptions).latestMonthlyRsi;
  assert.match(gap.warning,/缺少交易日/);
  const failed=calculateDividendPriceRsi(quoteHistory,{...quoteOptions,monthlyQuoteError:'报价更新失败；保留原报价'}).latestMonthlyRsi;
  assert.equal(failed.quoteAt,'2025-08-29 14:00:00');
  assert.match(failed.warning,/报价更新失败/);
  const missing=renderDividendPriceRsiChart([],{monthlyQuoteError:'断网'});
  assert.match(missing,/data-price-rsi-monthly-value>暂无数据/);
  assert.match(missing,/至少需要7个月收盘价/);
});

const bandWeekDates=Array.from({length:22},(_,i)=>{
  let day=Date.UTC(2025,2,7)+i*7*86400000;
  while(cnTradingDay(new Date(day).toISOString().slice(0,10))===false) day-=86400000;
  return new Date(day).toISOString().slice(0,10);
});
const bandSeed=bandWeekDates.slice(0,19).map((date,i)=>({date,close:99+i%2*2}));
const bandAsOf=new Date('2025-08-01T16:00:00+08:00');

test('red dots use the same 20-week, population-deviation bands at each daily close, with no future-week repainting', () => {
  const rows=[...bandSeed,{date:'2025-07-14',close:50},{date:'2025-07-15',close:45},{date:'2025-07-18',close:110}];
  const result=calculateDividendPriceRsi(rows,{asOf:bandAsOf});
  assert.deepEqual(result.lowerBandTouches.map(p=>p.date),['2025-07-14','2025-07-15']);
  for(const touch of result.lowerBandTouches) {
    const prefix=rows.filter(p=>p.date<=touch.date);
    const expected=calculateDividendWeeklyBollinger(prefix,{asOf:new Date(`${touch.date}T16:00:00+08:00`)});
    assert.ok(Math.abs(touch.lower-expected.lower)<1e-10);
    assert.equal(touch.period,20);
    assert.equal(touch.multiplier,2);
    assert.ok(touch.close<=touch.lower);
    assert.deepEqual(calculateDividendPriceRsi(prefix,{asOf:new Date(`${touch.date}T16:00:00+08:00`)}).lowerBandTouches,result.lowerBandTouches.filter(p=>p.date<=touch.date));
  }
  assert.equal(result.lowerBandIncomplete,false);
});

test('lower-band touches include equality, need 20 complete weekly samples and exclude unfinished daily prices', () => {
  assert.deepEqual(calculateDividendPriceRsi(bandSeed,{asOf:bandAsOf}).lowerBandTouches,[]);
  const flat=bandWeekDates.slice(0,20).map(date=>({date,close:100}));
  const equality=calculateDividendPriceRsi(flat,{asOf:bandAsOf}).lowerBandTouches;
  assert.equal(equality.length,1);
  assert.equal(equality[0].lower,100);
  const intraday=calculateDividendPriceRsi([...bandSeed,{date:'2025-07-14',close:50}],{asOf:new Date('2025-07-14T14:59:00+08:00')});
  assert.deepEqual(intraday.lowerBandTouches,[]);
  const missingEnd=[...bandSeed.slice(0,-1),{date:'2025-07-10',close:100},{date:'2025-07-14',close:50}];
  const missing=calculateDividendPriceRsi(missingEnd,{asOf:bandAsOf});
  assert.equal(missing.lowerBandIncomplete,true);
  assert.deepEqual(missing.lowerBandTouches,[]);
  const missingWeek=[...bandSeed.slice(1),{date:bandWeekDates[19],close:100},{date:bandWeekDates[21],close:40}];
  const gap=calculateDividendPriceRsi(missingWeek,{asOf:bandAsOf});
  assert.equal(gap.lowerBandIncomplete,true);
  assert.deepEqual(gap.lowerBandTouches,[]);
});

test('red dots retain daily readouts, fixed radius and separate positions when coinciding with RSI triangles', () => {
  const rows=[...bandSeed,{date:'2025-07-18',close:40}];
  const data=calculateDividendPriceRsi(rows,{asOf:bandAsOf});
  assert.equal(data.lowerBandTouches.length,1);
  assert.ok(data.signals.some(p=>p.date==='2025-07-18'));
  for(const width of [640,280]) {
    const svg=renderDividendPriceRsiSvg(data,{width,unit:'元',decimals:4});
    assert.match(svg,/data-price-bollinger-date="2025-07-18"/);
    assert.match(svg,/class="price-rsi-lower-touch"[^>]+r="4.5"/);
    assert.match(svg,/class="price-rsi-lower-leader"/);
    assert.match(svg,/触及周线下轨 · BOLL\(20,2\)/);
    assert.match(svg,/日收盘≤下轨/);
    assert.doesNotMatch(svg,/NaN|Infinity/);
    const dot=svg.match(/data-price-bollinger-price-y="([^"]+)" cx="[^"]+" cy="([^"]+)"/);
    assert.equal(Math.abs(Number(dot[1])-Number(dot[2])),15);
  }
  const clipped=renderDividendPriceRsiSvg(data,{view:{start:Date.parse('2025-03-01'),end:Date.parse('2025-04-01')}});
  assert.doesNotMatch(clipped,/data-price-bollinger-date=/);
  assert.match(renderDividendPriceRsiChart(rows,{asOf:bandAsOf}),/触及周线下轨/);
});

test('nearby-date triangles cannot cover lower-band dots in a compressed price chart', () => {
  const data=calculateDividendPriceRsi([...bandSeed,{date:'2025-07-16',close:40},{date:'2025-07-18',close:40}],{asOf:bandAsOf});
  assert.equal(data.lowerBandTouches.length,2);
  const svg=renderDividendPriceRsiSvg(data,{width:280});
  const circles=[...svg.matchAll(/data-price-bollinger-price-y="([^"]+)" cx="([^"]+)" cy="([^"]+)"/g)];
  assert.equal(circles.length,2);
  assert.ok(circles.every(([,py,,cy])=>Math.abs(Number(py)-Number(cy))>=15));
});

test('quick ranges anchor to the latest date and clamp month-end dates and short histories', () => {
  const points=[{date:'2020-01-01',close:1},{date:'2026-05-31',close:2}];
  assert.equal(new Date(presetDividendPriceRsiView(points,3).start).toISOString().slice(0,10),'2026-02-28');
  assert.equal(new Date(presetDividendPriceRsiView(points,12).start).toISOString().slice(0,10),'2025-05-31');
  assert.equal(presetDividendPriceRsiView(points,6).end,zoomStamp('2026-05-31'));
  assert.deepEqual(presetDividendPriceRsiView(zoomPoints,36),clampDividendPriceRsiView(zoomPoints));
  assert.equal(presetDividendPriceRsiView(points,60).start,zoomStamp('2021-05-31'));
  assert.deepEqual(presetDividendPriceRsiView(points,120),clampDividendPriceRsiView(points));
  const longHistory = [{date:'2010-01-01',close:1}, ...points];
  assert.equal(presetDividendPriceRsiView(longHistory,120).start,zoomStamp('2016-05-31'));
  assert.deepEqual(presetDividendPriceRsiView(points,0),clampDividendPriceRsiView(points));
});

test('navigator handles keep the opposite endpoint fixed and cannot cross or exceed history', () => {
  const full=clampDividendPriceRsiView(zoomPoints);
  const left=resizeDividendPriceRsiView(zoomPoints,full,'start',full.last);
  assert.equal(left.end,full.last);
  assert.equal(left.end-left.start,14*zoomDay);
  const right=resizeDividendPriceRsiView(zoomPoints,full,'end',full.first-100*zoomDay);
  assert.equal(right.start,full.first);
  assert.equal(right.end-right.start,14*zoomDay);
  assert.deepEqual(resizeDividendPriceRsiView(zoomPoints,left,'start',full.first-100*zoomDay),full);
  assert.deepEqual(resizeDividendPriceRsiView(zoomPoints,right,'end',full.last+100*zoomDay),full);
});

test('year ranges use calendar boundaries, include leap day and December 31, and exclude the next year', () => {
  const points=['2020-02-26','2024-02-29','2024-12-31','2025-01-02','2026-11-19'].map((date,i)=>({date,close:100+i}));
  const year=yearDividendPriceRsiView(points,2024);
  assert.equal(year.start,zoomStamp('2024-01-01'));
  assert.equal(year.end,zoomStamp('2025-01-01')-1);
  assert.equal(year.end-year.start,366*zoomDay-1);
  const data={points,signals:[],lowerBandTouches:[]};
  const html=renderDividendPriceRsiSvg(data,{view:year});
  assert.match(html,/2024-02-29/);
  assert.match(html,/2024-12-31/);
  assert.doesNotMatch(html,/2025-01-02|2020-02-26|2026-11-19/);
  assert.equal(yearDividendPriceRsiView(points,2020).start,zoomStamp('2020-02-26'));
  assert.equal(yearDividendPriceRsiView(points,2026).end,zoomStamp('2026-11-19'));
});

test('short listing and current years stay within their year rather than expanding across the boundary', () => {
  const points=[{date:'2025-12-31',close:100},{date:'2026-01-05',close:101}];
  const first=yearDividendPriceRsiView(points,2025), latest=yearDividendPriceRsiView(points,2026);
  assert.equal(first.start,zoomStamp('2025-12-31'));
  assert.equal(first.end,zoomStamp('2026-01-01')-1);
  assert.equal(latest.start,zoomStamp('2026-01-01'));
  assert.equal(latest.end,zoomStamp('2026-01-05'));
  assert.deepEqual(clampDividendPriceRsiView(points,latest),latest);
  assert.deepEqual(zoomDividendPriceRsiView(points,latest,'in'),latest);
  const svg=renderDividendPriceRsiSvg({points,signals:[]},{view:first});
  assert.match(svg,/price-rsi-single/);
  assert.doesNotMatch(svg,/NaN|Infinity|2026-01-05/);
});

test('missing or invalid year safely restores history without creating an empty selected range', () => {
  for(const year of [2022,NaN,2026.5,'2026']) assert.deepEqual(yearDividendPriceRsiView(zoomPoints,year),clampDividendPriceRsiView(zoomPoints));
});

test('wheel zoom supports small smooth steps and the overview exposes keyboard-operable controls', () => {
  const full=clampDividendPriceRsiView(zoomPoints);
  const zoomed=zoomDividendPriceRsiView(zoomPoints,full,'in',1,.98);
  assert.equal(zoomed.end,full.end);
  assert.ok(Math.abs((zoomed.end-zoomed.start)/(full.end-full.start)-.98)<1e-10);
  const html=renderDividendPriceRsiChart(weekly(seed),{asOf});
  for(const months of [3,6,12,36,60,120]) assert.match(html,new RegExp(`data-price-rsi-range="${months}"`));
  for(const edge of ['start','end','move']) assert.match(html,new RegExp(`data-price-rsi-brush="${edge}"[^>]*role="slider"`));
  assert.match(html,/全历史预览/);
  assert.match(html,/双击复原/);
});

test('Friday reference price never closes the week or creates a strategy crossing by itself', () => {
  const rows=[...weekly(seed),{date:'2026-04-23',close:100}];
  for (const time of ['14:00:00','15:10:00']) {
    const asOf=new Date(`2026-04-24T${time}+08:00`);
    const closed=calculateDividendPriceRsi(rows,{asOf});
    const live=calculateDividendPriceRsi(rows,{asOf,monthlyQuote:{data:{code:'000922',price:20,prevClose:100,quoteTimestamp:asOf.getTime()/1000}}});
    assert.ok(live.latestWeeklyRsi.value < 30);
    assert.equal(live.latestWeeklyRsi.status,'quote');
    assert.equal(live.weeklyThrough,'2026-04-17');
    assert.deepEqual(live.signals,closed.signals);
    assert.deepEqual(live.points,closed.points);
  }
});

test('weekly up84 stays removed while the monthly candidate display has watch and exit categories', () => {
  const rows = weekly([...seed,230,240]);
  const data = calculateDividendPriceRsi(rows,{asOf});
  assert.ok(data.latestWeeklyRsi.value > 84);
  assert.equal(data.signals.some(signal => signal.timeframe === 'week' && signal.direction === 'up'),false);
  const html = renderDividendPriceRsiChart(rows,{asOf});
  assert.doesNotMatch(html,/up-84|上穿84/);
  assert.match(html,/候选规则预览/);
  assert.equal(summarizeDividendPriceRsi(data).categories.length,6);
});


test('RSI overlays retain full-history period values when zoomed, label dates and keep QQQ unchanged', () => {
  const data = calculateDividendPriceRsi(dailyFromMonthly(monthly([...seed,120,90,130,100])), {asOf});
  assert.equal(data.monthlyRsiSeries[6].rsi, 50);
  assert.equal(data.weeklyRsiSeries.at(-1).rsi, data.latestWeeklyRsi.value);
  const svg = renderDividendPriceRsiSvg(data, {width:390, view:presetDividendPriceRsiView(data.points,3)});
  assert.match(svg,/price-rsi-series is-week/);
  assert.match(svg,/price-rsi-series is-month/);
  assert.match(svg,/RSI\(6\) \/ 右轴/);
  assert.match(svg,/月线 RSI\(6\).*已收盘/);
  assert.doesNotMatch(svg,/NaN|Infinity/);
  const qqq = renderDividendPriceRsiSvg({...data, signalProfile:'qqq'});
  assert.doesNotMatch(qqq,/price-rsi-series is-/);
});

test('RSI overlays preserve zero and break at unverified period closes', () => {
  const data = calculateDividendPriceRsi(weekly([...seed,40,35,30]), {asOf});
  data.monthlyRsiSeries = [];
  data.weeklyRsiSeries = [
    {date:weekDates[0],rsi:0,confirmed:true},
    {date:weekDates[1],rsi:70,confirmed:false,closeStatus:'missing'},
    {date:weekDates[2],rsi:50,confirmed:true},
  ];
  const svg = renderDividendPriceRsiSvg(data);
  const path = svg.match(/class="price-rsi-series is-week" d="([^"]*)"/)[1];
  assert.equal((path.match(/M/g)||[]).length,2);
  assert.doesNotMatch(path,/L/);
  assert.match(svg,/周线 RSI\(6\) 0.00/);
});


test('RSI visibility independently hides series and removes the right axis when both are off', () => {
  const data = calculateDividendPriceRsi(dailyFromMonthly(monthly([...seed,120,90,130,100])), {asOf});
  for (const hidden of ['week','month']) {
    const svg = renderDividendPriceRsiSvg(data, {rsiVisibility:{[hidden]:false}});
    assert.doesNotMatch(svg,new RegExp(`price-rsi-series is-${hidden}`));
    assert.match(svg,new RegExp(`price-rsi-series is-${hidden === 'week' ? 'month' : 'week'}`));
    assert.match(svg,/RSI\(6\) \/ 右轴/);
  }
  const svg = renderDividendPriceRsiSvg(data, {rsiVisibility:{week:false,month:false}});
  assert.doesNotMatch(svg,/price-rsi-series is-|RSI\(6\) \/ 右轴/);
  assert.match(svg,/class="price-rsi-line"/);
});

test('RSI daily change compares the previous trading close across week and month boundaries', () => {
  const history=dailyFromMonthly([...monthly(seed),{date:'2025-08-29',close:120},{date:'2025-09-01',close:90}]);
  for(const date of ['2025-08-28','2025-08-29','2025-09-01']) {
    const rows=history.filter(row=>row.date<=date);
    const previous=rows.at(-2);
    const prior=calculateDividendPriceRsi(rows.slice(0,-1),{asOf:new Date(`${previous.date}T16:00:00+08:00`)});
    const current=calculateDividendPriceRsi(rows,{asOf:new Date(`${date}T16:00:00+08:00`)});
    for(const [key,field] of [['week','latestWeeklyRsi'],['month','latestMonthlyRsi']]) {
      assert.equal(current.dailyRsiChanges[key].previousDate,previous.date);
      assert.equal(current.dailyRsiChanges[key].previousValue,prior[field].value);
      assert.equal(current.dailyRsiChanges[key].value,current[field].value-prior[field].value);
    }
  }
  const options={asOf:new Date('2025-09-01T16:00:00+08:00')};
  const missing=calculateDividendPriceRsi(history.filter(row=>row.date!=='2025-08-29'),options);
  assert.deepEqual(missing.dailyRsiChanges,{week:null,month:null});
  assert.deepEqual(calculateDividendPriceRsi(history.slice(0,2),options).dailyRsiChanges,{week:null,month:null});
});

test('quoted RSI changes use the last trading close without altering formal signals', () => {
  const closed=calculateDividendPriceRsi(quoteHistory,{asOf:quoteAsOf});
  const live=calculateDividendPriceRsi(quoteHistory,quoteOptions);
  for(const [key,field] of [['week','latestWeeklyRsi'],['month','latestMonthlyRsi']]) {
    assert.equal(live.dailyRsiChanges[key].previousDate,'2025-08-28');
    assert.equal(live.dailyRsiChanges[key].previousValue,closed[field].value);
    assert.equal(live.dailyRsiChanges[key].value,live[field].value-closed[field].value);
  }
  assert.deepEqual(live.signals,closed.signals);
});

test('温区色带与收盘折线同步换色，缺数及行情断档留空', () => {
  const points = [0,0,1,null,4,4].map((band,i) => ({
    date:`2026-03-0${i+1}`, close:100+i, score:band===null ? null : band+1, band, gap:i===4,
  }));
  const svg = renderDividendPriceRsiSvg({points, signals:[], signalProfile:'temperature', showBandStrip:true}, {width:568});
  // With 54px left and 14px right margins each successive date is exactly 100px apart.
  const runs = [...svg.matchAll(/<rect class="dt-segment-(\w+)" x="([^"]+)" y="[^"]+" width="([^"]+)"/g)];
  assert.deepEqual(runs.map(([,color,x,width])=>[color,Number(x),Number(width)]), [
    ['cold',54,100], ['cool',154,100], ['hot',454,100],
  ]);
});

test('cold ranges group observed trading days within the viewport and split at gaps or missing scores', () => {
  const points = [
    ['05',0], ['06',0], ['09',0], ['10',null], ['11',0], ['13',0,true], ['16',1]
  ].map(([day,band,gap]) => ({date:'2026-11-' + day, band, gap}));
  const {ranges, years} = summarizeColdTemperature(points,'2026-11-06','2026-11-16');
  assert.deepEqual(ranges.map(({start,end,days}) => [start,end,days]), [
    ['2026-11-13','2026-11-13',1], ['2026-11-11','2026-11-11',1], ['2026-11-06','2026-11-09',2]
  ]);
  assert.deepEqual(years,[{year:'2026',cold:4,investmentUnits:14,scored:5,total:6}]);
});

test('one cold run spanning New Year counts trading days in each calendar year', () => {
  const points = ['2022-12-29','2022-12-30','2023-01-03','2023-01-04','2024-01-02','2025-01-02']
    .map((date,i) => ({date, band:[0,0,0,0,2,null][i]}));
  const {years,ranges} = summarizeColdTemperature(points,'2022-12-30','2025-01-02');
  assert.deepEqual(years.map(y=>[y.year,y.cold,y.scored]), [
    ['2025',0,0],['2024',0,1],['2023',2,2],['2022',1,1]
  ]);
  assert.deepEqual(ranges,[{start:'2022-12-30',end:'2023-01-04',days:3}]);
});

test('年度定投按五档份额逐日累计，跨年分开汇总并保留半份', () => {
  const points = [null,0,1,1,2,3,4].map((band,i) => ({
    date:['2024-12-30','2024-12-31','2025-01-02','2025-01-03','2025-01-06','2025-01-07','2025-01-08'][i], band
  }));
  const {years} = summarizeColdTemperature(points,points[0].date,points.at(-1).date);
  assert.deepEqual(years.map(y => [y.year,y.investmentUnits,y.scored]), [['2025',14.5,5],['2024',3,1]]);
});

test('年均按有评分年份计算，计入零份额年份和未完年份，排除整年缺评分', () => {
  const points = [null,0,4,4].map((band,i) => ({
    date:['2023-12-29','2024-12-31','2026-01-02','2026-01-05'][i],band,score:band === null ? null : band + 1,close:100+i
  }));
  const options = {title:'回测',key:'average-test',showAnnualInvestments:true,investmentUnits:{冷:0,凉:2,平:1,温:0.5,热:5.25}};
  assert.match(renderTemperatureHistory(points,options),/年均定投份额 <strong>5.25 份<\/strong> · 2 个有评分年份/);
  assert.match(renderTemperatureHistory(points.map(p=>({...p,band:null,score:null})),options),/年均定投份额 —（无可评分年份）/);
});

test('定投收益使用前日温区在次日收盘买入，按真实天数算年化', () => {
  const points = [
    {date:'2023-12-29', close:20, band:0},
    {date:'2024-01-02', close:100, band:null},
    {date:'2024-07-02', close:90, band:4},
    {date:'2025-01-01', close:110, band:2},
  ];
  const result = qqqInvestmentReturns(points);
  assert.equal(result.full.temperature.invested,12);
  // Only the first 3 units have any holding period: 365 days at +10%.
  assert.ok(Math.abs(result.full.temperature.rate - 0.10) < 1e-10);
  assert.equal(result.full.fixed.invested,3);
  assert.ok(result.full.fixed.rate > result.full.temperature.rate);
  assert.equal(result.annual[0].temperature.rate,null);
  assert.ok(result.annual[1].temperature.rate < 0);
  assert.equal(result.annual[2].fixed.rate,null);
  const gap = qqqInvestmentReturns(points.map((p,i)=>({...p,gap:i===1})));
  assert.equal(gap.full.temperature.invested,9);
  assert.equal(gap.full.temperature.rate,null);
  assert.equal(gap.full.fixed.invested,3);
});

test('恒价两种定投收益均为零，全零配置无可计量收益；同额投入完全一致', () => {
  const points = ['2025-01-02','2025-02-03','2025-04-01','2025-12-31']
    .map((date,i)=>({date,close:100,band:i}));
  const flat = qqqInvestmentReturns(points);
  assert.equal(flat.full.temperature.rate,0);
  assert.equal(flat.full.fixed.rate,0);
  const noPurchases = qqqInvestmentReturns(points,{冷:0,凉:0,平:0,温:0,热:0});
  assert.equal(noPurchases.full.temperature.rate,null);
  const equal = qqqInvestmentReturns(points.map((p,i)=>({...p,close:100+i})),{冷:1,凉:1,平:1,温:1,热:1});
  assert.deepEqual(equal.full.temperature,equal.full.fixed);
});

test('负份额减仓以持仓为限，卖出现金参与账户估值并优先用于后续买入', () => {
  const points = [
    ['2021-12-30',100,4], ['2021-12-31',100,0], // Empty account receives a sell signal.
    ['2022-01-01',100,1], ['2023-01-01',150,4], // Buy 2, then sell 1.5 of the 3 available.
    ['2024-01-01',300,0], ['2024-01-02',400,null], ['2024-12-31',800,null],
  ].map(([date,close,band]) => ({date,close,band,score:band === null ? null : band+1}));
  const units = {冷:2,凉:-1.5,平:0,温:0,热:-10};
  const result = qqqInvestmentReturns(points,units);
  const near = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-10, String(actual));
  near(result.full.temperature.invested,2);
  const annualFunding = result.annualAccounts.map(row=>[row.date.slice(0,4),row.bought,row.sold,row.deposits]);
  assert.deepEqual(annualFunding,[
    ['2024',{temperature:2,fixed:3},{temperature:3,fixed:0},{temperature:0,fixed:3}],
    ['2023',{temperature:0,fixed:1},{temperature:1.5,fixed:0},{temperature:0,fixed:1}],
    ['2022',{temperature:2,fixed:1},{temperature:0,fixed:0},{temperature:2,fixed:1}],
    ['2021',{temperature:0,fixed:1},{temperature:0,fixed:0},{temperature:0,fixed:1}]
  ]);
  assert.equal(result.daily[1].cumulative.temperature,null);
  near(result.daily[3].annualized.temperature,0.5);
  near(result.daily[4].cumulative.temperature,1.25); // 4.5 cash after liquidation.
  near(result.daily.at(-1).cumulative.temperature,2.25); // 2.5 cash + 4 in the index.
  near(result.full.temperature.rate,result.daily.at(-1).annualized.temperature);
  assert.deepEqual(result.annual.map(row=>row.netTemperatureTrade),[-1,-1.5,2,0]);
  const {years} = summarizeColdTemperature(points,'2021-01-01','2024-12-31',units);
  assert.equal(years.find(row=>row.year==='2023').investmentUnits,-10);
  const html = renderTemperatureHistory(points,{key:'signed',showAnnualInvestments:true,investmentUnits:units});
  assert.doesNotMatch(html,/height="-|width:-|NaN|Infinity/);
  assert.match(html,/净买入/);
});

test('年度新增本金跨年结转卖出现金，按实际补款计入当年', () => {
  const points = [
    ['2024-12-27',0],['2024-12-30',4],['2024-12-31',0],['2025-01-02',0],['2025-01-03',0]
  ].map(([date,band])=>({date,close:100,band}));
  const {annualAccounts} = qqqInvestmentReturns(points,{冷:2.5,凉:0,平:0,温:0,热:-5});
  const [current,prior] = annualAccounts;
  assert.deepEqual([prior.bought.temperature,prior.sold.temperature,prior.deposits.temperature],[2.5,2.5,2.5]);
  assert.deepEqual([current.bought.temperature,current.sold.temperature,current.deposits.temperature],[5,0,2.5]);
  assert.deepEqual([current.bought.fixed,current.sold.fixed,current.deposits.fixed],[2,0,2]);
});

test('对比表使用各方案的外部投入和期末估值，切换方案不改变同一行的收益', () => {
  const points = [
    ['2021-12-30',100,0],['2021-12-31',100,4],['2022-12-31',150,1],
    ['2023-12-31',100,0],['2024-12-31',200,0]
  ].map(([date,close,band])=>({date,close,band,score:band+1}));
  const profiles = [
    {name:'等额',units:{冷:1,凉:1,平:1,温:1,热:1}},
    {name:'减仓',units:{冷:2,凉:1,平:0,温:0,热:-1.5}}
  ];
  for (const selected of profiles) {
    const html = renderTemperatureHistory(points,{key:'profiles',showAnnualInvestments:true,
      investmentName:selected.name,investmentUnits:selected.units,profiles});
    for (const {name,units} of profiles) {
      const last = qqqInvestmentReturns(points,units).annualAccounts[0];
      const values = [last.cumulative.temperature,last.annualized.temperature].map(r=>(r*100).toFixed(2)+'%');
      assert.ok(html.includes('>'+name+'</button></th><td>'+values.join('</td><td>')+'</td>'));
    }
  }
});

test('累计走势图为当前、每个已存方案和基准使用同一交易日历，逐点与独立回测一致', () => {
  const points = [100,105,93,110,120,98,101,130].map((close,i) => ({
    date:'2024-01-0'+(i+1), close, band:[0,4,1,null,0,2,4,1][i], gap:i === 5
  }));
  const plans = [
    {name:'',units:{冷:1,凉:1,平:1,温:0,热:0}},
    {name:'买入与减仓',units:{冷:2,凉:0.3,平:0,温:0,热:-1.5}},
    {name:'无投入',units:{冷:0,凉:0,平:0,温:0,热:-1}},
  ];
  const html = renderInvestmentOverview(points,plans,'test');
  const payload = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
  const {series,points:plotted} = payload.data;
  assert.deepEqual(series.map(s=>s.label),['当前日定投','买入与减仓','无投入','每日 1 份']);
  assert.deepEqual(plotted.map(p=>p.date),points.map(p=>p.date));
  assert.equal(plotted[5].gap,true);
  for (const [i,plan] of plans.entries()) {
    const reference = qqqInvestmentReturns(points,plan.units).daily;
    assert.deepEqual(plotted.map(p=>p[series[i].key]),reference.map(p=>p.cumulative.temperature));
    assert.deepEqual(plotted.map(p=>p.fixed),reference.map(p=>p.cumulative.fixed));
  }
});
test('年度倍数共用每日一份基线，五倍投入且相同收益率显示为 5× 和 1×', () => {
  const plan = {name:'五倍',units:{冷:5,凉:5,平:5,温:5,热:5}};
  const chart = closes => {
    const points = closes.map((close,i)=>({date:'2024-01-0'+(i+1),close,band:0}));
    return renderInvestmentOverview(points,[plan],'chart').split('class="qqq-return-chart investment-ratios"')[1];
  };
  const rising = chart([100,100,105,110]);
  assert.match(rising,/--ratio-base:20%/);
  assert.match(rising,/ratio-funding" style="left:0%;width:100%"/);
  assert.match(rising,/ratio-return" style="left:0%;width:20%"/);
  assert.match(rising,/<strong>5×<\/strong>/);
  assert.match(rising,/<strong>1×<\/strong>/);
  const flat = chart([100,100,100,100]);
  assert.match(flat,/收益率倍数无法计算/);
  assert.match(flat,/<strong>—<\/strong>/);
  assert.doesNotMatch(flat,/NaN|Infinity/);
  assert.match(chart([100,100,90,80]),/基线当年亏损/);
});

test('倍数图的资金占用仅使用外部新增本金，跨年卖出款再投资不重复计入', () => {
  const points = [['2023-12-27',0],['2023-12-28',4],['2023-12-29',0],['2024-01-02',1],['2024-01-03',0]]
    .map(([date,band])=>({date,close:100,band}));
  const plan = {name:'现金再投资',units:{冷:2,凉:0,平:0,温:0,热:-2}};
  const chart = renderInvestmentOverview(points,[plan],'cash').split('class="qqq-return-chart investment-ratios"')[1];
  assert.match(chart,/截至 2024-01-03/);
  assert.match(chart,/<strong>0×<\/strong><small>0 份/);
});

test('年度对比图逐年匹配各方案的账户收益和成交净额，基准独立绘线', () => {
  const points = [
    ['2021-12-29',100,0],['2021-12-30',100,0],['2021-12-31',110,4],
    ['2022-01-03',120,4],['2022-12-30',99,1],['2023-12-29',103,1]
  ].map(([date,close,band])=>({date,close,band}));
  const plans = [{name:'持有',units:{冷:1,凉:1,平:1,温:1,热:1}},
    {name:'减仓',units:{冷:2.5,凉:0,平:0,温:0,热:-4}}];
  const html = renderInvestmentOverview(points,plans,'annual').split('class="annual-bars-scroll"')[1];
  const labels = JSON.parse(html.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;','"')).map(p=>p.label.split('\n'));
  for (const {name,units} of plans) {
    const expected = qqqInvestmentReturns(points,units);
    for (const [i,row] of expected.annualAccounts.entries()) {
      const lines = labels.find(lines=>lines[0]===row.date);
      const rate = row.period.temperature;
      const percent = rate === null ? '—' : (rate*100).toFixed(2)+'%';
      const net = expected.annual[i].netTemperatureTrade.toLocaleString('zh-CN',{maximumFractionDigits:2});
      assert.ok(lines.includes(name+' '+percent+' · 净买入 '+net+' 份'));
    }
  }
  assert.equal(html.match(/class="annual-benchmark fixed"/g).length,2);
  assert.doesNotMatch(html,/class="fixed (return|units)-bar"/);
});

test('区间份额按成交日累计，包含现金再投资，并将减仓限制在当日持仓市值内', () => {
  const points = [0,4,0,4,0].map((band,i) => ({date:'2024-01-0'+(i+1),close:100,band}));
  const html = renderInvestmentOverview(points,[{name:'',units:{冷:1.25,凉:0,平:0,温:0,热:-5}}],'trades');
  const {data} = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
  assert.deepEqual(data.tradeTotals.temperature, {bought:[0,0,1.25,1.25,2.5,2.5],sold:[0,0,0,1.25,1.25,2.5]});
  assert.deepEqual(data.tradeTotals.fixed, {bought:[0,0,1,2,3,4],sold:[0,0,0,0,0,0]});
  assert.match(html, /<td data-units-bought>2.5<\/td><td data-units-sold>2.5<\/td>/);
});

test('逐日收益率仅使用当年截至收盘的投入，跨年重新累计，年末与年度表一致', () => {
  const dates = ['2023-12-29','2024-01-02','2024-07-02','2024-12-31','2025-01-02','2025-01-03'];
  const points = dates.map((date,i) => ({date,close:[100,100,95,110,100,101][i],band:0}));
  const returns = qqqInvestmentReturns(points);
  assert.deepEqual(returns.daily.map(p => p.date),dates);
  assert.equal(returns.daily[1].temperature,null);
  assert.ok(returns.daily[2].temperature < 0);
  assert.equal(returns.daily[2].temperature,qqqInvestmentReturns(points.slice(0,3)).full.temperature.rate);
  assert.equal(returns.daily[3].temperature,returns.annual[1].temperature.rate);
  assert.ok(Math.abs(returns.daily[3].fixed - returns.annual[1].fixed.rate) < 1e-12);
  assert.equal(returns.daily[4].fixed,null);
  assert.equal(returns.daily[4].gap,true);
  assert.ok(Math.abs(returns.daily[5].fixed - (1.01**365 - 1)) < 1e-8);
  const noTemperature = qqqInvestmentReturns(points,{冷:0,凉:0,平:0,温:0,热:0});
  assert.ok(noTemperature.daily.every(p => p.temperature === null));
  const svg = renderDividendPriceRsiSvg({points:returns.daily.map(p => ({date:p.date,...p.cumulative})),signalProfile:'investment-returns'});
  assert.match(svg, /class="return-line fixed" d="M[^"]*LM?/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});

test('全账户累计收益、资金加权年化及当年收益计入结转持仓和实际投入日期', () => {
  // Fixed deposits at 100, 110, 121 exactly 365 days apart; each held lot earns 10% a year.
  const points = ['2021-12-30','2021-12-31','2022-12-31','2023-12-31','2024-03-31']
    .map((date,i) => ({date,close:[100,100,110,121,121][i],band:0}));
  const {daily,annualAccounts,full} = qqqInvestmentReturns(points,{冷:0,凉:0,平:0,温:0,热:0});
  const at = date => annualAccounts.find(row => row.date === date);
  assert.equal(daily[0].cumulative.fixed,null);
  assert.equal(daily[1].cumulative.fixed,0);
  assert.equal(daily[1].annualized.fixed,null);
  assert.ok(Math.abs(at('2023-12-31').period.fixed - .1) < 1e-10);
  assert.ok(Math.abs(at('2023-12-31').cumulative.fixed - .31 / 3) < 1e-10);
  assert.ok(Math.abs(at('2023-12-31').annualized.fixed - .1) < 1e-10);
  assert.equal(at('2024-03-31').period.fixed,0);
  assert.ok(Math.abs(daily.at(-1).cumulative.fixed - .31 / 4) < 1e-10);
  assert.ok(Math.abs(daily.at(-1).annualized.fixed - full.fixed.rate) < 1e-10);
  assert.ok(annualAccounts.every(row => [row.period,row.cumulative,row.annualized].every(metric => metric.temperature === null)));
});

test('跨年后仅有旧仓的策略仍计入当年涨跌，未满一年按实际期间展示', () => {
  const points = [
    {date:'2023-12-28',close:100,band:0}, {date:'2023-12-29',close:100,band:null},
    {date:'2024-01-15',close:80,band:null}, {date:'2024-06-28',close:90,band:null},
  ];
  const r = qqqInvestmentReturns(points);
  assert.equal(r.annual[0].temperature.rate,null);
  assert.ok(Math.abs(r.annualAccounts[0].period.temperature + .1) < 1e-10);
  assert.ok(Math.abs(r.daily.at(-1).cumulative.temperature + .1) < 1e-10);
});

test('累计收益率在可见区间使用等距刻度，超过 1000% 也按实际值取整', () => {
  const points = [1,6.5,10.1].map((fixed,i) => ({date:['2020-01-02','2025-12-03','2026-12-03'][i],fixed,temperature:fixed+.1}));
  const svg = renderDividendPriceRsiSvg({points,signalProfile:'investment-returns'},
    {view:{start:Date.parse(points[1].date),end:Date.parse(points[2].date)}});
  const ticks = [...svg.matchAll(/text-anchor="end">([0-9.-]+)%<\/text>/g)].map(m => Number(m[1]));
  assert.deepEqual(ticks,[600,700,800,900,1000,1100]);
});

test('双指数走势从区间首个共同收盘日归零，休市和缺行情日期不补值', () => {
  const rows = pairs => pairs.map(([date,close]) => ({date,close}));
  const etf = rows([['2019-12-31',1],['2020-02-25',9],['2020-02-26',10],['2020-02-28',12],
    ['2020-03-02',11],['2020-10-01',15],['2026-11-26',14],['2026-12-03',15],['2027-01-04',18]]);
  const ndx = rows([['2019-12-31',100],['2020-02-26',200],['2020-02-27',205],['2020-02-28',180],
    ['2020-03-02',190],['2020-10-01',210],['2026-11-26',260],['2026-12-03',250],['2027-01-04',270]]);
  const html = renderRotationComparison(etf,ndx);
  const payload = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
  assert.deepEqual(payload.data.points.map(p=>p.date),['2020-02-26','2020-02-28','2020-03-02','2026-12-03']);
  assert.equal(payload.data.points[0].dividendEtf,0);
  assert.equal(payload.data.points[0].nasdaq100,0);
  assert.equal(payload.data.points[1].gap,true);
  assert.equal(payload.data.points[2].gap,false);
  assert.equal(payload.data.points.at(-1).dividendEtf,.5);
  assert.equal(payload.data.points.at(-1).nasdaq100,.25);
  const readouts = view => {
    const svg = renderDividendPriceRsiSvg(payload.data,{view});
    const json = svg.match(/data-chart-readout="([^"]+)"/)?.[1];
    return json ? JSON.parse(json.replaceAll('&quot;','"')).map(p => p.label) : [];
  };
  const window = (start,end) => ({start:Date.parse(start),end:Date.parse(end)});
  const zoomed = readouts(window('2020-02-27','2020-03-15'));
  assert.deepEqual(zoomed,[
    '2020-02-28\n南方红利低波50ETF 0.00%\n纳斯达克100指数 0.00%',
    '2020-03-02\n南方红利低波50ETF -8.33%\n纳斯达克100指数 5.56%',
  ]);
  assert.deepEqual(readouts(window('2020-05-01','2020-05-20')),[]);
  assert.match(readouts().at(-1),/50\.00%\n纳斯达克100指数 25\.00%$/);
  assert.match(renderRotationComparison([],ndx),/共同收盘记录不足/);
});
