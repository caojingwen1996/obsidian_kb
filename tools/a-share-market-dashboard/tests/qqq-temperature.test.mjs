import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import { nasdaqTradingDay } from '../src/nasdaq-trading-calendar.mjs';
import { ndxDefaultDrawdownBuyRule } from '../src/qqq-temperature.mjs';
import { ndxDrawdownRounds } from '../src/ndx-enhancement-drawdown.mjs';
import { compareNdxEnhancements, ndxEnhancementPlans, ndxDefaultBuyCycle, ndxCurrentEnhancementSignals } from '../src/qqq-temperature.mjs';
import { ndxEnhancementMetrics, renderNdxEnhancementComparison, replayNdxComparison, renderDividendPriceRsiSvg, renderTemperatureHistory } from '../src/dividend-price-rsi.mjs';
import { ndxMonthEndTemperatures, ndxTemperatureMonthObservations, summarizeNdxTemperatureMonths, ndxTemperatureReplay, markNdxTradeDays, replayNdxEnhancement, migrateNdxTemperatureConfig, vxnHistoricalPercentiles, backtestNdxTemperature, calculateNdxTemperature, ndxTemperatureTechnicals, ndxTemperatureThresholdError, NDX_TEMPERATURE_DEFAULTS } from '../src/qqq-temperature.mjs';

const vxn = JSON.parse(readFileSync(new URL('../data/市场总览/vxn-daily.json', import.meta.url)));
const vxnRanks = vxnHistoricalPercentiles(vxn.daily);
const rows = [];
for (let stamp = Date.UTC(2025, 10, 1); stamp <= Date.UTC(2026, 10, 27); stamp += 86400000) {
  const date = new Date(stamp).toISOString().slice(0, 10);
  if (nasdaqTradingDay(date)) rows.push({date, close:100 + rows.length});
}

test('增强回撤买入同日保留全部跨档记录，达到门槛即触发且不跨缺失交易日推断', () => {
  const points = [100,81,80,20,20,100,64,63].map((close,i)=>({date:`2025-01-${String(i+2).padStart(2,'0')}`,close,gap:i===6}));
  markNdxTradeDays(points,ndxDefaultDrawdownBuyRule);
  assert.deepEqual(points[2].tradeSignal.buys.map(tier=>tier.threshold),[-20]);
  assert.deepEqual(points[3].tradeSignal.buys.map(tier=>tier.threshold),[-35,-50,-65,-80]);
  assert.equal(points[3].tradeSignal.buys.at(-1).units,1);
  for (const index of [0,1,4,5,6,7]) assert.equal(points[index].tradeSignal,undefined);
  assert.equal(replayNdxEnhancement(points).buys,2);
});

test('触发容差按百分点提前各档，取当日收盘确认且零容差按目标门槛触发', () => {
  const signals = tolerance => {
    const points = [100,80.51,80.5,80,65.5,65].map((close,i)=>({date:`2025-01-0${i+2}`,close}));
    markNdxTradeDays(points,{...ndxDefaultDrawdownBuyRule,tolerance});
    return points.flatMap((point,index)=>point.tradeSignal
      ? point.tradeSignal.buys.map(tier=>[index,tier.threshold,tier.actualThreshold,tier.triggerLabel]) : []);
  };
  assert.deepEqual(signals(.5),[[2,-20,-19.5,'回撤达到 −19.5%'],[4,-35,-34.5,'回撤达到 −34.5%']]);
  assert.deepEqual(signals(0),[[3,-20,-20,'回撤达到 −20%'],[5,-35,-35,'回撤达到 −35%']]);
});

const cycleHistory = closes => closes.map((close,i)=>({date:rows[i].date,close}));
const fixedPlan = {name:'固定收益',buyThresholds:ndxDefaultDrawdownBuyRule,buyCycle:ndxDefaultBuyCycle,
  sellRule:{type:'fixed-return',gain:15}};

test('同一轮下跌中，回本前重复下穿无效，回本后须再次下穿才买入',()=>{
  const points = cycleHistory([100,80,90,80,92,90,80,100]);
  const next = length=>ndxCurrentEnhancementSignals(points.slice(0,length),fixedPlan);
  assert.equal(next(3).nextBuy.threshold,-35);
  assert.equal(next(5).nextBuy.threshold,-20);
  assert.deepEqual(next(7).signals.map(s=>s.date),[1,4,6].map(i=>points[i].date));
  assert.equal(next(7).peakDate,points[0].date);
  assert.equal(next(7).open.length,1);
  const locked = markNdxTradeDays(points,fixedPlan.buyThresholds,null,fixedPlan.buyCycle,fixedPlan.sellRule);
  assert.equal(locked.size,0);
  const rounds = ndxDrawdownRounds(points);
  assert.equal(rounds.length,1);
  assert.deepEqual(rounds[0].buys.map(b=>b.day),[1,6]);
  const replay = replayNdxEnhancement(points,fixedPlan.sellRule);
  assert.equal(replay.buys,2);
  assert.equal(replay.sales,2);
  assert.equal(replay.rounds.length,2);
  assert.equal(replay.netPrincipal,0);
});

test('固定收益逐笔判断，第二档回本后再次下穿只买第二档，第一档继续锁定',()=>{
  const history = cycleHistory([100,80,60,85,60]);
  const plans = [fixedPlan,{...fixedPlan,name:'前高',sellRule:{type:'reclaim-high'}}];
  const options = {start:history[0].date,end:history.at(-1).date,unitYuan:100};
  for (const order of [plans,[...plans].reverse()]) {
    const result = compareNdxEnhancements(history,order,options);
    assert.deepEqual(result.map(c=>c.metrics.buys),order.map(p=>p===fixedPlan ? 3 : 2));
  }
  const locked = markNdxTradeDays(history,fixedPlan.buyThresholds,null,fixedPlan.buyCycle,fixedPlan.sellRule);
  assert.equal(locked.size,2);
  assert.deepEqual(history.at(-1).tradeSignal.buys.map(b=>b.threshold),[-35]);
  const replay = replayNdxEnhancement(history,fixedPlan.sellRule);
  assert.deepEqual(replay.rounds.map(lot=>lot.closed),[undefined,history[3].date,undefined]);
  assert.equal(replay.netPrincipal,2);
  assert.equal(replay.buys,3);
});

test('多策略收益图与表格对齐且不显示买点，回撤视角按各自完整交易信号展示',()=>{
  const history = cycleHistory([100,80,95,80,100,110]);
  const high = {...fixedPlan,name:'前高 <测试>',sellRule:{type:'reclaim-high'}};
  const empty = {...fixedPlan,name:'未触发',buyThresholds:{...fixedPlan.buyThresholds,unitsByTier:[0,1,0,0,0]}};
  const profiles = [fixedPlan,high,empty];
  const plans = ndxEnhancementPlans(history,profiles,{selected:high.name});
  const points = history.map(p=>({...p,tradeSignal:{referenceHigh:999}}));
  const replay = replayNdxComparison(points,plans,100);
  assert.equal(replay.buys,1);
  assert.equal(replay.points[3].tradeSignal,undefined);
  assert.deepEqual(replay.columns.map(c=>c.metrics.buys),[2,1,0]);
  for (const {index,values} of replay.series) {
    assert.equal(values.length,history.length);
    assert.equal(values.at(-1),replay.columns[index].metrics.rate ?? 0);
  }
  const shorter = replayNdxComparison(points.slice(2),plans,100);
  assert.equal(shorter.series[0].values[0],0);
  assert.deepEqual(shorter.columns.map(c=>c.metrics.buys),[1,0,0]);
  const data = {points,signals:[],signalProfile:'temperature',showEnhancementReturn:true,
    enhancementUnitYuan:100,enhancementPlans:plans,sellRule:high.sellRule};
  const svg = renderDividendPriceRsiSvg(data);
  assert.equal(svg.match(/data-ndx-series=/g).length,3);
  assert.equal(svg.match(/ndx-enhancement-return-axis/g).length,1);
  assert.match(svg,/左轴为增强策略累计收益率，右轴为指数点位/);
  const leftAxis = svg.match(/<g class="ndx-enhancement-return-axis"[^>]*>(.*?)<\/g>/s)[1];
  assert.match(leftAxis,/>收益率<\/text>.*%<\/text>/s);
  assert.ok([...leftAxis.matchAll(/<text x="(\d+)"/g)].every(([,x])=>Number(x)<54));
  assert.match(svg,/<text x="588" y="13">指数 \/ 点<\/text>/);
  assert.match(svg,/class="price-rsi-grid"\/><text x="588" [^>]*>\d+/);
  assert.doesNotMatch(svg,/data-trade-date|增强买入|本笔买入|ndx-enhancement-buy-marker/);
  assert.deepEqual(plans.map(plan=>ndxDrawdownRounds(points,plan.signalsByDate)[0].buys.map(buy=>buy.day)),[[1,3],[1],[]]);
  assert.match(svg,/固定收益　/);
  assert.match(svg,/前高 &lt;测试&gt;　/);
  assert.doesNotMatch(svg,/NaN|Infinity|<测试>/);
  const html=renderTemperatureHistory(history,{...data,key:'test'});
  assert.equal(html.match(/data-ndx-line=/g).length,3);
  assert.match(html,/累计收益率（左轴）/);
  assert.match(html,/前高 &lt;测试&gt;<\/span>/);
  assert.doesNotMatch(html,/买点|data-ndx-buy-signals|ndx-buy-swatch/);
});

test('移动止盈持仓跨前高仍锁定，卖光亏损后等再次收复前高解锁',()=>{
  const rule = {...ndxDefaultDrawdownBuyRule,unitsByTier:[1,0,0,0,0]};
  const sellRule = {type:'trailing',trail:5};
  const profile = {...fixedPlan,buyThresholds:rule,sellRule};
  const points = cycleHistory([100,80,100,60,90,80,100,80]);
  assert.match(ndxCurrentEnhancementSignals(points.slice(0,6),profile).nextBuy.note,/收复前高/);
  markNdxTradeDays(points,rule,null,ndxDefaultBuyCycle,sellRule);
  assert.deepEqual(points.flatMap((p,i)=>p.tradeSignal ? [i] : []),[1,7]);
  const metrics = ndxEnhancementMetrics(replayNdxEnhancement(points,sellRule),100);
  assert.equal(metrics.completed,0);
  assert.equal(metrics.recovered,75);
  assert.equal(metrics.rounds,2);
  const trailing = cycleHistory([100,80,110,85,95,85]);
  markNdxTradeDays(trailing,rule,null,ndxDefaultBuyCycle,sellRule);
  assert.deepEqual(trailing.flatMap((p,i)=>p.tradeSignal ? [i] : []),[1,5]);
});

test('移动止盈卖出当天只允许尚未锁定的其他档位买入',()=>{
  const points = cycleHistory([100,80,100,60,90,60,100,60]);
  const rule = {type:'trailing',trail:5};
  markNdxTradeDays(points,ndxDefaultDrawdownBuyRule,null,ndxDefaultBuyCycle,rule);
  assert.deepEqual(points.flatMap((point,i)=>point.tradeSignal
    ? [[i,point.tradeSignal.buys.map(b=>b.threshold)]] : []),[[1,[-20]],[3,[-35]],[7,[-20]]]);
});

test('固定收益的区间回测按每笔实际买入价独立回本，区间外持仓不计入回款',()=>{
  const history = cycleHistory([100,80,60,70,60,80,60]);
  const {buyThresholds,buyCycle,sellRule} = fixedPlan;
  markNdxTradeDays(history,buyThresholds,null,buyCycle,sellRule);
  assert.deepEqual(history.flatMap((p,i)=>p.tradeSignal ? [i] : []),[1,2,4,6]);
  const window = replayNdxEnhancement(history.slice(2),sellRule);
  assert.equal(window.recoveredUnits,2);
  assert.equal(window.netPrincipal,1);
  assert.deepEqual(window.points.filter(p=>p.tradeSignal).map(p=>p.date),[2,4,6].map(i=>history[i].date));
  const [column] = compareNdxEnhancements(history,[fixedPlan],{start:history[2].date,end:history.at(-1).date,unitYuan:100});
  assert.equal(column.metrics.buys,window.buys);
});

test('前高止盈在收复历史前高后解锁，热区重置独立生效', () => {
  const dates = ['2021-01-04','2024-01-02','2024-01-03','2024-01-04','2024-01-05','2024-01-08','2024-01-09','2024-01-10'];
  const prices = [100,87,79,90,79,100,80,78];
  const signals = reset => {
    const points = prices.map((close,index)=>({date:dates[index],close,band:index===3 ? 4 : 2}));
    markNdxTradeDays(points,ndxDefaultDrawdownBuyRule,undefined,{frequency:'cycle',reset});
    return points.flatMap((point,index)=>point.tradeSignal ? [index] : []);
  };
  assert.deepEqual(signals('reclaim-high'),[2,6]);
  assert.deepEqual(signals('enter-hot'),[2,4]);
});

test('调整各档份数会影响回测权重，同日买入仍只计一笔', () => {
  const rule = {...ndxDefaultDrawdownBuyRule,thresholds:[-15,-22,-35,-65,-80],unitsByTier:[.5,.5,2,1,1]};
  const points = [100,84,64,80].map((close,i)=>({date:`2025-01-0${i+2}`,close}));
  markNdxTradeDays(points,rule);
  assert.deepEqual(points[2].tradeSignal.buys.map(tier=>tier.threshold),[-22,-35]);
  const replay = replayNdxEnhancement(points);
  assert.equal(replay.buys,2);
  assert.equal(replay.boughtUnits,2.5);
  assert.ok(Math.abs(replay.points.at(-1).enhancementReturn - (80 * (10/84 + 40/64) / 50 - 1)) < 1e-10);
});

test('设为零份的回撤档不计成交，同日按最深的有效档买入', () => {
  const rule = {...ndxDefaultDrawdownBuyRule,unitsByTier:[.75,0,0,2,0]};
  const points = [{close:100},{close:45},{close:16}];
  markNdxTradeDays(points,rule);
  assert.deepEqual(points[1].tradeSignal.buys.map(tier=>tier.threshold),[-20]);
  assert.deepEqual(points[2].tradeSignal.buys.map(tier=>tier.threshold),[-65]);
  const result = replayNdxEnhancement(points);
  assert.equal(result.buys,2);
  assert.equal(result.boughtUnits,2.75);
});

test('NDX temperature uses same-date VXN and a provisional monthly Wilder RSI(6)', () => {
  const latest = rows.at(-1).date;
  const {date, rsi, vxnPercentile} = ndxTemperatureTechnicals(rows, undefined, vxnRanks);
  assert.equal(date, latest);
  assert.equal(vxnPercentile, vxnRanks.get(latest));
  assert.ok(vxnPercentile > 0);
  assert.equal(rsi, 100);
  const october = rows.findLast(row => row.date < '2026-11-01').close;
  const throughOctober = rows.filter(row => row.date < '2026-11-01');
  const corrected = {...rows.at(-1), close:october - 40};
  const full = ndxTemperatureTechnicals([...rows.slice(0,-1), corrected]).rsi;
  assert.equal(full, ndxTemperatureTechnicals([...throughOctober, corrected]).rsi);
  assert.ok(full > 0 && full < 100);
});

test('missing closes and insufficient history remain unscored', () => {
  assert.equal(ndxTemperatureTechnicals(rows.filter(row => row.date !== '2026-10-30')).rsi, null);
  assert.equal(ndxTemperatureTechnicals(rows, undefined, new Map([[rows.at(-2).date, 50]])).vxnPercentile, null);
  assert.deepEqual(ndxTemperatureTechnicals([]), {date:null, rsi:null, peak:null, peakDrawdown:null, threeYearPeak:null, threeYearDrawdown:null, ma200Percentile:null, vxnPercentile:null});
});

test('VXN expanding rank counts ties, skips missing closes and never uses later data', () => {
  const series = rows.slice(0,255).map(({date},i)=>[date,i+1]);
  series[252][1] = 126;
  series[253][1] = null;
  const ranks = vxnHistoricalPercentiles([...series].reverse());
  assert.equal(ranks.has(series[250][0]),false);
  assert.equal(ranks.get(series[251][0]),100);
  assert.equal(ranks.get(series[252][0]),127/253*100);
  assert.equal(ranks.has(series[253][0]),false);
  assert.deepEqual([...ranks].slice(0,2),[...vxnHistoricalPercentiles(series.slice(0,253))]);
  const config = {...NDX_TEMPERATURE_DEFAULTS,weights:{vxnPercentile:100}};
  for (const [value,score] of [[100,1],[95,1],[94.9,2],[75,2],[74.9,3],[25,3],[24.9,4],[5,4],[4.9,5],[0,5]]) {
    assert.equal(calculateNdxTemperature({vxnPercentile:value},null,{},config).score,score);
  }
});

test('migration transfers the legacy MA weight and discards its incompatible thresholds', () => {
  const old = {maPeriod:17, maTimeframe:'week', deviation:[-10,-5,2,9],rsi:[20,30,40,50],
    weights:{rsi:25,deviation:15,peakDrawdown:50,ma200Percentile:10}};
  const next = migrateNdxTemperatureConfig(old);
  assert.equal(ndxTemperatureThresholdError(next),'');
  assert.deepEqual(next.weights,{rsi:25,vxnPercentile:15,peakDrawdown:50,threeYearDrawdown:0,ma200Percentile:10});
  assert.deepEqual(next.vxnPercentile,[95,75,25,5]);
  assert.deepEqual(next.rsi,old.rsi);
  assert.equal('deviation' in next || 'maPeriod' in next || 'maTimeframe' in next,false);
  assert.deepEqual(migrateNdxTemperatureConfig(next),next);
});

test('base temperature averages RSI and VXN with the default weights', () => {
  const technical = {rsi:70, vxnPercentile:50};
  for (const anchors of [{low:100, high:200}, {low:150, high:500}, {high:200}, {}]) {
    const result = calculateNdxTemperature(technical, 161.8, anchors);
    assert.deepEqual(result.components.map(row => [row.key, row.weight, row.score, row.contribution]),
      [['rsi', 0.5, 5, 2.5], ['vxnPercentile', 0.5, 3, 1.5], ['peakDrawdown', 0, null, 0], ['threeYearDrawdown', 0, null, 0], ['ma200Percentile', 0, null, 0]]);
    assert.equal(result.score, 4);
    assert.equal(result.rawBand, 4);
  }
  for (const missing of [{rsi:null, vxnPercentile:0}, {rsi:40, vxnPercentile:null}]) {
    assert.equal(calculateNdxTemperature(missing, 100, {low:100, high:200}).score, null);
  }
});

test('cold references are compared to inclusive independent thresholds and have no score', () => {
  const run = (close, anchors, config) => calculateNdxTemperature({rsi:30, vxnPercentile:80}, close, anchors, config);
  const pair = {low:100, high:200};
  for (const [close, fibReached, dropReached] of [[201,false,false],[161,false,false],[160,false,true],[121.4,true,true]]) {
    const result = run(close, pair);
    assert.equal(result.score, 2);
    assert.deepEqual(result.references.map(row => row.reached), [fibReached,dropReached]);
  }
  const custom = run(170, pair, {...NDX_TEMPERATURE_DEFAULTS, retracementCold:30, drawdownCold:15});
  assert.equal(custom.score, 2);
  assert.deepEqual(custom.references.map(row => [row.value,row.threshold,row.reached]),
    [[30,30,true],[15,15,true]]);
  assert.equal(run(220, pair).references[1].value, 0);
  assert.deepEqual(run(150, {high:200}).references.map(row => row.value), [null,25]);
  assert.deepEqual(run(150, {}).references.map(row => row.reached), [null,null]);
  assert.deepEqual(run(null, pair).references.map(row => row.reached), [null,null]);
});

test('invalid thresholds cannot replace an existing model', () => {
  assert.equal(ndxTemperatureThresholdError(NDX_TEMPERATURE_DEFAULTS), '');
  for (const invalid of [{}, {rsi:[1,2,2,3]}, {rsi:[-1,5,40,70]}, {rsi:[1,2,3,101]},
    {threeYearDrawdown:[-100,-20,-10,-5]}, {peakDrawdown:[-100,-20,-10,-5]}, {peakDrawdown:[-30,-20,-10,1]}, {ma200Percentile:[-1,25,75,95]}, {ma200Percentile:[5,25,75,101]}, {vxnPercentile:[-100,0,4,5]}, {retracementCold:NaN}, {retracementCold:-1},
    {drawdownCold:0}, {drawdownCold:100}, {vxnPercentile:[5,25,75,95]}, {rsiPeriod:2.5},
    {vxnPercentile:[101,75,25,5]}, {rsiPeriod:251}, {rsiTimeframe:null}]) {
    const candidate = Object.keys(invalid).length ? {...NDX_TEMPERATURE_DEFAULTS, ...invalid} : invalid;
    assert.ok(ndxTemperatureThresholdError(candidate));
  }
});

test('custom weights and boundaries determine the score and band, including zero-weight inputs', () => {
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{rsi:70,vxnPercentile:30}, bands:[1.8,2.6,3.4,4.5]};
  const result = calculateNdxTemperature({rsi:70,vxnPercentile:50}, 100, {}, config);
  assert.equal(result.score, 4.4);
  assert.equal(result.rawBand, 3);
  assert.deepEqual(result.components.map(c => c.contribution), [3.5,0.9,0,0,0]);
  const single = {...config, weights:{rsi:0,vxnPercentile:100}};
  assert.equal(calculateNdxTemperature({vxnPercentile:50}, 100, {}, single).score, 3);
  for (const change of [{weights:{rsi:20,vxnPercentile:70}}, {weights:{rsi:-1,vxnPercentile:101}},
    {bands:[1.8,1.8,3.4,4]}, {bands:[1.8,2.65,3.4,4]}, {bands:[1.8,2.6,3.4,5]}]) {
    assert.ok(ndxTemperatureThresholdError({...config, ...change}));
  }
});

test('drawdown uses the full close history and scores exact boundaries in the warmer tier', () => {
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{rsi:0,vxnPercentile:0,peakDrawdown:100}};
  for (const [close, expected, score] of [[69,-31,1],[70,-30,2],[80,-20,3],[90,-10,4],[95,-5,5],[120,0,5]]) {
    const prices = [{date:'2023-01-03',close:100}, {date:'2026-11-27',close}];
    const technical = ndxTemperatureTechnicals(prices, config);
    assert.ok(Math.abs(technical.peakDrawdown - expected) < 1e-10);
    assert.equal(calculateNdxTemperature(technical,close,{high:999},config).score,score);
  }
  assert.equal(calculateNdxTemperature({},null,{},config).score,null);
});

test('daily MA200 ranks the last 2520 deviations using their own moving averages', () => {
  const history = [];
  for (let stamp = Date.UTC(2010,0,4); history.length < 2850; stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) history.push({date,close:100 + history.length % 113 + Math.sin(history.length)});
  }
  const sample = history.slice(-2719);
  const deviations = sample.slice(199).map((point,i) => {
    const average = sample.slice(i,i+200).reduce((sum,row) => sum+row.close,0)/200;
    return point.close/average - 1;
  });
  const expected = deviations.filter(v=>v<=deviations.at(-1)).length/2520*100;
  const custom = {...NDX_TEMPERATURE_DEFAULTS, rsiPeriod:2, rsiTimeframe:'week'};
  assert.equal(ndxTemperatureTechnicals(history,custom).ma200Percentile,expected);
  const holiday = {date:'2019-04-19',close:1e6};
  const withHoliday = [...history,holiday].sort((a,b)=>a.date.localeCompare(b.date));
  assert.deepEqual(ndxTemperatureTechnicals(withHoliday),ndxTemperatureTechnicals(history));
  assert.equal(ndxTemperatureTechnicals(sample.slice(1)).ma200Percentile,null);
  assert.equal(ndxTemperatureTechnicals(history.filter(row=>row!==sample[100])).ma200Percentile,null);
  assert.equal(ndxTemperatureTechnicals(sample.map(row=>({...row,close:100}))).ma200Percentile,100);
  const config = {...custom, weights:{ma200Percentile:100}};
  for (const [value,score] of [[null,null],[4.99,1],[5,2],[25,3],[75,4],[95,5]]) {
    assert.equal(calculateNdxTemperature({ma200Percentile:value},null,{},config).score,score);
  }
});

test('replay starts at the first 1996 session and matches independent as-of readings', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json', import.meta.url)));
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{rsi:25,vxnPercentile:25,peakDrawdown:25,ma200Percentile:25}};
  for (const rsiTimeframe of ['month','week','day']) {
    const params = {...config,rsiTimeframe};
    const result = backtestNdxTemperature(daily,params,vxnRanks);
    assert.equal(result.points[0].date,'1996-01-02');
    assert.equal(result.points[0].score,null);
    assert.equal(result.limited,false);
    assert.deepEqual(result.points.map(row=>row.date), daily.filter(row=>row.date>='1996-01-01' && nasdaqTradingDay(row.date)).map(row=>row.date));
    for (const i of [0,160,2717,2718,4000,6000,result.points.length-1]) {
      const day = result.points[i];
      const actual = calculateNdxTemperature(ndxTemperatureTechnicals(daily.filter(row=>row.date<=day.date),params,vxnRanks),day.close,{},params);
      assert.deepEqual([day.score,day.band],[actual.score,actual.rawBand]);
      assert.deepEqual(day.componentScores,actual.components.map(metric=>metric.score));
      assert.deepEqual(day.componentValues,actual.components.map(metric=>metric.value));
    }
  }
});

test('零权重指标也显示原始分数，综合分沿用已选权重', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json', import.meta.url)));
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{rsi:0,vxnPercentile:0,peakDrawdown:100,ma200Percentile:0}};
  const {points} = backtestNdxTemperature(daily,config,vxnRanks);
  const first = points[0], last = points.at(-1);
  assert.deepEqual(first.componentScores,[null,null,5,null,null]);
  assert.equal(first.score,5);
  assert.ok(last.componentScores.every(score=>Number.isInteger(score) && score>=1 && score<=5));
  assert.equal(last.score,last.componentScores[2]);
});

test('short history and missing sessions are visible and do not fabricate a score', () => {
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{rsi:0,vxnPercentile:0,peakDrawdown:0,ma200Percentile:100}};
  const {limited,points} = backtestNdxTemperature([rows[0],rows[1],rows[3]],config);
  assert.equal(limited,true);
  assert.deepEqual(points.map(p=>p.score),[null,null,null]);
  assert.deepEqual(points.map(p=>p.gap),[true,false,true]);
  assert.deepEqual(backtestNdxTemperature([],config).points,[]);
});

test('three calendar years roll off an old peak and reject incomplete trading history', () => {
  const daily = [];
  for (let stamp = Date.parse('2019-01-02'); stamp <= Date.parse('2024-03-01'); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (!nasdaqTradingDay(date)) continue;
    const close = date === '2021-03-01' ? 200 : date === '2023-01-03' ? 125 : 100;
    daily.push({date, close});
  }
  const config = {...NDX_TEMPERATURE_DEFAULTS, weights:{threeYearDrawdown:100}};
  const {points} = backtestNdxTemperature(daily,config);
  for (const [i,expected,score] of [[-2,-50,1],[-1,-20,3]]) {
    const day = points.at(i);
    const actual = ndxTemperatureTechnicals(daily.filter(row=>row.date<=day.date),config);
    assert.ok(Math.abs(actual.threeYearDrawdown - expected) < 1e-9);
    assert.equal(actual.peakDrawdown,-50);
    assert.equal(day.score,score);
    assert.equal(day.score,calculateNdxTemperature(actual,day.close,{},config).score);
  }
  const incomplete = daily.filter(row=>row.date !== '2023-01-03');
  assert.equal(ndxTemperatureTechnicals(incomplete).threeYearDrawdown,null);
  assert.equal(backtestNdxTemperature(incomplete,config).points.at(-1).score,null);
});

test('交易红圈要求固定月线 RSI(6) 下穿、已确认波段跌幅、指定温区和低于 MA250 同日成立', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json', import.meta.url)));
  const today = '2020-03-16';
  const asOf = daily.filter(row => row.date <= today);
  const config = {...NDX_TEMPERATURE_DEFAULTS, rsiTimeframe:'day', rsiPeriod:2, weights:{vxnPercentile:100}};
  const source = backtestNdxTemperature(asOf,config,vxnRanks).points;
  const rule = {temperatureBand:'冷',rsiCrossBelow:39,drawdownCold:20};
  const signal = (rulePatch = {}, transform = p => p, closes) => {
    const points = source.map(p => transform({...p}));
    markNdxTradeDays(points,{...rule,...rulePatch},closes);
    return points.at(-1).tradeSignal;
  };
  const closes = new Map([[today,30]]);
  assert.equal(signal({vxnMin:30},undefined,closes).vxnClose,30);
  assert.equal(signal({vxnMin:30.01},undefined,closes),undefined);
  assert.equal(signal({vxnMin:0},undefined,new Map([['2020-03-13',40]])),undefined);
  const hit = signal();
  assert.ok(hit.rsi <= 39 && hit.previousRsi > 39 && hit.decline >= 20);
  const expectedMa = source.slice(-250).reduce((sum,p)=>sum+p.close,0)/250;
  assert.ok(Math.abs(hit.average-expectedMa) < 1e-8 && hit.average > source.at(-1).close);
  assert.equal(hit.maPeriod,250);
  const shorter = signal({maPeriod:200});
  assert.equal(shorter.maPeriod,200);
  assert.ok(Math.abs(shorter.average - source.slice(-200).reduce((sum,p)=>sum+p.close,0)/200) < 1e-8);
  assert.equal(signal({maPeriod:1}),undefined);
  assert.equal(signal({maPeriod:source.length+1}),undefined);
  assert.equal(signal({drawdownCold:30}), undefined);
  assert.equal(signal({temperatureBand:'凉'}), undefined);
  assert.equal(signal({rsiCrossBelow:30}), undefined);
  assert.equal(signal({},p => p.date === today ? {...p,gap:true} : p), undefined);
  const flat = source.map(p=>({...p,close:source.at(-1).close}));
  markNdxTradeDays(flat,rule);
  assert.ok(flat.every(p=>!p.tradeSignal));
});

test('增强策略从 1996 年起算，普通定投从 2006 年起算，两者均排除 2027 年行情', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json', import.meta.url)));
  const boundaries = [{date:'2026-12-31',close:21000},{date:'2027-01-04',close:22000}];
  const enhanced = ndxTemperatureReplay([...daily,...boundaries],NDX_TEMPERATURE_DEFAULTS,vxnRanks,
    {temperatureBand:'冷',rsiCrossBelow:39,drawdownCold:20});
  assert.equal(enhanced.points[0].date,'1996-01-02');
  assert.equal(enhanced.points.at(-1).date,'2026-12-31');
  assert.equal(enhanced.limited,false);
  const replay = ndxTemperatureReplay([...daily,...boundaries],NDX_TEMPERATURE_DEFAULTS,vxnRanks);
  const first = replay.points[0];
  const peak = Math.max(...daily.filter(p=>p.date>='1996-01-01' && p.date<=first.date && nasdaqTradingDay(p.date)).map(p=>p.close));
  assert.equal(first.peakDrawdown,(first.close / peak - 1) * 100);
  assert.equal(first.date,'2006-01-03');
  assert.equal(replay.points.at(-1).date,'2026-12-31');
  assert.equal(replay.limited,false);
  const reference = backtestNdxTemperature(daily.filter(p=>p.date<=first.date),NDX_TEMPERATURE_DEFAULTS,vxnRanks).points.at(-1);
  assert.equal(first.score, reference.score);
  assert.deepEqual(first.componentValues, reference.componentValues);
  assert.ok(Number.isFinite(first.score));
});

test('enhancement buys use four independent closing crosses with full windows and rearm after recovery', () => {
  const history = [];
  for (let stamp = Date.UTC(2015,0,1); stamp < Date.UTC(2022,0,1); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) history.push({date,close:100});
  }
  const final = history.slice(-5);
  [120,70,70,120,70].forEach((close,i) => final[i].close = close);
  markNdxTradeDays(history,{type:'monthly-bollinger'});
  assert.ok(history.slice(0,-5).every(p=>!p.tradeSignal));
  assert.deepEqual(final[1].tradeSignal.buys.map(b=>b.label),['月线中轨','月线下轨','三年线','五年线']);
  assert.ok(!final[2].tradeSignal && !final[3].tradeSignal);
  assert.deepEqual(final[4].tradeSignal.buys.map(b=>b.label),final[1].tradeSignal.buys.map(b=>b.label));
  const middle = (19*100+70)/20;
  const lower = middle - 2*Math.sqrt((19*(100-middle)**2+(70-middle)**2)/20);
  const index = history.indexOf(final[1]);
  const mean = period => history.slice(index + 1 - period,index + 1).reduce((sum,p)=>sum+p.close,0) / period;
  assert.deepEqual(final[1].tradeSignal.buys.map(b=>b.level),[middle,lower,mean(750),mean(1250)]);
  const shortened = history.slice(-1000).map(({date,close})=>({date,close}));
  markNdxTradeDays(shortened,{type:'monthly-bollinger'});
  assert.deepEqual(shortened.at(-1).tradeSignal.buys.map(b=>b.label),['月线中轨','月线下轨','三年线']);
  const partial = final.map(({date,close})=>({date,close}));
  markNdxTradeDays(partial,{type:'monthly-bollinger'});
  assert.ok(partial.every(p=>!p.tradeSignal));
});

test('增强回到前高时只卖出等额本金，期末仍持有收益份额', () => {
  const {points,buys,sales,profit,netPrincipal,annualized} = replayNdxEnhancement([
    {date:'2025-01-01',close:170},
    {date:'2025-01-02',close:100,tradeSignal:{referenceHigh:200,buys:[{},{}]}},
    {date:'2025-12-31',close:195},
    {date:'2026-01-02',close:200},
  ]);
  assert.equal(points[0].enhancementReturn,null);
  assert.equal(points[2].enhancementRecovered,0);
  assert.equal(points[3].enhancementRecovered,1);
  assert.equal(buys,1);
  assert.equal(sales,1);
  assert.equal(points.at(-1).enhancementReturn,1);
  assert.equal(profit,1);
  assert.equal(netPrincipal,0);
  assert.ok(Math.abs(annualized - 1) < 1e-10);
});

test('固定收益止盈逐笔计算目标价和回收金额，达到目标价当天回本，保留剩余份额',()=>{
  const buy = units => ({referenceHigh:200,buys:[{units}]});
  const points = [100,80,91.99,92,95,109.25,114.99,115].map((close,i)=>({
    date:'2025-01-0'+(i+1),close,tradeSignal:[buy(1),buy(2),null,null,buy(1)][i],
  }));
  const result = replayNdxEnhancement(points,fixedPlan.sellRule);
  assert.deepEqual(result.points.map(p=>p.enhancementRecovered),[0,0,0,2,0,1,0,1]);
  assert.deepEqual(result.rounds.map(lot=>[lot.buyPrice,lot.closed]),[[100,points[7].date],[80,points[3].date],[95,points[5].date]]);
  assert.equal(result.netPrincipal,0);
  const metrics = ndxEnhancementMetrics(result,100);
  assert.equal(metrics.completed,3);
  assert.equal(metrics.recovered,400);
  assert.ok(Math.abs(metrics.retained-100*(1/100-1/115+2/80-2/92+1/95-1/109.25)) < 1e-10);
  assert.equal(replayNdxEnhancement(points).sales,0);
});

test('固定收益同日跨档算一笔，多笔同日达标分别回本，合计一次卖出',()=>{
  const points = cycleHistory([100,80,49,92,49]);
  markNdxTradeDays(points,fixedPlan.buyThresholds,null,fixedPlan.buyCycle,fixedPlan.sellRule);
  const result = replayNdxEnhancement(points,fixedPlan.sellRule);
  assert.deepEqual(points[2].tradeSignal.buys.map(b=>b.threshold),[-35,-50]);
  assert.deepEqual(points[4].tradeSignal.buys.map(b=>b.threshold),[-20,-35,-50]);
  assert.equal(result.rounds.length,3);
  assert.equal(result.points[3].enhancementRecovered,2);
  assert.equal(result.sales,1);
  assert.equal(ndxEnhancementMetrics(result,100).completed,2);
});

test('反弹止盈逐笔回本，只解锁已经回本的档位，再次下穿后重买',()=>{
  const profile = {...fixedPlan,name:'反弹',sellRule:{type:'recovery',recovery:50},
    buyThresholds:{...ndxDefaultDrawdownBuyRule,unitsByTier:[1,2,1,1,1]}};
  const points = cycleHistory([100,80,56,77.99,78,79,60,90]);
  const state = n=>ndxCurrentEnhancementSignals(points.slice(0,n),profile);
  assert.equal(state(4).open.length,2);
  assert.deepEqual(state(5).open.map(lot=>lot.buyPrice),[80]);
  assert.equal(state(6).nextBuy.threshold,-35);
  assert.equal(state(8).nextBuy.threshold,-20);
  const {buyThresholds,buyCycle,sellRule} = profile;
  const locked = markNdxTradeDays(points,buyThresholds,null,buyCycle,sellRule);
  assert.equal(locked.size,0);
  assert.deepEqual(points[6].tradeSignal.buys.map(tier=>tier.threshold),[-35]);
  assert.deepEqual(ndxDrawdownRounds(points)[0].buys.map(b=>b.day),[1,2,6]);
  const plan = ndxEnhancementPlans(points,[profile],{selected:profile.name});
  const result = replayNdxEnhancement(points,sellRule);
  assert.deepEqual(result.points.map(p=>p.enhancementRecovered),[0,0,0,0,2,0,0,3]);
  assert.deepEqual(result.rounds.map(lot=>lot.closed),[7,4,7].map(i=>points[i].date));
  assert.equal(result.sales,2);
  assert.equal(result.netPrincipal,0);
  const metrics = ndxEnhancementMetrics(result,100);
  assert.equal(metrics.completed,3);
  assert.equal(metrics.peakCapital,300);
  assert.ok(Math.abs(metrics.retained - 100*(1/80-1/90+2/56-2/78+2/60-2/90)) < 1e-10);
  assert.deepEqual(replayNdxComparison(points,plan,100).columns[0].metrics,metrics);
});

test('反弹止盈同日跨档仅建一笔，全部对应档位随该笔回本一起解锁',()=>{
  const points = cycleHistory([100,60,85,60]);
  const rule = {type:'recovery',recovery:50};
  markNdxTradeDays(points,ndxDefaultDrawdownBuyRule,null,ndxDefaultBuyCycle,rule);
  assert.deepEqual(points[3].tradeSignal.buys.map(tier=>tier.threshold),[-20,-35]);
  const result = replayNdxEnhancement(points,rule);
  assert.equal(result.rounds.length,2);
  assert.equal(result.recoveredUnits,1);
  assert.equal(result.netPrincipal,1);
});

test('斐波那契反弹位随本轮新低下移，不使用未来低点，收复前高后重置',()=>{
  const rule = {type:'recovery',recovery:61.8};
  const points = cycleHistory([100,80,90,60,84.71,84.72,100,80,90,92.36]);
  markNdxTradeDays(points,ndxDefaultDrawdownBuyRule,null,ndxDefaultBuyCycle,rule);
  const replay = replayNdxEnhancement(points,rule);
  assert.deepEqual(replay.points.map(p=>p.enhancementRecovered),[0,0,0,0,0,2,0,0,0,1]);
  assert.deepEqual(replay.rounds.map(lot=>lot.referenceLow),[60,60,80]);
  assert.equal(replayNdxEnhancement(points.slice(0,3),rule).rounds[0].referenceLow,80);
});

test('缩短区间仍以买入前的本轮低点计算反弹位',()=>{
  const rule = {type:'recovery',recovery:61.8};
  const points = cycleHistory([100,50,96,80,80.89,80.9]);
  const profile = {...fixedPlan,sellRule:rule};
  const [plan] = ndxEnhancementPlans(points,[profile],{});
  const replay = replayNdxEnhancement(points.slice(3),rule,plan);
  assert.equal(replay.rounds[0].referenceHigh,100);
  assert.equal(replay.rounds[0].referenceLow,50);
  assert.deepEqual(replay.points.map(p=>p.enhancementRecovered),[0,0,1]);
});

test('斐波那契反弹比例为 100% 时与前高止盈一致',()=>{
  const points = [60,75,91.99,92,99.99,100].map((close,i)=>({
    close,date:'2025-01-0'+(i+1),tradeSignal:i===0 ? {referenceHigh:100,buys:[{units:1}]} : null,
  }));
  const replay = recovery=>replayNdxEnhancement(points,{type:'recovery',recovery});
  assert.deepEqual(replay(80).points.map(p=>p.enhancementRecovered),[0,0,0,1,0,0]);
  assert.deepEqual(replay(100).points,replayNdxEnhancement(points).points);
});

test('前高后移动止盈只跟踪收复后的最高收盘，独立处理各前高及本金不足', () => {
  const points = [80,96,86,100,120,114.01,114,110,130,60].map((close,i)=>({
    date:'2025-02-'+String(i+1).padStart(2,'0'),close,
    tradeSignal:i===0 ? {referenceHigh:100} : i===7 ? {referenceHigh:130} : null,
  }));
  const result = replayNdxEnhancement(points,{type:'trailing',trail:5});
  assert.deepEqual(result.points.slice(0,9).map(p=>p.enhancementRecovered),[0,0,0,0,0,0,1,0,0]);
  assert.equal(result.sales,2);
  assert.ok(Math.abs(result.points.at(-1).enhancementRecovered - 60/110) < 1e-10);
  assert.ok(Math.abs(result.profit - ((1/80-1/114)*60 + 60/110 - 1)) < 1e-10);
  assert.equal(replayNdxEnhancement(points.slice(4,7),{type:'trailing',trail:5}).sales,0);
});

test('增强对比保留加仓前已发生的最大浮亏，按各轮实际本金计算', () => {
  const buy = units=>({referenceHigh:200,buys:[{units}]});
  const result = replayNdxEnhancement([
    {date:'2025-01-01',close:100,tradeSignal:buy(1)},
    {date:'2025-01-03',close:50,tradeSignal:buy(2)},
    {date:'2025-01-06',close:200},
    {date:'2025-01-07',close:100,tradeSignal:buy(1)},
    {date:'2025-01-10',close:80},
  ]);
  const m = ndxEnhancementMetrics(result,100);
  assert.ok(Math.abs(m.retained - 3.5) < 1e-10);
  assert.ok(Math.abs(m.profit - 260) < 1e-10);
  assert.equal(m.averageDays,3.5);
  assert.equal(m.completed,1);
  assert.equal(m.completionRate,.5);
  assert.equal(m.longestDays,5);
  assert.equal(m.peakCapital,300);
  assert.equal(Object.hasOwn(m,'excess'),false);
  assert.equal(m.maxFloatingLoss,-.5);
  assert.ok(Math.abs(result.rounds[1].maxFloatingLoss + .2) < 1e-10);
  assert.equal(Object.hasOwn(m,'drawdown'),false);
});

test('单轮浮亏按加仓后的持仓均价计算，排除已回本的留存份额，未平仓统计到期末', () => {
  const points = [100,200,100,80,40].map((close,i)=>({
    date:'2025-01-0'+(i+1),close,
    tradeSignal:[0,2,3].includes(i) ? {referenceHigh:200,buys:[{units:1}]} : null,
  }));
  const settled = replayNdxEnhancement(points.slice(0,2));
  assert.equal(ndxEnhancementMetrics(settled,100).maxFloatingLoss,0);
  const result = replayNdxEnhancement(points);
  assert.equal(result.rounds.length,2);
  assert.equal(result.rounds[0].maxFloatingLoss,0);
  // Two 100-yuan buys hold 1 + 1.25 shares, worth 90 yuan at the last close.
  assert.ok(Math.abs(ndxEnhancementMetrics(result,100).maxFloatingLoss + .55) < 1e-10);
});

test('增强对账区分六笔买入、五轮交易和四轮回本，保留原摘要的金额和收益率', () => {
  const points = [100,200,100,200,100,80,200,100,200,100,120].map((close,i)=>({
    date:'2025-01-'+String(i+1).padStart(2,'0'),close,
    tradeSignal:close <= 100 ? {referenceHigh:200} : null,
  }));
  const replay = replayNdxEnhancement(points);
  const m = ndxEnhancementMetrics(replay,10000);
  assert.deepEqual([m.buys,m.sales,m.rounds,m.completed,m.completionRate],[6,4,5,4,.8]);
  assert.deepEqual([m.bought,m.recovered,m.netPrincipal,m.peakCapital],[60000,50000,10000,20000]);
  assert.equal(m.rate,replay.points.at(-1).enhancementReturn);
  const html = renderNdxEnhancementComparison([{name:'前高止盈',metrics:m}]);
  for (const [name,value] of [['累计买入笔数','6'],['累计买入金额','60,000.00'],['累计回收本金','50,000.00'],
    ['当前占用本金','10,000.00'],['增强交易总轮次','5'],['已完成交易轮次','4']]) {
    assert.ok(html.split(name)[1].split('</tr>')[0].includes(`<td>${value}</td>`));
  }
});

test('同日收回两轮分别计数，亏损卖完不算全额回本，无买入不报虚假胜率或风险', () => {
  const points = [100,90,200].map((close,i)=>({close,date:'2025-01-0'+(i+1),
    tradeSignal:i < 2 ? {referenceHigh:150+i*50} : null}));
  const replay = replayNdxEnhancement(points);
  assert.equal(replay.sales,1);
  assert.equal(ndxEnhancementMetrics(replay,100).sales,1);
  assert.equal(ndxEnhancementMetrics(replay,100).completed,2);
  const loss = replayNdxEnhancement([...points,{date:'2025-01-04',close:60}],{type:'trailing',trail:5});
  const m = ndxEnhancementMetrics(loss,100);
  assert.equal(m.completed,0);
  assert.equal(m.completionRate,0);
  assert.equal(m.retained,0);
  assert.ok(Math.abs(m.maxFloatingLoss + .4) < 1e-10);
  const empty = ndxEnhancementMetrics(replayNdxEnhancement(points.slice(2)),100);
  for (const key of ['rate','annualized','completionRate','averageDays','longestDays','maxFloatingLoss']) assert.equal(empty[key],null);
  for (const key of ['buys','sales','bought','recovered','netPrincipal','rounds','completed']) assert.equal(empty[key],0);
});

test('列表方案共享行情与区间，各自使用独立的买入和止盈规则', () => {
  const history = [100,80,95,100,60].map((close,i)=>({date:'2025-01-0'+(i+1),close,tradeSignal:{referenceHigh:999}}));
  const plan = {name:'A<测试>',buyThresholds:ndxDefaultDrawdownBuyRule,sellRule:{type:'fixed-return',gain:15}};
  const plans = [plan,{...plan,name:'B',buyThresholds:{...plan.buyThresholds,unitsByTier:[0,1,1,1,1]}}];
  const options = {start:'2025-01-02',end:'2025-01-04',selected:plan.name,unitYuan:100};
  const before = structuredClone(history);
  const result = compareNdxEnhancements(history,plans,options);
  assert.equal(result[0].metrics.completed,1);
  assert.equal(result[0].metrics.averageDays,1);
  assert.equal(result[1].metrics.rounds,0);
  assert.equal(result[1].metrics.profit,0);
  const html = renderNdxEnhancementComparison(result);
  assert.match(html,/A&lt;测试&gt;/);
  assert.equal(html.match(/scope="row"/g).length,16);
  const groups = [...html.matchAll(/<tbody aria-label="([^"]+)">([\s\S]*?)<\/tbody>/g)];
  assert.deepEqual(groups.map(([,title,rows])=>{
    assert.ok(rows.includes(`<th scope="rowgroup" colspan="3"><span>${title}</span></th>`));
    return [title,...Array.from(rows.matchAll(/<th scope="row">([^<]+)/g),match=>match[1].trim())];
  }),[
    ['核心指标','累计留存份额','累计增强收益','本金平均占用天数','年化收益率','最大资金占用量'],
    ['次要指标','已完成交易轮次','最长本金占用天数','单轮持仓最大浮亏率','本金回收完成率'],
    ['辅助指标','区间累计收益率'],
    ['交易对账','累计买入笔数','累计卖出次数','累计买入金额','累计回收本金','当前占用本金','增强交易总轮次'],
  ]);
  assert.match(html,/单轮持仓最大浮亏率<\/th><td class="is-selected">0\.00%<\/td><td>—<\/td>/);
  assert.doesNotMatch(html,/NaN|Infinity/);
  const trailing = {...plan,name:'前高后移动止盈',sellRule:{type:'trailing',trail:5}};
  const columns = compareNdxEnhancements(history,[...plans,trailing],options);
  assert.equal(columns.length,3);
  assert.deepEqual(columns.find(col=>col.selected).metrics,result[0].metrics);
  assert.equal(columns.at(-1).rule,'5%');
  assert.deepEqual(history,before);
});

test('每轮分别收回实际投入，后续买入重新记入本金，年化计入中途出金', () => {
  const result = replayNdxEnhancement([
    {date:'2023-01-03',close:100,tradeSignal:{referenceHigh:200,buys:[{units:1},{units:2}]}},
    {date:'2023-06-01',close:150,tradeSignal:{referenceHigh:200}},
    {date:'2024-01-03',close:200},
    {date:'2024-05-01',close:210},
    {date:'2024-06-03',close:150,tradeSignal:{referenceHigh:210}},
    {date:'2025-01-03',close:200},
  ]);
  assert.equal(result.buys,3);
  assert.equal(result.boughtUnits,4);
  assert.equal(result.sales,1);
  assert.equal(result.points[2].enhancementRecovered,3);
  assert.equal(result.points[3].enhancementRecovered,0);
  assert.equal(result.netPrincipal,1);
  const holding = (2/100 + 1/150 - 3/200 + 1/150) * 200;
  assert.ok(Math.abs(result.profit - (holding - 1)) < 1e-12);
  const flows = [['2023-01-03',-2],['2023-06-01',-1],['2024-01-03',3],['2024-06-03',-1],['2025-01-03',holding]];
  const npv = flows.reduce((total,[date,amount])=>total + amount / (1 + result.annualized) ** ((Date.parse(date) - Date.parse(flows[0][0])) / 31536000000),0);
  assert.ok(Math.abs(npv) < 1e-10);
  assert.equal(ndxEnhancementMetrics(result,10000).annualized,result.annualized);
});

test('增强对比按首次投入日计算年化收益率，保留负收益，现金流不足显示横线', () => {
  const points = [
    {date:'2024-01-01',close:200},
    {date:'2025-01-01',close:100,tradeSignal:{referenceHigh:200}},
    {date:'2026-01-01',close:90},
  ];
  const columns = [points,points.slice(0,2)].map(series=>({
    name:'测试',metrics:ndxEnhancementMetrics(replayNdxEnhancement(series),100),
  }));
  assert.ok(Math.abs(columns[0].metrics.annualized + .1) < 1e-10);
  assert.equal(columns[1].metrics.annualized,null);
  assert.match(renderNdxEnhancementComparison(columns),/年化收益率 <small>XIRR<\/small><\/th><td>-10\.00%<\/td><td>—<\/td>/);
});

test('增强买入同一周期逐档限一次，只在所选条件达成时重置', () => {
  const history = [];
  for (let stamp = Date.UTC(2015,0,1); stamp < Date.UTC(2022,0,1); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) history.push({date,close:100,band:2});
  }
  const tail = history.slice(-8);
  [130,65,110,60,110,60,130,65].forEach((close,i) => {
    tail[i].close = close;
    tail[i].band = [3,0,3,0,4,0,3,0][i];
  });
  const signals = (buyCycle, missingBand = false) => {
    const points = history.map(point=>({...point}));
    if (missingBand) points.at(-5).band = null;
    markNdxTradeDays(points,{type:'monthly-bollinger'},undefined,buyCycle);
    return points.slice(-8).map(point => point.tradeSignal?.buys.length ?? 0);
  };
  assert.deepEqual(signals({frequency:'crossing',reset:'enter-hot'}),[0,4,0,4,0,4,0,4]);
  assert.deepEqual(signals({frequency:'cycle',reset:'reclaim-high'}),[0,4,0,0,0,0,0,4]);
  assert.deepEqual(signals({frequency:'cycle',reset:'enter-hot'}),[0,4,0,0,0,4,0,0]);
  assert.deepEqual(signals({frequency:'cycle',reset:'enter-hot'},true),[0,4,0,0,0,0,0,0]);
});

test('月末温区使用实际最后一个交易日，并单列缺少收盘或评分的月份', () => {
  const points = [
    {date:'2024-02-27',band:3},
    {date:'2024-02-29',band:0},
    {date:'2024-03-27',band:1},
    {date:'2024-03-28',band:2}, // Good Friday and the weekend close March.
    {date:'2024-04-30',band:null},
    {date:'2024-05-30',band:1},
    {date:'2024-06-28',band:4},
    {date:'2024-07-24',band:1},
  ];
  assert.deepEqual(ndxMonthEndTemperatures(points),[
    {date:'2024-02-29',band:0},
    {date:'2024-03-28',band:2},
    {date:'2024-04-30',band:null},
    {date:'2024-05-31',band:null},
    {date:'2024-06-28',band:4},
  ]);
  assert.deepEqual(ndxMonthEndTemperatures([]),[]);
  assert.deepEqual(ndxMonthEndTemperatures(points.slice(-1)),[]);
});

test('冷、热区按月内命中独立计入，其他温区保留月末口径', () => {
  const points = [
    {date:'2024-02-02',band:0},
    {date:'2024-02-09',band:0},
    {date:'2024-02-13',band:4},
    {date:'2024-02-14',band:4},
    {date:'2024-02-29',band:1},
    {date:'2024-03-27',band:3},
    {date:'2024-03-28',band:2}, // 月末最后一场，美股耶稣受难日休市。
    {date:'2024-04-05',band:0},
    {date:'2024-04-30',band:null},
    {date:'2024-05-30',band:1},
    {date:'2024-06-28',band:4},
    {date:'2024-07-24',band:4},
  ];
  const observations = ndxTemperatureMonthObservations(points);
  assert.deepEqual(summarizeNdxTemperatureMonths(observations),{
    monthsByBand:[
      [{month:'2024-02',days:2},{month:'2024-04',days:1}],
      [{month:'2024-02',days:1}],
      [{month:'2024-03',days:1}],
      [],
      [{month:'2024-02',days:2},{month:'2024-06',days:1},{month:'2024-07',days:1}],
    ],
    total:5,
    missing:2,
  });
  assert.deepEqual(summarizeNdxTemperatureMonths(observations,Date.parse('2024-02-01'),Date.parse('2024-02-09')),{
    monthsByBand:[[{month:'2024-02',days:2}],[],[],[],[]],
    total:1,
    missing:0,
  });
  assert.deepEqual(summarizeNdxTemperatureMonths(observations,Date.parse('2024-02-10'),Date.parse('2024-02-13')),{
    monthsByBand:[[],[],[],[],[{month:'2024-02',days:1}]],
    total:1,
    missing:0,
  });
  assert.deepEqual(summarizeNdxTemperatureMonths(observations,Date.parse('2024-05-30'),Date.parse('2024-05-31')),{
    monthsByBand:[[],[],[],[],[]],
    total:0,
    missing:1,
  });
});
