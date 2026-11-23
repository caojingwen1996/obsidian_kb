import test from 'node:test';
import assert from 'node:assert/strict';
import { annualGainInterval, renderDividendAnnualPerformance } from '../src/app.mjs';
const makeRow = closes => {
  const daily = closes.map((close, i) => ({date:`2026-01-${String(i + 5).padStart(2, '0')}`, close}));
  return {year:2026, startDate:daily[0].date, endDate:daily.at(-1).date,
    annualReturn:(closes.at(-1) / closes[0] - 1) * 100, status:'年内', daily};
};
test('maximum gain respects time order and ties; start-to-high keeps first close', () => {
  const row = makeRow([200, 100, 150, 80, 120]);
  assert.deepEqual(annualGainInterval(row, row.daily), {value:50, startDate:'2026-01-06', highDate:'2026-01-07', baselineLabel:'低点'});
  assert.equal(annualGainInterval(row, row.daily, true).value, 0);
  const later = makeRow([100, 80, 120, 50, 100]);
  assert.equal(annualGainInterval(later, later.daily).value, 100);
  assert.equal(annualGainInterval(later, later.daily).startDate, '2026-01-08');
  assert.ok(Math.abs(annualGainInterval(later, later.daily, true).value - 20) < 1e-8);
  const tied = makeRow([100, 100, 150, 150]);
  assert.equal(annualGainInterval(tied, tied.daily).startDate, '2026-01-05');
  assert.equal(annualGainInterval(tied, tied.daily).highDate, '2026-01-07');
});
test('flat/falling series are zero, incomplete or inconsistent data is missing, partial baseline is explicit', () => {
  for (const closes of [[100, 90, 80], [100, 100]]) {
    const row = makeRow(closes);
    assert.equal(annualGainInterval(row, row.daily).value, 0);
  }
  const row = makeRow([100, 80, 120]);
  assert.equal(annualGainInterval(row, row.daily.slice(1)), null);
  assert.equal(annualGainInterval({...row, annualReturn:0}, row.daily), null);
  assert.equal(annualGainInterval({...row, status:'样本首年'}, row.daily, true).baselineLabel, '样本起点');
});
test('three calendars expose gain dates and chart ranges without changing monthly modes', () => {
  const row = makeRow([100, 80, 120, 110]);
  for (const namespace of ['dividend', 'spdividend', 'nasdaq']) {
    for (const metric of ['max-gain', 'year-start-high']) {
      const html = renderDividendAnnualPerformance({rows:[row]}, {namespace, mode:'year', metric});
      assert.match(html, /年度收益<\/button>/);
      assert.match(html, new RegExp(`data-${namespace}-calendar-metric="${metric}" aria-pressed="true"`));
      assert.match(html, /高点 <time>2026-01-07<\/time>/);
      assert.match(html, new RegExp(`data-index-start="2026-01-0${metric === 'max-gain' ? 6 : 5}" data-index-end="2026-01-07"`));
      assert.match(html, metric === 'max-gain' ? /\+50%/ : /\+20%/);
      const empty = renderDividendAnnualPerformance({rows:[{...row, daily:[]}]}, {namespace, mode:'year', metric});
      assert.match(empty, /<strong>—<\/strong>/);
      assert.match(empty, /日线不足，待核验/);
      const monthly = renderDividendAnnualPerformance({rows:[row]}, {namespace, mode:'month', metric});
      assert.match(monthly, new RegExp(`data-${namespace}-calendar-metric="return" aria-pressed="true"`));
    }
  }
});
