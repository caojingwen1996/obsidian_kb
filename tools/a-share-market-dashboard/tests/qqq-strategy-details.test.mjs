import test from 'node:test';
import assert from 'node:assert/strict';
import { readQqqStrategyDetails } from '../src/qqq-strategy-details.mjs';

test('a new QQQ strategy starts blank and independent', () => {
  const draft = readQqqStrategyDetails(null);
  assert.deepEqual(draft, {buy:[], sell:[]});
  draft.buy.push({});
  assert.equal(readQqqStrategyDetails(null).buy.length, 0);
});
test('round trips independent rules, zero and negative thresholds and optional units', () => {
  const plan = {buy:[{condition:'买入条件',threshold:-3.5,unit:'%',units:2}],
    sell:[{condition:'条件一',threshold:0,unit:'点',units:null},{condition:'条件二',threshold:null,unit:'',units:1}],
    annualUnits:15,planNote:'按实际交易日期'};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)), plan);
});
test('rejects malformed saved data and invalid quantities', () => {
  const valid = {condition:'条件',threshold:0,unit:'%',units:1};
  const make = patch => JSON.stringify({...readQqqStrategyDetails(null),...patch});
  for (const patch of [{buy:{}},{buy:[{...valid,units:.5}]},{sell:[{...valid,condition:' '}]},
    {sell:[{...valid,threshold:null}]},{buy:[{...valid,threshold:'20'}]}]) assert.throws(() => readQqqStrategyDetails(make(patch)));
  assert.throws(() => readQqqStrategyDetails('invalid'));
});

test('reads saved buy thresholds from before and after the temperature selector', () => {
  const plan = readQqqStrategyDetails(null);
  plan.buyThresholds = {retracementCold:75, drawdownCold:39};
  const migrated = readQqqStrategyDetails(JSON.stringify(plan));
  assert.deepEqual(migrated.buyThresholds, {drawdownCold:39,rsiCrossBelow:39,maPeriod:250});
  plan.buyThresholds = {...migrated.buyThresholds,rsiCrossBelow:35};
  plan.buyThresholds.temperatureBand = '温';
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)), plan);
  plan.buyThresholds.temperatureBand = '未知';
  assert.throws(() => readQqqStrategyDetails(JSON.stringify(plan)));
});

test('增强方案分别保存仓位、买入门槛和可选的结构化卖出条件', () => {
  const base = readQqqStrategyDetails(null);
  const profile = {name:'回撤加仓',buyUnits:2.5,
    buyThresholds:{maPeriod:200,rsiCrossBelow:35,drawdownCold:30,temperatureBand:'冷'},
    sell:[{condition:'止盈',trigger:'gain',threshold:25,unit:'%',units:2}]};
  const plan = {...base,enhancementProfiles:[profile]};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)),plan);
  for (const patch of [{buyUnits:-1},{buyThresholds:{}},{sell:[{...profile.sell[0],trigger:'unexpected'}]}]) {
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...base,enhancementProfiles:[{...profile,...patch}]})));
  }
});
