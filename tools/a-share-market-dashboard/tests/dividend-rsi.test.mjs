import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDividendDailyRsi, calculateDividendMonthlyRsi, renderDividendRsiStrategy, renderDividendRsiChart, renderDividendMarketIndicators } from '../src/app.mjs';
const asOf = new Date('2026-11-17T08:00:00Z');
function history(prices) {
  let day = new Date('2026-09-01T00:00:00Z');
  return prices.map(close => {
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    day.setUTCDate(day.getUTCDate() + 1);
    return { date, close };
  });
}
test('daily RSI matches a known Wilder seed and smoothing step', () => {
  const rows = history([44.34,44.09,44.15,43.61,44.33,44.83,45.10,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28,46]);
  const result = calculateDividendDailyRsi(rows, { asOf });
  assert.ok(Math.abs(result.previousRsi - 70.464135) < 0.000001);
  assert.ok(Math.abs(result.rsi - 66.249619) < 0.000001);
  assert.equal(result.count, 16);
  assert.equal(calculateDividendDailyRsi(rows.slice(0,14), {asOf}).rsi, null);
  assert.equal(calculateDividendDailyRsi(rows.slice(0,15), {asOf}).previousRsi, null);
});
test('rising, falling and flat closes remain finite and missing data stays blank', () => {
  for (const [prices, expected] of [[Array.from({length:16},(_,i)=>i+1),100],[Array.from({length:16},(_,i)=>20-i),0],[Array(16).fill(10),50]]) {
    assert.equal(calculateDividendDailyRsi(history(prices), {asOf}).rsi, expected);
  }
  const empty = renderDividendRsiStrategy([], {asOf});
  assert.match(empty, /data-status="missing"/);
  assert.doesNotMatch(empty, /NaN|Infinity|--position:/);
});
test('Shanghai close cutoff excludes intraday and future rows; dates are normalized', () => {
  const rows = [...history(Array(16).fill(10)), {date:'2026-11-17',close:20}, {date:'2026-11-18',close:30}, {date:'2026-11-15',close:50}, {date:'invalid',close:50}];
  assert.equal(calculateDividendDailyRsi(rows, {asOf:new Date('2026-11-17T06:59:00Z')}).rsi, 50);
  const result = calculateDividendDailyRsi(rows.reverse(), {asOf:new Date('2026-11-17T07:00:00Z')});
  assert.equal(result.date, '2026-11-17');
  assert.equal(result.rsi, 100);
  assert.equal(result.count,17);
});

test('RSI chart displays a calendar year without restarting smoothing', () => {
  const rows = history(Array.from({length:100}, (_,i)=>100+i%7));
  const result = calculateDividendDailyRsi(rows, {asOf:new Date('2027-03-01T08:00:00Z')});
  assert.equal(result.series.length,86);
  assert.equal(result.series.at(-1).rsi,result.rsi);
  const chart = renderDividendRsiChart(result.series);
  assert.match(chart,/近1年 · 86个交易日/);
  assert.equal((chart.match(/<circle/g)||[]).length,86);
  assert.equal((chart.match(/class="rsi-reference"/g)||[]).length,2);
  assert.ok(chart.includes(result.series.at(-60).date));
  assert.ok(chart.includes(result.date));
  assert.doesNotMatch(chart,/NaN|Infinity/);
  assert.equal(renderDividendRsiChart([]),'');
  assert.doesNotMatch(renderDividendRsiChart(result.series.slice(0,1)),/NaN|Infinity/);
});

test('fixed ETF chart omits repeated identity and never substitutes CSI data when ETF data is missing', () => {
  const options = {asOf, namespace:'spdividend', indexName:'南方红利低波50ETF', indexCode:'515450', unit:'元', decimals:3};
  const empty = renderDividendMarketIndicators([], options);
  assert.match(empty,/<h3 id="spdividend-market-indicators-heading">动量信号<\/h3>/);
  assert.doesNotMatch(empty,/南方红利低波50ETF · 515450/);
  assert.match(empty,/data-status="missing"/);
  assert.doesNotMatch(empty,/信号2|中证红利|<svg/);
  const filled = renderDividendMarketIndicators(monthRows(Array(8).fill(1.491)), options);
  assert.doesNotMatch(filled,/最新收盘|前一月 RSI|较前月变化|图表参考线/);
  assert.match(filled,/spdividend-market-indicators-heading/);
  assert.match(filled,/data-dividend-price-rsi=/);
});

function monthRows(prices) {
  return prices.map((close,i) => {
    const date = new Date(Date.UTC(2025, 10+i+1, 0));
    while ([0,6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate()-1);
    return {date:date.toISOString().slice(0,10),close};
  });
}
test('monthly RSI uses month-end closes across years, six changes and Wilder smoothing', () => {
  const rows = monthRows([10,12,11,14,13,15,14,16]);
  const result = calculateDividendMonthlyRsi([...rows,{date:'2025-11-03',close:999}].reverse(),{asOf});
  assert.equal(result.count,8);
  assert.ok(Math.abs(result.previousRsi-70)<1e-9);
  assert.ok(Math.abs(result.rsi-100*47/62)<1e-9);
  assert.equal(result.series.length,2);
  assert.equal(result.isPartialMonth,false);
  assert.equal(calculateDividendMonthlyRsi(rows.slice(0,6),{asOf}).rsi,null);
  assert.equal(calculateDividendMonthlyRsi(rows.slice(0,7),{asOf}).previousRsi,null);
});
test('monthly RSI marks the current month dynamic and excludes intraday and future prices', () => {
  const rows = [...monthRows(Array(8).fill(10)),{date:'2026-11-16',close:12},{date:'2026-11-17',close:5},{date:'2026-12-01',close:100}];
  const options={asOf:new Date('2026-11-17T06:59:00Z')};
  const result=calculateDividendMonthlyRsi(rows,options);
  assert.equal(result.date,'2026-11-16');
  assert.equal(result.count,9);
  assert.equal(result.rsi,100);
  assert.equal(result.isPartialMonth,true);
  const html=renderDividendMarketIndicators(rows,options);
  assert.match(html,/高位观察/);
  assert.match(html,/周线下穿仍在每周最后交易日收盘确认/);
  assert.doesNotMatch(html,/前一月 RSI/);
  assert.equal(calculateDividendMonthlyRsi([],options).status,'missing');
  assert.equal(calculateDividendMonthlyRsi(monthRows(Array(8).fill(10)),options).rsi,50);
});

test('market indicators render the price signal chart regardless of legacy RSI selections', () => {
 for (const selectedTimeframe of ['day','month',undefined]) {
  const html=renderDividendMarketIndicators(monthRows(Array(8).fill(10)),{asOf,selectedTimeframe});
  assert.match(html,/RSI\(6\)/);
  assert.match(html,/data-dividend-price-rsi=/);
  assert.doesNotMatch(html,/data-rsi-timeframe="day"|data-dividend-rsi-select|RSI\(14\)/);
  assert.doesNotMatch(html,/data-rsi-timeframe="month"[^>]+ hidden/);
  assert.doesNotMatch(html,/data-rsi-range=/);
  assert.match(html,/周线下穿30/);
  assert.match(html,/月线上穿80/);
 }
});

test('daily and monthly RSI reference lines use 20/80 with matching axis and accessible labels', () => {
  for (const monthly of [false, true]) {
    const chart = renderDividendRsiChart([{date:'2026-11-17',rsi:50}], {monthly});
    assert.match(chart, /参考线20和80/);
    assert.deepEqual([...chart.matchAll(/<span style="top:[^"]+">(\d+)<\/span>/g)].map(match=>Number(match[1])), [100,80,50,20,0]);
    const lines = [...chart.matchAll(/class="rsi-reference"[^>]+y1="([^"]+)"/g)].map(match=>Number(match[1]));
    assert.equal(lines.length, 2);
    assert.ok(Math.abs(lines[0]-38.4)<1e-9);
    assert.ok(Math.abs(lines[1]-141.6)<1e-9);
    const card = renderDividendRsiStrategy([], {rsiTimeframe:monthly?'month':'day'});
    assert.doesNotMatch(card, /dividend-detail-metrics/);
  }
});


test('price card moves supporting notes into disclosure and displays the actual update time in its header', () => {
  const rows=history(Array.from({length:20},(_,i)=>10+i));
  const html=renderDividendMarketIndicators(rows,{asOf,unit:'元',indexFetchedAt:'2026-11-17T01:02:03Z',monthlyQuoteError:'报价更新失败：HTTP 502'});
  const [main,method]=html.split('data-dividend-disclosure="price-rsi-method"');
  for(const text of ['报价更新失败：HTTP 502','前复权日收盘价','候选规则预览','RSI折线按周']) {
    assert.ok(!main.replace(/<[^>]+>/g,'').includes(text),text);
    assert.ok(method.includes(text),text);
  }
  assert.match(main,/data-price-rsi-updated>数据更新 2026-11-17 09:02:03/);
  assert.match(renderDividendMarketIndicators(rows,{asOf,indexFetchedAt:'invalid'}),/data-price-rsi-updated>数据截至 2026-/);
  assert.match(renderDividendMarketIndicators([],{asOf}),/data-price-rsi-updated>数据截至 暂无数据/);
});
