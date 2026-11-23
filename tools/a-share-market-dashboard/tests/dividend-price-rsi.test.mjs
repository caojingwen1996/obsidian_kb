import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDividendWeeklyBollinger } from '../src/dividend-bollinger.mjs';
import { cnTradingDay } from '../src/cn-trading-calendar.mjs';
import { groupDividendPriceRsiEvents, yearDividendPriceRsiView, summarizeDividendPriceRsi, focusDividendPriceRsiView, calculateDividendPriceRsi, clampDividendPriceRsiView, zoomDividendPriceRsiView, presetDividendPriceRsiView, resizeDividendPriceRsiView, renderDividendPriceRsiChart, renderDividendPriceRsiSvg } from '../src/dividend-price-rsi.mjs';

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
  for(const months of [3,6,12,36]) assert.match(html,new RegExp(`data-price-rsi-range="${months}"`));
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
