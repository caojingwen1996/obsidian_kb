import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPortfolioLiveBuys, portfolioPurchaseRows, withPortfolioDailyPlan } from '../src/portfolio-live-buys.mjs';

const allocation = (amount) => [{ name: '示例基金', code: '001', amount }];
const sep24 = '2026-09-24';

test('daily buy rows follow completed Shanghai trading days and keep historic amounts after editing', () => {
  let book = withPortfolioDailyPlan(emptyPortfolioLiveBuys(), allocation(100), new Date('2026-09-23T08:00:00Z'));
  assert.equal(book.dailyPlans[0].from, sep24);
  const early = portfolioPurchaseRows(book, sep24, new Date('2026-09-28T06:59:00Z'));
  assert.deepEqual(early.rows.map(row => row.date), [sep24]);
  const late = portfolioPurchaseRows(book, sep24, new Date('2026-09-28T07:00:00Z'));
  assert.deepEqual(late.rows.map(row => row.date), [sep24, '2026-09-28']);

  book = withPortfolioDailyPlan(book, allocation(200), new Date('2026-09-28T08:00:00Z'));
  book = withPortfolioDailyPlan(book, allocation(150), new Date('2026-09-28T09:00:00Z'));
  book = withPortfolioDailyPlan(book, [], new Date('2026-09-29T08:00:00Z'));
  const { rows } = portfolioPurchaseRows(book, sep24, new Date('2026-10-09T08:00:00Z'));
  assert.deepEqual(rows.map(row => [row.date, row.amount, row.source]), [
    [sep24, 100, 'daily'], ['2026-09-28', 100, 'daily'], ['2026-09-29', 150, 'daily'],
  ]);
});

test('manual rows retain their recorded time and unconfirmed calendar dates are visible as a gap', () => {
  const book = withPortfolioDailyPlan(emptyPortfolioLiveBuys(), allocation(100), new Date('2026-12-31T08:00:00Z'));
  book.manual.push({ date:'2027-01-04', time:'14:02', amount:2000, name:'场内纳指', code:'', strategy:'温度计' });
  const result = portfolioPurchaseRows(book, '2027-01-04', new Date('2027-01-04T08:00:00Z'));
  assert.equal(result.unknownDate, '2027-01-04');
  assert.deepEqual(result.rows.map(row => [row.strategy, row.time, row.source]), [['温度计', '14:02', 'manual']]);
});
