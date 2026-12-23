import assert from 'node:assert/strict';
import test from 'node:test';
import {dividendTrendPoints, dividendTrendChart} from '../src/dividend-market-trend.mjs';
import etf from '../data/红利信号/南方红利低波50ETF.json' with {type:'json'};
import bonds from '../data/红利信号/中国10年期国债收益率.json' with {type:'json'};

const daily = [1,2,3,4,5].map(n=>({date:'2026-06-0'+n,close:1.5}));
test('按国债观测日对齐，保留 ETF 交易日，缺口两侧不连线',()=>{
  const rows = dividendTrendPoints(daily,[{date:daily[0].date,value:2},{date:daily[1].date,value:1.7}],
    [{date:daily[2].date,bondDate:daily[1].date,bondYield:1.8},{bondDate:daily[3].date,bondYield:0}],
    {bondDate:daily[4].date,bond10yYield:1.6});
  assert.deepEqual(rows.map(r=>r.rate),[2,1.8,null,0,1.6]);
  const chart = dividendTrendChart(rows,300);
  assert.equal(chart.svg.match(/class="mc-rate-line" d="([^"]+)"/)[1].match(/M/g).length,2);
  assert.ok(chart.ry(2)<chart.ry(0));
  assert.doesNotMatch(chart.svg,/NaN|Infinity/);
});
test('没有同期收益率或只有一个观测值时仍可查看价格',()=>{
  for (const series of [[],[{date:daily[0].date,value:1.7}]]) {
    const {svg} = dividendTrendChart(dividendTrendPoints(daily,series),1000);
    assert.match(svg,/mc-index-line/);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
    if (!series.length) assert.match(svg,/暂无同期国债数据/);
    else assert.match(svg,/r="2" fill="var\(--mc-gold\)"/);
  }
});
test('历史全区间使用 515450 前复权与国债百分数',()=>{
  assert.equal(etf.priceBasis,'qfq');
  const rows = dividendTrendPoints(etf.daily,bonds.points);
  assert.equal(rows.length,etf.daily.length);
  assert.equal(rows[0].close,etf.daily[0].close);
  assert.equal(rows[0].rate,bonds.points.find(r=>r.date===rows[0].date).value);
  const chart = dividendTrendChart(rows,1200);
  assert.doesNotMatch(chart.svg,/NaN|Infinity|undefined/);
  assert.ok(chart.x(rows[0].day)<chart.x(rows.at(-1).day));
  assert.ok(Math.abs((chart.y(.8)+chart.y(1.25))/2-chart.y(1))<1e-6);
});
