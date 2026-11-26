import test from 'node:test';
import assert from 'node:assert/strict';
import {featuredMonthCounts,renderFeaturedMonthCalendar} from '../src/featured-months.mjs';
test('month counts combine all dates and distinguish years',()=>{
 const counts=featuredMonthCounts([{date:'2025-11-01',count:2},{date:'2026-11-01',count:3},{date:'2026-11-24',count:4},{date:'invalid',count:100}]);
 assert.deepEqual([...counts],[['2025-11',2],['2026-11',7]]);
 const html=renderFeaturedMonthCalendar(counts,2026,'2026-11');
 assert.equal((html.match(/data-featured-month=/g)||[]).length,12);
 assert.match(html,/data-featured-month="2026-11" aria-pressed="true"/);
 assert.match(html,/2026年11月，7篇已归档文章/);
 assert.match(html,/2026年1月，0篇已归档文章/);
 assert.match(html,/value="2025"/);
});

test('shared year navigation shows only the current author’s counts, including empty authors',()=>{
 const years=[2023,2026,2027];
 for(const [groups,expected] of [
  [[{date:'2023-03-01',count:2},{date:'2026-11-24',count:4}],4],
  [[{date:'2026-11-24',count:3},{date:'2027-01-01',count:1}],3],
  [[],0],
 ]){
  const html=renderFeaturedMonthCalendar(featuredMonthCounts(groups),2026,'2026-11',years);
  for(const year of years)assert.match(html,new RegExp(`value="${year}"`));
  assert.match(html,new RegExp(`2026年11月，${expected}篇已归档文章`));
  assert.match(html,/data-featured-month="2026-11" aria-pressed="true"/);
 }
});
