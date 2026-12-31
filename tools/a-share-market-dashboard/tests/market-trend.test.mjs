import assert from 'node:assert/strict';
import test from 'node:test';
import {dividendGrowthPoints, dividendTrendPoints, dividendTrendChart} from '../src/dividend-market-trend.mjs';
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

const sample = (date, value, coverage=100) => ({
  date, profit:{value, coverage}, dividend:{value:0, coverage:95},
});

test('成分股增长只沿用之前的观测，超过35天或缺价时中断，不填零',()=>{
  const rows=dividendGrowthPoints([...daily,{date:'2026-07-09',close:2},{date:'2026-07-10',close:2}],
    [sample('2026-06-04',-2),sample('2026-06-02',4),{date:'2026-06-03',error:'缺少同日收盘价'}]);
  assert.deepEqual(rows.map(r=>r.profit),[null,4,null,-2,-2,-2,null]);
  assert.equal(rows[2].reason,'缺少同日收盘价');
  assert.equal(rows[5].asOf,'2026-06-04');
  assert.equal(rows[6].dividend,null);
  assert.match(rows[6].reason,/35天/);
});

test('两项覆盖率独立，百分比刻度共用，缺口不跨接',()=>{
  const rows=dividendGrowthPoints(daily,[sample(daily[0].date,3,90),sample(daily[1].date,2,89.99),
    sample(daily[3].date,-3),sample(daily[4].date,0)]);
  assert.deepEqual(rows.map(r=>r.profit),[3,null,null,-3,0]);
  assert.deepEqual(rows.map(r=>r.dividend),[0,0,0,0,0]);
  for(const width of [320,1024]) {
    const {svg,ry}=dividendTrendChart(rows,width,true);
    assert.ok(ry(3)<ry(0) && ry(0)<ry(-3));
    assert.equal(svg.match(/data-series="profit"[^>]* d="([^"]+)"/)[1].match(/M/g).length,2);
    assert.equal(svg.match(/data-series="dividend"[^>]* d="([^"]+)"/)[1].match(/M/g).length,1);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
  }
  const {svg}=dividendTrendChart(dividendGrowthPoints(daily,[]),320,true);
  assert.match(svg,/mc-index-line/);
  assert.match(svg,/暂无有效增长数据/);
});
