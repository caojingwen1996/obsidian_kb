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
  assert.doesNotMatch(primary(html), /2026-07-03|2024-09-30|待确认加仓|待确认减仓/);
  assert.match(html, /历史最近一次加仓/); assert.match(html, /触发日 2026-07-03/);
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
  assert.match(html, /加减仓触发/); assert.match(html, /data-dcs-buy>5<small>份/); assert.match(html, /data-dcs-sell>1<small>份/);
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
    assert.match(html, /本次已处理/); assert.match(html, /data-dcs-buy>0<small>/); assert.match(html, /data-dcs-sell>0<small>/);
    if (status === 'confirmed') assert.match(html, /已确认加仓 5份/);
  }
});

test('stale or missing prices, incomplete history and failures cannot masquerade as watch or zero', () => {
  const cases = [
    [{ ...data, priceThrough: '2026-11-18' }, {}],
    [{ signals: [] }, {}],
    [{ ...data, incomplete: true }, {}],
    [data, { error: '价格读取失败' }],
    [data, { now: new Date('2026-11-20T15:01:00+08:00') }],
  ];
  for (const [input, options] of cases) {
    const html = renderDividendCurrentSummary(input, null, { now, ...options });
    assert.match(primary(html), /data-dcs-state="unknown"/);
    assert.match(primary(html), /data-dcs-buy>—<small>/); assert.doesNotMatch(primary(html), />观望</);
  }
});

test('same-day final close is actionable after 15:00 while holidays show rest', () => {
  const signal = { ...buy, id:'515450:buy:2026-11-20',date:'2026-11-20' };
  const html = renderDividendCurrentSummary({ ...data,priceThrough:signal.date,signals:[signal] },null,{now:new Date('2026-11-20T15:10:00+08:00')});
  assert.match(primary(html), /加仓 5份/);
  const rest = renderDividendCurrentSummary({ ...data,signals:[fresh(buy)] },null,{now:new Date('2026-11-21T10:00:00+08:00')});
  assert.match(primary(rest), /今日休市/); assert.match(primary(rest), /data-dcs-buy>0<small>/);
});

test('corrupt ledger is unknown and escaped errors remain visible', () => {
  const html = renderDividendCurrentSummary(data, '{bad', { now, job: { status:'partial',runDate:'2026-11-20',error:'价格源<超时>' } });
  assert.match(html,/确认记录无法读取/); assert.match(html,/价格源&lt;超时&gt;/);
  assert.match(html,/data-dcs-bought>—/); assert.match(html,/data-dcs-buy>—<small>/);
});

test('live RSI readings are labeled observations and cannot create official instructions', () => {
  const market = { latestWeeklyRsi:{value:19,quoteAt:'2026-11-20 10:30:00',status:'quote'},latestMonthlyRsi:{value:85,quoteAt:'2026-11-20 10:30:00',status:'quote'} };
  const html = renderDividendCurrentSummary(data,null,{now,market});
  assert.match(primary(html), /data-dcs-state="watch"/);
  assert.match(html,/19\.00/); assert.match(html,/85\.00/); assert.match(html,/报价 2026-11-20 10:30:00 · 估算/);
  assert.match(html,/周线信号按周收盘确认，月线动态上穿80按日收盘确认/);
});

test('calendar coverage and Shanghai date rollover remain explicit', () => {
  const html=renderDividendCurrentSummary(data,null,{now:new Date('2027-01-04T01:00:00Z')});
  assert.match(html,/日历待更新/); assert.match(html,/data-dcs-buy>—<small>/);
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
