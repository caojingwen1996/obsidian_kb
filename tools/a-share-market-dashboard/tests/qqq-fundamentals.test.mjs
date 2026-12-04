import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateQqqFundamentals, qqqFundamentalMetrics} from '../src/qqq-fundamentals.mjs';

const today = '2026-12-03';
function observations(hot) {
  return Object.fromEntries(qqqFundamentalMetrics.map(metric => {
    const high = hot !== Boolean(metric.inverse);
    return [metric.key,{value:high ? metric.cuts[3]+1 : metric.cuts[0]-1,date:today,source:'测试'}];
  }));
}
test('eight directions and weights produce both temperature extremes', () => {
  assert.deepEqual(qqqFundamentalMetrics.map(item=>item.weight),Array(8).fill(12.5));
  for (const hot of [true,false]) {
    const model = evaluateQqqFundamentals(observations(hot),{},today);
    assert.equal(model.coverage,100);
    assert.equal(model.score,hot ? 5 : 1);
  }
});
test('missing, future, stale and invalid inputs do not redistribute their weight', () => {
  const data = observations(false);
  delete data.revision;
  data.peRank.date = '2026-08-01';
  data.growth.date = '2026-12-04';
  data.spread.value = null;
  data.buffett.date = '2026-02-30';
  const model = evaluateQqqFundamentals(data,{},today);
  assert.equal(model.coverage,37.5); assert.equal(model.score,null);
  assert.match(model.rows[0].status,/过期/);
});
test('exact thresholds enter the higher numeric tier and custom thresholds persist in evaluation', () => {
  const data = observations(false);
  data.oas.value = 4;
  assert.equal(evaluateQqqFundamentals(data,{},today).score,1.25);
  assert.equal(evaluateQqqFundamentals(data,{oas:[5,6,7,8]},today).score,1);
  assert.equal(evaluateQqqFundamentals(data,{oas:[1,1,2,3]},today).score,null);
});

test('configured weights determine coverage and the weighted score', () => {
  const data = observations(false);
  data.oas.value = 6;
  delete data.revision;
  const weights = {peRank:25,spread:0,buffett:0,actualGrowth:0,realYield:0,growth:0,revision:0,oas:75};
  const model = evaluateQqqFundamentals(data,{weights},today);
  assert.equal(model.coverage,100);
  assert.equal(model.score,3.25);
  assert.equal(model.rows.at(-1).weight,75);
  delete data.oas;
  const partial = evaluateQqqFundamentals(data,{weights},today);
  assert.equal(partial.coverage,25);
  assert.equal(partial.score,null);
});
