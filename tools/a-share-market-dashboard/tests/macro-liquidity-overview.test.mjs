import test from 'node:test';
import assert from 'node:assert/strict';
import {macroCardTrend, renderMacroLiquidityOverview} from '../src/macro-liquidity-risk.mjs';

function monthPair(before, value) {
  return {frequency: 'monthly', points: [{date: '2026-09-30', value: before}, {date: '2026-10-31', value}]};
}

test('six cards describe changes in their representative indicators', () => {
  const cases = [
    ['L01', 359.629, 359.055, '规模下降', 'down'],
    ['L02', 7.2, 7.1, '扩张放缓', 'down'],
    ['L03', 2000, -5000, '转为净回笼', 'down'],
    ['L04', -2000, -2000, '净回笼持平', 'flat'],
    ['L05', -43, 1045, '转为净投放', 'up'],
  ];
  for (const [id, before, value, label, direction] of cases) {
    assert.deepEqual(macroCardTrend(id, monthPair(before, value)), {label, direction});
  }
  const weekly = {frequency: 'weekly', points: [{date: '2026-11-25', value: 923.563}, {date: '2026-12-02', value: 944.665}]};
  assert.deepEqual(macroCardTrend('L06', weekly), {label: '余额上升', direction: 'up'});
});

test('negative growth and repayments use the correct direction, including zero', () => {
  assert.deepEqual(macroCardTrend('L02', monthPair(-3, -1)), {label: '收缩放缓', direction: 'up'});
  assert.deepEqual(macroCardTrend('L05', monthPair(-5, -8)), {label: '净回笼增加', direction: 'down'});
  assert.deepEqual(macroCardTrend('L04', monthPair(-8, -5)), {label: '净回笼减少', direction: 'up'});
  assert.deepEqual(macroCardTrend('L04', monthPair(-5, 0)), {label: '投放回笼相抵', direction: 'up'});
  assert.deepEqual(macroCardTrend('L02', monthPair(0, -1)), {label: '转为收缩', direction: 'down'});
});

test('missing or nonconsecutive observations have no directional arrow', () => {
  assert.deepEqual(macroCardTrend('L01', null), {label: '暂无读数'});
  const row = monthPair(1, 2);
  row.points[0].date = '2026-08-31';
  assert.deepEqual(macroCardTrend('L01', row), {label: '缺少上期读数'});
  assert.deepEqual(macroCardTrend('L06', {...row, frequency: 'weekly'}), {label: '缺少上期读数'});
});

test('overview names the six assessment goals and links to the monitoring dimensions', () => {
  const snapshot = {rows: [{id: 'L01-03', name: '广义货币供给', unit: '万亿元', ...monthPair(1, 0)}]};
  const html = renderMacroLiquidityOverview(snapshot);
  const goals = [...html.matchAll(/href="#macro-liquidity\/(L0[1-6])"[\s\S]*?class="macro-liquidity-card-title"[^>]*>([^<]+)/g)];
  assert.deepEqual(goals.map(([, id, goal]) => [id, goal]), [
    ['L01', '流动性充裕程度'], ['L02', '流动性扩张强度'], ['L03', '资金期限稳定性'],
    ['L04', '资金获取能力'], ['L05', '信用传导有效性'], ['L06', '流动性维持能力'],
  ]);
  assert.match(html, /宏观流动性综合评估[\s\S]*?待评估[\s\S]*?评分口径待定义/);
  assert.match(html, /<strong>0<\/strong><small>万亿元<\/small>/);
  assert.match(html, /暂无读数/);
});
