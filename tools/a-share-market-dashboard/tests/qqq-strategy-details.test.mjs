import test from 'node:test';
import assert from 'node:assert/strict';
import { readQqqStrategyDetails, seedNdxSellProfiles, qqqEnhancementPlan, qqqEnhancementFile } from '../src/qqq-strategy-details.mjs';
import { ndxDefaultDrawdownBuyRule, ndxDefaultBuyCycle } from '../src/qqq-temperature.mjs';

test('四个止盈方案初始买入一致，可独立编辑，删除后不再生成', () => {
  const settings = {buyThresholds:ndxDefaultDrawdownBuyRule,buyCycle:ndxDefaultBuyCycle,sell:[]};
  const plan = seedNdxSellProfiles(readQqqStrategyDetails(null),settings);
  const profiles = plan.enhancementProfiles;
  assert.deepEqual([plan,...profiles].map(item=>item.sellRule.type),
    ['reclaim-high','fixed-return','recovery','trailing']);
  assert.equal(plan.enhancementName,'前高止盈');
  assert.ok(profiles.every(item=>item.buyCycle.frequency === 'cycle'));
  profiles[0].buyThresholds.unitsByTier[0] = 99;
  profiles[0].sellRule.gain = 22;
  assert.deepEqual(profiles[1].buyThresholds,settings.buyThresholds);
  assert.equal(profiles[1].sellRule.gain,15);
  profiles.pop();
  const saved = readQqqStrategyDetails(JSON.stringify(plan));
  assert.deepEqual(seedNdxSellProfiles(saved,settings),plan);
});

test('补齐止盈策略保留旧方案、已有参数和同名自定义规则', () => {
  const settings = {buyThresholds:ndxDefaultDrawdownBuyRule,buyCycle:ndxDefaultBuyCycle,sell:[],
    sellRule:{type:'recovery',gain:25,recovery:70,trail:4}};
  const custom = {...settings,name:'固定收益止盈'};
  const plan = {...settings,buy:[],enhancementName:'原有方案',enhancementProfiles:[custom]};
  const next = seedNdxSellProfiles(plan,settings);
  assert.equal(next.enhancementName,'原有方案');
  assert.equal(next.enhancementProfiles.length,5);
  assert.deepEqual(next.enhancementProfiles[0],custom);
  assert.equal(next.enhancementProfiles.find(item=>item.name === '固定收益止盈 2').sellRule.gain,25);
  assert.equal(next.enhancementProfiles.at(-1).sellRule.trail,4);
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(next)),next);
});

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
    buyCycle:{frequency:'cycle',reset:'enter-hot'},
    sell:[{condition:'止盈',trigger:'gain',threshold:25,unit:'%',units:2}]};
  const plan = {...base,enhancementProfiles:[profile]};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)),plan);
  for (const patch of [{buyUnits:-1},{buyThresholds:{}},{buyCycle:{frequency:'cycle',reset:['enter-hot','reclaim-high']}},
    {sell:[{...profile.sell[0],trigger:'unexpected'}]}]) {
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...base,enhancementProfiles:[{...profile,...patch}]})));
  }
});

test('当前和另存增强方案独立校验卖出参数，支持小数和完全修复', () => {
  const sellRule = {type:'trailing',gain:15.5,recovery:100,trail:4.5};
  const profile = {name:'测试',buyThresholds:{maPeriod:200,rsiCrossBelow:35,drawdownCold:30,temperatureBand:'冷'},sell:[],sellRule};
  const plan = {buy:[],sell:[],sellRule:{...sellRule,type:'fixed-return'},enhancementProfiles:[profile]};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)),plan);
  for (const patch of [{type:'unknown'},{gain:0},{gain:'15'},{recovery:101},{recovery:0},{trail:100},{trail:-1}]) {
    const invalid = {...sellRule,...patch};
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...plan,sellRule:invalid})));
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...plan,enhancementProfiles:[{...profile,sellRule:invalid}]})));
  }
});

test('不再接受均线偏离止盈，其他规则仍兼容旧文件', () => {
  const old = {type:'recovery',gain:15,recovery:80,trail:5,sellMaPeriod:60,sellMaDeviation:8.5};
  const read = sellRule=>readQqqStrategyDetails(JSON.stringify({buy:[],sell:[],sellRule})).sellRule;
  assert.deepEqual(read(old),old);
  assert.throws(()=>read({...old,type:'ma-deviation'}));
});

test('已有四档增强方案迁移为五档回撤，保留名称、周期和卖出配置', () => {
  const old = {type:'monthly-bollinger'};
  const strategy = {name:'旧四档',buyThresholds:old,buyCycle:{frequency:'cycle',reset:'enter-hot'},
    sell:[{condition:'止盈',threshold:20,unit:'%',units:1,trigger:'gain'}]};
  const state = readQqqStrategyDetails(JSON.stringify({buy:[],sell:[],buyThresholds:old,enhancementProfiles:[strategy]}));
  const expected = {type:'peak-drawdown',thresholds:[-20,-35,-50,-65,-80],unitsByTier:[1,1,1,1,1],tolerance:.5};
  assert.deepEqual(state.buyThresholds,expected);
  assert.deepEqual(state.enhancementProfiles,[{...strategy,buyThresholds:expected}]);
});

test('五档回撤和买入份数独立保存，允许小数和零份', () => {
  const rule = {type:'peak-drawdown',thresholds:[-15.5,-33,-40,-60,-79],unitsByTier:[1.4,.35,0,1.05,.75]};
  const plan = {buy:[],sell:[],buyThresholds:rule};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(plan)),plan);
  for (const patch of [{thresholds:[-15,-45,-40,-60,-79]},{thresholds:[-15,-30,-40,-60,-100]},
    {unitsByTier:[1,1,1,1,-1]},{unitsByTier:[1,1,1,1]},{unitsByTier:[1,1,1,1,'2']}]) {
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...plan,buyThresholds:{...rule,...patch}})));
  }
});

test('按原预算差换算现有方案的买入份数，保留自定义容差', () => {
  const rule = {type:'peak-drawdown',thresholds:[-20,-35,-50,-65,-80],remainingBudget:[72,65,41,20,5],tolerance:1.25};
  const plan = {buy:[],sell:[],buyThresholds:rule,enhancementProfiles:[{name:'旧预算方案',buyThresholds:rule,sell:[]}]};
  const saved = readQqqStrategyDetails(JSON.stringify(plan));
  const expected = {type:'peak-drawdown',thresholds:rule.thresholds,unitsByTier:[1.4,.35,1.2,1.05,.75],tolerance:1.25};
  assert.deepEqual(saved.buyThresholds,expected);
  assert.deepEqual(saved.enhancementProfiles[0].buyThresholds,expected);
  assert.throws(()=>readQqqStrategyDetails(JSON.stringify({...plan,buyThresholds:{...rule,remainingBudget:[80,50,60,20,0]}})));
});

test('增强方案可保存零或自定义容差，容差不得使实际触发回撤达到零', () => {
  const rule = {type:'peak-drawdown',thresholds:[-20,-35,-50,-65,-80],unitsByTier:[1,1,1,1,1]};
  for (const tolerance of [undefined,0,.8]) {
    const state = {buy:[],sell:[],buyThresholds:{...rule,tolerance}};
    const json = JSON.stringify(state);
    assert.deepEqual(readQqqStrategyDetails(json),JSON.parse(json));
  }
  for (const tolerance of [-.5,20,21,'0.5',null]) {
    assert.throws(()=>readQqqStrategyDetails(JSON.stringify({buy:[],sell:[],buyThresholds:{...rule,tolerance}})));
  }
  const old = {buy:[],sell:[],buyThresholds:{...rule,thresholds:[-.25,-35,-50,-65,-80]}};
  assert.deepEqual(readQqqStrategyDetails(JSON.stringify(old)),old);
});

test('增强策略 JSON 保存当前方案和独立参数，允许删除全部且不重新生成',()=>{
  const profile = {name:'前高',current:true,buyThresholds:ndxDefaultDrawdownBuyRule,buyCycle:ndxDefaultBuyCycle,sell:[]};
  const config = qqqEnhancementFile([profile,{...profile,name:'备用',current:false}]);
  const restored = qqqEnhancementPlan(config);
  assert.equal(restored.enhancementName,'前高');
  assert.equal(restored.enhancementProfiles.length,2);
  assert.equal(restored.sellRule.type,'reclaim-high');
  const empty = qqqEnhancementPlan(qqqEnhancementFile([]));
  assert.equal(empty.enhancementActive,false);
  assert.deepEqual(seedNdxSellProfiles(empty,profile).enhancementProfiles,[]);
  assert.throws(()=>qqqEnhancementPlan({...config,active:'未知'}));
  assert.throws(()=>qqqEnhancementPlan({...config,profiles:[config.profiles[0],config.profiles[0]]}));
});
