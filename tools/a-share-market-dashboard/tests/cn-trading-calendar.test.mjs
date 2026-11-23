import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cnTradingDay,cnMissingSessions} from '../src/cn-trading-calendar.mjs';
import {dividendYearComparisonSeries} from '../src/dividend-year-comparison.mjs';

test('all reported holiday gaps bridge only exchange closed days',()=>{
 for(const [start,end] of [['2023-01-20','2023-01-30'],['2023-09-28','2023-10-09'],['2024-02-08','2024-02-19'],['2025-01-27','2025-02-05'],['2025-09-30','2025-10-09'],['2026-09-30','2026-10-08']]) {
  assert.deepEqual(cnMissingSessions(start,end,new Set()),{missing:[],unknown:[]});
 }
 assert.equal(cnTradingDay('2025-02-08'),false,'weekend make-up work is not exchange trading');
 assert.equal(cnTradingDay('2024-02-29'),true);
 assert.equal(cnTradingDay('2027-01-04'),null);
 assert.equal(cnTradingDay('2024-02-30'),null);
});

const etf=JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json',import.meta.url),'utf8')).daily;
const index=JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/历史归档/历史分位来源-2026-10-15/000922.json',import.meta.url),'utf8')).data.map(p=>({date:p.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:p.close}));
const rowsFor = daily => [2023,2024,2025,2026].map(year=>{
 const points=daily.filter(p=>p.date.startsWith(String(year)));
 return {year,startDate:points[0].date,endDate:points.at(-1).date,annualReturn:(points.at(-1).close/points[0].close-1)*100,daily:points};
});
for(const [name,daily] of [['index',index],['ETF',etf]]) {
 test(`${name}: real holiday gaps join and deleted trading days break before weekly sampling`,()=>{
  const rows=rowsFor(daily), series=dividendYearComparisonSeries(rows);
  for(const s of series) {
   assert.deepEqual(s.missingDates,[],`${s.year} actual missing sessions`);
   assert.ok(s.points.every(p=>p.segment===0));
  }
  for(const missing of ['2024-02-19','2024-03-05']) {
   const edited=rows.map(r=>({...r,daily:r.daily.filter(p=>p.date!==missing)}));
   const broken=dividendYearComparisonSeries(edited).find(s=>s.year===2024);
   assert.deepEqual(broken.missingDates,[missing]);
   assert.equal(new Set(broken.points.map(p=>p.segment)).size,2);
   const before=broken.points.filter(p=>p.date<missing).at(-1), after=broken.points.find(p=>p.date>missing);
   assert.notEqual(before.segment,after.segment,'gap boundaries survive weekly sampling');
  }
 });
}
