import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  P2_FIELDS,
  P2_STATES,
  p2Aggregate,
  p2Points,
  p2Defaults,
  p2ImportRow,
  p2Micro,
  p2Snapshot,
  p2Timeline,
  calculateP2,
  validateP2,
} from '../src/pendulum-v2.mjs';
import { pendulumAngle, pendulumSide } from '../src/pendulum.mjs';
import { pendulumRecords } from '../src/pendulum-data.mjs';

const now = '2026-12-22T07:00:00Z';
const scores = (r, e) => Object.fromEntries(P2_FIELDS.map((f) => [f.id, 3 * (f.group[0] === 'R' ? r : e)]));
test('27 unique fields with separate axes, strict weight checks and conditional rules', () => {
  assert.equal(new Set(P2_FIELDS.map((f) => f.id)).size, 27);
  for (const [k, size] of Object.entries({ R01: 8, R02: 6, E01: 8, E02: 5, '+': 18, '-': 6, C: 2, T: 1 }))
    assert.equal(P2_FIELDS.filter((x) => x.group === k || x.rule === k).length, size);
  const c = validateP2(p2Defaults(2025));
  assert.deepEqual(P2_FIELDS.filter(f => f.group === 'E01').map(f => f.weight), [11,9,7,7,6,5,7,8]);
  assert.ok(!('E01-A09' in c.items));
  assert.throws(() => validateP2({ ...c, items: { ...c.items, 'E01-A09': {weight: 0, rule: '+'} } }), /27 项指标/);
  c.items['R01-A01'].weight++;
  assert.throws(() => validateP2(c), /合计/);
  assert.equal(calculateP2(p2Snapshot([], [], now), 2025, c).dataStatus, 'INVALID');
  for (const [x, g, n] of [
    [0, 3, 25],
    [4, 1, 25],
    [3, 1, 75],
    [1, 1, 75],
    [2, 0, 50],
    [3.1, -1, 25],
    [3.1, 1, 50],
  ])
    assert.equal(p2Points('C', x, [], g), n * 3);
  assert.equal(p2Points('T', 2.3, [], 1, 1.8), 75);
  assert.equal(p2Points('T', 1.8, [], 1, 2.3), 225);
  assert.equal(p2Points('T', 1.8, [], 0, 2.3), 75);
  assert.equal(p2Points('T', 2.3, [], 1, 2.1), 150);
  assert.equal(p2Points('T', 1.8, [], null, 2.3), null);
  assert.equal(p2Micro('-1.0000005'), -1000001);
});
test('16-year synthetic reference example yields 62.25, 37.75 without any real observations', () => {
  const s = p2Snapshot([], [], now);
  for (const d of P2_FIELDS) {
    const v = d.rule === 'C' ? (d.id[0] === 'R' ? 2 : 4) : 10;
    const high = (d.id[0] === 'R') === (d.rule === '+');
    for (let i = 0; i < 16; i++) {
      const value = i === 15 || d.group.endsWith('02') ? v : i < 9 ? (high ? 9 : 11) : i < 12 ? 10 : high ? 11 : 9;
      s.cells.set(2009 + i + d.id, { value, row: {} });
    }
  }
  const r = calculateP2(s, 2024);
  assert.deepEqual(
    [r.R.score, r.E.score, r.marketState, r.dataStatus],
    [62.25, 37.75, 'OPTIMISM_FALTERING', 'COMPLETE'],
  );
  assert.deepEqual(r.details.map((x) => x.pointsX3).slice(0, 7), [210, 210, 210, 210, 210, 225, 210]);
  assert.equal(calculateP2(s, 2026).dataStatus, 'YEAR_OPEN');
  assert.equal(calculateP2(s, 2020).details.find((x) => x.id === 'E01-A07').pointsX3, null);
});
test('four distinct angles, equality high, missing bounds and minimum coverage', () => {
  for (const [r, e, l, a] of [
    [70, 70, '乐观强化', 54],
    [70, 30, '乐观动摇', -18],
    [30, 30, '悲观强化', -54],
    [30, 70, '悲观修复', 18],
    [50, 50, '乐观强化', 54],
  ]) {
    const x = p2Aggregate(scores(r, e));
    assert.deepEqual(P2_STATES[x.marketState], [l, a]);
    assert.equal(pendulumAngle(2, 0, pendulumSide(x.marketState)), a);
  }
  for (const id of ['R01-A05', 'E01-A05']) {
    const s = scores(50, 50);
    s[id] = 149;
    assert.equal(p2Aggregate(s)[id[0]].high, false);
  }
  const bounded = scores(70, 30);
  delete bounded['E02-A05'];
  const x = p2Aggregate(bounded);
  assert.deepEqual([x.E.lower, x.E.upper, x.E.score, x.dataStatus], [27, 37, null, 'BOUNDED']);
  const s = scores(50, 50);
  delete s['R02-A04'];
  s['R02-A01'] = 0;
  assert.equal(p2Aggregate(s).R.upper, 50);
  assert.equal(p2Aggregate(s).marketState, null);
  s['R02-A01'] = 300;
  assert.equal(p2Aggregate(s).R.high, true);
  delete s['R02-A02'];
  delete s['R02-A06'];
  delete s['R02-A03'];
  assert.equal(p2Aggregate(s).R.enough, false);
  assert.equal(p2Aggregate({}).marketState, null);
});
const row = {
  year: 2025,
  source: 'NDX',
  sourceRef: 'report',
  indicatorId: 'R01-A08',
  sourcePeriod: '2025-Q4',
  unit: 'PERCENT',
  revision: 1,
  availableAt: '2026-02-10T12:00:00Z',
  availabilityBasis: 'PUBLISHED',
  methodId: 'NDX-USD-GAAP',
  actual: -5,
  base: 10,
};
test('EPS ratios, negative bases, NTM target and retired indicator, invalid month and units', () => {
  assert.equal(p2ImportRow(row).value, '-150.000000');
  assert.equal(p2ImportRow({ ...row, base: 0 }).value, null);
  const next = {
    ...row,
    indicatorId: 'E01-A08',
    sourcePeriod: '2025-12-29',
    ntm: 110,
    ltm: 100,
    forecastTarget: 'NTM',
  };
  assert.equal(p2ImportRow(next).value, '10.000000');
  assert.throws(() => p2ImportRow({ ...next, indicatorId: 'E01-A09' }), /指标编号/);
  for (const r of [
    { ...next, forecastTarget: 2026 },
    { ...next, sourcePeriod: '2025-10-01' },
    { ...row, unit: 'USD' },
    { ...row, sourcePeriod: '2025-Q3' },
  ])
    assert.throws(() => p2ImportRow(r));
  const dated = pendulumRecords(JSON.stringify([{ ...row, availableAt: '2026-07-01' }]), now);
  assert.equal(dated[0].availableAt, '2026-07-02T04:00:00.000Z');
});
test('revision, time travel, invalid inputs, open year and first-seen cutoffs', () => {
  const a = p2ImportRow(row),
    b = { ...a, value: '12', availableAt: '2026-05-01T00:00:00Z', revision: 2 };
  const cutoff = '2026-03-01T00:00:00Z';
  assert.equal(p2Snapshot([a, b], [], cutoff).inputSnapshotId, p2Snapshot([a], [], cutoff).inputSnapshotId);
  assert.equal(p2Snapshot([b, a], [], now).cells.get('2025R01-A08').value, 12);
  for (const obs of [[a, { ...a, value: 1 }], [{ ...a, unit: 'USD' }]])
    assert.equal(calculateP2(p2Snapshot(obs, [], now), 2025).dataStatus, 'INVALID');
  const v = p2Timeline([{ ...a, availableAt: '2026-01-01T05:00:00Z' }], [], now, {
    ...p2Defaults(2025),
    mode: 'vintage',
    start: 2025,
  });
  assert.equal(v.get(2025).details[7].rawValue, null);
  assert.equal(v.get(2025).dataStatus, 'INSUFFICIENT');
});
test('Nasdaq February scorecard is a dated Q4 reference, never a scored or substituted EPS value', () => {
  const rows = JSON.parse(readFileSync(new URL('../data/市场总览/market-pendulum-v2.json', import.meta.url))).observations;
  const report = rows.find(r => r.indicatorId === 'R01-A08' && r.year === 2025 && r.partial);
  assert.equal(report.sourceRef, 'https://www.nasdaq.com/articles/global-indexes/index-monthly-scorecard-february-2026');
  assert.equal(report.inputs.reportedGrowth, 17.2);
  assert.equal(report.inputs.reportedCompanies, 95);
  assert.equal(report.sourcePeriod, '2025-Q4');
  const key = '2025R01-A08';
  assert.ok(!p2Snapshot([report], [], '2026-03-05T11:41:59Z').cells.has(key));
  const published = p2Snapshot([report], [], '2026-03-05T11:42:00Z');
  assert.equal(published.cells.get(key).value, null);
  const detail = calculateP2(published, 2025).details.find(d => d.id === report.indicatorId);
  assert.match(detail.reason, /95\/100/);
  assert.equal(detail.pointsX3, null);
  assert.equal(detail.contribution, null);
  const full = p2ImportRow(row);
  for (const input of [[full, report], [report, full]]) {
    assert.equal(p2Snapshot(input, [], now).cells.get(key).value, -150);
  }
  const result = input => calculateP2(p2Snapshot(input, [], now), 2025);
  assert.deepEqual(result(rows).R, result(rows.filter(r => r !== report)).R);
});
test('archived real data at first ingestion, history independent of selection order', () => {
  const load = (k) =>
    JSON.parse(readFileSync(new URL('../data/市场总览/market-pendulum' + k + '.json', import.meta.url))).observations;
  const s = p2Snapshot(load('-v2'), load(''), now);
  const t = calculateP2(s, 2025);
  assert.deepEqual(t.missing, ['R01-A08', 'E01-A08', 'E02-A01', 'E02-A02']);
  assert.deepEqual([t.R.coverage, t.E.coverage, t.E.high, t.marketState], [90, 82, null, null]);
  assert.equal(calculateP2(s, 2021).marketState, 'OPTIMISM_STRENGTHENING');
  assert.equal(calculateP2(s, 2022).marketState, null);
  assert.deepEqual(calculateP2(s, 2025).R, t.R);
});

test('NDX year-end pairs only enter after the backfill, leaving 2020 outside the window', () => {
  const load = (k) =>
    JSON.parse(readFileSync(new URL('../data/市场总览/market-pendulum' + k + '.json', import.meta.url))).observations;
  const rows = load('-v2'), legacy = load('');
  const before = p2Snapshot(rows, legacy, now);
  const after = p2Snapshot(rows, legacy, '2026-12-22T08:45:00Z');
  for (const year of [2011, 2013, 2014, 2017]) {
    const pe = after.cells.get(year + 'E02-A01');
    const spread = after.cells.get(year + 'E02-A02');
    assert.equal(before.cells.has(year + 'E02-A01'), false);
    assert.equal(before.cells.has(year + 'E02-A02'), false);
    assert.equal(pe.row.sourcePeriod, spread.row.sourcePeriod);
    assert.equal(pe.row.availabilityBasis, 'FIRST_SEEN');
    assert.equal(spread.value, Number((100 / pe.value - Number(spread.row.inputs.DGS10)).toFixed(6)));
  }
  const result = calculateP2(after, 2025);
  for (const id of ['E02-A01', 'E02-A02']) {
    const d = result.details.find(x => x.id === id);
    assert.deepEqual(d.missingYears, [2020]);
    assert.equal(d.pointsX3, null);
  }
  assert.equal(result.marketState, null);
});
