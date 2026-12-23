import test from 'node:test';
import assert from 'node:assert/strict';
import { dividendCurrentSummary, renderDividendCurrentSummary } from '../src/dividend-current-summary.mjs';
import { calculateDividendPlanSignals, parseDividendPlanLedger, appendDividendPlanEntry } from '../src/dividend-plan.mjs';

const now = new Date('2026-11-20T09:00:00+08:00');
const buy = { id: '515450:buy:2026-07-03', date: '2026-07-03', side: 'buy', quantity: 5, reasons: ['rsi25'], evidence: [] };
const sell = { id: '515450:sell:2024-09-30', date: '2024-09-30', side: 'sell', quantity: 1, reasons: ['sell80'], evidence: [] };
const data = { signals: [buy, sell], priceThrough: '2026-11-19', weeklyThrough: '2026-11-13', monthlyThrough: '2026-10-30', readiness: { weekly: true, monthly: true, lower: true } };
const fresh = signal => ({ ...signal, id: `515450:${signal.side}:2026-11-19`, date: '2026-11-19' });
const empty = () => parseDividendPlanLedger(null);
const primary = html => html.split('<details class="dcs-details"')[0];

test('today shows watch with zero instructions while old pending signals stay in collapsed history', () => {
  const model = dividendCurrentSummary(data, empty(), now);
  assert.equal(model.buy, null); assert.equal(model.sell, null); assert.equal(model.totals.bought, 0);
  assert.equal(model.history.buy.date, buy.date); assert.equal(model.history.sell.suggested, 1);
  const html = renderDividendCurrentSummary(data, null, { now });
  assert.match(primary(html), /data-dcs-state="watch"/);
  assert.match(primary(html), /data-dcs-buy>0<small>份/);
  assert.match(primary(html), /data-dcs-sell>0<small>份/);
  assert.doesNotMatch(primary(html), /待确认加仓|待确认减仓/);
  assert.match(html, /历史最近一次加仓/); assert.match(html, /历史最近加仓触发<\/dt><dd>2026-07-03/);
  assert.doesNotMatch(html, /data-dp-confirm|data-dcs-details open/);
});

test('annual triggered units include pending and skipped buys, independently of confirmed purchases', () => {
  const latest = { ...fresh(buy), quantity: 1, reasons: ['rsi30', 'lower'] };
  const input = { ...data, signals: [buy, latest, fresh(sell),
    { ...buy, date: '2025-12-31', quantity: 9 },
    { ...buy, date: '2026-11-20', quantity: 5 },
    { ...buy, date: '2027-01-04', quantity: 5 }] };
  const initial = dividendCurrentSummary(input, empty(), now);
  assert.equal(initial.triggered, 6);
  assert.equal(initial.totals.bought, 0); assert.equal(initial.totals.remaining, 10);
  let ledger = appendDividendPlanEntry(empty(), buy, { status: 'confirmed', quantity: 3, executionDate: '2026-11-19', now, id: 'partial-buy' });
  ledger = appendDividendPlanEntry(ledger, latest, { status: 'skipped', now, id: 'skipped-buy' });
  const model = dividendCurrentSummary(input, ledger, now);
  assert.equal(model.triggered, 6); assert.equal(model.totals.bought, 3); assert.equal(model.totals.remaining, 7);
  const progress = renderDividendCurrentSummary(input, JSON.stringify(ledger), { now }).split('<section class="dcs-today"')[0];
  assert.match(progress, /已触发<\/span><b data-dcs-triggered>6份/);
  assert.match(progress, /已买入<\/span><b data-dcs-purchased>3份/);
  assert.match(progress, /剩余额度<\/span><b data-dcs-remaining>7份/);
  assert.doesNotMatch(progress, /累计已卖出|待卖出超额|含年初结转/);
});

test('triggered units use the signal year while purchases use the execution year and sales do not restore quota', () => {
  const prior = { ...buy, id: '515450:buy:2025-12-31', date: '2025-12-31' };
  let ledger = appendDividendPlanEntry(empty(), prior, { status: 'confirmed', quantity: 9, executionDate: '2026-01-05', now, id: 'carry-execution' });
  ledger = appendDividendPlanEntry(ledger, fresh(sell), { status: 'confirmed', quantity: 2, executionDate: '2026-11-19', now, id: 'sale' });
  const model = dividendCurrentSummary({ ...data, signals: [prior, fresh(sell)] }, ledger, now);
  assert.equal(model.triggered, 0); assert.equal(model.totals.bought, 9); assert.equal(model.totals.remaining, 1);
});

test('unavailable trigger history stays unknown, while a damaged ledger cannot erase verified triggers', () => {
  for (const input of [{ signals: [] }, { ...data, incomplete: true }, { ...data, readiness: { weekly: false, lower: true } }, { ...data, priceThrough: '2025-12-31' }]) {
    const html = renderDividendCurrentSummary(input, null, { now });
    assert.match(html, /data-dcs-triggered>—份/);
    assert.match(html, /data-dcs-purchased>0份/); assert.match(html, /data-dcs-remaining>10份/);
  }
  const html = renderDividendCurrentSummary(data, '{bad', { now });
  assert.match(html, /data-dcs-triggered>5份/);
  assert.match(html, /data-dcs-purchased>—份/); assert.match(html, /data-dcs-remaining>—份/);
});

test('morning uses the previous trading close, even over weekends and a long holiday', () => {
  for (const [date, previous] of [['2026-11-20','2026-11-19'],['2026-11-23','2026-11-20'],['2026-10-08','2026-09-30']]) {
    const signal = { ...buy, id: `515450:buy:${previous}`, date: previous };
    const model = dividendCurrentSummary({ ...data, priceThrough: previous, signals: [signal] }, empty(), new Date(`${date}T09:00:00+08:00`));
    assert.equal(model.expectedDate, previous); assert.equal(model.buy.suggested, 5);
  }
});

test('today buy and sell remain separate, no excess sells one and excess uses actual confirmed holdings', () => {
  const latest = { ...data, signals: [fresh(buy), fresh(sell)] };
  let html = renderDividendCurrentSummary(latest, null, { now });
  assert.match(html, /待确认加仓 5份/);assert.match(html, /待确认减仓 1份/); assert.match(html, /data-dcs-buy>5<small>份/); assert.match(html, /data-dcs-sell>1<small>份/);
  assert.match(html, /无超额，默认提示减仓1份/);
  const ledger = appendDividendPlanEntry(empty(), buy, { status: 'confirmed', quantity: 13, executionDate: '2026-11-19', now, id: 'confirmed-test' });
  const model = dividendCurrentSummary(latest, ledger, now);
  assert.equal(model.totals.bought, 13); assert.equal(model.totals.remaining, 0); assert.equal(model.sell.suggested, 3);
  html = renderDividendCurrentSummary(latest, JSON.stringify(ledger), { now });
  assert.match(html, /data-dcs-sell>3<small>份/); assert.match(html, /将超出年度额度 8份/);
  assert.match(html, /data-dcs-bought>13/); assert.match(html, /stroke-dasharray="100 100"/);
});

test('confirmed, skipped and deferred latest signals do not request another execution', () => {
  for (const [signal, status] of [[fresh(buy),'confirmed'],[fresh(buy),'skipped'],[fresh(sell),'deferred']]) {
    const ledger = appendDividendPlanEntry(empty(), signal, { status, quantity: status === 'confirmed' ? 5 : 0, executionDate: status === 'confirmed' ? '2026-11-19' : null, now, id: status });
    const html = renderDividendCurrentSummary({ ...data, signals: [signal] }, JSON.stringify(ledger), { now });
    assert.match(html, /已确认加仓|已跳过本次加仓|已暂缓本次减仓/); assert.match(html, /data-dcs-buy>0<small>/); assert.match(html, /data-dcs-sell>0<small>/);
    if (status === 'confirmed') assert.match(html, /已确认加仓 5份/);
  }
});

test('missing prices, incomplete history and failures cannot masquerade as watch or zero', () => {
  const cases = [
    [{ signals: [] }, {}],
    [{ ...data, incomplete: true }, {}],
    [data, { error: '价格读取失败' }],
  ];
  for (const [input, options] of cases) {
    const html = renderDividendCurrentSummary(input, null, { now, ...options });
    assert.match(primary(html), /data-dcs-state="unknown"/);
    assert.match(primary(html), /data-dcs-buy>—<small>/); assert.doesNotMatch(primary(html), />观望</);
  }
});

test('same-day final close is actionable after 15:00 and holidays retain the saved close result', () => {
  const signal = { ...buy, id:'515450:buy:2026-11-20',date:'2026-11-20' };
  const html = renderDividendCurrentSummary({ ...data,priceThrough:signal.date,signals:[signal] },null,{now:new Date('2026-11-20T15:10:00+08:00')});
  assert.match(primary(html), /加仓 5份/);
  const rest = renderDividendCurrentSummary({ ...data,signals:[fresh(buy)] },null,{now:new Date('2026-11-21T10:00:00+08:00')});
  assert.doesNotMatch(primary(rest), /今日休市|等待更新/); assert.match(primary(rest), /data-dcs-buy>5<small>/);
});

test('corrupt ledger is unknown and escaped errors remain visible', () => {
  const html = renderDividendCurrentSummary(data, '{bad', { now, job: { status:'partial',runDate:'2026-11-20',error:'价格源<超时>' } });
  assert.match(html,/确认记录无法读取/); assert.match(html,/价格源&lt;超时&gt;/);
  assert.match(html,/data-dcs-bought>—/); assert.match(html,/data-dcs-buy>—<small>/);
});

test('live RSI readings do not create official instructions', () => {
  const market = { latestWeeklyRsi:{value:19,quoteAt:'2026-11-20 10:30:00',status:'quote'},latestMonthlyRsi:{value:85,quoteAt:'2026-11-20 10:30:00',status:'quote'} };
  const html = renderDividendCurrentSummary(data,null,{now,market});
  assert.match(primary(html), /data-dcs-state="watch"/);
  assert.match(html,/周\/月 RSI 报价<\/dt><dd>2026-11-20 10:30:00/);
  assert.doesNotMatch(html,/行情观察|dcs-reading/);
});

test('calendar coverage and Shanghai date rollover remain explicit', () => {
  const html=renderDividendCurrentSummary(data,null,{now:new Date('2027-01-04T01:00:00Z')});
  assert.doesNotMatch(html,/日历待更新|等待更新/); assert.match(html,/data-dcs-buy>0<small>/);
  const rollover=dividendCurrentSummary(data,empty(),new Date('2026-11-19T17:00:00Z'));
  assert.equal(rollover.today,'2026-11-20'); assert.equal(rollover.expectedDate,'2026-11-19');
});

test('real short-history calculations cannot claim watch even when reference RSI observations exist', () => {
  const rows = ['2026-11-16','2026-11-17','2026-11-18','2026-11-19'].map((date,i)=>({date,close:1.4+i*.01}));
  const input = calculateDividendPlanSignals(rows,{asOf:now});
  assert.equal(input.priceThrough,'2026-11-19');
  assert.equal(input.incomplete,false);
  assert.deepEqual(input.readiness,{weekly:false,monthly:false,lower:false});
  const market={latestWeeklyRsi:{value:45,quoteAt:'2026-11-20 09:00:00'},latestMonthlyRsi:{value:60,quoteAt:'2026-11-20 09:00:00'}};
  const html=primary(renderDividendCurrentSummary(input,null,{now,market}));
  assert.match(html,/历史数据不足/);assert.match(html,/data-dcs-buy>—<small>/);assert.match(html,/data-dcs-sell>—<small>/);
  assert.doesNotMatch(html,/>观望<|最近收盘未触发/);
});


test('all displayed dates live in the upper-right time area, retaining distinct data ages', () => {
  const html=renderDividendCurrentSummary(data,null,{now:new Date('2026-11-23T15:10:00+08:00'),job:{status:'success',runDate:'2026-11-23'},market:{latestWeeklyRsi:{value:76,quoteAt:'2026-11-23 15:00:01'},latestMonthlyRsi:{value:71,quoteAt:'2026-11-23 15:00:02'}}});
  const [header, rest]=html.split('</header>');
  for(const date of ['2026-11-23','2026-11-19','2026-07-03','2024-09-30','15:00:01','15:00:02','09:00'])assert.ok(header.includes(date));
  assert.doesNotMatch(rest, /20[0-9]{2}[-年]|[0-9]{2}:[0-9]{2}/);
  assert.doesNotMatch(rest,/等待更新|最新收盘数据尚未入库/);assert.match(rest,/未触发加仓/);assert.match(rest,/更新完成/);
});


test('summary thermometer reuses configured score and custom bands, with dates in the header only', async () => {
  const {calculateDividendTemperature,DIVIDEND_TEMPERATURE_DEFAULTS}=await import('../src/dividend-temperature.mjs');
  const config=structuredClone(DIVIDEND_TEMPERATURE_DEFAULTS);
  config.weights={dividend:100,spread:0,deviation:0,rsi:0};
  config.bands=[1.5,2.5,3.5,4.5];
  const result=calculateDividendTemperature({dividendYield:4.3,bondYield:2,maDeviation:0,rsi:50},{},config);
  const temperature={result,parameterState:'saved',dates:{close:'2026-11-19',dividend:'2026-11-19',bond:'2026-11-19'},request:{}};
  const html=renderDividendCurrentSummary(data,null,{now,temperature});
  assert.match(html,/实时温度计/);assert.match(html,new RegExp(`综合温度${result.score.toFixed(2)}分`));
  assert.doesNotMatch(html,/dcs-temperature-note|按项目已保存参数计算|随收盘数据更新|最近收盘未满足/);
  assert.match(html,/温度计ETF收盘<\/dt><dd>2026-11-19/);
  assert.doesNotMatch(html.split('<div class="dcs-grid">')[1].split('<footer>')[0],/2026-11-19/);
  const overview = renderDividendCurrentSummary(data,null,{now,temperature,todayOnly:true});
  assert.doesNotMatch(overview,/按项目已保存参数计算|随收盘数据更新|最近收盘未满足/);
  assert.match(overview,/未触发加仓/);
  assert.match(overview,/未触发减仓/);
  const failed = renderDividendCurrentSummary(data,null,{now,todayOnly:true,temperature:{...temperature,request:{error:'offline'}}});
  assert.match(failed,/本轮数据更新失败/);
  const stale=renderDividendCurrentSummary(data,null,{now,temperature:{...temperature,dates:{close:'2026-11-18'}}});
  assert.match(stale,/参考综合温度/);assert.match(stale,/当前温度仅供参考/);
  for(const parameterState of ['error','loading','invalid']) {
    const blocked=renderDividendCurrentSummary(data,null,{now,temperature:{...temperature,parameterState}});
    assert.doesNotMatch(blocked,/class="dt-temperature-pointer"/);
  }
});


test('rule hints are separate beneath the thermometer and the action button belongs to annual progress', () => {
  const html=renderDividendCurrentSummary({...data,signals:[fresh(buy)]},null,{now});
  const progress=html.split('<section class="dcs-progress"')[1].split('</section>')[0];
  const center=html.split('<section class="dcs-today"')[1].split('</section>')[0];
  assert.match(progress,/data-dividend-view="dividend-management-view">前往策略页处理/);
  assert.doesNotMatch(center,/<button|data-dcs-headline|dcs-instruction/);
  assert.match(center,/加仓提示/);assert.match(center,/减仓提示/);
  assert.match(center,/待确认加仓 5份/);assert.match(center,/未触发减仓/);
  assert.ok(center.indexOf('dcs-temperature')<center.indexOf('dcs-actions'));
});


test('thermometer uses the 515450 basket yield as the input for both yield and spread', async () => {
 const {dividendTemperatureETFData,dividendTemperatureMarketModel}=await import('../src/dividend-temperature-view.mjs');
 const {DIVIDEND_TEMPERATURE_DEFAULTS}=await import('../src/dividend-temperature.mjs');
 const market=dividendTemperatureETFData({instrumentId:'515450',priceBasis:'qfq',daily:[{date:'2026-11-19',close:1.5}],valuation:{basis:'fund-distribution-yield-ttm',dividendYield:5.28,date:'2026-11-19'},sourceStatus:{status:'updated'}});
 const signal={dividendYield2:9.9,indexDate:'2026-11-19',bond10yYield:1.8,bondDate:'2026-11-19'};
 market.basketYield={value:4.6,date:'2026-11-19'};
 market.data.unshift({date:'2026-11-17',close:1.4},{date:'2026-11-18',close:1.45});
 const config={...DIVIDEND_TEMPERATURE_DEFAULTS,maPeriod:2,rsiPeriod:2};
 const result=dividendTemperatureMarketModel(signal,market,config).result;
 assert.equal(result.components.find(row=>row.key==='D').value,4.6);
 assert.ok(Math.abs(result.components.find(row=>row.key==='B').value-2.8)<1e-9);
 assert.equal(dividendTemperatureMarketModel(signal,{...market,basketYield:null},config).result.score,null);
 assert.equal(market.data.at(-1).close,1.5);
 assert.equal(dividendTemperatureETFData({instrumentId:'000922',priceBasis:'qfq',daily:market.data}),null);
 assert.ok(dividendTemperatureMarketModel(signal,market,DIVIDEND_TEMPERATURE_DEFAULTS).result.errors.length>0);
 const html=renderDividendCurrentSummary(data,null,{now});
 assert.doesNotMatch(html.split('class="dcs-temperature"')[1].split('class="dcs-actions"')[0],/000922|515450|中证红利/);
});


test('hints follow saved close across intraday, after-close lag and weekend until a new close arrives', () => {
 const latest={...data,signals:[fresh(buy),fresh(sell)]};
 for(const time of ['2026-11-20T10:00:00+08:00','2026-11-20T15:10:00+08:00','2026-11-21T10:00:00+08:00','2026-11-23T14:30:00+08:00']) {
  const asOf=new Date(time), model=dividendCurrentSummary(latest,empty(),asOf);
  assert.equal(model.signalDate,'2026-11-19');assert.equal(model.buy.suggested,5);assert.equal(model.sell.suggested,1);
  const html=renderDividendCurrentSummary(latest,null,{now:asOf});
  assert.doesNotMatch(html,/等待更新|今日休市/);assert.match(html,/data-dcs-buy>5<small>/);
 }
 const updated={...latest,priceThrough:'2026-11-20'};
 assert.equal(dividendCurrentSummary(updated,empty(),new Date('2026-11-20T15:10:00+08:00')).buy,null);
 const ledger=appendDividendPlanEntry(empty(),fresh(buy),{status:'confirmed',quantity:5,executionDate:'2026-11-19',now,id:'close-handled'});
 const html=renderDividendCurrentSummary(latest,JSON.stringify(ledger),{now:new Date('2026-11-23T10:00:00+08:00')});
 assert.match(html,/已确认加仓 5份/);assert.match(html,/data-dcs-buy>0<small>/);
});

test('intraday rows cannot be treated as a completed close', () => {
 const rows=['2026-11-18','2026-11-19','2026-11-20'].map((date,i)=>({date,close:1.4+i*.01}));
 const intraday=calculateDividendPlanSignals(rows,{asOf:new Date('2026-11-20T14:59:00+08:00')});
 assert.equal(intraday.priceThrough,'2026-11-19');
 assert.equal(dividendCurrentSummary(intraday,empty(),new Date('2026-11-20T14:59:00+08:00')).signalDate,'2026-11-19');
});

test('the full summary embeds the official thermometer in its third column only', () => {
 const html=renderDividendCurrentSummary(data,null,{now});
 assert.match(html,/class="dcs-today"[\s\S]+class="dcs-observation"[\s\S]+<iframe[^>]+src="https:\/\/wap\.southernfund\.com/);
 assert.doesNotMatch(renderDividendCurrentSummary(data,null,{now,todayOnly:true}),/<iframe/);
});
