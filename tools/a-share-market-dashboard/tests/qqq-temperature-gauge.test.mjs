import assert from 'node:assert/strict';
import test from 'node:test';
import {renderQqqTemperatureGauge} from '../src/qqq-temperature-gauge.mjs';

test('五档表盘按实际分界定位，两个端点均可显示', () => {
  const cuts = [1.5, 2, 3.8, 5];
  const cold = renderQqqTemperatureGauge(1, 0, cuts);
  const middle = renderQqqTemperatureGauge(2.9, 2, cuts);
  const hot = renderQqqTemperatureGauge(5, 4, cuts);
  assert.equal((cold.match(/<path /g) || []).length, 5);
  assert.match(cold, /x2="44.00" y2="102.00"/);
  assert.match(middle, /x2="112.00" y2="34.00"/);
  assert.match(middle, /2.90 · 平/);
  assert.match(hot, /x2="180.00" y2="102.00"/);
});

test('无读数时保留刻度并隐藏指针', () => {
  const gauge = renderQqqTemperatureGauge(null, null, [1.8, 2.6, 3.4, 4.2]);
  assert.match(gauge, /数据待齐/);
  assert.doesNotMatch(gauge, /<line|<circle/);
});
