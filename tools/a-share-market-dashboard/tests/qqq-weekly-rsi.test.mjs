import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateDividendWeeklyRsi,renderQqqWeeklyIndicator,parseNasdaqEtfHistory} from '../src/app.mjs';
import {calculateDividendPriceRsi, summarizeDividendPriceRsi, renderDividendPriceRsiSvg} from '../src/dividend-price-rsi.mjs';
const asOf=new Date('2026-11-18T08:00:00Z');
const prices=[10,12,11,14,13,15,14,16];
const rows=prices.map((close,i)=>({date:new Date(Date.UTC(2025,11,5+i*7)).toISOString().slice(0,10),close}));
test('weekly RSI aggregates last close across year boundary with Wilder seed and smoothing',()=>{
 const result=calculateDividendWeeklyRsi([...rows,{date:'2025-12-01',close:999}].reverse(),{asOf});
 assert.equal(result.count,8);assert.equal(result.series.length,2);
 assert.ok(Math.abs(result.previousRsi-70)<1e-9);
 assert.ok(Math.abs(result.rsi-100*47/62)<1e-9);
 assert.equal(result.isPartialWeek,false);
 assert.equal(calculateDividendWeeklyRsi(rows.slice(0,6),{asOf}).rsi,null);
});
test('current week uses closed prices only; holidays and missing weeks are not filled',()=>{
 const points=[...rows,{date:'2026-11-16',close:17},{date:'2026-11-18',close:20},{date:'2026-11-20',close:30}];
 const result=calculateDividendWeeklyRsi(points,{asOf:new Date('2026-11-18T06:00:00Z')});
 assert.equal(result.count,9);assert.equal(result.date,'2026-11-16');assert.equal(result.isPartialWeek,true);
 const friday=calculateDividendWeeklyRsi(points,{asOf:new Date('2026-11-20T08:00:00Z')});
 assert.equal(friday.date,'2026-11-20');assert.equal(friday.isPartialWeek,false);
 const holiday=calculateDividendWeeklyRsi([{date:'2025-12-29',close:10},{date:'2025-12-31',close:11},{date:'2026-01-05',close:12}],{asOf});
 assert.equal(holiday.count,2);
});
test('159941 renders the shared price card with RSI and MACD signals and retains prices on refresh failure',()=>{
 const payload=JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
 const data=parseNasdaqEtfHistory(payload,asOf);
 assert.ok(data.daily.length>400);
 const html=renderQqqWeeklyIndicator({data,status:'missing',error:'离线'},{asOf});
 assert.match(html,/159941/);assert.match(html,/价格走势与信号/);assert.match(html,/周线MACD零轴下金叉/);
 assert.match(html,/近1年/);assert.match(html,/月线动态下穿39/);assert.match(html,/更新失败/);
 assert.match(html,/dividend-price-rsi is-qqq/);
 assert.match(html,/data-price-rsi-category="down-39"/);
 assert.doesNotMatch(html,/周线下穿20|data-price-rsi-category="down-20"|周线下穿30|周线下穿25|月线上穿80|触及周线下轨|参考报价|每分钟/);
 assert.match(html,/data-price-rsi-latest-value/);
 assert.match(renderQqqWeeklyIndicator({}, {asOf}),/暂无有效收盘价/);
});

test('QQQ removes weekly RSI markers while retaining monthly RSI, MACD and current weekly readings',()=>{
 const payload=JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
 const now=new Date('2026-11-20T11:00:00+08:00');
 const data=calculateDividendPriceRsi(parseNasdaqEtfHistory(payload,now).daily,{asOf:now,signalProfile:'qqq'});
 assert.deepEqual(data.signals.filter(r=>r.timeframe==='week'),[]);
 assert.ok(Number.isFinite(data.latestWeeklyRsi.value));
 assert.equal(data.signals.filter(r=>r.timeframe==='month').length,22);
 assert.ok(data.signals.every(r=>r.confirmation==='daily-close'));
 assert.deepEqual(data.lowerBandTouches,[]);
 assert.deepEqual(summarizeDividendPriceRsi(data).categories.map(r=>[r.key,r.total]),[['down-39',22],['macd-golden',11],['macd-death',32]]);
 assert.equal(data.weeklyThrough,'2026-11-13');assert.equal(data.monthlyThrough,'2026-10-30');
 const svg=renderDividendPriceRsiSvg(data,{unit:'元',decimals:5});
 assert.match(svg,/月线 RSI\(6\) 动态值 30\.52 · 下穿39/);
 assert.match(svg,/前一交易日 2025-04-03 RSI 43\.58 · 日收盘确认/);
 assert.doesNotMatch(svg,/下穿20|is-down-20|上穿39|下穿30|下穿25|上穿80|price-rsi-lower-touch/);
});

test('QQQ confirms the April 7 monthly dynamic crossing at daily close and retains it after month-end recovery',()=>{
 const payload=JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
 const history=parseNasdaqEtfHistory(payload,asOf).daily;
 const options={signalProfile:'qqq',asOf:new Date('2025-04-07T14:00:00+08:00')};
 assert.equal(calculateDividendPriceRsi(history,options).signals.some(r=>r.date==='2025-04-07'),false);
 const closed=calculateDividendPriceRsi(history,{...options,asOf:new Date('2025-04-07T15:00:00+08:00')});
 const signal=closed.signals.find(r=>r.date==='2025-04-07');
 assert.equal(signal.close,.959);assert.ok(Math.abs(signal.rsi-30.51724575480966)<1e-10);
 assert.equal(signal.previousDate,'2025-04-03');assert.equal(signal.confirmation,'daily-close');
 const monthEnd=calculateDividendPriceRsi(history,{...options,asOf:new Date('2025-04-30T16:00:00+08:00')});
 assert.deepEqual(monthEnd.signals.find(r=>r.date==='2025-04-07'),signal);
 assert.ok(Math.abs(monthEnd.latestMonthlyRsi.value-49.5003650243606)<1e-10);
});
