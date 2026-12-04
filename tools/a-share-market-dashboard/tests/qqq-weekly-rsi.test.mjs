import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateDividendWeeklyRsi,renderQqqWeeklyIndicator,parseNasdaqEtfHistory} from '../src/app.mjs';
import {calculateNdxRsiPullbacks, calculateDividendPriceRsi, summarizeDividendPriceRsi, renderDividendPriceRsiSvg, renderDividendPriceRsiChart} from '../src/dividend-price-rsi.mjs';
import {nasdaqTradingDay} from '../src/nasdaq-trading-calendar.mjs';
const asOf=new Date('2026-11-18T08:00:00Z');
const prices=[10,12,11,14,13,15,14,16];
const rows=prices.map((close,i)=>({date:new Date(Date.UTC(2025,11,5+i*7)).toISOString().slice(0,10),close}));
function triangleDirection(path) {
 const [, baseY, tipY] = path.match(/ d="M[^,]+,([^ ]+) L[^ ]+ L[^,]+,([^ ]+) Z"/);
 return Number(tipY) < Number(baseY) ? 'up' : 'down';
}

function markerPaths(markup, category) {
 const paths = markup.matchAll(new RegExp(`<path class="price-rsi-marker is-${category}"[^>]+>`, 'g'));
 return [...paths].map(match => match[0]);
}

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
test('NDX chart uses index daily closes, points and the monthly middle band',()=>{
 const daily = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8')).daily;
 const data = {returnHistory:{rows:[{daily}],source:'NDX'}};
 const html = renderQqqWeeklyIndicator({data,status:'missing',error:'离线'},{asOf});
 assert.match(html,/纳斯达克100指数 · NDX/);
 assert.match(html,/指数 \/ 点/);
 assert.match(html,/达到月线中轨/);
 assert.doesNotMatch(html,/进入月线中轨±5%/);
 assert.match(html,/aria-label="显示月线 RSI\(6\) 上穿82 \/ 峰值回落1点标记"/);
 assert.match(html,/aria-label="筛选月线 RSI\(6\) 上穿82 \/ 峰值回落1点明细"/);
 assert.doesNotMatch(html,/斐波那契回撤线/);
 assert.doesNotMatch(html,/159941|零轴上死叉|周线MACD样本不足/);
 const result = calculateDividendPriceRsi(daily,{asOf,signalProfile:'qqq',indexCode:'NDX'});
 assert.ok(result.points.some(row=>row.date==='2025-10-01'));
 const crosses = result.macdSignals;
 assert.ok(crosses.length > 0);
 assert.ok(crosses.every(s => s.type === 'macd-golden' && s.previousDif < s.previousDea && s.dea < s.dif && s.dif < 0));
 const svg = renderDividendPriceRsiSvg(result);
 assert.deepEqual([...svg.matchAll(/<circle class="price-macd-ring"[^>]+data-price-macd-date="([^"]+)"/g)].map(m=>m[1]), crosses.map(s=>s.date));
 assert.doesNotMatch(renderDividendPriceRsiSvg(result,{rsiVisibility:{'macd-golden':false}}), /data-price-macd-date/);
 const events = result.signals.filter(s=>s.category==='monthly-middle');
 assert.ok(events.length > 0);
 const byMonth = new Map(), expectedMiddle = new Map();
 for (const row of result.points) {
   byMonth.set(row.date.slice(0,7), row.close);
   if (byMonth.size >= 20) expectedMiddle.set(row.date,[...byMonth.values()].slice(-20).reduce((a,b)=>a+b)/20);
 }
 for (const event of events) assert.equal(event.middle, expectedMiddle.get(event.date));
 assert.match(html,/近1年/);assert.match(html,/月线动态下穿39/);assert.match(html,/更新失败/);
 assert.match(html,/dividend-price-rsi is-qqq/);
 assert.match(html,/data-price-rsi-category="down-39"/);
 assert.doesNotMatch(html,/周线下穿20|data-price-rsi-category="down-20"|周线下穿30|周线下穿25|月线上穿80|触及周线下轨|参考报价|每分钟/);
 assert.match(html,/data-price-rsi-latest-value/);
 assert.match(renderQqqWeeklyIndicator({}, {asOf}),/暂无有效收盘价/);
});

test('NDX marks touches and two-way close crossings, skips near misses, repeats and gaps', () => {
 const history = [];
 for (let month = 0; month < 19; month++) {
   const end = new Date(Date.UTC(2024, month+1, 0));
   while (!nasdaqTradingDay(end.toISOString().slice(0,10))) end.setUTCDate(end.getUTCDate()-1);
   history.push({date:end.toISOString().slice(0,10), close:100});
 }
 const sessions = [['01',101],['04',100.01],['05',100],['06',100],['07',99],['08',101],
   ['11',99],['12',99.99],['14',101],['15',100]];
 for (const [day,close] of sessions) history.push({date:'2025-08-'+day,close});
 const options = {asOf,signalProfile:'qqq',indexCode:'NDX'};
 const {signals} = calculateDividendPriceRsi(history, options);
 const expected = [['2025-08-05','触及'],['2025-08-08','上穿'],['2025-08-11','下穿'],['2025-08-15','触及']];
 assert.deepEqual(signals.filter(s=>s.category==='monthly-middle').map(s=>[s.date,s.middleAction]), expected);

 const html = renderDividendPriceRsiChart(history, options);
 const plotted = markerPaths(html, 'monthly-middle').filter(path=>path.includes('data-price-rsi-date='));
 assert.deepEqual(plotted.map(path=>[path.match(/data-price-rsi-date="([^"]+)"/)[1],triangleDirection(path)]),
   expected.map(([date,action])=>[date,action === '上穿' ? 'up' : 'down']));
 for (const [date, action] of expected) {
   const row = html.match(new RegExp(`<tr data-price-rsi-event-date="${date}"[^]*?</tr>`))[0];
   assert.deepEqual(markerPaths(row, 'monthly-middle').map(triangleDirection), [action === '上穿' ? 'up' : 'down']);
 }
 const legend = html.match(/<button[^>]+data-price-rsi-toggle="monthly-middle"[^]*?<\/button>/)[0];
 assert.deepEqual(markerPaths(legend, 'monthly-middle').map(triangleDirection), ['up','down']);
});

test('NDX marks the close after monthly RSI peaks above 82 and falls at least one point',()=>{
 const dates = ['2025-01-31','2025-02-28','2025-03-31','2025-04-30','2025-05-30','2025-06-30',
   '2025-07-01','2025-07-02','2025-07-03','2025-07-07'];
 const prices = [100,101,102,103,104,103,103,104,105,102];
 const history = dates.map((date,i)=>({date,close:prices[i]}));
 const options = {signalProfile:'qqq',indexCode:'NDX',asOf};
 assert.equal(calculateDividendPriceRsi(history.slice(0,7),options).latestMonthlyRsi.value,80);
 const result = calculateDividendPriceRsi(history,options);
 const high = result.signals.filter(s=>s.category==='pullback-82');
 assert.deepEqual(high.map(s=>[s.direction,s.date]),[['up','2025-07-02'],['down','2025-07-07']]);
 assert.equal(high[1].peakDate,'2025-07-03');
 assert.ok(high[1].rsi < 82);
 const html = renderDividendPriceRsiChart(history,options);
 const paths = markerPaths(html,'pullback-82');
 assert.deepEqual(paths.filter(path=>path.includes('data-price-rsi-date=')).map(triangleDirection),['up','down']);
 for (const event of high) {
   const row = html.match(new RegExp(`<tr data-price-rsi-event-date="${event.date}"[^]*?</tr>`))[0];
   assert.deepEqual(markerPaths(row,'pullback-82').map(triangleDirection),[event.direction]);
   assert.match(row,event.direction==='up' ? /上穿82/ : /峰值回落1点/);
 }
 const legend = html.match(/<button[^>]+data-price-rsi-toggle="pullback-82"[^]*?<\/button>/)[0];
 assert.deepEqual(markerPaths(legend,'pullback-82').map(triangleDirection),['up','down']);
 assert.deepEqual(result.macdSignals,[]);
});

test('NDX RSI pullback uses the running peak, exact boundaries, one event per cycle and no gap comparison',()=>{
 const series = [82,80,83,85,84.25,84,83,86,84,82,82.25,81.75,81.25,84,81,83,82]
   .map((rsi,i)=>({date:`2026-01-${String(i+1).padStart(2,'0')}`,rsi,adjacent:i!==0 && i!==14}));
 const events = calculateNdxRsiPullbacks(series);
 assert.deepEqual(events.filter(e=>e.direction==='up').map(e=>[e.date,e.previousRsi,e.rsi]),
   [['2026-01-03',80,83],['2026-01-11',82,82.25],['2026-01-14',81.25,84],['2026-01-16',81,83]]);
 assert.deepEqual(events.filter(e=>e.direction==='down').map(e=>[e.peakRsi,e.rsi,e.drop]),[[85,84,1],[82.25,81.25,1],[83,82,1]]);
 assert.deepEqual(calculateNdxRsiPullbacks(series.slice(0,6)),events.slice(0,2));
 assert.deepEqual(calculateNdxRsiPullbacks([{rsi:81,adjacent:false},{rsi:85,adjacent:false}]),[]);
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
