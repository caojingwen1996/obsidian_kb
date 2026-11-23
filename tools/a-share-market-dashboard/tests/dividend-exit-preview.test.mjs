import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateDividendExitPreview } from '../src/dividend-exit-preview.mjs';
import { calculateDividendPriceRsi, renderDividendPriceRsiChart, summarizeDividendPriceRsi } from '../src/dividend-price-rsi.mjs';
import { calculateDividendPlanSignals } from '../src/dividend-plan.mjs';

const series = values => values.map((rsi, i) => ({ date: `day-${i}`, close: 1 + i / 100, rsi, adjacent: i > 0 }));
const candidates = values => calculateDividendExitPreview(series(values));
const types = values => candidates(values).map(event => [event.date, event.category]);
const history = JSON.parse(readFileSync(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8')).daily;
const reference = JSON.parse(readFileSync(new URL('../../../sources/automations/中证红利信号/动态月线卖出比较-2026-11-20/results.json', import.meta.url), 'utf8'));
const asOf = new Date('2026-11-20T12:00:00+08:00');
const run = (rows = history, date = asOf) => calculateDividendPriceRsi(rows, { asOf: date });

test('up80 arms once; the first strictly-below80 close confirms without a second day', () => {
  assert.deepEqual(types([79, 80, 82, 80]), [['day-1', 'watch-80']]);
  const events = candidates([79, 80, 82, 79, 78, 77]);
  assert.deepEqual(events.map(e => e.category), ['watch-80', 'exit-80']);
  assert.equal(events[1].date, 'day-3');
  assert.equal(events[1].previousDate, 'day-2');
  assert.equal(events[1].previousRsi, 82);
  assert.equal(events[1].watchDate, 'day-1');
  assert.deepEqual(types([79, 78, 77]), []);
});

test('exactly80 does not confirm; repeated up-crosses without cooling do not restart the cycle', () => {
  assert.deepEqual(types([79, 81, 80, 80, 79, 81, 79]), [['day-1', 'watch-80'], ['day-4', 'exit-80']]);
});

test('rearm requires strictly below70 then a fresh up80; exactly70 does not suffice', () => {
  assert.deepEqual(types([79, 81, 79, 78, 70, 81, 79, 78]), [['day-1', 'watch-80'], ['day-2', 'exit-80']]);
  assert.deepEqual(types([79, 81, 79, 78, 69, 81, 79, 78]), [
    ['day-1', 'watch-80'], ['day-2', 'exit-80'], ['day-5', 'watch-80'], ['day-6', 'exit-80'],
  ]);
});

test('a first close below70 confirms immediately and also allows the next valid up80 to rearm', () => {
  const events = candidates([79, 81, 62, 73, 81, 79, 78]);
  assert.equal(events[1].date, 'day-2');
  assert.equal(events[1].rsi, 62);
  assert.equal(events[1].previousRsi, 81);
  assert.equal(events[2].date, 'day-4');
});

test('gaps and missing RSI interrupt observation instead of confirming across missing data', () => {
  const values = series([79, 81, 79, 78, 81, 79, 78]);
  values[2].adjacent = false;
  assert.deepEqual(calculateDividendExitPreview(values).map(e => e.date), ['day-1']);
  assert.deepEqual(types([79, 81, NaN, 78, 77]), [['day-1', 'watch-80']]);
});

test('a gap after confirmation cannot unlock another cycle without below70 evidence', () => {
  const values = series([79, 81, 79, 78, 79, 81, 79, 78]);
  values[4].adjacent = false;
  assert.deepEqual(calculateDividendExitPreview(values).map(e => e.date), ['day-1', 'day-2']);
  values.push(...series([69, 81, 79, 78]).map((p, i) => ({ ...p, date: `day-${i + 8}`, adjacent: true })));
  assert.deepEqual(calculateDividendExitPreview(values).map(e => e.date), ['day-1', 'day-2', 'day-9', 'day-10']);
});

test('an interrupted unconfirmed observation must cool below70 before starting again', () => {
  const values = series([79, 81, 79, 78, 81, 69, 81, 79, 78]);
  values[2].adjacent = false;
  const events = calculateDividendExitPreview(values);
  assert.deepEqual(events.map(e => e.date), ['day-1', 'day-6', 'day-7']);
  assert.equal(events.at(-1).watchDate, 'day-6');
});

test('all four historical cycles match the independently saved Python comparison', () => {
  const data = run();
  assert.equal(data.signals.filter(s => s.timeframe === 'month').length, 10);
  assert.deepEqual(data.monthlyExitPreview.filter(s => s.category === 'watch-80').map(s => s.date), reference.episodes.map(e => e.origin_date));
  const exits = data.monthlyExitPreview.filter(s => s.category === 'exit-80');
  const expected = reference.episodes.map(e => reference.episode_comparison[e.origin_date].below80);
  assert.deepEqual(exits.map(s => s.date), ['2023-05-16', '2023-07-21', '2024-04-23', '2024-10-09']);
  for (const [i, exit] of exits.entries()) {
    assert.equal(exit.close, expected[i].close);
    assert.ok(Math.abs(exit.rsi - expected[i].rsi) < 1e-10);
  }
});

test('confirmed previews are prefix-stable; later months and intraday quotes cannot rewrite them', () => {
  const all = run().monthlyExitPreview;
  for (const signal of all) {
    const prefix = run(history.filter(p => p.date <= signal.date), new Date(`${signal.date}T15:00:00+08:00`));
    assert.deepEqual(prefix.monthlyExitPreview, all.filter(s => s.date <= signal.date));
  }
  const altered = history.map(p => p.date > '2023-05-16' ? { ...p, close: p.close * 2 } : p);
  assert.deepEqual(run(altered).monthlyExitPreview.filter(s => s.date <= '2023-05-16'), all.filter(s => s.date <= '2023-05-16'));
  const before = new Date('2023-05-16T14:59:00+08:00');
  const quote = calculateDividendPriceRsi(history, { asOf: before, monthlyQuote: { data: { code: '515450', price: 99 } } });
  assert.deepEqual(quote.monthlyExitPreview, run(history, before).monthlyExitPreview);
  assert.equal(quote.monthlyExitPreview.some(s => s.category === 'exit-80'), false);
});

test('missing daily or monthly history cannot create a first-below80 confirmation across a gap', () => {
  for (const keep of [p => p.date !== '2023-05-15', p => p.date !== '2023-04-28', p => !p.date.startsWith('2023-04')]) {
    const data = run(history.filter(keep));
    assert.equal(data.monthlyDynamicIncomplete, true);
    assert.ok(!data.monthlyExitPreview.some(s => s.date === '2023-05-16'));
  }
});

test('preview display has six categories and evidence, while formal sells and QQQ stay unchanged', () => {
  const data = run(), summary = summarizeDividendPriceRsi(data);
  assert.deepEqual(summary.categories.map(c => [c.key, c.total]), [
    ['down-30', 6], ['down-25', 3], ['down-20', 2], ['watch-80', 4], ['exit-80', 4], ['lower', 50],
  ]);
  const formal = calculateDividendPlanSignals(history, { asOf }).signals.filter(s => s.side === 'sell');
  assert.equal(formal.length, 10);
  assert.equal(formal.at(-1).date, '2023-04-17');
  assert.ok(!formal.some(s => s.date === '2023-05-16'));
  const html = renderDividendPriceRsiChart(history, { asOf, indexCode: '515450', unit: '元' });
  assert.match(html, /候选规则预览/);
  assert.match(html, /data-price-rsi-date="2023-05-16" data-price-rsi-category-key="exit-80"/);
  assert.match(html, /2023-05-15 RSI 81\.64 · 2023-05-16 RSI 78\.46/);
  assert.match(html, /仅图表预览 · 尚未应用到策略/);
  assert.match(html, /恰好70不重置/);
  const qqq = calculateDividendPriceRsi(history, { asOf, signalProfile: 'qqq' });
  assert.equal(qqq.monthlyExitPreview, undefined);
  assert.ok(!summarizeDividendPriceRsi(qqq).categories.some(c => c.key === 'exit-80'));
});
