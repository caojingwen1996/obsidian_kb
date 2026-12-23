import { investmentConfig } from '../src/qqq-investment-config.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDividendWeeklyBollinger } from '../src/dividend-bollinger.mjs';
import { cnTradingDay } from '../src/cn-trading-calendar.mjs';
import { nasdaqTradingDay } from '../src/nasdaq-trading-calendar.mjs';
import { renderRollingInvestment, completeRebalanceRuns, buildInvestmentOverview, coldFiveNextBuyLimit, renderRotationComparison, renderInvestmentDetail, renderInvestmentOverview, qqqInvestmentReturns, renderTemperatureHistory, summarizeColdTemperature, groupDividendPriceRsiEvents, yearDividendPriceRsiView, summarizeDividendPriceRsi, focusDividendPriceRsiView, calculateDividendPriceRsi, clampDividendPriceRsiView, zoomDividendPriceRsiView, presetDividendPriceRsiView, resizeDividendPriceRsiView, renderDividendPriceRsiChart, renderDividendPriceRsiSvg } from '../src/dividend-price-rsi.mjs';

// Use the positive-profit rule assumed by the fixtures, independently of saved dashboard settings.
const savedTriggers = investmentConfig.rules.triggers;
test.before(() => { investmentConfig.rules.triggers = {positiveProfit:true,lowCashReserve:false,cashReserveThreshold:0.1}; });
test.after(() => { investmentConfig.rules.triggers = savedTriggers; });

const zeroReserve = {reserveYuan:0,unitYuan:100};

test('红利回测保留股息率和国债收益率的悬停读数', () => {
  const points = [null,5,5.2].map((dividendYield,i) => ({
    date:`2021-11-${16 + i}`, close:1 + i / 10, dividendYield, bondYield:3, band:null,
  }));
  const data = {points,signals:[],signalProfile:'temperature',showYieldReadouts:true};
  const svg = renderDividendPriceRsiSvg(data,{width:320,unit:'元'});
  assert.match(svg,/class="dt-segment-missing"/);
  assert.doesNotMatch(svg,/price-rsi-yield-|收益率 \/ %/);
  assert.match(svg,/515450 跟踪指数股息率（TTM） 无当日数据/);
  assert.match(svg,/515450 跟踪指数股息率（TTM） 5\.20%/);
  assert.match(svg,/中国10年期国债收益率 3\.00%/);
});

test('增强收益图按所选区间重做回测，首日和首次投入前显示 0%', () => {
  const buy = referenceHigh=>({referenceHigh,buys:[{key:'middle',label:'月线中轨',level:220}]});
  const points = [
    {date:'2025-05-01',close:100,tradeSignal:buy(200)},
    {date:'2025-05-07',close:200},
    {date:'2025-05-09',close:220,tradeSignal:buy(300)},
    {date:'2025-05-30',close:330},
    {date:'2025-06-05',close:300},
  ];
  const data = {points,signals:[],signalProfile:'temperature',showEnhancementReturn:true,enhancementUnitYuan:100};
  const labelsFor = view => {
    const svg = renderDividendPriceRsiSvg(data,{view});
    assert.match(svg,/class="ndx-enhancement-return-line" d="M/);
    const json = svg.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;','"');
    return JSON.parse(json).map(p=>p.label);
  };
  const all = labelsFor();
  assert.match(all[1], /区间累计收益率 100\.00%\n收复前高 · 收回本金 100\.00 元/);
  const selected = labelsFor({start:Date.parse('2025-05-05'),end:Date.parse('2025-06-01')});
  assert.match(selected[0], /^2025-05-07.*\n区间累计收益率 0\.00%$/s);
  assert.match(selected[1], /^2025-05-09.*\n区间累计收益率 0\.00%$/s);
  assert.match(selected[2], /^2025-05-30.*\n区间累计收益率 50\.00%\n收复前高 · 收回本金 100\.00 元$/s);
  data.sellRule = {type:'fixed-return',gain:25};
  const fixed = labelsFor({start:Date.parse('2025-05-05'),end:Date.parse('2025-06-01')});
  assert.match(fixed[2],/固定收益止盈 25% · 收回本金 100\.00 元/);
  assert.doesNotMatch(fixed.join(''),/收复前高/);
});

test('收益图隐藏多档买入和旧策略的标记与买入读数', () => {
  const points = [
    {date:'2025-06-03',close:200,peakDrawdown:0},
    {date:'2025-06-04',close:150,peakDrawdown:-25,tradeSignal:{buys:[
      {key:'middle',label:'月线中轨',level:180},
      {key:'lower',label:'月线下轨',level:160},
      {key:'five-year',label:'五年线',level:152},
    ]}},
    {date:'2025-06-05',close:140,peakDrawdown:-30,tradeSignal:{
      rsi:38,previousRsi:40,decline:30,maPeriod:250,average:155,
    }},
  ];
  const svg = renderDividendPriceRsiSvg({points,signals:[],signalProfile:'temperature',showEnhancementReturn:true});
  assert.doesNotMatch(svg,/ndx-enhancement-buy-marker|data-trade-date|ndx-trade-ring|增强买入|本笔买入|跌破月线|较历史最高收盘下跌/);
  assert.match(svg,/区间累计收益率/);
});

test('收益图有无买入都采用单栏，保留收益率图例', () => {
  const first = {label:'月线中轨',level:110,key:'middle'};
  const second = {label:'月线下轨',level:100,key:'lower'};
  const points = [
    {date:'2025-06-03',close:100,tradeSignal:{buys:[first]}},
    {date:'2025-06-04',close:120},
    {date:'2025-06-05',close:90,peakDrawdown:-25,tradeSignal:{buys:[first,second]}},
  ];
  const options = {key:'ndx-enhancement-returns',showEnhancementReturn:true};
  const html = renderTemperatureHistory(points,options);
  assert.match(html,/class="ndx-enhancement-viewport"/);
  assert.match(html,/区间累计收益率（左轴）/);
  assert.match(html,/data-readout-theme="enhancement"/);
  const empty = renderTemperatureHistory(points.slice(0,2).map(({date,close})=>({date,close})),options);
  for (const view of [html,empty]) assert.doesNotMatch(view,/ndx-buy-signals|买入信号|data-price-rsi-locate|ndx-buy-swatch/);
});

function returnsWithoutReserve(points,units,equalFunding = false,rebalance = false) {
  return qqqInvestmentReturns(points,units,equalFunding,rebalance,{amounts:zeroReserve});
}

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
  const result = returnsWithoutReserve(points);
  assert.equal(result.full.temperature.invested,12);
  // Only the first 3 units have any holding period: 365 days at +10%.
  assert.ok(Math.abs(result.full.temperature.rate - 0.10) < 1e-10);
  assert.equal(result.full.fixed.invested,3);
  assert.ok(result.full.fixed.rate > result.full.temperature.rate);
  assert.equal(result.annual[0].temperature.rate,null);
  assert.ok(result.annual[1].temperature.rate < 0);
  assert.equal(result.annual[2].fixed.rate,null);
  const gap = returnsWithoutReserve(points.map((p,i)=>({...p,gap:i===1})));
  assert.equal(gap.full.temperature.invested,9);
  assert.equal(gap.full.temperature.rate,null);
  assert.equal(gap.full.fixed.invested,3);
});

test('恒价两种定投收益均为零，全零配置无可计量收益；同额投入完全一致', () => {
  const points = ['2025-01-02','2025-02-03','2025-04-01','2025-12-31']
    .map((date,i)=>({date,close:100,band:i}));
  const flat = returnsWithoutReserve(points);
  assert.equal(flat.full.temperature.rate,0);
  assert.equal(flat.full.fixed.rate,0);
  const noPurchases = returnsWithoutReserve(points,{冷:0,凉:0,平:0,温:0,热:0});
  assert.equal(noPurchases.full.temperature.rate,null);
  const equal = returnsWithoutReserve(points.map((p,i)=>({...p,close:100+i})),{冷:1,凉:1,平:1,温:1,热:1});
  assert.equal(equal.full.temperature.invested,equal.full.fixed.invested);
  assert.ok(Math.abs(equal.full.temperature.rate - equal.full.fixed.rate) < 1e-12);
});

test('负份额减仓以持仓为限，卖出现金参与账户估值并优先用于后续买入', () => {
  const points = [
    ['2021-12-30',100,4], ['2021-12-31',100,0], // Empty account receives a sell signal.
    ['2022-01-01',100,1], ['2023-01-01',150,4], // Buy 2, then sell 1.5 of the 3 available.
    ['2024-01-01',300,0], ['2024-01-02',400,null], ['2024-12-31',800,null],
  ].map(([date,close,band]) => ({date,close,band,score:band === null ? null : band+1}));
  const units = {冷:2,凉:-1.5,平:0,温:0,热:-10};
  const result = returnsWithoutReserve(points,units);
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
  assert.match(html,/年度资金与持仓收益/);
  assert.doesNotMatch(html,/各策略年度收益率与净买入份额|收益率倍数 ÷ 资金占用倍数/);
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

test('对比表使用持仓明细的期末金额与年化，切换方案时保持一致', () => {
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
      const {annualAccounts} = qqqInvestmentReturns(points,units);
      const last = annualAccounts[0];
      const principal = annualAccounts.reduce((sum,year)=>sum + year.deposits.temperature,0);
      const principalYuan = (principal*100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
      const money = value => (value*100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
      const [rate,xirr] = [last.holdingReturns.cumulative,last.holdingReturns.annualized].map(r=>(r*100).toFixed(2)+'%');
      assert.ok(html.includes(`>${name}</button></th><td data-holding-return>${rate}</td><td data-ending-holding-value>${money(last.holdingValue)}</td><td data-ending-account-value>${money(last.accountValue.temperature)}</td><td data-net-principal-yuan>${principalYuan}</td><td data-holding-xirr>${xirr}</td>`));
    }
  }
});

test('收益对比直接取所选区间最新年度明细的累计结果', () => {
  const points = ['2023-11-30','2023-12-01','2024-12-02','2025-12-02']
    .map((date,i)=>({date,close:[100,100,110,99][i],band:0}));
  const plans = [false,true].map(rebalance=>({key:rebalance ? 'enabled' : 'base',
    name:'冷区5倍',units:{冷:3},rebalance}));
  for (const window of [points,points.slice(1)]) {
    const result = buildInvestmentOverview(window,plans,'annual-source');
    const data = JSON.parse(result.html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"')).data;
    for (const [i,plan] of plans.entries()) {
      const rows = result.annualByProfile[plan.key];
      assert.equal(rows[0].date,window.at(-1).date);
      assert.deepEqual(data.summary['plan'+i],rows[0].totals.temperature);
      assert.deepEqual(data.summary.fixed,rows[0].totals.fixed);
      assert.equal(data.summary['plan'+i].holdingValueYuan,rows[0].holdingValue*100);
      assert.equal(data.summary['plan'+i].accountValueYuan,rows[0].accountValue.temperature*100);
      assert.equal(data.summary.fixed.holdingValueYuan,rows[0].baselineHoldingValue*100);
      assert.equal(data.summary.fixed.accountValueYuan,rows[0].accountValue.fixed*100);
      assert.equal(rows[0].totals.temperature.bought,rows.reduce((sum,row)=>sum+row.bought.temperature,0));
      assert.equal(rows[0].totals.temperature.sold,rows.reduce((sum,row)=>sum+row.sold.temperature,0));
    }
  }
});

test('方案对比按累计收益率降序排列，基线参与排名，无投入排在亏损之后', () => {
  const points = [100,100,50].map((close,i) => ({date:'2024-01-0'+(i+1),close,band:i}));
  const profiles = [
    {name:'',units:{冷:0,凉:0,平:0,温:0,热:0}},
    {name:'首日买',units:{冷:1,凉:0,平:0,温:0,热:0}},
    {name:'末日买',units:{冷:0,凉:1,平:0,温:0,热:0}},
    {name:'等额',units:{冷:1,凉:1,平:1,温:1,热:1}},
  ];
  const html = renderInvestmentOverview(points,profiles,'sorted');
  assert.deepEqual([...html.matchAll(/<tr data-investment-series="([^"]+)"/g)].map(match => match[1]),
    ['plan2','plan3','fixed','plan1','temperature']);
  const holdings = [...html.matchAll(/<td data-ending-holding-value>([^<]+)<\/td>/g)].map(match=>match[1]);
  assert.deepEqual(holdings,['100.00','150.00','150.00','50.00','0.00']);
  const accounts = [...html.matchAll(/<td data-ending-account-value>([^<]+)<\/td>/g)].map(match=>match[1]);
  assert.deepEqual(accounts,['100,100.00','100,150.00','100,150.00','100,050.00','100,000.00']);
  const principals = [...html.matchAll(/<td data-net-principal-yuan>([^<]+)<\/td>/g)].map(match=>match[1]);
  assert.deepEqual(principals,['100.00','200.00','200.00','100.00','0.00']);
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
    assert.deepEqual(plotted.map(p=>p.fixed),reference.map((p,i)=>(p.cumulative.fixed ?? 0)*i/(1000+i)));
  }
});
test('区间份额按成交日累计，包含现金再投资，并将减仓限制在当日持仓市值内', () => {
  const points = [0,4,0,4,0].map((band,i) => ({date:'2024-01-0'+(i+1),close:100,band}));
  const html = renderInvestmentOverview(points,[{name:'',units:{冷:1.25,凉:0,平:0,温:0,热:-5}}],'trades');
  const {data} = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
  assert.equal(data.summary.temperature.sold,2.5);
  assert.equal(data.summary.fixed.sold,0);
  assert.equal(data.summary.temperature.bought,2.5);
  assert.equal(data.summary.fixed.bought,4);
  assert.doesNotMatch(html,/每日累计投入份额|investment-units/);
  assert.match(html, /<td data-units-bought>2.5<\/td><td data-outflow-yuan>250\.00<\/td>/);
});

test('逐日收益率仅使用当年截至收盘的投入，跨年重新累计，年末与年度表一致', () => {
  const dates = ['2023-12-29','2024-01-02','2024-07-02','2024-12-31','2025-01-02','2025-01-03'];
  const points = dates.map((date,i) => ({date,close:[100,100,95,110,100,101][i],band:0}));
  const returns = returnsWithoutReserve(points);
  assert.deepEqual(returns.daily.map(p => p.date),dates);
  assert.equal(returns.daily[1].temperature,null);
  assert.ok(returns.daily[2].temperature < 0);
  assert.equal(returns.daily[2].temperature,returnsWithoutReserve(points.slice(0,3)).full.temperature.rate);
  assert.equal(returns.daily[3].temperature,returns.annual[1].temperature.rate);
  assert.ok(Math.abs(returns.daily[3].fixed - returns.annual[1].fixed.rate) < 1e-12);
  assert.equal(returns.daily[4].fixed,null);
  assert.equal(returns.daily[4].gap,true);
  assert.ok(Math.abs(returns.daily[5].fixed - (1.01**365 - 1)) < 1e-8);
  const noTemperature = returnsWithoutReserve(points,{冷:0,凉:0,平:0,温:0,热:0});
  assert.ok(noTemperature.daily.every(p => p.temperature === null));
  const svg = renderDividendPriceRsiSvg({points:returns.daily.map(p => ({date:p.date,...p.cumulative})),signalProfile:'investment-returns'});
  assert.match(svg, /class="return-line fixed" d="M[^"]*LM?/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});

test('全账户累计收益、资金加权年化及当年收益计入结转持仓和实际投入日期', () => {
  // Fixed deposits at 100, 110, 121 exactly 365 days apart; each held lot earns 10% a year.
  const points = ['2021-12-30','2021-12-31','2022-12-31','2023-12-31','2024-03-31']
    .map((date,i) => ({date,close:[100,100,110,121,121][i],band:0}));
  const {daily,annualAccounts,full} = returnsWithoutReserve(points,{冷:0,凉:0,平:0,温:0,热:0});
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
  const r = returnsWithoutReserve(points);
  assert.equal(r.annual[0].temperature.rate,null);
  assert.ok(Math.abs(r.annualAccounts[0].period.temperature + .1) < 1e-10);
  assert.ok(Math.abs(r.daily.at(-1).cumulative.temperature + .1) < 1e-10);
});

test('累计收益率在可见区间使用等距刻度，超过 1000% 也按实际值取整', () => {
  const points = [1,0.5,15.8].map((fixed,i) => ({date:['2020-01-02','2025-12-03','2026-12-03'][i],fixed,temperature:fixed+.1}));
  const svg = renderDividendPriceRsiSvg({points,series:[{key:'fixed',label:'基线'}],
    signalProfile:'investment-returns'},
    {view:{start:Date.parse(points[1].date),end:Date.parse(points[2].date)}});
  const ticks = [...svg.matchAll(/text-anchor="end">([0-9.-]+)%<\/text>/g)].map(m => Number(m[1]));
  assert.equal(ticks[0],0);
  assert.ok(ticks.at(-1)>=1020);
  assert.ok(ticks.slice(1).every((tick,i)=>tick-ticks[i]===ticks[1]));
});

test('每日等本金先入金再买卖，闲置现金与卖出款跨年结转，买卖受余额约束', () => {
  const points = [[0,100],[0,100],[4,100],[2,200],[0,100],[1,100],[2,120]]
    .map(([band,close],i)=>({date:['2024-12-26','2024-12-27','2024-12-30','2024-12-31','2025-01-02','2025-01-03','2025-01-06'][i],band,close}));
  const plan = {冷:5,凉:5,平:0,温:0,热:-5};
  const result = returnsWithoutReserve(points,plan,true);
  assert.deepEqual(result.annualAccounts.map(y=>y.deposits),[{temperature:3,fixed:3},{temperature:3,fixed:3}]);
  assert.deepEqual(result.annualAccounts.map(y=>[y.bought.temperature,y.sold.temperature]),[[8,0],[2,4]]);
  assert.ok(Math.abs(result.daily.at(-1).cumulative.temperature-0.5)<1e-12);
  const cash = returnsWithoutReserve(points,{冷:0,凉:0,平:0,温:0,热:-5},true);
  assert.equal(cash.full.temperature.invested,6);
  assert.equal(cash.daily.at(-1).cumulative.temperature,0);
});

test('区间逐日重新执行温区策略，期初空仓，减仓不超过持仓，卖出款留在本次回测', () => {
  const plan = {name:'',units:{冷:2,凉:0,平:0,温:0,热:-5}};
  const points = [[0,50],[0,60],[4,100],[0,100],[4,100],[0,200],[2,100],[2,150]]
    .map(([band,close],i)=>({date:'2025-01-'+String(1+i*3).padStart(2,'0'),band,close}));
  const window = points.slice(2);
  const html = renderInvestmentOverview(points,[plan],'replay',false,zeroReserve);
  const returns = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"')).data;
  const read = data => {
    const svg = renderDividendPriceRsiSvg(data,{view:{start:Date.parse(window[0].date),end:Date.parse(window.at(-1).date)}});
    return JSON.parse(svg.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;','"')).map(p=>p.label.split('\n'));
  };
  const labels = read(returns);
  assert.deepEqual(labels.map(lines=>lines.find(line=>line.startsWith('当前日定投 '))),['0.00%','—','0.00%','100.00%','100.00%','150.00%'].map(x=>'当前日定投 '+x));
  const reference = returnsWithoutReserve(window,plan.units);
  for (const [i,day] of reference.daily.entries()) {
    assert.equal(labels[i][0],day.date);
    assert.equal(labels[i].find(line=>line.startsWith('每日 1 份 ')),'每日 1 份 '+((day.cumulative.fixed ?? 0)*100).toFixed(2)+'%');
  }
});

test('指数按区间首个收盘归零，回撤和上涨仅使用截至当日的高低点', () => {
  const points = [200,100,80,120,90].map((close,i)=>({date:'2025-01-'+String(1+i*4).padStart(2,'0'),close,band:1}));
  const html = renderInvestmentOverview(points,[],'ndx');
  assert.ok(html.includes('指数区间涨跌幅 -55.00% · 最大回撤 -60.00% · 最大上涨 50.00%'));
  const returns = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"')).data;
  const view = {start:Date.parse(points[1].date),end:Date.parse(points.at(-1).date)};
  const svg = renderDividendPriceRsiSvg(returns,{view});
  const labels = JSON.parse(svg.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;','"')).map(p=>p.label);
  assert.deepEqual(labels.map(label=>label.split('\n').find(line=>line.startsWith('纳斯达克100指数 '))),
    ['0.00%','-20.00%','20.00%','-10.00%'].map(rate=>'纳斯达克100指数 '+rate));
  for (const label of labels) {
    const rates = label.split('\n').slice(1).map(line=>parseFloat(line.split(' ').at(-1)));
    assert.deepEqual(rates,[...rates].sort((a,b)=>b-a));
  }
  assert.doesNotMatch(labels.join('\n'),/指数收盘|较区间高点回撤|较区间低点上涨/);
  assert.match(svg,/class="return-line ndxChange"/);
});

test('收益率浮层逐日混排策略和指数，同值稳定且缺值排在亏损后', () => {
  const series = [{key:'temperature',label:'方案甲'},{key:'fixed',label:'每日 1 份'}];
  const points = [
    {date:'2020-03-30',temperature:.4525,fixed:.4769,ndxChange:1.1505},
    {date:'2020-03-31',temperature:-.03,fixed:-.03,ndxChange:null},
    {date:'2020-04-01',temperature:null,fixed:-.08,ndxChange:-.10}
  ];
  const svg = renderDividendPriceRsiSvg({points,series,indexSummary:'指数',signalProfile:'investment-returns'});
  const readouts = JSON.parse(svg.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;','"'));
  assert.deepEqual(readouts.map(p=>p.seriesOrder),[[2,1,0],[0,1,2],[1,2,0]]);
  assert.deepEqual(readouts[0].label.split('\n'),['2020-03-30','纳斯达克100指数 115.05%','每日 1 份 47.69%','方案甲 45.25%']);
});

test('账户累计收益率始终包含零刻度并显示完整亏损区间', () => {
  for (const values of [[0,0],[-0.2,-0.1],[-0.2,0.15]]) {
    const points = values.map((fixed,i)=>({date:'2025-01-0'+(i+2),fixed,temperature:fixed}));
    const svg = renderDividendPriceRsiSvg({points,signalProfile:'investment-returns'});
    const ticks = [...svg.matchAll(/text-anchor="end">([0-9.-]+)%<\/text>/g)].map(m=>Number(m[1]));
    assert.ok(ticks.includes(0));
    assert.ok(ticks[0]<=Math.min(...values)*100 && ticks.at(-1)>=Math.max(...values)*100);
    if (values.every(v=>v===0)) assert.equal(ticks[0],0);
  }
});

test('累计投入份额在切换区间和全零时均从零刻度开始', () => {
  const series = [{key:'fixed',label:'每日 1 份'}];
  const dates = ['2020-01-02','2025-01-02','2026-01-02'];
  for (const amounts of [[0,4000,4300],[0,0,0]]) {
    const points = dates.map((date,i)=>({date,fixed:amounts[i]}));
    const svg = renderDividendPriceRsiSvg({points,series,signalProfile:'investment-units'},
      {view:{start:Date.parse(dates[1]),end:Date.parse(dates[2])}});
    const ticks = [...svg.matchAll(/class="price-rsi-grid[^"]*"[^>]*\/><text [^>]+>([^<]+)<\/text>/g)].map(m=>Number(m[1].replaceAll(',','')));
    assert.equal(ticks[0],0);
    assert.ok(ticks.at(-1)>0);
  }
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

test('冷区5倍年度再平衡在休市顺延日按正利润减仓，储备计入市值并独立结转', () => {
  const dates = ['2024-11-26','2024-11-27','2024-11-29','2024-12-02','2024-12-03','2025-01-02','2025-12-01'];
  const points = dates.map((date,i)=>({date,close:[100,100,100,200,100,100,200][i],band:0}));
  const units = {冷:100};
  const run = (input=points, amount=units, equal=false) => qqqInvestmentReturns(input,amount,equal,true).annualAccounts;
  const [next,first] = run();
  assert.deepEqual(first.rebalance,{date:'2024-12-02',budget:252,bought:300,accountValue:1500,opening:1000,deposits:300,holding:500,profit:200,sale:60,reserve:60,reserveRatio:2/3,skipReason:''});
  assert.equal(first.sold.temperature,60);
  const mixedPoints = points.map(p=>({...p,band:p.date === '2024-12-02' ? 4 : 0}));
  const mixed = run(mixedPoints,{冷:100,热:-10})[1];
  assert.equal(mixed.signalSold.temperature,10);
  assert.equal(mixed.rebalance.sale,60);
  assert.equal(mixed.sold.temperature,70);
  assert.equal(first.bought.temperature,400);
  assert.equal(first.deposits.temperature,400);
  assert.deepEqual(first.principal,{temperature:1400,fixed:4});
  assert.deepEqual(next.principal,{temperature:1600,fixed:6});
  assert.ok(Math.abs(first.accountValue.temperature-1380)<1e-9);
  assert.ok(Math.abs(next.accountValue.temperature-2000)<1e-9);
  assert.ok(Math.abs(first.accountValue.fixed-1003.5)<1e-9);
  assert.ok(Math.abs(next.accountValue.fixed-1010)<1e-9);
  assert.ok(Math.abs(first.cumulative.temperature - (-20/1400))<1e-10);
  const annualDetail = renderInvestmentDetail(points,units,'冷区',false,true);
  assert.ok(annualDetail.includes('再平衡出金 12,600.00 元'));
  assert.ok(next.rebalance.bought < next.rebalance.budget);
  assert.equal(next.rebalance.reserve,186);
  assert.equal(next.deposits.temperature,200);
  assert.equal(next.rebalance.sale,126);
  assert.ok(Math.abs(next.rebalance.profit-420)<1e-9);
  assert.equal(run(points.slice(0,3))[0].rebalance,undefined);
  assert.deepEqual(run(points.slice(0,4))[0].rebalance,first.rebalance);
  assert.equal(run(points,{冷:84})[1].rebalance.sale,168 * 0.3,'买入等于预算时按正利润减仓');
  assert.equal(run(points.map(p=>({...p,close:100})))[1].rebalance.sale,0,'无利润不触发');
  assert.equal(run(points.map((p,i)=>({...p,close:i<3?100:50})))[1].rebalance.sale,0,'亏损不触发');
  assert.equal(run(points,units,true)[1].rebalance.bought,3,'等额入金按真实成交判定');
  assert.equal(run(points.filter(p=>p.date!=='2024-12-02'))[1].rebalance,undefined,'缺核算日行情不在后续日期补卖');
  const original = qqqInvestmentReturns(points,units,false).annualAccounts[1];
  assert.equal(original.sold.temperature,0);
  assert.equal(original.bought.temperature,first.bought.temperature);
});

test('完整周期的储备逐年按应投减实投加再平衡出金结转，预算结余不产生利润', () => {
  const points = [];
  for (let t = Date.parse('2024-12-02'); t <= Date.parse('2026-12-01'); t += 86400000) {
    const date = new Date(t).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) points.push({date,band:points.length < 2 ? 0 : 1,close:date < '2025-12-01' ? 100 : 150});
  }
  const [stops] = completeRebalanceRuns(points);
  assert.equal(stops.length,3);
  for (const equal of [false,true]) {
    for (const rebalance of [false,true]) {
      const plan = {name:'测试',units:{冷:200,凉:0},capped:true,rebalance};
      const {annualByProfile} = buildInvestmentOverview(points,[plan],'reserve',equal,{reserveYuan:100000,unitYuan:100},stops);
      const [second,first] = annualByProfile['测试'];
      const bought = equal ? 2 : 400;
      const sale = rebalance ? bought * 0.5 * 0.3 : 0;
      assert.equal(first.bought.temperature,bought);
      assert.equal(first.sold.temperature,sale);
      assert.equal(first.cashReserve,1000 + first.bought.fixed - bought + sale);
      assert.equal(second.cashReserve,first.cashReserve + second.bought.fixed);
      assert.equal(second.bought.temperature,0);
      assert.equal(second.sold.temperature,0);
      assert.equal(second.baselineCashReserve,1000);
      assert.ok(Math.abs(second.accountValue.temperature - second.holdingValue - second.cashReserve) < 1e-8);
      assert.ok(Math.abs(second.totals.temperature.netPrincipalYuan - (bought-sale)*100) < 1e-8);
    }
  }
});

test('再平衡按所选条件共同触发，减仓前储备占比严格低于阈值', () => {
  const rules = investmentConfig.rules;
  const original = rules.triggers;
  const dates = ['2024-11-26','2024-11-27','2024-11-29','2024-12-02'];
  const record = (positiveProfit,lowCashReserve,reserve,close=200) => {
    rules.triggers = {positiveProfit,lowCashReserve,cashReserveThreshold:0.1};
    const points = dates.map((date,i)=>({date,close:i===3 ? close : 100,band:0}));
    return qqqInvestmentReturns(points,{冷:180},false,true,{amounts:{unitYuan:100,reserveYuan:reserve*100}}).annualAccounts[0].rebalance;
  };
  try {
    assert.equal(record(true,true,100).reserveRatio,0.1);
    assert.equal(record(true,true,100).sale,0);
    assert.equal(record(true,true,101).sale,0);
    assert.equal(record(true,true,99).sale,108);
    assert.equal(record(true,false,101).sale,108);
    assert.equal(record(false,true,99).sale,108);
    assert.equal(record(false,true,1,90).sale,0);
    assert.equal(record(false,false,1).sale,0);
  } finally { rules.triggers = original; }
});

test('2022 年买入 94300 元时核心投入 25100 元，增强仓从十万元降至 30800 元', () => {
  const points = ['2021-12-29','2021-12-30','2022-12-30','2023-01-03']
    .map((date,i)=>({date,close:100,band:i===0?1:0}));
  const [next,year,prior] = qqqInvestmentReturns(points,{冷:943,凉:17},false,true,{capped:true}).annualAccounts;
  assert.equal(prior.deposits.temperature,17);
  assert.equal(year.bought.temperature,943);
  assert.equal(year.deposits.temperature,251);
  assert.equal(year.cumulativeDeposits,268);
  const window = points.slice(0,3), units = {冷:943,凉:17};
  const detail = renderInvestmentDetail(window,units,'冷区5倍',false,true,true);
  const overview = renderInvestmentOverview(window,[{name:'冷区5倍',units,rebalance:true,capped:true}],'net');
  assert.ok(detail.includes('<td data-net-principal><span>96,000.00</span>'));
  assert.ok(overview.includes('<td data-net-principal-yuan>96,000.00</td>'));
  assert.equal(year.cashReserve,308);
  assert.equal(year.holdingValue,960);
  assert.equal(year.accountValue.temperature,1268);
  assert.equal(next.bought.temperature,next.deposits.temperature + 308);
  assert.equal(next.cashReserve,0);
});

test('冷区五倍逐笔限制全年买入，剩余额度可部分成交，温区卖出不恢复额度', () => {
  const points = ['2024-11-26','2024-11-27','2024-11-29','2024-12-02','2024-12-03','2024-12-04','2025-01-02']
    .map((date,i)=>({date,band:i===3?4:0,close:i<3?100:200}));
  const units = {冷:500,热:-20};
  for (const rebalance of [false,true]) {
    const [next,first] = qqqInvestmentReturns(points,units,false,rebalance,{capped:true}).annualAccounts;
    assert.equal(first.bought.temperature,1252);
    assert.equal(first.cashReserve,first.reserve);
    assert.equal(next.cashReserve,rebalance ? 50 : 0);
    assert.ok(Math.abs(first.accountValue.temperature - (first.holdingValue + first.cashReserve + 20)) < 1e-8);
    if (rebalance) {
      assert.equal(first.rebalance.opening,1000);
      assert.equal(first.rebalance.deposits,252);
      assert.equal(first.rebalance.profit,1000);
    }
    assert.equal(first.signalSold.temperature,20);
    assert.equal(first.reserve,rebalance ? 300 : 0);
    assert.equal(first.principal.temperature,1252);
    assert.equal(next.bought.temperature,rebalance ? 500 : 250);
    const [lastEqual,firstEqual] = qqqInvestmentReturns(points,units,true,rebalance,{capped:true}).annualAccounts;
    assert.equal(firstEqual.principal.temperature,firstEqual.principal.fixed + 1000);
    assert.equal(lastEqual.principal.temperature,lastEqual.principal.fixed + 1000);
  }
  assert.equal(coldFiveNextBuyLimit(points.slice(0,3),units,false,true),252);
  assert.equal(coldFiveNextBuyLimit(points.slice(0,5),units,false,true),0);
  const yearEnd = [...points.slice(0,-1),{date:'2024-12-31',band:0,close:200}];
  assert.equal(coldFiveNextBuyLimit(yearEnd,units,false,true),550);
  const other = qqqInvestmentReturns(points,units).annualAccounts;
  assert.equal(other[1].bought.temperature,2000);
});

function annualColumnPairs(html,field) {
  const cells = new RegExp('<td '+field+'><span>([^<]+)</span></td>','g');
  return [...html.matchAll(/<tbody>(<tr data-annual-series="temperature">[\s\S]*?)<\/tbody>/g)]
    .map(([,group])=>[...group.matchAll(cells)].map(match=>match[1]));
}

test('年度明细并列显示持仓市值和含现金储备的账户总值', () => {
  const tradingDates = [7,8,9,10,13,14,15,16,17,20,21,22,23,27,28,29,30,31];
  const points = tradingDates.map(day => ({
    date:'2021-12-' + String(day).padStart(2,'0'), band:0, close:day === 31 ? 100.88375 : 100
  }));
  const detail = renderInvestmentDetail(points,{冷:1},'冷区5倍',false,true);
  assert.ok(detail.includes('<th scope="col">期末持仓市值（元）</th><th scope="col">期末账户总值（元）</th>'));
  assert.ok(annualColumnPairs(detail,'data-ending-account-value').some(([a,b])=>a === '101,714.14' && b === '101,714.14'));
  assert.ok(annualColumnPairs(detail,'data-ending-holding-value').some(([a,b])=>a === '1,714.14' && b === '1,714.14'));
  assert.ok(detail.includes('<td data-ending-cash-reserve><span>100,000.00</span>'));
});

test('相同成交的持仓收益率与基线一致，未使用的十万元储备不参与三列计算', () => {
  const points = ['2021-12-07','2021-12-08','2021-12-31','2022-12-30']
    .map((date,i)=>({date,close:[95,100,102,110][i],band:0}));
  for (const equalFunding of [false,true]) {
    const rows = qqqInvestmentReturns(points,{冷:1},equalFunding,true,{capped:true}).annualAccounts;
    const html = renderInvestmentDetail(points,{冷:1},'冷区5倍',equalFunding,true);
    for (const row of rows) {
      for (const key of ['period','cumulative','annualized']) {
        assert.ok(Math.abs(row.holdingReturns[key] - row[key].fixed) < 1e-10);
        const pct = (100 * row[key].fixed).toFixed(2) + '%';
        const group = html.split('rowspan="2">'+row.date.slice(0,4)+'</th>')[1].split('</tbody>')[0];
        assert.ok(group.split('<tr data-annual-series="fixed">').every(part=>part.includes('<td><span>'+pct+'</span></td>')));
      }
    }
  }
});

test('持仓 XIRR 和当年收益率按卖出日计回款，清仓后的现金不参与估值', () => {
  const points = [['2021-12-30',100,0],['2021-12-31',100,4],['2022-12-31',110,4],['2023-12-31',250,4]]
    .map(([date,close,band])=>({date,close,band}));
  const [empty,liquidated,first] = qqqInvestmentReturns(points,{冷:10,热:-20},false,false,{capped:true}).annualAccounts;
  assert.equal(first.holdingReturns.annualized,null);
  assert.equal(empty.holdingReturns.period,null);
  assert.equal(liquidated.holdingValue,0);
  for (const value of [liquidated.holdingReturns.period,liquidated.holdingReturns.annualized,
    empty.holdingReturns.cumulative,empty.holdingReturns.annualized]) assert.ok(Math.abs(value - .10) < 1e-10);
});

test('再平衡回款和剩余持仓共同计入持仓回报，跨年按剩余持仓开始', () => {
  const points = [['2023-11-30',100,0],['2023-12-01',100,1],['2024-12-02',110,1],['2025-12-02',99,1]]
    .map(([date,close,band])=>({date,close,band}));
  const [last,rebalance] = qqqInvestmentReturns(points,{冷:10,凉:0},false,true,{capped:true}).annualAccounts;
  assert.ok(Math.abs(rebalance.rebalance.sale - .3) < 1e-10);
  assert.ok(Math.abs(rebalance.holdingReturns.cumulative - .10) < 1e-10);
  assert.ok(Math.abs(rebalance.holdingReturns.annualized - (1.1**(365/367)-1)) < 1e-10);
  assert.ok(Math.abs(last.holdingReturns.period + .10) < 1e-10);
  assert.ok(Math.abs(last.holdingReturns.cumulative - (9.63 + .3 - 10)/10) < 1e-10);
  const r = last.holdingReturns.annualized;
  assert.ok(Math.abs(10*(1+r)**(732/365) - .3*(1+r) - 9.63) < 1e-9);
});

test('冷区五倍期初十万储备独立核算，初始净投入本金为零，按扣款后的储备计算仓位比', () => {
  const points = ['2023-12-29','2024-01-02'].map(date=>({date,close:100,band:0}));
  const [invested,opening] = qqqInvestmentReturns(points,{冷:1000},false,true,{capped:true}).annualAccounts;
  assert.equal(opening.bought.temperature,0);
  assert.equal(opening.accountValue.temperature,1000);
  assert.equal(opening.cumulative.temperature,0);
  assert.equal(invested.accountValue.temperature,1252);
  assert.equal(invested.holdingValue,1000);
  assert.equal(invested.reserve,0);
  assert.equal(invested.cashReserve,252);
  const detail = renderInvestmentDetail(points,{冷:1000},'冷区5倍',false,true,true);
  assert.ok(annualColumnPairs(detail,'data-net-principal').some(([a,b])=>a === '0.00' && b === '0.00'));
  assert.match(detail,/79.9% \/ 20.1%/);
  assert.match(detail,/0.0% \/ 100.0%/);
});

test('相同冷区五倍配置改名后得到相同明细，仅超预算买入动用储备', () => {
  const points = [{date:'2023-12-29',close:100,band:0}];
  for (let stamp = Date.parse('2024-01-01'); points.length < 53; stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) points.push({date,close:100,band:0});
  }
  const plans = ['冷区5倍温0','自定义名称',''].flatMap(name => [false,true].map(rebalance => ({
    name,key:name+'-'+rebalance,units:{冷:5,温:0},rebalance
  })));
  for (const reserveYuan of [100000,0]) {
    const {annualByProfile} = buildInvestmentOverview(points,plans,'warm-variants',false,{reserveYuan,unitYuan:100});
    for (const plan of plans) {
      const [end,opening] = annualByProfile[plan.key];
      assert.deepEqual([end,opening],annualByProfile['冷区5倍温0-'+plan.rebalance]);
      assert.equal(opening.cashReserve * 100,reserveYuan);
      // 52 次买入共需 260 份，2024 年核心预算为 252 份。
      const reserveSpent = Math.min(reserveYuan,800);
      assert.equal(end.cashReserve * 100,reserveYuan - reserveSpent);
      assert.equal(end.bought.temperature * 100,25200 + reserveSpent);
      assert.ok(Math.abs(end.accountValue.temperature * 100 - (25200 + reserveYuan)) < 0.005);
    }
  }
});

test('普通策略、再平衡版本和基线独立持有同一初始储备，账户曲线包含闲置储备', () => {
  const points = ['2015-11-25','2015-11-27','2015-12-01'].map((date,i) => ({date,band:0,close:i === 2 ? 120 : 100}));
  const plans = [false,true].map(rebalance => ({name:'自定义',key:String(rebalance),units:{冷:1},rebalance}));
  const result = buildInvestmentOverview(points,plans,'common-reserve',false,{reserveYuan:30000,unitYuan:100});
  const [original] = result.annualByProfile.false, [balanced] = result.annualByProfile.true;
  assert.equal(original.cashReserve,300);
  assert.equal(original.baselineCashReserve,300);
  assert.ok(Math.abs(balanced.rebalance.sale * 100 - 6) < 0.005);
  assert.ok(Math.abs(balanced.cashReserve * 100 - 30006) < 0.005);
  for (const row of [original,balanced]) {
    assert.ok(Math.abs(row.accountValue.temperature * 100 - 30220) < 0.005);
    assert.equal(row.accountValue.fixed * 100,30220);
  }
  const {data} = JSON.parse(result.html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
  for (const key of ['plan0','plan1','fixed']) {
    assert.ok(Math.abs(data.points.at(-1)[key] - 20 / 30200) < 1e-12);
  }
});

test('自定义储备和每份金额按元核算，零储备以及不同方案互相独立', () => {
  const points = ['2024-11-29','2024-12-02','2024-12-03'].map(date=>({date,close:100,band:0}));
  const units = {冷:1};
  for (const reserveYuan of [0,85000.25]) {
    const amounts = {reserveYuan,unitYuan:250.5};
    const detail = renderInvestmentDetail(points,units,'冷区5倍',false,false,true,amounts);
    const overview = renderInvestmentOverview(points,[{name:'冷区5倍',units}], 'custom',false,amounts);
    const {data} = JSON.parse(overview.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
    assert.ok(Math.abs(data.summary.plan0.netPrincipalYuan - 501) < 1e-8);
    assert.ok(annualColumnPairs(detail,'data-net-principal').some(([a,b])=>a === '501.00' && b === '501.00'));
    assert.equal(data.summary.fixed.netPrincipalYuan,501);
    const cash = reserveYuan.toLocaleString('zh-CN',{minimumFractionDigits:2});
    assert.deepEqual(annualColumnPairs(detail,'data-ending-cash-reserve'),[[cash,cash]]);
    const total = (reserveYuan + 501).toLocaleString('zh-CN',{minimumFractionDigits:2});
    assert.deepEqual(annualColumnPairs(detail,'data-ending-account-value'),[[total,total]]);
    assert.ok(detail.includes('持仓市值 501.00 元 · 现金储备 ' + reserveYuan.toLocaleString('zh-CN',{minimumFractionDigits:2}) + ' 元'));
  }
});

test('累计净投入计入储备买入并扣除再平衡转回', () => {
  const points = ['2024-01-02','2024-02-02','2024-11-29','2024-12-02']
    .map((date,i)=>({date,close:i===3?200:100,band:0}));
  const profile = {name:'冷区5倍',units:{冷:100},rebalance:true,capped:true};
  const overview = renderInvestmentOverview(points,[profile],'net');
  const detail = renderInvestmentDetail(points,profile.units,profile.name,false,true,profile.capped);
  // 买入 30,000 元：外部入金 25,200 元，储备支付 4,800 元，再平衡回补 6,000 元。
  assert.ok(overview.includes('<td data-net-principal-yuan>24,000.00</td>'));
  assert.ok(detail.includes('<td data-net-principal><span>24,000.00</span>'));
  assert.ok(detail.includes('<td data-ending-cash-reserve><span>101,200.00</span>'));
});

test('零出金展示计算，未覆盖核算日时说明原因', () => {
  const dates = ['2024-11-27','2024-11-29','2024-12-02','2024-12-03'];
  const points = dates.map((date,i)=>({date,close:i<2?100:50,band:0}));
  const show = rows=>renderInvestmentDetail(rows,{冷:1},'冷区5倍',false,true);
  assert.match(show(points),/本年纯利润未大于零，实际出金 0.00 元/);
  assert.match(show(points),/max\(0, （[\d., −]+）\) × 30% = 0.00 元/);
  assert.match(show(points.map(p=>({...p,close:100}))),/× 30% = 0.00 元/);
  assert.match(show(points.slice(0,2)),/区间未到核算日 · 2024-12-02/);
  assert.match(show(points.filter(p=>p.date!=='2024-12-02')),/核算日缺少收盘行情 · 2024-12-02/);
  assert.match(show([{...points[3]}, {...points[3],date:'2024-12-04'}]),/核算日在回测区间之前/);
});

test('再平衡标记对应实际减仓，年度储备结转至次年核算日前', () => {
  const points = ['2024-01-02','2024-02-02','2024-11-29','2024-12-02','2024-12-03','2025-01-02']
    .map((date,i)=>({date,close:i===3?200:100,band:0}));
  const units={冷:100};
  for (const enabled of [false,true]) {
    const overview=renderInvestmentOverview(points,[{name:'自定义策略',units,rebalance:enabled}],'test');
    const data=JSON.parse(overview.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"')).data;
    const svg=renderDividendPriceRsiSvg(data,{});
    assert.equal(svg.includes('<polygon class="rebalance-sale plan0"'),enabled);
    assert.equal(overview.includes('class="rebalance-legend"'),enabled);
    if (enabled) {
      const points = svg.match(/<polygon class="rebalance-sale plan0" points="([^"]+)"/)[1];
      assert.ok(overview.includes('<polygon points="' + points + '"/></svg>再平衡减仓'));
    }
    if(enabled) assert.match(svg,/2024-12-02 · 自定义策略 · 再平衡出金 6,000.00 元/);
    const short=renderDividendPriceRsiSvg(data,{view:{start:Date.parse('2024-11-29'),end:Date.parse('2024-12-03')}});
    assert.doesNotMatch(short,/class="rebalance-sale/);
    const annual=renderInvestmentDetail(points,units,'自定义策略',false,enabled);
    const transfers=[...annual.matchAll(/data-rebalance-transfer>([^<]+)/g)].map(m=>m[1]);
    assert.deepEqual(transfers,enabled?['0.00','0.00','6,000.00','0.00']:['0.00','0.00','0.00','0.00']);
    if (enabled) assert.match(annual,/（150,000.00 − 100,000.00 − 30,000.00） × 30% = 6,000.00 元/);
    else assert.match(annual,/策略未启用再平衡，实际出金 0.00 元/);
    assert.match(annual,/基线不执行再平衡，实际出金 0.00 元/);
    const balances = annualColumnPairs(annual,'data-ending-cash-reserve');
    assert.deepEqual(balances,[0,1].map(()=>[enabled ? '106,000.00' : '100,000.00','100,000.00']));
    assert.equal(data.summary.plan0.netPrincipalYuan,enabled ? 44000 : 50000);
    assert.equal(data.summary.fixed.netPrincipalYuan,500);
    assert.ok(overview.includes('<th scope="col">累计净投入（元）</th>'));
    assert.ok(overview.includes('<td data-net-principal-yuan>' + (enabled ? '44,000.00' : '50,000.00') + '</td>'));
    const netPrincipal = annualColumnPairs(annual,'data-net-principal');
    assert.doesNotMatch(annual,/当前新增|data-new-deposits/);
    assert.deepEqual(netPrincipal,[
      [enabled ? '44,000.00' : '50,000.00','500.00'],
      [enabled ? '34,000.00' : '40,000.00','400.00'],
    ]);
  }
});

test('同一当前方案的原策略与年再平衡逐日独立回测，共用份额配置与入金方式', () => {
  const dates = ['2024-11-26','2024-11-27','2024-11-29','2024-12-02','2024-12-03'];
  const points = dates.map((date,i) => ({date,close:i === 3 ? 200 : 100,band:0}));
  const units = {冷:100};
  const profiles = [
    {name:'',key:'base:',units,label:'当前日定投',rebalance:false},
    {name:'',key:'rebalance:',units,label:'当前日定投 · 年再平衡',rebalance:true},
  ];
  for (const equalFunding of [false,true]) {
    const html = renderInvestmentOverview(points,profiles,'paired',equalFunding);
    const {data} = JSON.parse(html.match(/data-dividend-price-rsi="([^"]+)"/)[1].replaceAll('&quot;','"'));
    const [base, rebalanced, fixed] = data.series;
    assert.doesNotMatch(html,/class="return-pair"|data-period-return="(?:temperature|plan\d+)"/);
    assert.notEqual(base.key,rebalanced.key);
    assert.equal(fixed.key,'fixed');
    assert.deepEqual(data.rebalanceKeys,[rebalanced.key]);
    for (const [i,profile] of profiles.entries()) {
      const reference = qqqInvestmentReturns(points,units,equalFunding,profile.rebalance);
      assert.deepEqual(data.points.map(p => p[data.series[i].key]),reference.daily.map(p => p.cumulative.temperature));
      assert.ok(html.includes('data-show-investment-profile="' + profile.key + '"'));
    }
    assert.equal(data.summary[base.key].sold,0);
    assert.equal(data.summary[rebalanced.key].sold,equalFunding ? 0.6 : 60);
    assert.ok(html.includes('<th scope="col">区间出金（元）</th>'));
    if (!equalFunding) assert.ok(html.includes('<td data-outflow-yuan>6,000.00</td>'));
  }
});

test('drag stops require every actual market session between consecutive December reviews', () => {
  const stops = ['2021-12-01','2022-12-01','2023-12-01','2024-12-02'].map(Date.parse);
  const points = [];
  for (let time = stops[0]; time <= stops.at(-1); time += 86400000) {
    const date = new Date(time).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) points.push({date});
  }
  assert.deepEqual(completeRebalanceRuns(points),[stops]);
  const split = [stops.slice(0,2),stops.slice(2)];
  assert.deepEqual(completeRebalanceRuns(points.filter(p => p.date !== '2023-03-10')),split);
  assert.deepEqual(completeRebalanceRuns(points.map(p => p.date === '2023-03-10' ? {date:'2023-03-11'} : p)),split);
  assert.deepEqual(completeRebalanceRuns(points.slice(1,-1)),[stops.slice(1,-1)]);
});

test('三年、五年和十年定投按起投年份重新建仓，并列第一不算跑赢基线', () => {
  const points = [];
  for (let t=Date.UTC(2006,11,1); t<=Date.UTC(2017,11,1); t+=86400000) {
    const date = new Date(t).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) points.push({date,close:100+points.length/10,band:1});
  }
  const stops = completeRebalanceRuns(points)[0];
  const plan = {key:'base',label:'等额测试',units:{凉:1},capped:false,rebalance:false};
  for (const [years,label,count,total] of [[3,'三年',9,18],[5,'五年',7,16],[10,'十年',2,11]]) {
    const html = renderRollingInvestment(points,stops,[plan],false,zeroReserve,years);
    assert.ok(html.includes(`2006–${2026-years} 年分别起投，每组持有${label} · 完整区间 ${count}/${total}`));
    assert.ok(html.includes(`等额测试</th><td>0</td><td>${count}</td><td>0/${count}（0.0%）`));
    assert.equal(html.match(/<th scope="col"/g).length,count);
    assert.equal(html.match(/<circle class="fixed"/g).length,count);
    const start = new Date(stops[1]).toISOString().slice(0,10);
    const end = new Date(stops[1+years]).toISOString().slice(0,10);
    assert.ok(html.includes(`title="${start} 至 ${end}">2007 年`));
    const rows = points.filter(p => p.date >= start && p.date <= end);
    const ref = buildInvestmentOverview(rows,[plan],'ref',false,zeroReserve,stops.slice(1,years+2));
    const rate = ref.annualByProfile.base[0].totals.temperature.rate;
    assert.ok(html.includes(`<title>2007 年 · ${(100*rate).toFixed(2)}%</title>`));
    assert.ok(renderRollingInvestment(points,stops.slice(0,years),[plan],false,zeroReserve,years).includes(`暂无可计算的完整${label}行情`));
    if (years === 10) assert.equal(html,renderRollingInvestment(points,stops,[plan],false,zeroReserve));
  }
  assert.throws(()=>renderRollingInvestment(points,stops,[plan],false,zeroReserve,0),RangeError);
});
