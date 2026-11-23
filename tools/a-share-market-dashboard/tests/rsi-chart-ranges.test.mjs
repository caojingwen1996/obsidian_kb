import test from 'node:test';
import assert from 'node:assert/strict';
import {selectRsiChartPoints,renderDividendRsiChart} from '../src/app.mjs';
const series=Array.from({length:84},(_,i)=>({date:new Date(Date.UTC(2020, i+1, 0)).toISOString().slice(0,10),rsi:20+i%70}));
test('calendar-year ranges anchor to latest observation and never alter RSI values',()=>{
 for(const [range,years] of [['1y',1],['3y',3],['5y',5]]) {
  const result=selectRsiChartPoints(series,range);
  assert.equal(result[0].date,`${2026-years}-12-31`);
  assert.equal(result.length,years*12+1);
  assert.equal(result.at(-1),series.at(-1));
  assert.ok(result.every(p=>series.includes(p)));
 }
 assert.equal(selectRsiChartPoints(series,'all'),series);
 assert.deepEqual(selectRsiChartPoints([]),[]);
 assert.equal(selectRsiChartPoints(series.slice(-1),'5y').length,1);
});
test('leap-day year cutoff clamps to February 28',()=>{
 const points=['2023-02-27','2023-02-28','2024-02-29'].map(date=>({date,rsi:50}));
 assert.deepEqual(selectRsiChartPoints(points).map(p=>p.date),['2023-02-28','2024-02-29']);
});
test('daily weekly monthly charts expose all four ranges and full series for switching',()=>{
 for(const options of [{},{weekly:true},{monthly:true}]) {
  const html=renderDividendRsiChart(series,{...options,range:'all',chartKey:'test'});
  assert.deepEqual([...html.matchAll(/data-rsi-range="([^"]+)"/g)].map(m=>m[1]),['1y','3y','5y','all']);
  assert.match(html,/data-rsi-range="all" aria-pressed="true"/);
  assert.equal((html.match(/<circle/g)||[]).length,84);
  assert.match(html,/2020-01-31/);
  assert.match(html,/参考线20和80/);
 }
});
