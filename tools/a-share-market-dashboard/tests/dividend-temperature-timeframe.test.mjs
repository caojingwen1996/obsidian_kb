import test from 'node:test';
import assert from 'node:assert/strict';
import {DIVIDEND_TEMPERATURE_DEFAULTS as defaults, dividendTemperatureTechnicals as technical, validateDividendTemperatureParameters as validate} from '../src/dividend-temperature.mjs';
import {renderDividendTemperatureParameters} from '../src/dividend-temperature-view.mjs';
const closes=[10,12,11,14,13,15,14,16];
const config={...defaults,maPeriod:3,rsiPeriod:6};

test('weekly and monthly scoring use each period last close, including incomplete periods',()=>{
 for(const scoringTimeframe of ['week','month']) {
  const rows=closes.flatMap((close,i)=>{
   const start=scoringTimeframe==='week' ? new Date(Date.UTC(2025,11,29+i*7)) : new Date(Date.UTC(2025,9+i,1));
   const end=new Date(start);end.setUTCDate(start.getUTCDate()+2);
   return [{date:start.toISOString().slice(0,10),close:99},{date:end.toISOString().slice(0,10),close}];
  });
  const result=technical([...rows].reverse(),{...config,scoringTimeframe});
  assert.equal(result.count,8);assert.equal(result.dailyCount,16);assert.equal(result.baseline,15);
  assert.ok(Math.abs(result.previousRsi-70)<1e-10);
  assert.ok(Math.abs(result.rsi-100*47/62)<1e-10);
  assert.ok(Math.abs(result.maDeviation-(16/15-1)*100)<1e-10);
  const daily=technical(rows,config);
  for(const key of ['rsiTrend','ma5','ma20','buyMa','sellMa','buyRsi','sellRsi','buy','sell']) assert.deepEqual(result[key],daily[key],key);
 }
});

test('missing periods are not filled, invalid dates are ignored, insufficient history remains null',()=>{
 const rows=[{date:'2025-12-31',close:10},{date:'2026-01-02',close:12},{date:'2026-03-02',close:14},{date:'2026-03-04',close:16},{date:'2026-99-01',close:20},{date:'2026-02-30',close:22}];
 const weekly=technical(rows,{...config,scoringTimeframe:'week'});
 assert.equal(weekly.count,2);assert.equal(weekly.baseline,null);assert.equal(weekly.rsi,null);
 const monthly=technical(rows,{...config,scoringTimeframe:'month'});
 assert.equal(monthly.count,3);assert.equal(monthly.baseline,38/3);assert.equal(monthly.rsi,null);
 assert.equal(monthly.date,'2026-03-04');
});

test('legacy settings retain daily calculations and invalid timeframes cannot score',()=>{
 const legacy={...config};delete legacy.scoringTimeframe;
 const rows=closes.map((close,i)=>({date:`2026-01-${String(i+1).padStart(2,'0')}`,close}));
 assert.deepEqual(technical(rows,legacy),technical(rows,config));
 assert.ok(validate({...config,scoringTimeframe:'year'}).some(error=>error.field==='scoringTimeframe'));
 assert.throws(()=>technical(rows,{...config,scoringTimeframe:'year'}));
});

test('parameter selector exposes all levels and matching period units',()=>{
 for(const [scoringTimeframe,unit] of [['month','月'],['week','周'],['day','交易日']]) {
  const html=renderDividendTemperatureParameters({...config,scoringTimeframe});
  assert.match(html,new RegExp(`<option value="${scoringTimeframe}" selected>`));
  for(const label of ['月线 · 月','周线 · 周','日线 · 交易日']) assert.ok(html.includes(label));
  assert.ok(html.includes(`MA 均线周期（${unit}）`));assert.ok(html.includes(`RSI 周期（${unit}）`));
  assert.doesNotMatch(html,/data-dt-config="scoringTimeframe"/);
  assert.match(html,/data-dt-config="maTimeframe"/);assert.match(html,/data-dt-config="rsiTimeframe"/);
 }
});


test('MA and RSI can use separate histories and missing data stays indicator-specific',()=>{
 const rows=closes.flatMap((close,i)=>[{date:`2026-${String(i+1).padStart(2,'0')}-01`,close:99},{date:`2026-${String(i+1).padStart(2,'0')}-03`,close}]);
 const mixed=technical(rows,{...config,maTimeframe:'day',rsiTimeframe:'month'});
 assert.equal(mixed.baseline,43);assert.equal(mixed.maCount,16);assert.equal(mixed.rsiCount,8);
 assert.ok(Math.abs(mixed.rsi-100*47/62)<1e-10);
 const changedMa=technical(rows,{...config,maTimeframe:'month',rsiTimeframe:'month'});
 assert.equal(changedMa.baseline,15);assert.equal(changedMa.rsi,mixed.rsi);
 const changedRsi=technical(rows,{...config,maTimeframe:'day',rsiTimeframe:'day'});
 assert.equal(changedRsi.baseline,mixed.baseline);assert.notEqual(changedRsi.rsi,mixed.rsi);
 const short=technical(rows.slice(0,8),{...config,maTimeframe:'day',rsiTimeframe:'month'});
 assert.notEqual(short.baseline,null);assert.equal(short.rsi,null);
 assert.ok(validate({...config,maTimeframe:'year',rsiTimeframe:'day'}).some(e=>e.field==='maTimeframe'));
 assert.ok(validate({...config,maTimeframe:'day',rsiTimeframe:'year'}).some(e=>e.field==='rsiTimeframe'));
});
