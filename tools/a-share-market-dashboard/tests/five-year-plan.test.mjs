import test from 'node:test';
import assert from 'node:assert/strict';
import {fiveYearPlanStats} from '../src/five-year-plan.mjs';
test('uses prior year close, includes initial drawdown, marks partial cycles',()=>{
 const rows=fiveYearPlanStats([{date:'2010-12-31',close:100},{date:'2011-01-04',close:80},{date:'2015-12-31',close:120},{date:'2016-01-04',close:60}]);
 assert.ok(Math.abs(rows[0].change-20)<1e-10);assert.ok(Math.abs(rows[0].drawdown+20)<1e-10);assert.equal(rows[0].complete,true);
 assert.equal(rows[1].change,-50);assert.equal(rows[1].drawdown,-50);assert.equal(rows[1].complete,false);
});
test('rejects missing base and invalid prices; sorts observations',()=>{
 assert.equal(fiveYearPlanStats([{date:'2011-01-04',close:80}])[0].available,false);
 const r=fiveYearPlanStats([{date:'2011-01-04',close:110},{date:'2010-12-31',close:100},{date:'2011-02-01',close:NaN}]);
 assert.equal(r[0].last.date,'2011-01-04');assert.equal(fiveYearPlanStats([]).length,4);
});

test('policy mapping groups same-day records, rolls forward and excludes out-of-range events',async()=>{
 const {mapPlanPolicyEvents}=await import('../src/five-year-plan.mjs');
 const plans=fiveYearPlanStats([{date:'2020-12-31',close:100},{date:'2023-08-25',close:80},{date:'2023-08-28',close:82}]);
 const mapped=mapPlanPolicyEvents(plans,[{id:1,plan:'十四五',date:'2023-08-27'},{id:2,plan:'十四五',date:'2023-08-27'},{id:3,plan:'十四五',date:'2023-08-29'},{id:4,plan:'十三五',date:'2018-01-01'}]);
 assert.equal(mapped.length,1);assert.equal(mapped[0].point.date,'2023-08-28');assert.equal(mapped[0].events.length,2);assert.equal(mapped[0].events[0].date,'2023-08-27');
 assert.deepEqual(mapPlanPolicyEvents([],mapped[0].events),[]);
});
