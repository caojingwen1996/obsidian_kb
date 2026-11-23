import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNasdaqEtfHistory} from '../src/app.mjs';
import {calculateQqqWeeklyMacd, calculateDividendPriceRsi, renderDividendPriceRsiChart, renderDividendPriceRsiSvg, summarizeDividendPriceRsi, groupDividendPriceRsiEvents} from '../src/dividend-price-rsi.mjs';

const asOf=new Date('2026-11-20T11:00:00+08:00');
const payload=JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
const history=parseNasdaqEtfHistory(payload,asOf).daily;
const run=(rows=history,date=asOf)=>calculateDividendPriceRsi(rows,{asOf:new Date(date),signalProfile:'qqq'});
const sells=data=>data.macdSignals.filter(s=>s.type==='macd-death');
const expected=['2016-01-08','2016-06-24','2016-09-14','2016-11-04','2016-12-02','2017-03-03','2017-05-19','2017-06-16','2017-12-29','2018-02-09','2018-03-23','2018-08-17','2019-05-17','2019-08-16','2019-09-27','2020-02-28','2020-09-25','2021-02-26','2021-05-14','2021-08-20','2021-09-17','2021-12-03','2022-09-09','2023-07-21','2024-03-15','2024-07-26','2025-01-24','2025-08-22','2025-11-21','2026-06-26','2026-08-21','2026-10-23'];
const bars=prices=>prices.map((close,i)=>{
  const start=Date.parse('2024-01-01T00:00:00Z')+i*7*86400000;
  return {date:new Date(start+4*86400000).toISOString().slice(0,10),key:new Date(start).toISOString().slice(0,10),end:start+6*86400000,close,confirmed:true,closeStatus:'confirmed'};
});

test('all 32 above-zero weekly death crosses match the Decimal reference dates and June 26 values',()=>{
  const result=run(), signals=sells(result);
  assert.deepEqual(signals.map(s=>s.date),expected);
  assert.ok(signals.every(s=>s.previousDif>s.previousDea&&s.previousHistogram>0&&s.dif<s.dea&&s.dif>0&&s.dea>0&&s.histogram<0));
  const june=signals.find(s=>s.date==='2026-06-26');
  assert.equal(june.close,1.609);
  for(const [key,value] of Object.entries({dif:0.0633018276176506,dea:0.06597214166992935,histogram:-0.005340628104557498,previousDif:0.07518847921789772,previousDea:0.06730729869606872,previousHistogram:0.015762361043657995})) assert.ok(Math.abs(june[key]-value)<1e-12);
  assert.equal(result.macdThrough,'2026-11-13');assert.equal(result.macdIncomplete,false);
  assert.deepEqual(summarizeDividendPriceRsi(result).categories.map(c=>[c.key,c.total]),[['down-39',22],['macd-golden',11],['macd-death',32]]);
});

test('a strictly positive preceding histogram is required and sustained negative bars do not repeat',()=>{
  const death=prices=>calculateQqqWeeklyMacd(bars(prices)).signals.filter(s=>s.type==='macd-death');
  assert.deepEqual(death([...Array.from({length:18},(_,i)=>i+1),18]),[]);
  const signals=death([...Array(17).fill(100),110,120,130,140,130,120,110,100,90,80,70]);
  assert.equal(signals.length,1);assert.ok(signals[0].dif>0&&signals[0].dea>0);
});

test('death crosses below zero and across the zero axis are excluded',()=>{
  for(const prices of [
    [...Array.from({length:24},(_,i)=>400-i*10),180,190,190,170,150,130],
    [...Array(17).fill(100),110,120,130,140,60],
  ]) {
    const result=calculateQqqWeeklyMacd(bars(prices));
    assert.ok(result.series.at(-2).histogram>0&&result.series.at(-1).histogram<0);
    assert.ok(result.series.at(-1).dif<0);
    assert.deepEqual(result.signals.filter(s=>s.type==='macd-death'),[]);
  }
});

test('June 18 and an unfinished week do not sell; normal and holiday final closes confirm',()=>{
  for(const day of ['2026-06-18','2026-06-25']) assert.ok(!sells(run(history,`${day}T16:00:00+08:00`)).some(s=>s.date.startsWith('2026')));
  for(const day of ['2026-06-26','2016-09-14']) {
    assert.ok(!sells(run(history,`${day}T14:59:00+08:00`)).some(s=>s.date===day));
    assert.ok(sells(run(history,`${day}T15:00:00+08:00`)).some(s=>s.date===day));
  }
});

test('missing prior week or weekly final close resets the indicator before a sell',()=>{
  for(const keep of [p=>p.date!=='2026-06-18',p=>p.date<'2026-06-15'||p.date>'2026-06-19',p=>p.date!=='2026-06-26']) {
    const result=run(history.filter(keep));
    assert.equal(result.macdIncomplete,true);
    assert.ok(!sells(result).some(s=>s.date==='2026-06-26'));
  }
});

test('sell dates use only prices available at that close and remain separate from dividend rules',()=>{
  const all=sells(run());
  for(const signal of all) assert.deepEqual(sells(run(history.filter(p=>p.date<=signal.date),`${signal.date}T16:00:00+08:00`)),all.filter(s=>s.date<=signal.date));
  const changed=history.map(p=>p.date>'2026-06-26'?{...p,close:p.close*2}:p);
  assert.deepEqual(sells(run(changed)).filter(s=>s.date<='2026-06-26'),all.filter(s=>s.date<='2026-06-26'));
  const dividend=calculateDividendPriceRsi(history,{asOf});
  assert.equal(dividend.macdSignals,undefined);
  assert.ok(!summarizeDividendPriceRsi(dividend).categories.some(c=>c.key==='macd-death'));
});

test('green sell triangles point upward, yellow buys downward, with merged-date details and sell tooltips',()=>{
  const data=run(), signal=sells(data).find(s=>s.date==='2026-06-26');
  data.signals.push({date:signal.date,close:signal.close,timeframe:'month',direction:'down',threshold:39,previousRsi:40,rsi:38});
  const day=groupDividendPriceRsiEvents(summarizeDividendPriceRsi(data).events).find(d=>d.date===signal.date);
  assert.deepEqual(day.events.map(e=>e.category),['down-39','macd-death']);
  const svg=renderDividendPriceRsiSvg(data,{unit:'元',decimals:5});
  assert.match(svg,/price-macd-leader is-macd-death/);
  assert.match(svg,/零轴上死叉 · 卖出标记/);
  assert.match(svg,/DIF 0\.075188 → 0\.063302/);assert.match(svg,/DEA 0\.067307 → 0\.065972/);
  for(const type of ['macd-golden','macd-death']) {
    const path=svg.match(new RegExp(`class="price-rsi-marker is-${type}"[^>]* d="([^"]+)"`))[1];
    const points=path.match(/[\d.]+/g).map(Number);
    assert.equal(points[5]<points[1],type==='macd-death');
  }
  const html=renderDividendPriceRsiChart(history,{asOf,signalProfile:'qqq',unit:'元'});
  assert.match(html,/周线MACD零轴上死叉/);assert.match(html,/本周DIF与DEA均严格大于0/);
  assert.match(html,/图表标记不自动记账或执行交易/);
});
