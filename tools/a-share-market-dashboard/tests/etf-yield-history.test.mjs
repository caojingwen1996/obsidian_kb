import test from 'node:test';
import assert from 'node:assert/strict';
import {etfDividendYieldHistory, normalizeDividendInstrumentData} from '../src/dividend-instruments.mjs';
import {renderDividendYieldChart, renderSpDividendIndexView, spDividendModel} from '../src/app.mjs';
const data = {
  schemaVersion: 1, instrumentId: '515450', priceBasis: 'qfq', source: 'test', sourceUrl: 'https://example.test',
  daily: [{date:'2026-11-03',close:0.5}], records: [],
  unadjustedPriceBasis: 'unadjusted-close', distributionsFetchedAt: '2026-11-04T10:00:00+08:00',
  unadjustedDaily: [{date:'2025-11-03',close:1}, {date:'2026-11-02',close:2}, {date:'2026-11-03',close:1.5}, {date:'2026-11-04',close:2}, {date:'2026-11-05',close:2}],
  distributions: [{exDate:'2025-11-03',cashPerShare:0.1}, {exDate:'2025-11-04',cashPerShare:0.03}, {exDate:'2026-11-03',cashPerShare:0.015}],
};
test('daily ETF yield uses unadjusted prices, excludes day minus 365 and includes ex-date without lookahead', () => {
  const history = etfDividendYieldHistory(data);
  assert.deepEqual(history.map(p=>p.date), ['2026-11-03','2026-11-04']);
  assert.equal(history[0].cashPerShare, 0.045);
  assert.equal(history[0].value, 3);
  assert.equal(history[1].value, 0.75);
  assert.ok(history.every(p=>!p.headline && !p.recordDate));
});
test('missing coverage, invalid events, unknown adjustment and missing prices do not invent history', () => {
  for (const overrides of [{unadjustedPriceBasis:'qfq'}, {distributions:[]}, {distributionsFetchedAt:null},
    {distributions:[{exDate:'2025-02-30',cashPerShare:1}]}, {unadjustedDaily:[]},
    {distributions:[...data.distributions,{exDate:'2025-11-03',cashPerShare:99}]}]) {
    assert.deepEqual(etfDividendYieldHistory({...data,...overrides}), []);
  }
  const zero = etfDividendYieldHistory({...data, distributions:[data.distributions[0]]});
  assert.equal(zero[0].value, 0);
});
test('normalization preserves raw prices and rejects adjusted or conflicting raw history', () => {
  const normalized = normalizeDividendInstrumentData(data, '515450', new Date('2026-11-13'));
  assert.equal(etfDividendYieldHistory(normalized)[0].value, 3);
  for (const overrides of [{unadjustedPriceBasis:'qfq'}, {unadjustedDaily:[...data.unadjustedDaily,{date:'2026-11-03',close:99}]}]) {
    assert.throws(()=>normalizeDividendInstrumentData({...data,...overrides}), /未复权/);
  }
});
test('ETF view omits the yield chart while the shared renderer remains available', () => {
  const normalized = normalizeDividendInstrumentData(data);
  const view = renderSpDividendIndexView(spDividendModel(normalized));
  assert.doesNotMatch(view, /dividend-yield-chart-card|ETF价格与股息率（近12个月）走势/);
  assert.doesNotMatch(view, /dividend-buy-decision/);
  assert.match(view, /dividend-history-disclosure/);
  const gap = renderDividendYieldChart([{date:'2026-01-01',value:3},{date:'2026-02-01',value:4}], [], {instrument:'etf'});
  assert.match(gap, /class="dividend-yield-line" d="M[^L]+ M/);
});
