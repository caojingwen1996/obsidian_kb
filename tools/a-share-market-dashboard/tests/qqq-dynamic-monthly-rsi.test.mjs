import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNasdaqEtfHistory} from '../src/app.mjs';
import {calculateDividendPriceRsi, renderDividendPriceRsiChart} from '../src/dividend-price-rsi.mjs';

const asOf=new Date('2026-11-20T11:00:00+08:00');
const payload=JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
const history=parseNasdaqEtfHistory(payload,asOf).daily;
const options={asOf,signalProfile:'qqq'};
const expectedDates=['2016-01-26','2016-02-15','2016-02-18','2016-02-29','2018-12-20','2020-03-16','2020-03-18','2020-03-23','2022-02-22','2022-02-24','2022-03-07','2022-05-09','2022-09-26','2022-09-28','2022-09-30','2022-10-20','2022-10-28','2022-11-04','2022-11-10','2022-12-16','2025-04-07','2026-03-31'];

test('daily-close monthly RSI matches the independent Decimal crossing dates',()=>{
 const data=calculateDividendPriceRsi(history,options);
 assert.deepEqual(data.signals.map(s=>s.date),expectedDates);
 assert.equal(data.monthlyDynamicThrough,'2026-11-19');assert.equal(data.monthlyDynamicIncomplete,false);
 for(const s of data.signals) assert.ok(s.previousRsi>39&&s.rsi<=39&&s.confirmation==='daily-close');
 const first=data.signals[0],last=data.signals.at(-1);
 assert.ok(Math.abs(first.rsi-38.67069486404834)<1e-10);
 assert.ok(Math.abs(last.rsi-38.87315980278193)<1e-10);
});

test('each day replaces the open-month close and future month-end prices cannot repaint old signals',()=>{
 const full=calculateDividendPriceRsi(history,options);
 for(const date of ['2016-01-26','2020-03-18','2025-04-07','2026-03-31']) {
  const cutoff=calculateDividendPriceRsi(history,{...options,asOf:new Date(`${date}T16:00:00+08:00`)});
  const signal=cutoff.signals.at(-1);
  assert.equal(signal.date,date);
  assert.ok(Math.abs(signal.rsi-cutoff.latestMonthlyRsi.value)<1e-10);
  assert.deepEqual(cutoff.signals,full.signals.filter(s=>s.date<=date));
 }
 const altered=history.map(p=>p.date>'2025-04-07'?{...p,close:p.close*2}:p);
 assert.deepEqual(calculateDividendPriceRsi(altered,options).signals.filter(s=>s.date<='2025-04-07'),full.signals.filter(s=>s.date<='2025-04-07'));
});

test('remaining below 39 does not repeat; a recovery above 39 allows a new crossing',()=>{
 const data=calculateDividendPriceRsi(history,options);
 assert.deepEqual(data.signals.filter(s=>s.date.startsWith('2020-03')).map(s=>s.date),['2020-03-16','2020-03-18','2020-03-23']);
 for(const date of ['2020-03-17','2020-03-20']) {
  const d=calculateDividendPriceRsi(history,{...options,asOf:new Date(`${date}T16:00:00+08:00`)});
  assert.ok(d.latestMonthlyRsi.value>39);
 }
 assert.equal(data.signals.some(s=>s.date==='2020-03-19'),false);
});

test('missing trading days suppress comparisons across a gap; missing month-ends reset monthly history',()=>{
 for(const missing of [
  history.filter(p=>p.date!=='2025-04-03'),
  history.filter(p=>p.date!=='2025-03-31'),
  history.filter(p=>!p.date.startsWith('2025-03')),
 ]) {
  const data=calculateDividendPriceRsi(missing,options);
  assert.equal(data.monthlyDynamicIncomplete,true);
  assert.equal(data.signals.some(s=>s.date==='2025-04-07'),false);
 }
 const holiday=calculateDividendPriceRsi(history,options).signals.find(s=>s.date==='2016-02-15');
 assert.equal(holiday.previousDate,'2016-02-05');
});

test('insufficient monthly history and intraday quotes cannot create confirmed red markers',()=>{
 const short=history.filter(p=>p.date>='2024-11-01'&&p.date<='2025-04-07');
 const shortData=calculateDividendPriceRsi(short,options);
 assert.deepEqual(shortData.signals,[]);assert.equal(shortData.monthlyDynamicThrough,null);
 const at=new Date('2025-04-07T14:00:00+08:00');
 const quoted=calculateDividendPriceRsi(history,{...options,asOf:at,indexCode:'159941',monthlyQuote:{data:{code:'159941',price:.959,prevClose:1.065,quoteTimestamp:at.getTime()/1000}}});
 assert.equal(quoted.signals.some(s=>s.date==='2025-04-07'),false);
});

test('QQQ down39 and dividend up80 both use daily-confirmed dynamic monthly RSI',()=>{
 const html=renderDividendPriceRsiChart(history,{...options,unit:'元'});
 assert.match(html,/月线动态下穿39/);assert.match(html,/月线 RSI\(6\) 动态值 · 日收盘确认/);
 assert.match(html,/无需等待月底/);
 const dividend=calculateDividendPriceRsi(history,{asOf});
 assert.equal(dividend.monthlyDynamicThrough,'2026-11-19');
 assert.ok(dividend.signals.filter(s=>s.timeframe==='month').every(s=>s.confirmation==='daily-close'));
 assert.ok(dividend.signals.filter(s=>s.timeframe==='week').every(s=>s.confirmation!=='daily-close'));
 assert.ok(dividend.signals.filter(s=>s.timeframe==='month').every(s=>s.direction==='up'&&s.threshold===80));
});
