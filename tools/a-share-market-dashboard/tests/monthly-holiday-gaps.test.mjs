import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cnTradingDay} from '../src/cn-trading-calendar.mjs';
import {indexChartGap} from '../src/monthly-index-chart.mjs';

test('calendar agrees with saved exchange sessions across all selectable years',async()=>{
 const calendar=JSON.parse(await readFile(new URL('../data/市场总览/cn-trading-calendar.json',import.meta.url),'utf8'));
 assert.equal(calendar.rows.length,6940);
 for(const row of calendar.rows)assert.equal(cnTradingDay(row.date),row.open,row.date);
});
for(const namespace of ['dividend','spdividend'])test(`${namespace}: holiday bridges, actual or unknown sessions break`,()=>{
 for(const [a,b] of [['2008-02-05','2008-02-13'],['2020-01-23','2020-02-03'],['2026-02-13','2026-02-24'],['2026-09-30','2026-10-08'],['2026-03-06','2026-03-09']])assert.equal(indexChartGap(a,b,namespace),false,`${a} to ${b}`);
 for(const [a,b] of [['2026-02-13','2026-02-25'],['2026-03-04','2026-03-06'],['2027-01-04','2027-01-06']])assert.equal(indexChartGap(a,b,namespace),true);
});
test('Chinese calendar does not change Nasdaq continuity rules',()=>{
 assert.equal(indexChartGap('2026-02-13','2026-02-24','nasdaq'),true);
 assert.equal(indexChartGap('2026-03-04','2026-03-06','nasdaq'),false);
});
