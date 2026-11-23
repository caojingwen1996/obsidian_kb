import test from 'node:test';
import assert from 'node:assert/strict';
import {commonBaseReturns} from '../src/monthly-index-chart.mjs';
test('both lines use the first shared trading close and preserve negative returns',()=>{
 const a=[{date:'2026-01-02',close:50},{date:'2026-01-05',close:100},{date:'2026-01-06',close:90},{date:'2026-01-07',close:120}];
 const b=[{date:'2026-01-05',close:5000},{date:'2026-01-07',close:5500}];
 const result=commonBaseReturns(a,b);
 assert.equal(result.baseDate,'2026-01-05');assert.equal(result.points[0].close,0);assert.equal(result.benchmark[0].close,0);
 assert.ok(Math.abs(result.points[1].close+10)<1e-9);assert.ok(Math.abs(result.benchmark.at(-1).close-10)<1e-9);
 assert.equal(result.benchmark.some(p=>p.date==='2026-01-06'),false,'do not fabricate missing benchmark date');
 assert.equal(a[0].close,50);
});
test('no overlap or fewer than two benchmark observations cannot produce comparison',()=>{
 const a=[{date:'2026-01-05',close:100},{date:'2026-01-06',close:110}];
 assert.equal(commonBaseReturns(a,[]),null);assert.equal(commonBaseReturns(a,[a[0]]),null);
 assert.equal(commonBaseReturns(a,[{date:'2025-01-05',close:100}]),null);
});

test('three curves share the later common baseline and preserve missing benchmark days',()=>{
 const target=[1,2,3,4].map((n)=>({date:`2026-01-0${n+4}`,close:n*100}));
 const benchmark=target.map(p=>({...p,close:p.close*10}));
 const growth=[{date:'2026-01-06',close:2000},{date:'2026-01-08',close:1800}];
 const result=commonBaseReturns(target,benchmark,growth);
 assert.equal(result.baseDate,'2026-01-06');
 for(const series of [result.points,result.benchmark,result.growthBenchmark])assert.equal(series[0].close,0);
 assert.ok(Math.abs(result.growthBenchmark.at(-1).close+10)<1e-9);
 assert.equal(result.growthBenchmark.some(p=>p.date==='2026-01-07'),false);
 assert.equal(target.length,4);
});
test('months before ChiNext history retain available CSI500 comparison',()=>{
 const points=[{date:'2008-01-02',close:100},{date:'2008-01-03',close:110}];
 const result=commonBaseReturns(points,points,[{date:'2010-06-01',close:1000},{date:'2010-06-02',close:1100}]);
 assert.equal(result.baseDate,'2008-01-02');assert.deepEqual(result.growthBenchmark,[]);
});

test('focusing rebases all three curves to the selected common date while retaining history',()=>{
 const a=[100,200,180].map((close,i)=>({date:['2025-12-31','2026-01-05','2026-01-06'][i],close}));
 const b=a.map((p,i)=>({...p,close:[1000,1200,1320][i]}));
 const c=a.map((p,i)=>({...p,close:[2000,1500,1800][i]}));
 const focused=commonBaseReturns(a,b,c,['2026-01-05','2026-01-06']);
 assert.equal(focused.baseDate,'2026-01-05');
 for(const series of [focused.points,focused.benchmark,focused.growthBenchmark]) {
  assert.equal(series.find(p=>p.date===focused.baseDate).close,0);
  assert.equal(series.length,3,'retain history for zoom-out without changing baseline');
 }
 for(const [series,value] of [[focused.points,-10],[focused.benchmark,10],[focused.growthBenchmark,20]])assert.ok(Math.abs(series.at(-1).close-value)<1e-9);
 assert.equal(commonBaseReturns(a,b,c).baseDate,'2025-12-31');
 assert.equal(commonBaseReturns(a,b,c).points[1].close,100,'full-history normalization unchanged');
});
test('focus uses first available shared date within selection and never invents a baseline',()=>{
 const a=[5,6,7,8].map(day=>({date:`2026-01-0${day}`,close:day*100}));
 const b=a.slice(1);
 assert.equal(commonBaseReturns(a,b,undefined,['2026-01-05','2026-01-08']).baseDate,'2026-01-06');
 assert.equal(commonBaseReturns(a,b,undefined,['2026-01-05','2026-01-05']),null);
});
