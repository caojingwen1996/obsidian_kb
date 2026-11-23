import test from 'node:test';
import assert from 'node:assert/strict';
import {annualStartToLow, renderDividendAnnualPerformance} from '../src/app.mjs';
const rowFor = (prices, start='2026-01-05') => {
 const daily=prices.map((close,i)=>({date:new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10),close}));
 return {year:2026,startDate:start,endDate:daily.at(-1).date,annualReturn:(prices.at(-1)/prices[0]-1)*100,maxDrawdown:-25,daily};
};
test('year-start loss uses initial close rather than running peak and keeps earliest low',()=>{
 const row=rowFor([100,120,90,90,110]);
 const result=annualStartToLow(row,row.daily);
 assert.ok(Math.abs(result.value+10)<1e-10);
 assert.deepEqual({...result,value:-10},{value:-10,startDate:'2026-01-05',lowDate:'2026-01-07',baselineLabel:'年初'});
 for(const namespace of ['dividend','nasdaq','spdividend']) {
  const html=renderDividendAnnualPerformance({rows:[row]},{namespace,mode:'year',metric:'year-start-low'});
  assert.match(html,new RegExp(`data-${namespace}-calendar-metric="year-start-low" aria-pressed="true"`));
  assert.match(html,/<strong>-10%<\/strong>/);
  assert.match(html,/年初 <time>2026-01-05<\/time><br>最低点 <time>2026-01-07<\/time>/);
  assert.match(html,/>年度最大回撤<\/button>/);
  assert.match(html,/>年度收益<\/button>/);
 }
});
test('never below starting close is zero, and sample years disclose their actual baseline',()=>{
 const rising=rowFor([100,120,110]);
 assert.equal(annualStartToLow(rising,rising.daily).value,0);
 assert.equal(annualStartToLow(rising,rising.daily).lowDate,rising.startDate);
 assert.match(renderDividendAnnualPerformance({rows:[rising]},{mode:'year',metric:'year-start-low'}),/未跌破起点/);
 const partial=rowFor([100,90,110],'2026-05-26');
 assert.equal(annualStartToLow(partial,partial.daily).baselineLabel,'样本起点');
 const labelled={...rising,status:'样本首年'};
 assert.equal(annualStartToLow(labelled,labelled.daily).baselineLabel,'样本起点');
});
test('invalid annual coverage is missing rather than zero; monthly view labels its own period baseline',()=>{
 const row=rowFor([100,120,90,110]);
 assert.equal(annualStartToLow(row,row.daily.slice(1)),null);
 assert.equal(annualStartToLow({...row,annualReturn:99},row.daily),null);
 const missing=renderDividendAnnualPerformance({rows:[{...row,daily:[]}]},{mode:'year',metric:'year-start-low'});
 assert.match(missing,/<strong>—<\/strong>/);assert.match(missing,/日线不足，待核验/);
 const monthly=renderDividendAnnualPerformance({rows:[row]},{mode:'month',metric:'year-start-low'});
 assert.match(monthly,/data-dividend-calendar-metric="year-start-low" aria-pressed="true"/);
 assert.match(monthly,/>月初至最低点<\/button>/);
});
