import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPriceDetails,calculateDividendMonthlyReturns,renderDividendAnnualPerformance} from '../src/app.mjs';
const daily=[['2026-01-05',100],['2026-01-06',120],['2026-01-07',90],['2026-01-30',110],['2026-02-02',150],['2026-02-03',180],['2026-02-04',120],['2026-02-27',165]].map(([date,close])=>({date,close}));
const annual={year:2026,startDate:daily[0].date,endDate:daily.at(-1).date,annualReturn:65,maxDrawdown:-100/3,daily};
annual.monthlyReturns=calculateDividendMonthlyReturns(daily,annual);
test('month start uses its own first trading close, distinct from previous close returns and rolling peak',()=>{
 const details=monthlyPriceDetails(annual,2,daily);
 assert.ok(Math.abs(details.startToLow+20)<1e-9);
 assert.ok(Math.abs(details.maxDrawdown+100/3)<1e-9);
 assert.equal(annual.monthlyReturns[1].value,50);
 assert.equal(details.startDate,'2026-02-02');assert.equal(details.lowDate,'2026-02-04');
 assert.equal(details.peakDate,'2026-02-03');assert.equal(details.troughDate,'2026-02-04');
 for(const namespace of ['dividend','nasdaq','spdividend']) {
  const render=metric=>renderDividendAnnualPerformance({rows:[annual]},{namespace,mode:'month',metric});
  const low=render('year-start-low');
  assert.match(low,/>月度收益<\/button>/);assert.match(low,/>月度最大回撤<\/button>/);assert.match(low,/>月初至最低点<\/button>/);
  assert.match(low,/<strong>-20%<\/strong>/);assert.match(low,/月初 <time>2026-02-02<\/time><br>最低点 <time>2026-02-04<\/time>/);
  assert.match(render('drawdown'),/高点 <time>2026-02-03<\/time><br>低点 <time>2026-02-04<\/time>/);
  assert.match(render('return'),/<strong>\+50%<\/strong>/);
 }
});
test('missing, single-day and future months are not zero; corrupt coverage provides no dates',()=>{
 assert.equal(monthlyPriceDetails(annual,3,daily),null);
 assert.equal(monthlyPriceDetails(annual,2,daily.slice(1)),null);
 const one={year:2026,startDate:'2026-01-05',endDate:'2026-02-02',annualReturn:10,daily:[{date:'2026-01-05',close:100},{date:'2026-02-02',close:110}]};
 assert.equal(monthlyPriceDetails(one,2,one.daily),null);
 const html=renderDividendAnnualPerformance({rows:[{...annual,daily:[]}]},{namespace:'spdividend',metric:'year-start-low'});
 assert.match(html,/数据不足/);assert.match(html,/未开始/);assert.doesNotMatch(html,/<strong>0%<\/strong>/);
 const inconsistent={...annual,monthlyReturns:annual.monthlyReturns.map(m=>({...m,maxDrawdown:-1}))};
 assert.match(renderDividendAnnualPerformance({rows:[inconsistent]},{namespace:'spdividend',metric:'drawdown'}),/回撤日期待核验/);
});
test('first equal low wins; a rising month is zero; partial first month labels the sample baseline',()=>{
 const points=[{date:'2026-05-20',close:100},{date:'2026-05-21',close:90},{date:'2026-05-22',close:90},{date:'2026-06-01',close:100},{date:'2026-06-02',close:110}];
 const row={year:2026,startDate:points[0].date,endDate:points.at(-1).date,annualReturn:10,status:'成立首年'};
 assert.equal(monthlyPriceDetails(row,5,points).lowDate,'2026-05-21');
 assert.equal(monthlyPriceDetails(row,5,points).baselineLabel,'样本起点');
 assert.equal(monthlyPriceDetails(row,6,points).startToLow,0);
 assert.equal(monthlyPriceDetails(row,6,points).baselineLabel,'月初');
});
