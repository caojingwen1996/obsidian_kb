import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DIVIDEND_PLAN_KEY, dividendPlanToday, dividendPlanSignals, calculateDividendPlanSignals, parseDividendPlanLedger, appendDividendPlanEntry, dividendPlanTotals, saveDividendPlanLedger } from '../src/dividend-plan.mjs';

const empty = () => parseDividendPlanLedger(null);
const now = new Date('2026-11-19T16:00:00+08:00');
let sequence = 0;
const signal = (side, date, reasons = [side === 'buy' ? 'rsi25' : 'sell80']) => ({ id: `515450:${side}:${date}`, side, date, reasons });
const record = (ledger, side, date, quantity, status = 'confirmed') => appendDividendPlanEntry(ledger, signal(side, date), { quantity, executionDate: date, status, now, id: `record-${++sequence}` });

test('Asia/Shanghai calendar day is used across UTC midnight boundaries', () => {
  assert.equal(dividendPlanToday(new Date('2026-12-31T17:00:00Z')), '2027-01-01');
});

test('deepest chart marker still buys five when RSI crosses25; below25 to20 alone adds no buy tier', () => {
  const data = { signals: [
    { date: '2026-06-26', timeframe: 'week', direction: 'down', threshold: 20, previousRsi: 31, rsi: 19 },
    { date: '2026-07-03', timeframe: 'week', direction: 'down', threshold: 20, previousRsi: 24, rsi: 19 },
    { date: '2026-07-10', timeframe: 'week', direction: 'down', threshold: 30, previousRsi: 32, rsi: 28 },
  ], lowerBandTouches: [{ date: '2026-06-26', close: 1, lower: 1.1 }] };
  const signals = dividendPlanSignals(data);
  assert.equal(signals.length, 2);
  assert.equal(signals.find(row => row.date === '2026-06-26').quantity, 5);
  assert.deepEqual(signals.find(row => row.date === '2026-06-26').reasons, ['rsi25', 'lower']);
  assert.equal(signals.find(row => row.date === '2026-07-10').quantity, 1);
});

test('same day sell remains separate from a merged buy, duplicate lower triggers are merged', () => {
  const rows = dividendPlanSignals({ signals: [{ date: '2024-09-30', timeframe: 'month', direction: 'up', threshold: 80 }], lowerBandTouches: [{ date: '2024-09-30' }, { date: '2024-09-30' }] });
  assert.deepEqual(rows.map(row => row.side), ['buy', 'sell']);
  assert.equal(rows[0].quantity, 1);
  assert.deepEqual(rows[0].reasons, ['lower']);
});

test('live source replay has no automatic executions and respects confirmed periods', async () => {
  const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
  const full = calculateDividendPlanSignals(etf.daily, { asOf: now });
  assert.ok(full.signals.some(row => row.id === '515450:buy:2021-07-30' && row.quantity === 5));
  assert.ok(full.signals.some(row => row.id === '515450:sell:2024-09-30'));
  const before = calculateDividendPlanSignals(etf.daily, { asOf: new Date('2024-09-30T14:00:00+08:00') });
  assert.ok(!before.signals.some(row => row.id === '515450:sell:2024-09-30'));
  assert.equal(dividendPlanTotals(empty(), '2026').bought, 0);
});

test('manual bought stays gross; sales reduce excess, not used quota', () => {
  let ledger = record(empty(), 'buy', '2026-01-05', 9);
  ledger = record(ledger, 'buy', '2026-02-02', 5);
  assert.equal(dividendPlanTotals(ledger, '2026').outstanding, 4);
  ledger = record(ledger, 'sell', '2026-03-31', 4);
  const totals = dividendPlanTotals(ledger, '2026');
  assert.equal(totals.bought, 14); assert.equal(totals.sold, 4); assert.equal(totals.outstanding, 0); assert.equal(totals.remaining, 0);
});

test('no excess defaults to one and the ordinary sale is recorded in annual totals', () => {
  let ledger = record(empty(), 'buy', '2026-01-05', 9);
  assert.equal(Math.max(1, dividendPlanTotals(ledger, '2026').outstanding), 1);
  ledger = record(ledger, 'sell', '2026-02-27', 1);
  ledger = record(ledger, 'buy', '2026-03-06', 3);
  assert.equal(dividendPlanTotals(ledger, '2026').outstanding, 1);
  assert.equal(dividendPlanTotals(ledger, '2026').sold, 1);
});

test('large carried excess can be confirmed in full without an artificial 100-unit cap', () => {
  let ledger = record(empty(), 'buy', '2025-01-03', 150);
  const excess = dividendPlanTotals(ledger, '2026').outstanding;
  assert.equal(excess, 140);
  ledger = record(ledger, 'sell', '2026-01-30', excess);
  assert.equal(dividendPlanTotals(ledger, '2026').outstanding, 0);
  assert.equal(dividendPlanTotals(ledger, '2026').sold, 140);
  const large = record(empty(), 'buy', '2025-01-03', Number.MAX_SAFE_INTEGER);
  assert.throws(() => record(large, 'buy', '2026-01-09', 1), /精确记录/);
});

test('unused quota expires but unpaid excess carries and oldest excess sells first', () => {
  let ledger = record(empty(), 'buy', '2023-01-06', 9);
  ledger = record(ledger, 'buy', '2024-01-05', 13);
  ledger = record(ledger, 'buy', '2025-01-03', 12);
  ledger = record(ledger, 'buy', '2026-01-09', 11);
  ledger = record(ledger, 'sell', '2026-02-27', 4);
  const totals = dividendPlanTotals(ledger, '2026');
  assert.equal(totals.carryIn, 5); assert.equal(totals.bought, 11); assert.equal(totals.sold, 4); assert.equal(totals.outstanding, 2);
  assert.deepEqual(totals.buckets, { 2023: 0, 2024: 0, 2025: 1, 2026: 1 });
  assert.equal(dividendPlanTotals(ledger, '2024').outstanding, 3);
});

test('backfilled executions replay chronologically, not in confirmation order', () => {
  let ledger = record(empty(), 'sell', '2026-02-27', 3);
  ledger = record(ledger, 'buy', '2025-01-03', 13);
  assert.equal(dividendPlanTotals(ledger, '2026').outstanding, 0);
  assert.equal(dividendPlanTotals(ledger, '2025').outstanding, 3);
});

test('execution year, not signal year, owns annual usage', () => {
  const ledger = appendDividendPlanEntry(empty(), signal('buy', '2025-12-26'), { status: 'confirmed', quantity: 5, executionDate: '2026-01-05', now, id: 'later' });
  assert.equal(dividendPlanTotals(ledger, '2025').bought, 0);
  assert.equal(dividendPlanTotals(ledger, '2026').bought, 5);
});

test('skip or defer cannot change units; reopening keeps history and confirmation cannot repeat', () => {
  let ledger = record(empty(), 'buy', '2026-01-05', 5, 'skipped');
  assert.equal(dividendPlanTotals(ledger, '2026').bought, 0);
  ledger = record(ledger, 'buy', '2026-01-05', 5);
  assert.equal(ledger.entries.length, 2);
  assert.throws(() => record(ledger, 'buy', '2026-01-05', 5), /不能重复/);
  assert.throws(() => record(ledger, 'buy', '2026-01-05', 5, 'skipped'), /不能重复/);
});

test('invalid units and impossible/future/pre-trigger dates are rejected', () => {
  for (const quantity of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) assert.throws(() => record(empty(), 'buy', '2026-01-05', quantity), /整数/);
  for (const executionDate of ['2026-02-30', '2027-01-01', '2025-12-30', '']) assert.throws(() => appendDividendPlanEntry(empty(), signal('buy', '2026-01-05'), { status: 'confirmed', quantity: 5, executionDate, now }), /日期/);
});

test('corrupt and duplicate imported records fail without silently resetting the ledger', () => {
  assert.throws(() => parseDividendPlanLedger('{'), /无法解析/);
  assert.throws(() => parseDividendPlanLedger('{}'), /版本/);
  const ledger = record(empty(), 'buy', '2026-01-05', 1);
  assert.throws(() => parseDividendPlanLedger(JSON.stringify({ ...ledger, entries: [...ledger.entries, { ...ledger.entries[0], id: 'duplicate' }] })), /重复/);
});

test('storage roundtrip is exact; concurrent edits and write failures preserve old record', () => {
  let value = null;
  const storage = { getItem: key => { assert.equal(key, DIVIDEND_PLAN_KEY); return value; }, setItem: (key, next) => { value = next; } };
  const ledger = record(empty(), 'buy', '2026-01-05', 5);
  const raw = saveDividendPlanLedger(storage, null, ledger);
  assert.deepEqual(parseDividendPlanLedger(raw), ledger);
  assert.throws(() => saveDividendPlanLedger(storage, null, ledger), /另一页面/);
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => saveDividendPlanLedger(storage, raw, empty()), /QuotaExceeded/);
  assert.equal(value, raw);
});

