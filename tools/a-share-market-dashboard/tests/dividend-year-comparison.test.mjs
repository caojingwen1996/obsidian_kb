import test from 'node:test';
import assert from 'node:assert/strict';
import {dividendYearComparisonSeries,renderDividendYearComparison,comparisonLabelPositions} from '../src/dividend-year-comparison.mjs';
import {renderDividendAnnualPerformance} from '../src/app.mjs';
const row=(year, entries)=>({year,startDate:entries[0][0],endDate:entries.at(-1)[0],annualReturn:(entries.at(-1)[1]/entries[0][1]-1)*100,daily:entries.map(([date,close])=>({date,close}))});
test('weekly endpoints use first trading close as baseline and never extend partial year',()=>{
 const r=row(2026,[['2026-01-05',100],['2026-01-06',110],['2026-01-07',120],['2026-01-08',90],['2026-01-09',105]]);
 const series=dividendYearComparisonSeries([r]);assert.deepEqual(series.map(s=>s.year),[2023,2024,2025,2026]);
 const points=series.at(-1).points;
 assert.deepEqual(points.map(p=>p.date),['2026-01-05','2026-01-07','2026-01-09']);
 assert.equal(points[0].value,0);assert.ok(Math.abs(points[1].value-20)<1e-8);assert.equal(points.at(-1).week,2);
 assert.equal(points.at(-1).date,r.endDate);
});
test('leap day and year-end remain within the natural 53-week axis',()=>{
 const r=row(2024,[['2024-01-02',100],['2024-02-29',110],['2024-12-31',120]]);
 const points=dividendYearComparisonSeries([r]).at(-1).points;
 assert.equal(points[1].week,9);assert.equal(points.at(-1).week,53);assert.ok(points.at(-1).x<54);
});
test('partial and invalid years are missing rather than zero',()=>{
 const partial=row(2025,[['2025-05-01',100],['2025-12-31',120]]);
 const invalid={...row(2026,[['2026-01-05',100],['2026-02-05',120]]),annualReturn:50};
 assert.ok(dividendYearComparisonSeries([partial,invalid]).every(s=>s.points.length===0));
 assert.deepEqual(dividendYearComparisonSeries([]),[]);
 assert.match(renderDividendYearComparison([partial,invalid]),/数据不足/);
});
test('comparison follows historical chart in dividend annual views, with intraday disclosure',()=>{
 const r={...row(2026,[['2026-01-05',100],['2026-02-05',120]]),isIntraday:true};
 for(const namespace of ['dividend','spdividend']) {
  const html=renderDividendAnnualPerformance({rows:[r]},{namespace,mode:'year'});
  assert.ok(html.indexOf('data-year-comparison=')>html.indexOf('data-index-chart='));assert.match(html,/盘中暂估/);
 }
 assert.doesNotMatch(renderDividendAnnualPerformance({rows:[r]},{namespace:'nasdaq',mode:'year'}),/data-year-comparison=/);
 assert.doesNotMatch(renderDividendAnnualPerformance({rows:[r]},{mode:'month'}),/data-year-comparison=/);
});

test('inline labels separate near-overlapping values and stay inside plot bounds',()=>{
 for(const ys of [[50,50,51,52],[230,230,230,230],[30,90,110,230]]) {
  const labels=comparisonLabelPositions(ys.map((y,year)=>({y,year})),28,242);
  assert.ok(labels[0].labelY>=28);assert.ok(labels.at(-1).labelY<=242);
  for(let i=1;i<labels.length;i++)assert.ok(labels[i].labelY-labels[i-1].labelY>=38);
  assert.deepEqual(labels.map(l=>l.y).sort((a,b)=>a-b),ys);
 }
});
