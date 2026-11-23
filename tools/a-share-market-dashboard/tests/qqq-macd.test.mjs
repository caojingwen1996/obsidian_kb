import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNasdaqEtfHistory} from '../src/app.mjs';
import {calculateQqqWeeklyMacd, calculateDividendPriceRsi, renderDividendPriceRsiChart, renderDividendPriceRsiSvg, summarizeDividendPriceRsi, groupDividendPriceRsiEvents} from '../src/dividend-price-rsi.mjs';

const asOf = new Date('2026-11-20T11:00:00+08:00');
const options = {asOf, signalProfile:'qqq'};
const payload = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
const history = parseNasdaqEtfHistory(payload,asOf).daily;
const expectedDates = ['2016-03-04','2017-09-01','2017-09-29','2019-01-18','2020-04-17','2022-03-25','2022-07-08','2022-11-11','2023-01-20','2025-04-30','2026-04-10'];
const bars = prices => prices.map((close,i) => {
  const start=Date.parse('2024-01-01T00:00:00Z')+i*7*86400000;
  return {date:new Date(start+4*86400000).toISOString().slice(0,10),key:new Date(start).toISOString().slice(0,10),end:start+6*86400000,close,confirmed:true,closeStatus:'confirmed'};
});

test('MACD uses SMA-seeded EMA6/13 and five DIF values before its first complete reading',()=>{
  assert.equal(calculateQqqWeeklyMacd(bars(Array.from({length:16},(_,i)=>i+1))).series.length,0);
  const result=calculateQqqWeeklyMacd(bars(Array.from({length:17},(_,i)=>i+1)));
  assert.equal(result.series.length,1);
  assert.equal(result.series[0].dif,3.5);assert.equal(result.series[0].dea,3.5);assert.equal(result.series[0].histogram,0);
  assert.deepEqual(result.signals,[]);
});

test('golden crosses require a strictly negative previous histogram and do not repeat positive bars',()=>{
  const noNegative=calculateQqqWeeklyMacd(bars([...Array(18).fill(100),110,120,130]));
  assert.deepEqual(noNegative.signals,[]);
  const result=calculateQqqWeeklyMacd(bars([...Array(17).fill(100),90,80,70,60,70,80,90,100,110,120,130]));
  assert.equal(result.signals.length,1);
  const signal=result.signals[0];
  assert.ok(signal.previousDif<signal.previousDea);assert.ok(signal.previousHistogram<0);
  assert.ok(signal.dif>signal.dea);assert.ok(signal.histogram>0);
  assert.ok(signal.dif<0&&signal.dea<0);
});

test('crosses above zero or straddling zero are excluded even when the histogram turns positive',()=>{
  for(const prices of [
    [...Array.from({length:24},(_,i)=>100+i*10),320,310,310,330,350,370],
    [...Array(17).fill(100),90,80,70,60,140],
  ]) {
    const result=calculateQqqWeeklyMacd(bars(prices));
    const cross=result.series.at(-1), previous=result.series.at(-2);
    assert.ok(previous.histogram<0&&cross.histogram>0);
    assert.ok(cross.dif>0);
    assert.deepEqual(result.signals.filter(s=>s.type==='macd-golden'),[]);
  }
});

test('159941 full history matches the independently computed 11 below-zero crosses and Decimal values',()=>{
  const data=calculateDividendPriceRsi(history,options);
  const golden=data.macdSignals.filter(s=>s.type==='macd-golden');
  assert.deepEqual(golden.map(s=>s.date),expectedDates);
  assert.equal(data.macdThrough,'2026-11-13');assert.equal(data.macdIncomplete,false);
  for(const [signal,values] of [[golden[0],[-0.0031593491210606507,-0.003470479508270158,0.0006222607744190144]],
    [golden.at(-1),[-0.02007070172784433,-0.022156829431669934,0.004172255407651205]]]) {
    [signal.dif,signal.dea,signal.histogram].forEach((value,i)=>assert.ok(Math.abs(value-values[i])<1e-12));
  }
  assert.ok(golden.every(s=>s.dif<0&&s.dea<0),'both lines must remain below zero on the cross');
  assert.equal(golden.at(-1).close,1.347);
  assert.equal(summarizeDividendPriceRsi(data).categories.find(c=>c.key==='macd-golden').total,11);
  assert.deepEqual(golden.filter(s=>s.date.startsWith('2026')).map(s=>s.date),['2026-04-10']);
});

test('the March trough and April shrinking bar are not backdated as a golden cross',()=>{
  for(const day of ['2026-03-27','2026-04-03']) {
    const data=calculateDividendPriceRsi(history,{...options,asOf:new Date(`${day}T16:00:00+08:00`)});
    assert.equal(data.macdSignals.some(s=>s.type==='macd-golden'&&s.date.startsWith('2026')),false);
  }
});

test('week-end and holiday-week crosses appear only after the actual final trading close',()=>{
  for(const day of ['2026-04-10','2025-04-30']) {
    const pending=calculateDividendPriceRsi(history,{...options,asOf:new Date(`${day}T14:00:00+08:00`)});
    const closed=calculateDividendPriceRsi(history,{...options,asOf:new Date(`${day}T16:00:00+08:00`)});
    assert.equal(pending.macdSignals.some(s=>s.date===day),false);
    assert.equal(closed.macdSignals.some(s=>s.date===day),true);
  }
});

test('missing week-end closes and absent trading weeks reset MACD instead of bridging a false cross',()=>{
  const cutoff=history.filter(p=>p.date<='2026-04-17');
  for(const rows of [cutoff.filter(p=>p.date!=='2026-04-10'),cutoff.filter(p=>p.date<'2026-03-30'||p.date>'2026-04-03')]) {
    const data=calculateDividendPriceRsi(rows,{...options,asOf:new Date('2026-04-20T10:00:00+08:00')});
    assert.equal(data.macdIncomplete,true);assert.equal(data.macdSignals.some(s=>s.date>='2026-03-30'),false);
  }
});

test('future prices do not rewrite earlier crosses and dividend mode retains its own signal types',()=>{
  const full=calculateDividendPriceRsi(history,options);
  const cut=calculateDividendPriceRsi(history,{...options,asOf:new Date('2020-01-01T10:00:00+08:00')});
  assert.deepEqual(cut.macdSignals,full.macdSignals.filter(s=>s.date<'2020-01-01'));
  const dividend=calculateDividendPriceRsi(history,{asOf});
  assert.equal(dividend.macdSignals,undefined);
  assert.equal(summarizeDividendPriceRsi(dividend).categories.some(c=>c.key==='macd-golden'),false);
});

test('MACD readouts show both lines and histogram, and same-day RSI markers remain separately visible',()=>{
  const data=calculateDividendPriceRsi(history,options),signal=data.macdSignals.find(s=>s.date==='2026-04-10');
  data.signals.push({date:signal.date,close:signal.close,timeframe:'month',direction:'down',threshold:39,previousRsi:40,rsi:38});
  const events=groupDividendPriceRsiEvents(summarizeDividendPriceRsi(data).events).find(day=>day.date===signal.date);
  assert.equal(events.events.length,2);
  const svg=renderDividendPriceRsiSvg(data,{unit:'元',decimals:5});
  assert.match(svg,/data-price-macd-date="2026-04-10"/);assert.match(svg,/price-macd-leader/);
  assert.match(svg,/DIF -0\.029788 → -0\.020071/);assert.match(svg,/DEA -0\.023200 → -0\.022157/);
  assert.match(svg,/柱值 -0\.013177 → 0\.004172/);
  const html=renderDividendPriceRsiChart(history,{...options,unit:'元'});
  assert.match(html,/周线 MACD\(6,13,5\) · 零轴下金叉 · 已收盘确认/);
  assert.match(html,/本周DIF与DEA均严格小于0/);
  assert.doesNotMatch(html,/12,26,9|不要求DIF或DEA低于零轴/);
});
