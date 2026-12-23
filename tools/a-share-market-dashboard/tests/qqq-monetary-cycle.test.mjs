import assert from 'node:assert/strict';
import test from 'node:test';
import {monetaryAssetAt, monetaryAssetPhaseAt, monetaryAssets, monetaryCycleData} from '../src/qqq-monetary-cycle.mjs';
import assetSnapshot from '../data/市场总览/fed-total-assets.json' with {type:'json'};
import policy from '../data/市场总览/fed-policy-target.json' with {type:'json'};
import index from '../data/市场总览/nasdaq100-daily-cache.json' with {type:'json'};

test('the initial target, effective dates and historic plateaus align with NDX sessions', () => {
  const model = monetaryCycleData(index.daily,policy,null,'2026-12-15');
  const point = date => model.points.find(p=>p.date===date);
  assert.equal(model.points[0].upper,4.25);
  assert.equal(model.points[0].type,'cut');
  assert.equal(point('2008-12-16').upper,.25);
  assert.equal(point('2015-12-16').type,'hold');
  assert.equal(point('2015-12-17').upper,.5);
  assert.equal(point('2016-05-03').type,'hike');
  assert.equal(point('2018-12-21').type,'hold');
  assert.equal(point('2020-03-16').upper,.25);
  assert.equal(point('2023-07-27').upper,5.5);
  assert.equal(point('2024-09-19').type,'cut');
  assert.deepEqual(model.cycles.slice(0,2).map(c=>[c.start,c.period.at(-1).date,
    (c.gain*100).toFixed(1),(c.drawdown*100).toFixed(1)]),[
    ['2015-12-17','2018-12-20','35.8','-18.5'],['2022-03-17','2023-07-27','9.5','-29.9']]);
});

test('newer rolling policy rows retain history, override duplicate dates and cap the ongoing period', () => {
  const prices = [100,120,90,110,125].map((close,i)=>({date:'2027-01-0'+(i+1),close}));
  const saved = {asOf:'2027-01-02',rows:[{date:'2026-12-01',upper:3},{date:'2027-01-01',upper:4}]};
  const feed = {status:'latest',data:{asOf:'2027-01-04',rows:[{date:'2027-01-01',upper:3.5},{date:'2027-01-03',upper:4}]}};
  const model = monetaryCycleData(prices,saved,feed,'2027-01-05');
  assert.equal(model.cached,false);
  assert.deepEqual(model.points.map(p=>p.upper),[3.5,3.5,4,4]);
  const [cycle] = model.cycles;
  assert.equal(cycle.open,true);
  assert.equal(cycle.drawdown,-.25);
  assert.ok(Math.abs(cycle.gain-.1)<1e-10);
  assert.equal(cycle.period.at(-1).date,'2027-01-04');
  assert.equal(monetaryCycleData(prices,saved,feed,'2027-01-02').points.at(-1).upper,4);
});

test('missing policy, missing prices and insufficient common sessions are not charted', () => {
  assert.equal(monetaryCycleData(index.daily,null,null,'2026-12-15'),null);
  assert.equal(monetaryCycleData([],policy,null,'2026-12-15'),null);
  assert.equal(monetaryCycleData([{date:'2022-03-17',close:1}],policy,null,'2026-12-15'),null);
});

test('Fed total assets retain the weekly observation date and convert billions to trillions', () => {
  const assets = monetaryAssets(assetSnapshot,null,'2026-12-15');
  assert.equal(assets.length,990);
  assert.equal(monetaryAssetAt(assets,'2007-12-25'),null);
  assert.equal(monetaryAssetAt(assets,'2008-01-02').trillions,.922187);
  const latest = monetaryAssetAt(assets,'2026-12-15');
  assert.equal(latest.date,'2026-12-09');
  assert.equal(latest.trillions,6.743107);
  assert.equal(monetaryAssetAt(assets,'2026-12-08').date,'2026-12-02');
});

test('only same-basis recent WALCL observations extend the saved series', () => {
  const id = 'L01-02', unit = '十亿美元', source = 'FRED · WALCL';
  const points = [{date:'2026-12-09',value:6000},{date:'2026-12-16',value:6800},
    {date:'2026-12-23',value:7000}];
  const observations = {rows:[{id,unit,source,points}]};
  const values = monetaryAssets(assetSnapshot,observations,'2026-12-16');
  assert.equal(values.length,991);
  assert.equal(monetaryAssetAt(values,'2026-12-15').trillions,6.743107);
  assert.deepEqual([values.at(-1).date, values.at(-1).trillions],['2026-12-16',6.8]);
  for (const incompatible of [{unit:'百万美元'},{source:'其他来源'}]) {
    const bad = {rows:[{id,unit,source,points,...incompatible}]};
    assert.equal(monetaryAssets(assetSnapshot,bad,'2026-12-16').at(-1).date,'2026-12-09');
  }
});

test('asset stages follow policy dates independently of interest rates', () => {
  for (const [date,type,label] of [
    ['2008-09-14','steady','前期'],
    ['2008-09-15','expansion','分阶段扩表'],
    ['2014-10-29','steady','规模维持'],
    ['2017-10-02','runoff','首轮缩表'],
    ['2019-08-01','steady','过渡'],
    ['2020-03-15','expansion','疫情期扩表'],
    ['2022-03-12','steady','过渡'],
    ['2022-06-01','runoff','第二轮缩表'],
    ['2025-12-01','steady','过渡'],
    ['2025-12-12','reserves','储备管理'],
  ]) {
    const phase = monetaryAssetPhaseAt(date);
    assert.equal(phase.type,type);
    assert.equal(phase.label,label);
  }
});
