import test from 'node:test';
import assert from 'node:assert/strict';
import { qqqFibonacciPrices, renderQqqFibonacciPlan, renderQqqRateScenarios } from '../src/qqq-fibonacci.mjs';

test('retracement measures the rise from L to H, not a percentage of H', () => {
  assert.deepEqual(qqqFibonacciPrices(100, 200).map(row => Number(row.price.toFixed(2))), [161.8, 138.2, 121.4]);
  assert.deepEqual(qqqFibonacciPrices('400', '600').map(row => Number(row.price.toFixed(2))), [523.6, 476.4, 442.8]);
});
test('missing, nonfinite, nonpositive and reversed anchors do not fabricate prices', () => {
  for (const [low, high] of [['', 200], [100, ''], [null, 200], [0, 200], [-1, 200], [200, 100], [100, 100], [NaN, 200], [100, Infinity]]) assert.equal(qqqFibonacciPrices(low, high), null);
});
test('three supplied conditions are paired, independently labeled and no live signal claimed', () => {
  const html = renderQqqFibonacciPlan();
  for (const copy of ['38.2% 回撤位 + MACD 金叉', '61.8% 回撤位 + MA200', '78.6% 回撤位 + RSI(6) < 40', '上一轮已完成', '纳斯达克100指数', 'NDX']) assert.ok(html.includes(copy));
  assert.equal((html.match(/计划状态：待人工确认/g) || []).length, 3);
});

import {calculateQqqRetracement,calculateQqqDowntrend,renderQqqRetracement,qqqDeclineFromHigh} from '../src/qqq-fibonacci.mjs';
const history=[{date:'2026-01-05',close:555.6},{date:'2026-06-01',close:762.86},{date:'2026-11-20',close:620}];
const asOf=new Date('2026-11-23T14:00:00+08:00');
test('seven retracement prices reproduce supplied example and compare actual price',()=>{
 const result=calculateQqqRetracement(history,{},asOf);
 assert.deepEqual(result.levels.map(row=>row.price.toFixed(2)),['762.86','713.95','683.69','659.23','634.77','599.95','555.60']);
 assert.equal(result.levels[4].status,'低于该价位');assert.equal(result.levels[5].status,'高于该价位');
 assert.equal(result.low.date,'2026-01-05');assert.equal(result.high.date,'2026-06-01');
});
test('automatic anchors reject missing history and ignore lows after the highest close',()=>{
 assert.ok(calculateQqqRetracement([],{},asOf).error);
 assert.ok(calculateQqqRetracement([{date:'2026-11-20',close:1}],{},asOf).error);
 assert.equal(calculateQqqRetracement([...history,{date:'2026-11-23',close:900}],{},asOf).current.close,620);
 const html=renderQqqRetracement({data:{daily:history},error:'<failure>'});
 assert.match(html,/159941.*人民币/);assert.match(html,/50%/);assert.match(html,/&lt;failure&gt;/);assert.doesNotMatch(html,/\$713/);
});

test('three-column table keeps ratios and prices with explanatory remarks',()=>{
 const result=calculateQqqRetracement([...history,{date:'2026-11-21',close:100}],{},asOf);
 assert.equal(result.high.close,762.86);assert.equal(result.low.close,555.6);
 const html=renderQqqRetracement({data:{daily:history}});
 assert.match(html,/<th scope="col">上涨趋势/);
 assert.equal((html.match(/scope="col"/g)||[]).length,8);
 assert.doesNotMatch(html,/type="date"|当前状态|位置说明|data-retracement-reset/);
 assert.match(html,/轻度回撤/);assert.match(html,/心理支撑位/);
});

test('downtrend anchors high before low and lists rebound resistance from high to low',()=>{
 const rows=[{date:'2026-01-05',close:50},{date:'2026-06-01',close:200},{date:'2026-10-01',close:100},{date:'2026-11-20',close:120}];
 const result=calculateQqqDowntrend(rows,asOf);
 assert.equal(result.high.date,'2026-06-01');assert.equal(result.low.date,'2026-10-01');
 assert.deepEqual(result.levels.map(x=>Number(x.price.toFixed(8))),[200,178.6,161.8,150,138.2,123.6,100]);
 assert.equal(calculateQqqRetracement(rows,{},asOf).low.close,50);
 assert.ok(calculateQqqDowntrend(rows.slice(0,2),asOf).error);
 assert.ok(calculateQqqDowntrend([],asOf).error);
 const html=renderQqqRetracement({data:{daily:rows}});
 assert.match(html,/<h4 class="qqq-upswing-title">上涨趋势 · 回撤支撑位<\/h4>\s*<div class="qqq-retracement-table"><table><thead><tr><th scope="col">回撤比例/);
 assert.match(html,/下跌趋势 · 反弹阻力位/);assert.match(html,/100%（最高点）/);assert.match(html,/0%（最低点）/);
});

test('NDX point levels use their own anchors and never substitute CNY values',()=>{
 const qqq={symbol:'NDX',unit:'点',daily:[{date:'2026-01-05',close:100},{date:'2026-06-01',close:200},{date:'2026-11-20',close:150}]};
 const html=renderQqqRetracement({data:{daily:history}},qqq);
 assert.match(html,/纳斯达克100指数（点）/);assert.match(html,/176\.40/);assert.match(html,/161\.80/);
 const missing=renderQqqRetracement({data:{daily:history}},{...qqq,symbol:'QQQM'});
 assert.doesNotMatch(missing,/176\.40/);assert.match(missing,/<td>—<\/td>/);
});

test('decline from high uses peak price instead of the swing range, with independent instruments',()=>{
 assert.equal(qqqDeclineFromHigh(200,150),25);
 assert.equal(qqqDeclineFromHigh(200,200),0);
 for(const values of [[null,150],[0,100],[200,undefined],[200,NaN],[200,250]])assert.equal(qqqDeclineFromHigh(...values),null);
 const rows=[{date:'2026-01-05',close:100},{date:'2026-06-01',close:200},{date:'2026-11-20',close:120}];
 const usd=rows.map(row=>({...row,close:row.close+100}));
 const html=renderQqqRetracement({data:{daily:rows}},{symbol:'NDX',unit:'点',daily:usd});
 assert.doesNotMatch(html,/<th scope="col">自高点下跌幅度|-0\.00%/);
 assert.match(html,/¥200\.000（0\.00%）/);
 assert.match(html,/¥150\.000（-25\.00%）/);assert.match(html,/250\.00（-16\.67%）/);
 assert.match(html,/¥120\.000（-40\.00%）/);assert.match(html,/220\.00（-26\.67%）/);
 const missing=renderQqqRetracement({data:{daily:rows}});
 assert.match(missing,/<td>—<\/td>/);assert.doesNotMatch(missing,/NaN|Infinity/);
});

import { createQqqDailyLoader, qqqCheckDay } from '../src/qqq-fibonacci.mjs';
test('daily close loader reuses one request across calls and page reloads, then refreshes next Shanghai day', async () => {
 const values=new Map();
 const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 let calls=0;
 const fetchClose=async()=>({close:++calls});
 const today=new Date('2026-11-24T01:00:00Z');
 const load=createQqqDailyLoader('test',()=>storage);
 assert.deepEqual(await Promise.all([load(fetchClose,today),load(fetchClose,today)]),[{close:1},{close:1}]);
 const reopened=createQqqDailyLoader('test',()=>storage);
 assert.deepEqual(await reopened(fetchClose,new Date('2026-11-24T15:59:59Z')),{close:1});
 assert.deepEqual(await reopened(fetchClose,new Date('2026-11-24T16:00:00Z')),{close:2});
 assert.equal(calls,2);
 assert.equal(qqqCheckDay(new Date('2026-11-24T16:00:00Z')),'2026-11-25');
});
test('daily close requests remain separate for the two instruments', async () => {
 const values=new Map(),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 const now=new Date('2026-11-24T09:00:00+08:00');
 assert.equal(await createQqqDailyLoader('159941',()=>storage)(async()=>1.56,now),1.56);
 assert.equal(await createQqqDailyLoader('QQQ',()=>storage)(async()=>651.03,now),651.03);
});
test('failed daily check does not poll again, but retries on the next day', async () => {
 const values=new Map(),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 let calls=0;
 const fail=async()=>{calls++;throw new Error('offline');};
 const now=new Date('2026-11-24T01:00:00Z');
 const load=createQqqDailyLoader('failure',()=>storage);
 await assert.rejects(load(fail,now),/offline/);
 await assert.rejects(createQqqDailyLoader('failure',()=>storage)(fail,now),/offline/);
 assert.equal(calls,1);
 await assert.rejects(load(fail,new Date('2026-11-25T01:00:00Z')),/offline/);
 assert.equal(calls,2);
});
test('unavailable browser storage still prevents repeated daily requests in this page', async () => {
 const load=createQqqDailyLoader('memory',()=>{throw new Error('blocked');});
 let calls=0;const fetchClose=async()=>++calls;
 const now=new Date('2026-11-24T01:00:00Z');
 assert.equal(await load(fetchClose,now),1);
 assert.equal(await load(fetchClose,now),1);
 assert.equal(calls,1);
});


test('uptrend remarks pair each requested retracement with its confirmation indicator', () => {
 const model=calculateQqqRetracement(history,{},asOf);
 const note=ratio=>model.levels.find(row=>row.ratio===ratio).note;
 assert.match(note(.382),/MACD 金叉.*可能反弹信号/);
 assert.match(note(.618),/MA200 均线.*强支撑区域/);
 assert.match(note(.786),/RSI 超卖.*低吸机会/);
 const down=calculateQqqDowntrend(history,asOf);
 assert.ok(down.levels.every(row=>!/MACD|MA200|RSI/.test(row.note)));
});

import { updateQqqRetracement } from '../src/qqq-fibonacci.mjs';
test('shared NDX annual history updates both tables and retains points on refresh failure', () => {
 const root = {querySelector:()=>null};
 const envelope = { data: { daily: history } };
 const daily = history.map(row => ({ ...row, close: row.close * 40 }));
 updateQqqRetracement(root, envelope, { data: { returnHistory: { rows: [{ year: 2026, daily }], source: 'NDX source' } } });
 assert.match(root.innerHTML, /30514.40（0.00%）/);
 assert.equal((root.innerHTML.match(/纳斯达克100指数（点）/g)||[]).length, 2);
 assert.doesNotMatch(root.innerHTML, /QQQ|美元|\$/);
 updateQqqRetracement(root, envelope, { error: 'offline' });
 assert.match(root.innerHTML, /30514.40（0.00%）/);
 assert.match(root.innerHTML, /offline.*保留已有指数读数/);
 updateQqqRetracement(root, envelope, { data: { returnHistory: { rows: [{daily: daily.map(row=>({...row,close:row.close*2}))}] } } });
 assert.match(root.innerHTML, /61028.80（0.00%）/);
 assert.doesNotMatch(root.innerHTML, /offline/);
 const empty = {querySelector:()=>null};
 updateQqqRetracement(empty, envelope, { error: 'offline' });
 assert.match(empty.innerHTML, /暂无可用指数读数/);
 assert.match(empty.innerHTML, /<td>—<\/td>/);
});

test('retracement methods are collapsed while dates and data failures remain visible',()=>{
 const html=renderQqqRetracement({error:'行情未更新'},{error:'指数缺数'});
 const [visible,method]=html.split('<details class="qqq-fib-notes">');
 assert.match(visible,/行情未更新/);
 assert.match(visible,/指数缺数/);
 assert.doesNotMatch(visible,/反弹阻力参考价 =/);
 assert.match(method,/反弹阻力参考价 =/);
});

test('plan pairs chronological anchors per card and draws resistance upward from the low', () => {
  const rows = [
    {date:'2026-01-05',close:100}, {date:'2026-06-01',close:200},
    {date:'2026-10-01',close:90}, {date:'2026-11-20',close:150}
  ];
  const render = history => renderQqqFibonacciPlan(calculateQqqRetracement(history, {}, asOf));
  const cards = html => [...html.matchAll(/data-fib-direction="(down|up)"[^>]*>([\s\S]*?)<\/section>/g)]
    .map(match => match[2]);
  const [up, down] = cards(render(rows));
  assert.match(down, /<h4 id="qqq-fib-down-title">下跌趋势 · 斐波那契反弹线<\/h4>/);
  assert.match(up, /<h4 id="qqq-fib-up-title">上涨趋势 · 斐波那契回撤线<\/h4>/);
  for (const card of [down, up]) assert.equal((card.match(/<dt>/g) || []).length, 2);
  assert.match(down, /200.00 点[\s\S]+2026-06-01[\s\S]+90.00 点[\s\S]+2026-10-01/);
  assert.match(down, /data-fib-resistance="1">200.00 点[\s\S]+data-fib-resistance="0">90.00 点/);
  assert.match(down, /data-fib-resistance="0.382">132.02 点/);
  assert.match(down, /data-fib-resistance="0.618">157.98 点/);
  assert.match(down, /data-fib-resistance="0.786">176.46 点/);
  assert.doesNotMatch(down, /MACD|RSI/);
  assert.match(up, /100.00 点[\s\S]+2026-01-05[\s\S]+200.00 点[\s\S]+2026-06-01/);
  assert.match(up, /data-fib-price="0">200.00 点[\s\S]+data-fib-price="1">100.00 点/);
  for (const price of ['161.80', '138.20', '121.40']) assert.ok(up.includes(price + ' 点'));
  assert.match(up, /回撤 50.00%[\s\S]+位于 50% 水平线/);
  const [atPeak, waitingForLow] = cards(render(rows.slice(0, 2)));
  assert.doesNotMatch(waitingForLow, /data-fib-resistance|qqq-fib-scale/);
  assert.match(atPeak, /尚无完整的上一轮上涨波段/);
  const [previousRise, atLow] = cards(render(rows.slice(0, 3)));
  assert.match(atLow, /data-fib-resistance="0.618">157.98 点/);
  assert.match(previousRise, /data-fib-price="0.618">138.20 点/);
  const [ongoing] = cards(render([...rows,{date:'2026-11-21',close:210}]));
  assert.match(ongoing, /data-fib-price="0.618">138.20 点/);
  assert.doesNotMatch(render([]), /data-fib-price|data-fib-resistance|NaN/);
});

test('manual plan pairs are independent and work without market data', () => {
  const html = renderQqqFibonacciPlan({}, '历史读取失败', {up:{low:100,high:200},down:{low:150,high:300}});
  assert.match(html, /data-fib-price="0.618">138.20 点/);
  assert.match(html, /data-fib-resistance="0.618">242.70 点/);
  assert.doesNotMatch(html, /class="qqq-fib-date"/);
  assert.match(html, /历史读取失败/);
});

test('latest confirmed close uses each card’s scale including exact levels and manual breaks', () => {
  const wave = calculateQqqRetracement(history, {}, asOf);
  const render = (close, manual) => renderQqqFibonacciPlan({...wave,current:{date:'2026-11-20',close},
    rows:[...wave.rows.slice(0,-1),{date:'2026-11-20',close}]},'',{up:manual,down:manual});
  const pair = {low:100,high:200};
  const html = render(145, pair);
  assert.match(html,/反弹 45.00%[\s\S]*?38.2%–50% 区间/);
  assert.match(html,/回撤 55.00%[\s\S]*?50%–61.8% 区间/);
  assert.equal((html.match(/class="qqq-fib-now /g)||[]).length,2);
  assert.match(render(161.8,pair),/位于 61.8% 水平线/);
  for(const [close,zone] of [[210,'已高于波段高点'],[90,'已低于波段低点']]) {
    const outside = render(close,pair);
    assert.ok(outside.includes(zone));
    assert.ok(outside.includes('图外'));
    assert.doesNotMatch(outside,/NaN|Infinity/);
  }
  const missing = renderQqqFibonacciPlan({},'历史不可用',{up:pair});
  assert.match(missing,/当前位置待更新/);
  assert.doesNotMatch(missing,/class="qqq-fib-now /);
});

test('CAPM and growth-adjusted scenarios use the same reference high as the implied rate', () => {
  const inputs = {riskFree:5.27, beta:1.30, premium:3.70, growth:3};
  const high = {date:'2026-10-06',close:31224.47};
  const chart = renderQqqRateScenarios(27065.43, inputs, high);
  assert.match(chart,/108.80 BP/);
  assert.match(chart, /10.08%/);
  assert.doesNotMatch(chart, /qqq-rate-highlight/);
  const values = [...chart.matchAll(/<td>([\d,]+)<\/td><td>(-?[\d.]+%)<\/td>/g)].map(row => row.slice(1));
  assert.deepEqual(values, [
    ['31,224','0.00%'], ['30,160','-3.41%'], ['29,165','-6.60%'], ['28,234','-9.58%'],
    ['27,360','-12.38%'], ['26,539','-15.01%'], ['25,766','-17.48%'], ['24,347','-22.03%']
  ]);
  assert.doesNotMatch(renderQqqRateScenarios(27065, {...inputs,growth:10.08}, high), /<table/);
  assert.doesNotMatch(renderQqqRateScenarios(27065,inputs), /<table/);
  assert.match(renderQqqRateScenarios(NaN,inputs,high), /<table/);
});

test('scenario highlight follows the current policy cycle independently of the reference high', () => {
  const inputs = {riskFree:5.27, beta:1.30, premium:3.70, growth:3};
  const high = {date:'2026-10-06',close:31224.47};
  const rows = [
    {date:'2025-12-11', lower:3.50, upper:3.75},
    {date:'2026-09-17', lower:3.75, upper:4.00},
    {date:'2026-12-10', lower:4.00, upper:4.25},
  ];
  const chart = (date, policy) => renderQqqRateScenarios(25951, inputs, {...high,date}, policy);
  const current = {asOf:'2026-12-15',rows};
  const highlight = html => html.match(/class="qqq-rate-highlight" aria-current="true"><th scope="row">([^<]+)/)?.[1];
  for (const date of ['2026-10-06','2026-09-16','2026-12-10','2025-12-10']) {
    assert.equal(highlight(chart(date,current)), '50 BP');
  }
  assert.match(chart(high.date,current),/本轮加息累计 <b>\+50 BP<\/b> · 2 次 · 2026-09-17 起/);
  assert.equal(highlight(chart(high.date, {...current,asOf:'2026-12-09'})), '25 BP');
  assert.equal(highlight(chart(high.date, {...current,rows:rows.slice(-1)})), undefined);
  const hold = {...current, rows:[...rows,{...rows.at(-1),date:'2026-12-12'}]};
  assert.match(chart(high.date,hold),/\+50 BP<\/b> · 2 次/);
  const cut = {...current, rows:[...rows,{date:'2026-12-12',lower:3.625,upper:3.875}],cached:true};
  const html = chart('2026-12-10',cut);
  assert.equal(highlight(html), '-37.5 BP');
  assert.match(html, /本轮降息累计 <b>-37.5 BP<\/b> · 1 次 · 2026-12-12 起 · 截至 2026-12-15 · 缓存/);
  const next = {...current, rows:[...cut.rows,{date:'2026-12-15',lower:3.75,upper:4}]};
  assert.equal(highlight(chart(high.date,next)), '12.5 BP');
});

test('implied discount rate rise inverts the constant-growth model relative to the reference high', () => {
  const inputs = {riskFree:5.27, beta:1.30, premium:3.70, growth:3};
  const high = {date:'2026-10-06',close:31224.47};
  const implied = (price, params = inputs, anchor = high) =>
    renderQqqRateScenarios(price,params,anchor).match(/data-rate-implied>([^<]+)/)[1];
  assert.equal(implied(high.close),'0.00 BP');
  assert.equal(implied(high.close * 708 / (708 + 110.77)),'110.77 BP');
  assert.equal(implied(2 * high.close),'-354.00 BP');
  assert.equal(implied(0),'—');
  assert.equal(implied(high.close,{...inputs,growth:10.08}),'—');
  assert.equal(implied(high.close,inputs,null),'—');
});
