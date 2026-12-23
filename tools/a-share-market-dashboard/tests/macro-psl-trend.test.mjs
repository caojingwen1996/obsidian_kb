import assert from 'node:assert/strict';
import test from 'node:test';
import {renderPslTrend} from '../src/macro-liquidity-risk.mjs';

const series = (id, points) => ({
  id, unit: '亿元', frequency: 'monthly', name: id,
  points: points.map(([date, value]) => ({date, value})),
});

test('PSL aligns both axes by observed month and breaks lines at missing months', () => {
  const result = renderPslTrend([
    series('L05-01', [['2026-05-31', 0], ['2026-07-31', -5]]),
    series('L05-02', [['2026-05-31', 120], ['2026-06-30', 120], ['2026-07-31', 115]]),
  ]);
  const readout = JSON.parse(result.match(/data-chart-readout="([^"]+)"/)[1].replaceAll('&quot;', '"'));
  assert.equal((result.match(/class="psl-line"/g) || []).length, 3);
  assert.match(readout[0].label, /月度净投放　0 亿元/);
  assert.match(readout[1].label, /期末余额　120 亿元\n月度净投放　暂无数据/);
  assert.match(readout[2].label, /净投放　-5 亿元/);
});

test('PSL renders a usable empty or single-month chart', () => {
  assert.match(renderPslTrend([]), /暂无可用/);
  const result = renderPslTrend([series('L05-02', [['2026-05-31', 0]])]);
  assert.doesNotMatch(result, /NaN|Infinity/);
  assert.match(result, /净投放 · 暂无数据/);
});
