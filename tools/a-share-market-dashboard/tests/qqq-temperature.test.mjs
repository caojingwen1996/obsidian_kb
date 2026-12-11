import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import { nasdaqTradingDay } from '../src/nasdaq-trading-calendar.mjs';
import { ndxMonthEndTemperatures, ndxTemperatureMonthObservations, summarizeNdxTemperatureMonths, ndxTemperatureReplay, markNdxTradeDays, migrateNdxTemperatureConfig, vxnHistoricalPercentiles, backtestNdxTemperature, calculateNdxTemperature, ndxTemperatureTechnicals, ndxTemperatureThresholdError, NDX_TEMPERATURE_DEFAULTS } from '../src/qqq-temperature.mjs';

const vxn = JSON.parse(readFileSync(new URL('../data/市场总览/vxn-daily.json', import.meta.url)));
const vxnRanks = vxnHistoricalPercentiles(vxn.daily);
const rows = [];
for (let stamp = Date.UTC(2025, 10, 1); stamp <= Date.UTC(2026, 10, 27); stamp += 86400000) {
  const date = new Date(stamp).toISOString().slice(0, 10);
  if (nasdaqTradingDay(date)) rows.push({date, close:100 + rows.length});
}

test('NDX temperature uses same-date VXN and a provisional monthly Wilder RSI(6)', () => {
  const latest = rows.at(-1).date;
  const {rsi, vxnPercentile} = ndxTemperatureTechnicals(rows, undefined, vxnRanks);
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
  assert.deepEqual(ndxTemperatureTechnicals([]), {rsi:null, peak:null, peakDrawdown:null, threeYearPeak:null, threeYearDrawdown:null, ma200Percentile:null, vxnPercentile:null});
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

test('2006–2026 回测保留 2006 年前的指标历史并排除 2027 年行情', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json', import.meta.url)));
  const boundaries = [{date:'2026-12-31',close:21000},{date:'2027-01-04',close:22000}];
  const replay = ndxTemperatureReplay([...daily,...boundaries],NDX_TEMPERATURE_DEFAULTS,vxnRanks,
    {temperatureBand:'冷',rsiCrossBelow:39,drawdownCold:20});
  const first = replay.points[0];
  assert.equal(first.date,'2006-01-03');
  assert.equal(replay.points.at(-1).date,'2026-12-31');
  assert.equal(replay.limited,false);
  const reference = backtestNdxTemperature(daily.filter(p=>p.date<=first.date),NDX_TEMPERATURE_DEFAULTS,vxnRanks).points.at(-1);
  assert.equal(first.score, reference.score);
  assert.deepEqual(first.componentValues, reference.componentValues);
  assert.ok(Number.isFinite(first.score));
});

test('monthly Bollinger buys count independent closing crosses and rearm after recovery', () => {
  const history = [];
  for (let stamp = Date.UTC(2020,0,1); stamp < Date.UTC(2022,0,1); stamp += 86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    if (nasdaqTradingDay(date)) history.push({date,close:100});
  }
  const final = history.slice(-5);
  [120,70,70,120,70].forEach((close,i) => final[i].close = close);
  markNdxTradeDays(history,{type:'monthly-bollinger'});
  assert.ok(history.slice(0,-5).every(p=>!p.tradeSignal));
  assert.deepEqual(final[1].tradeSignal.buys.map(b=>b.label),['月线中轨','月线下轨 +5%','月线下轨','月线下轨 −5%']);
  assert.ok(!final[2].tradeSignal && !final[3].tradeSignal);
  assert.deepEqual(final[4].tradeSignal,final[1].tradeSignal);
  const middle = (19*100+70)/20;
  const lower = middle - 2*Math.sqrt((19*(100-middle)**2+(70-middle)**2)/20);
  assert.deepEqual(final[1].tradeSignal.buys.map(b=>b.level),[middle,lower*1.05,lower,lower*.95]);
  const partial = final.map(({date,close})=>({date,close}));
  markNdxTradeDays(partial,{type:'monthly-bollinger'});
  assert.ok(partial.every(p=>!p.tradeSignal));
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
