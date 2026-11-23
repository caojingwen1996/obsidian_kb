import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cnTradingDay } from '../src/cn-trading-calendar.mjs';
import { calculateDividendPriceRsi, renderDividendPriceRsiChart } from '../src/dividend-price-rsi.mjs';
import { calculateDividendPlanSignals, parseDividendPlanLedger, dividendPlanTotals } from '../src/dividend-plan.mjs';
import { dividendCurrentSummary } from '../src/dividend-current-summary.mjs';

const source = new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url);
const history = JSON.parse(readFileSync(source, 'utf8')).daily;
const asOf = new Date('2026-11-20T11:00:00+08:00');
const expected = ['2023-04-17','2023-05-18','2023-07-13','2023-07-24','2024-04-16','2024-05-06','2024-05-09','2024-06-04','2024-06-07','2024-09-30'];
const monthly = data => data.signals.filter(s => s.timeframe === 'month');
const run = (rows = history, date = '2026-11-20T11:00:00+08:00') => calculateDividendPriceRsi(rows, { asOf: new Date(date) });

test('515450 dynamic up80 dates and RSI match the independent Decimal reference', () => {
  const data = run(), signals = monthly(data);
  assert.deepEqual(signals.map(s => s.date), expected);
  assert.equal(data.monthlyDynamicThrough, '2026-11-19');
  assert.equal(data.monthlyDynamicIncomplete, false);
  assert.ok(signals.every(s => s.previousRsi < 80 && s.rsi >= 80 && s.direction === 'up' && s.threshold === 80 && s.confirmation === 'daily-close'));
  const first = signals[0];
  assert.equal(first.previousDate, '2023-04-14');
  assert.ok(Math.abs(first.rsi - 80.79721454370343) < 1e-10);
  assert.ok(Math.abs(first.previousRsi - 79.25825182573953) < 1e-10);
  assert.equal(first.close, 1.0217903494176375);
});

test('midmonth daily close confirms without waiting for month-end; quotes cannot confirm', () => {
  assert.ok(!monthly(run(history, '2023-04-17T14:59:00+08:00')).some(s => s.date === '2023-04-17'));
  const after = run(history, '2023-04-17T15:00:00+08:00');
  assert.equal(monthly(after).at(-1).date, '2023-04-17');
  assert.equal(after.latestMonthlyRsi.status, 'partial');
  assert.equal(monthly(after).at(-1).rsi, after.latestMonthlyRsi.value);
  const quote = calculateDividendPriceRsi(history, { asOf: new Date('2023-04-17T14:59:00+08:00'), monthlyQuote: { data: { code: '515450', price: 99, prevClose: 1, quoteTimestamp: Date.parse('2023-04-17T14:59:00+08:00') / 1000 } } });
  assert.deepEqual(quote.signals, run(history, '2023-04-17T14:59:00+08:00').signals);
});

test('recrossing within a month is separate, sustained high RSI is not, and a later reversal does not erase triggers', () => {
  const all = monthly(run());
  assert.deepEqual(all.filter(s => s.date.startsWith('2023-07')).map(s => s.date), ['2023-07-13','2023-07-24']);
  const end = run(history, '2024-06-28T16:00:00+08:00');
  assert.ok(end.latestMonthlyRsi.value < 80);
  assert.deepEqual(monthly(end).filter(s => s.date.startsWith('2024-06')).map(s => s.date), ['2024-06-04','2024-06-07']);
  for (const signal of all) {
    const prefix = run(history.filter(p => p.date <= signal.date), `${signal.date}T16:00:00+08:00`);
    assert.deepEqual(monthly(prefix), all.filter(s => s.date <= signal.date));
  }
  const altered = history.map(p => p.date > '2023-04-17' ? { ...p, close: p.close * 2 } : p);
  assert.deepEqual(monthly(run(altered)).filter(s => s.date <= '2023-04-17'), all.filter(s => s.date <= '2023-04-17'));
});

test('missing daily/month-end/whole-month data cannot manufacture a cross; holidays and warmup are respected', () => {
  for (const keep of [p => p.date !== '2023-04-14', p => p.date !== '2023-03-31', p => !p.date.startsWith('2023-03')]) {
    const data = run(history.filter(keep));
    assert.equal(data.monthlyDynamicIncomplete, true);
    assert.ok(!monthly(data).some(s => s.date === '2023-04-17'));
  }
  assert.equal(monthly(run()).find(s => s.date === '2024-05-06').previousDate, '2024-04-30');
  const short = run(history.filter(p => p.date >= '2023-01-01' && p.date <= '2023-04-17'));
  assert.equal(short.signalReadiness.monthly, false);
  assert.deepEqual(monthly(short), []);
});

test('exactly80 confirms once, stays silent at80, and can recross after falling below', () => {
  const dates = ['2025-01-27','2025-02-28','2025-03-31','2025-04-30','2025-05-30','2025-06-30','2025-07-31'];
  const rows = [100,110,100,110,100,110,100].map((close,i) => ({date:dates[i],close}));
  for (let day = 1; day <= 29; day++) {
    const date = `2025-08-${String(day).padStart(2,'0')}`;
    if (cnTradingDay(date)) rows.push({date,close:day < 26 ? 100 : day === 28 ? 174 : 175});
  }
  const signals = monthly(run(rows));
  assert.deepEqual(signals.map(s => [s.date,s.rsi]), [['2025-08-26',80],['2025-08-29',80]]);
});

test('strategy, today instruction and daily worker agree on daily-confirmed monthly sells without creating executions', () => {
  const data = calculateDividendPlanSignals(history, { asOf });
  assert.deepEqual(data.signals.filter(s => s.side === 'sell').map(s => s.date), [...expected].reverse());
  assert.equal(data.monthlyThrough, '2026-11-19');
  assert.equal(data.incomplete, false);
  assert.ok(data.signals.filter(s => s.side === 'sell').every(s => s.evidence[0].confirmation === 'daily-close'));
  const empty = parseDividendPlanLedger(null), now = new Date('2023-04-17T16:00:00+08:00');
  const current = dividendCurrentSummary(calculateDividendPlanSignals(history, { asOf: now }), empty, now);
  assert.equal(current.sell.date, '2023-04-17');
  assert.equal(current.sell.suggested, 1);
  assert.equal(dividendPlanTotals(empty, '2023').sold, 0);
  const worker = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/dividend-daily-signals.mjs', import.meta.url)), '--signals', fileURLToPath(source), '2023-04-18T09:00:00+08:00'], { encoding: 'utf8' }));
  const sell = worker.signals.find(s => s.side === 'sell' && s.date === '2023-04-17');
  assert.equal(sell.evidence[0].previousDate, '2023-04-14');
  assert.equal(worker.monthlyThrough, '2023-04-17');
  assert.equal(worker.incomplete, false);
});

test('chart previews watch/exit candidates while documenting the unchanged formal rule', () => {
  const html = renderDividendPriceRsiChart(history, { asOf, indexCode: '515450', unit: '元' });
  assert.match(html, /候选规则预览/);
  assert.match(html, /data-price-rsi-count="watch-80">4</);
  assert.match(html, /data-price-rsi-count="exit-80">4</);
  const first = renderDividendPriceRsiChart(history, { asOf: new Date('2023-04-17T16:00:00+08:00'), unit: '元' });
  assert.match(first, /动态月线 RSI\(6\) 上穿80 · 进入高位观察/);
  assert.match(html, /无需等待月底/);
  assert.match(html, /策略页、今日指示和每日任务继续按原动态月线上穿80规则提示/);
  assert.doesNotMatch(html, /月线上穿80要求前月低于80|周线、月线信号仍以每周／每月最后交易日收盘确认/);
});
