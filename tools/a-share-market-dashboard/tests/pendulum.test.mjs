import test from 'node:test';
import assert from 'node:assert/strict';
import { pendulumAngle, pendulumSide } from '../src/pendulum.mjs';
test('the arc overshoots once, returns and settles at exactly 54 degrees on either side', () => {
  for (const side of [-1, 1]) {
    for (const from of [0, -54 * side]) {
      const angle = (t) => side * pendulumAngle(t, from, side);
      assert.equal(angle(0), side * from);
      assert.ok(angle(0.91) > 54);
      assert.ok(angle(1.23) < 54);
      assert.equal(angle(1.62), 54);
      assert.equal(angle(5), 54);
    }
    const current = pendulumAngle(0.63, 0, side);
    assert.equal(pendulumAngle(0, current, -side), current);
    assert.equal(pendulumAngle(1.62, current, -side), -54 * side);
  }
});

import {
  PENDULUM_FIELDS,
  buildSnapshot,
  calculateTimeline,
  getPendulumView,
  pendulumDecision,
  pendulumRank,
  pendulumTarget,
} from '../src/pendulum-strategy.mjs';
import { pendulumColumns, parsePendulumFile, pendulumService } from '../src/pendulum-data.mjs';
import { readFileSync } from 'node:fs';

const now = '2026-12-21T00:00:00Z',
  opt = 'OPTIMISTIC',
  pes = 'PESSIMISTIC';
function annual(year, values = [20, 4, 1, 30, 2, 40]) {
  return PENDULUM_FIELDS.map((f, i) => ({
    indicatorId: f.id,
    year,
    value: String(values[i]),
    unit: f.unit,
    source: 'Test',
    sourceRef: 'test/series',
    sourcePeriod: year + f.period,
    revision: 1,
    availableAt: Math.max(2026, year + 1) + '-01-02T00:00:00Z',
    availabilityBasis: 'PUBLISHED',
  }));
}
const sample = Array.from({ length: 15 }, (_, i) => {
  const k = i + 1;
  return annual(2010 + i, [10 + k, 2 + k / 10, (3 + k) / 10, 20 + k, (10 + k) / 10, 10 + 2 * k]);
})
  .flat()
  .concat(annual(2025, [24, 2.35, 0.8, 33, 2.15, 29]));
function results(rows = sample, time = now, end = 2025) {
  return calculateTimeline(buildSnapshot(rows, time), time, end);
}
test('T01–03: all 903 decisions and invalid inputs', () => {
  assert.equal(pendulumSide(opt), 1);
  assert.equal(pendulumSide(pes), -1);
  assert.throws(() => pendulumSide(null));
  for (let n = 0; n <= 300; n++) {
    assert.equal(pendulumDecision(n, null)[0], n / 3 >= 50 ? opt : pes);
    assert.equal(pendulumDecision(n, pes)[0], n / 3 >= 60 ? opt : pes);
    assert.equal(pendulumDecision(n, opt)[0], n / 3 <= 40 ? pes : opt);
  }
  assert.throws(() => pendulumDecision(301, null));
  assert.throws(() => pendulumDecision(150, 'unknown'));
  for (const fields of [
    PENDULUM_FIELDS.slice(1),
    PENDULUM_FIELDS.map((f) => ({ ...f, shares: 1 })),
    Array(6).fill(PENDULUM_FIELDS[0]),
  ]) {
    assert.throws(() => calculateTimeline(buildSnapshot([], now), now, 2025, fields));
  }
});
test('T04, T05, T12: exact ties, reversal, fixed history and 78-point example', () => {
  assert.throws(() => pendulumRank(2, Array(14).fill(1), true));
  assert.equal(pendulumRank(0, Array(15).fill(0), true).u, 15);
  assert.equal(pendulumRank(0, Array(15).fill(1), false).u, 30);
  assert.equal(pendulumRank(2, Array(15).fill(1), false).u, 0);
  assert.equal(pendulumRank(1, [...Array(9).fill(0), 1, 1, 1, 2, 2, 2], true).u, 21);
  const r = results().get(2025);
  assert.equal(r.score, 78);
  assert.equal(r.scoreNumerator, 234);
  assert.equal(r.marketState, opt);
  assert.deepEqual(
    r.details.map((d) => [d.lowerCount, d.equalCount]),
    [
      [13, 1],
      [3, 0],
      [4, 1],
      [12, 1],
      [11, 0],
      [9, 0],
    ],
  );
  assert.deepEqual(results([...annual(2009), ...sample, ...annual(2026)]).get(2025).details, r.details);
  const same = results(Array.from({ length: 16 }, (_, i) => annual(2010 + i)).flat()).get(2025);
  assert.equal(same.score, 50);
  assert.equal(same.marketState, opt);
  assert.equal(results().get(1998).dataStatus, 'WARMUP');
});
test('1999 uses exactly 1984–1998 and can be scored when all missing margin observations arrive', () => {
  const history = Array.from({ length: 16 }, (_, i) => annual(1984 + i)).flat();
  const partial = history.filter((r) => r.year >= 1997 || r.indicatorId !== 'P05');
  const gap = results(partial).get(1999);
  assert.equal(gap.dataStatus, 'HISTORY_GAP');
  assert.equal(gap.marketState, null);
  assert.equal(gap.score, null);
  assert.equal(gap.issues.length, 13);
  const filled = results(history).get(1999);
  assert.equal(filled.score, 50);
  assert.equal(filled.marketState, opt);
  assert.equal(filled.previousValidYear, null);
  assert.ok(filled.details.every((d) => d.windowStart === 1984 && d.windowEnd === 1998));
});
test('T06, T10, T13, T14: gaps propagate, fallback is explicit, state survives skipped years and recomputes', () => {
  const all = Array.from({ length: 33 }, (_, i) =>
    i === 15 ? annual(2019, [10, 5, 2, 20, 1, 30]) : annual(2004 + i),
  ).flat();
  const missing = all.filter((r) => r.year !== 2020 || r.indicatorId !== 'P06');
  const run = (rows) => results(rows, '2037-05-01T00:00:00Z', 2036);
  const t = run(missing);
  assert.equal(t.get(2019).marketState, pes);
  assert.equal(t.get(2020).dataStatus, 'PENDING');
  for (let y = 2021; y <= 2035; y++) {
    const r = t.get(y);
    assert.equal(r.dataStatus, 'HISTORY_GAP');
    for (const k of ['score', 'scoreNumerator', 'marketState', 'reason']) assert.equal(r[k], null);
    assert.deepEqual(r.details, []);
  }
  const both = results(missing.filter((r) => r.year !== 2025 || r.indicatorId !== 'P01')).get(2025);
  assert.equal(both.dataStatus, 'PENDING');
  assert.equal(both.issues.length, 2);
  const fallback = getPendulumView(t, 2025, 'latest');
  assert.ok(fallback.isFallback);
  assert.equal(fallback.displayed.year, 2019);
  for (const y of [2025, 2022, 2024, 2025]) assert.equal(getPendulumView(t, y).displayed, null);
  assert.equal(t.get(2036).previousValidYear, 2019);
  assert.equal(t.get(2036).score, 50);
  assert.equal(t.get(2036).marketState, pes);
  const filled = run(all);
  assert.equal(filled.get(2036).previousValidYear, 2035);
  assert.deepEqual(filled, run(all));
});
test('T07: decimal half-up, signed yields, component periods, units, zeroes and denominator', () => {
  const cell = (i, patch) => buildSnapshot([{ ...annual(2025)[i - 1], ...patch }], now).selected.get('2025P0' + i);
  assert.equal(cell(2, { value: '-0.123456785' }).key, -12345679);
  assert.equal(cell(2, { value: '0.1234567849' }).key, 12345678);
  assert.equal(cell(3, { value: '0' }).key, 0);
  assert.equal(cell(6, { value: '0' }).key, 0);
  for (const value of ['-1', '101', 'NaN', 'Infinity', ' ', '—']) assert.ok(cell(6, { value }).code);
  assert.equal(cell(1, { value: '0' }).code, 'INVALID_RANGE');
  assert.equal(cell(2, { unit: 'MULTIPLE' }).code, 'INVALID_UNIT');
  const part = (key, value, unit = 'PERCENT', sourcePeriod = '2025-12') => ({
    key,
    value,
    unit,
    sourcePeriod,
    availableAt: now,
  });
  const baa = part('BAA', '6.00'),
    aaa = part('AAA', '5.20');
  assert.equal(cell(3, { components: [baa] }).code, 'MISSING_COMPONENT');
  assert.equal(cell(3, { value: '0.80', components: [baa, aaa] }).key, 80000000);
  assert.equal(
    cell(3, { value: '0.80', components: [baa, { ...aaa, sourcePeriod: '2024-12' }] }).code,
    'INVALID_PERIOD',
  );
  const debit = part('debit', '800000', 'MILLION_USD'),
    cap = part('cap', '40000000000000', 'USD', '2025');
  assert.equal(cell(5, { components: [debit, cap] }).key, 200000000);
  assert.equal(cell(5, { components: [debit, { ...cap, value: '0' }] }).code, 'INVALID_RANGE');
});
test('T08, T09, T15: exact cutoff, New York year end, correction, withdrawal, conflict and lookahead', () => {
  const stamp = '2026-03-10T14:00:00Z',
    earlier = '2026-03-10T13:59:59Z';
  const rows = sample.map((r) => (r.year === 2025 && r.indicatorId === 'P04' ? { ...r, availableAt: stamp } : r));
  assert.equal(results(rows, earlier).get(2025).dataStatus, 'PENDING');
  assert.equal(results(rows, stamp).get(2025).score, 78);
  const changed = { ...rows.at(-1), availableAt: now, value: '0' };
  const versions = [...rows, changed];
  assert.deepEqual(results(versions, stamp), results(rows, stamp));
  assert.ok(results(versions).get(2025).score < 78);
  assert.equal(results([...versions, { ...changed, value: '2' }]).get(2025).dataStatus, 'INVALID');
  assert.equal(
    results([...versions, { ...changed, revision: 2, withdrawn: true }]).get(2025).issues[0].code,
    'WITHDRAWN',
  );
  assert.equal(results([...versions, { ...changed, revision: 2, ytd: true }]).get(2025).dataStatus, 'INVALID');
  const premature = sample.map((row) =>
    row.year === 2025 && row.indicatorId === 'P01' ? { ...row, availableAt: '2025-12-29T15:00:00Z' } : row,
  );
  assert.equal(results(premature).get(2025).dataStatus, 'INVALID');
  assert.equal(pendulumTarget('2026-01-01T04:59:59Z'), 2024);
  assert.equal(pendulumTarget('2026-01-01T05:00:00Z'), 2025);
  assert.equal(results(sample, now, 2026).get(2026).dataStatus, 'YEAR_OPEN');
});
test('Local CSV and JSON preserve provenance, first-seen and publication boundary', () => {
  const row = annual(2025)[0];
  const csv = pendulumColumns + '\nP01,2025,24,MULTIPLE,"Shiller, CAPE",2025-12,,FIRST_SEEN,1,source';
  assert.equal(parsePendulumFile(csv, now)[0].availableAt, now);
  assert.equal(
    parsePendulumFile(JSON.stringify([{ ...row, availableAt: '2026-03-10' }]), now)[0].availableAt,
    '2026-03-11T04:00:00.000Z',
  );
  assert.throws(() => parsePendulumFile(JSON.stringify([{ ...row, source: 'DEMO' }]), now));
  assert.throws(() => parsePendulumFile(JSON.stringify([{ ...row, unit: 'USD' }]), now));
});
test('T11: read errors preserve cached publication and no data has no fallback', async () => {
  const store = new Map();
  const service = pendulumService(
    { localStorage: { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) } },
    { observations: sample, checkedAt: now },
    async () => {
      throw Error('offline');
    },
  );
  const a = service.query();
  await service.refresh(true);
  assert.equal(a, service.query());
  assert.match(service.warning, /失败/);
  assert.equal(getPendulumView(results([]), 2025, 'latest').isFallback, false);
});
test('Current real source vintages are traceable and never visible before first seen', () => {
  const data = JSON.parse(readFileSync(new URL('../data/市场总览/market-pendulum.json', import.meta.url), 'utf8'));
  const t = results(data.observations, data.checkedAt);
  for (let y = 1999; y < 2012; y++) {
    const early = t.get(y);
    assert.equal(early.dataStatus, 'HISTORY_GAP');
    assert.equal(early.issues.length, 2012 - y);
    assert.ok(early.issues.every((issue) => issue.indicatorId === 'P05' && issue.year < 1997));
    assert.equal(early.marketState, null);
  }
  const original = results(
    data.observations.filter((r) => r.year >= 1997),
    data.checkedAt,
  );
  for (let y = 2012; y <= 2025; y++) {
    assert.equal(t.get(y).dataStatus, 'READY');
    assert.equal(t.get(y).scoreNumerator, original.get(y).scoreNumerator);
    assert.equal(t.get(y).marketState, original.get(y).marketState);
  }
  assert.equal(t.get(2012).previousValidYear, null);
  assert.equal(t.get(2025).dataStatus, 'READY');
  assert.equal(results(data.observations, '2026-01-15T00:00:00Z').get(2025).marketState, null);
});

import { pendulumExperimentDefaults, runPendulumExperiment, validatePendulumExperiment } from '../src/pendulum-strategy.mjs';

test('experiment defaults match every V1.1 score and state without borrowing later releases', () => {
  const { observations, checkedAt } = JSON.parse(readFileSync(new URL('../data/市场总览/market-pendulum.json', import.meta.url)));
  const defaults = pendulumExperimentDefaults(2025);
  const rows = runPendulumExperiment(observations, defaults, checkedAt);
  assert.equal(rows.length, 27);
  for (const { trial, reference } of rows) {
    assert.notEqual(trial.strategyVersion, reference.strategyVersion);
    for (const key of ['score', 'marketState', 'dataStatus', 'previousValidYear', 'details'])
      assert.deepEqual(trial[key], reference[key]);
  }
  assert.equal(rows.filter(r => r.trial.marketState).length, 14);
  const vintage = runPendulumExperiment(observations, { ...defaults, mode: 'vintage' }, checkedAt);
  assert.deepEqual(vintage.filter(r => r.trial.marketState).map(r => r.year), [2025]);
  assert.equal(vintage.at(-1).cutoff, new Date(checkedAt).toISOString());
  assert.equal(vintage.at(-2).cutoff, '2026-01-01T04:59:59.999Z');
  const shorter = runPendulumExperiment(observations, { ...defaults, windowSize: 10 }, checkedAt);
  assert.equal(shorter.find(r => r.trial.marketState).year, 2007);
  const sliced = runPendulumExperiment(observations, { ...defaults, start: 2022, end: 2022 }, checkedAt);
  assert.equal(sliced[0].trial.marketState, opt);
  assert.equal(sliced[0].trial.previousValidYear, 2021);
  assert.ok(sliced[0].trial.score < 50);
});

test('point-in-time comparison excludes a later revision even if latest ranking reverses', () => {
  const config = { ...pendulumExperimentDefaults(2024), start: 2024, windowSize: 1, weights: [100, 0, 0, 0, 0, 0] };
  const rows = [
    { ...annual(2023, [20])[0], availableAt: '2024-02-01T00:00:00Z' },
    { ...annual(2024, [25])[0], availableAt: '2026-01-01T04:59:59.999Z' },
    { ...annual(2024, [15])[0], availableAt: '2026-01-01T05:00:00Z', revision: 2 },
  ];
  const run = (overrides) => runPendulumExperiment(rows, { ...config, ...overrides }, now)[0];
  assert.equal(run({}).trial.score, 0);
  assert.equal(run({}).reference.marketState, null);
  assert.equal(run({ mode: 'vintage' }).trial.score, 100);
  assert.equal(run({ signs: [-1, -1, -1, 1, 1, 1] }).trial.score, 100);
  assert.equal(run({ windowSize: 2 }).trial.marketState, null);
});

test('custom thresholds compare exact scores inclusively, retaining state across a gap', () => {
  const cape = [10, 20, 25, 20, 10, 8, 20, 26].map((x, i) => annual(2018 + i, [x])[0]);
  const config = { ...pendulumExperimentDefaults(2025), start: 2020, windowSize: 2,
    initial: 50, low: 25, high: 75, weights: [100, 0, 0, 0, 0, 0] };
  const rows = runPendulumExperiment(cape, config, now);
  assert.equal(rows[1].trial.score, 25);
  assert.equal(rows[1].trial.marketState, pes);
  assert.equal(runPendulumExperiment(cape, { ...config, low: 24 }, now)[1].trial.marketState, opt);
  const gap = runPendulumExperiment(cape.filter(r => r.year !== 2022), config, now);
  assert.equal(gap.at(-1).trial.previousValidYear, 2021);
  assert.equal(gap.at(-1).trial.marketState, opt);
  assert.equal(gap.at(-2).trial.marketState, null);
  const neutral = cape.map(r => ({ ...r, value: '20' }));
  assert.equal(runPendulumExperiment(neutral, { ...config, initial: 51 }, now)[0].trial.marketState, pes);
  assert.equal(runPendulumExperiment(neutral, config, now)[0].trial.marketState, opt);
});

test('experiment rejects malformed weights, boundaries, directions and unavailable years', () => {
  const config = pendulumExperimentDefaults(2025);
  for (const patch of [{ low: 50 }, { initial: 60 }, { high: 101 }, { start: 1998 }, { end: 2026 },
    { windowSize: 0 }, { windowSize: 5.1 }, { mode: 'future' }, { weights: [20, 20, 20, 20, 20, 1] },
    { signs: [1, 1, 1, 1, 1, 0] }, { extra: 1 }])
    assert.throws(() => validatePendulumExperiment({ ...config, ...patch }, 2025));
});
