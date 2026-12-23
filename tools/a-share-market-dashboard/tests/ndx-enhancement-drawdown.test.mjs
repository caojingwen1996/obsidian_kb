import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderNdxEnhancementComparison } from '../src/dividend-price-rsi.mjs';
import { ndxDrawdownComparison, ndxDrawdownRounds, ndxDrawdownPeriodDays, renderNdxDrawdownChart, renderNdxDrawdownDetail } from '../src/ndx-enhancement-drawdown.mjs';
import { ndxTemperatureReplay, ndxDefaultDrawdownBuyRule, ndxDefaultBuyCycle, replayNdxEnhancement } from '../src/qqq-temperature.mjs';

const dates = ['2025-01-02','2025-01-03','2025-01-06','2025-01-07','2025-01-08','2025-01-09','2025-01-10','2025-01-13','2025-01-14'];
const pointsFromCloses = closes => closes.map((close,i)=>({date:dates[i],close}));

test('回撤轮次以最近一次历史前高为起点，重新达到前高即收复', () => {
  const points = pointsFromCloses([100,100,92,85,96,100,102,90,84]);
  const [closed,open] = ndxDrawdownRounds(points);
  assert.equal(closed.peak.date,dates[1]);
  assert.equal(closed.days[closed.bottom].close,85);
  assert.equal(closed.days.at(-1).date,dates[5]);
  assert.equal(closed.recovered,true);
  assert.equal(open.peak.date,dates[6]);
  assert.equal(open.days[open.bottom].close,84);
  assert.equal(open.recovered,false);
});

test('按整轮统计买入，同日多档合并，后续跌幅从各笔买入日起算', () => {
  const points = pointsFromCloses([100,75,82,80,74,95,101,83,79]);
  points[1].tradeSignal = {buys:[{key:'middle',label:'月线中轨'}]};
  points[3].tradeSignal = {buys:[{key:'lower',label:'月线下轨'},{key:'three-year',label:'三年线'}]};
  points[4].tradeSignal = {buys:[{key:'five-year',label:'五年线'}]};
  const source = structuredClone(points);
  const [first,second] = ndxDrawdownRounds(points);
  assert.equal(first.peak.date,dates[0]);
  assert.deepEqual(first.buys.map(({day,tiers})=>[day,tiers.map(tier=>tier.key)]),[[1,['middle']],[3,['lower','three-year']],[4,['five-year']]]);
  assert.ok(Math.abs(first.buys[1].after - (-.075)) < 1e-10);
  assert.equal(first.buys[2].after,0);
  assert.equal(second.buys.length,0);
  assert.deepEqual(points,source);
});

const replay = rows => ndxTemperatureReplay(rows,undefined,undefined,ndxDefaultDrawdownBuyRule,undefined,ndxDefaultBuyCycle);

test('增强收益从 1996 年起算，2000 年回撤的五档持仓保留至收复前高', () => {
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8'));
  const {points,fullPoints} = replay(daily.filter(row=>row.date <= '2015-11-03'));
  const round = ndxDrawdownRounds(fullPoints).find(item=>item.peak.date === '2000-03-27');
  assert.equal(round.days.at(-1).date,'2015-11-03');
  assert.deepEqual(round.buys.map(buy=>buy.point.date),['2000-04-12','2000-05-23','2000-12-20','2001-03-16','2002-07-02']);
  assert.equal(points[0].date,'1996-01-02');
  const lot = replayNdxEnhancement(points).rounds.find(item=>item.orders[0].date === '2000-04-12');
  assert.deepEqual(lot.orders.map(order=>order.date),round.buys.map(buy=>buy.point.date));
  assert.equal(lot.closed,'2015-11-03');
  assert.equal(lot.proceeds,5);
});

function saleDots(round) {
  const svg = renderNdxDrawdownChart([{round,days:round.days}],round,{width:700,unitYuan:100});
  return [...svg.slice(svg.indexOf('<g class="ndx-drawdown-sell"')).matchAll(
    /data-buy-level="([^"]*)"\s+data-chart-readout-index="(\d+)">\s*<circle [^>]*r="9"\/>\s*<text [^>]*>(\d+)<\/text>/g
  )].map(([,level,day,n])=>[level,Number(day),Number(n)]);
}

test('2000 年回撤按整轮斐波那契 61.8% 反弹位逐笔回本，卖出只解锁已回本的档位',()=>{
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8'));
  const rule = {type:'recovery',recovery:61.8};
  const {fullPoints} = ndxTemperatureReplay(daily.filter(row=>row.date <= '2015-11-03'),
    undefined,undefined,ndxDefaultDrawdownBuyRule,undefined,ndxDefaultBuyCycle,rule);
  const cycle = ndxDrawdownRounds(fullPoints,undefined,rule).find(round=>round.peak.date === '2000-03-27');
  const result = replayNdxEnhancement(cycle.days,rule);
  const deep = result.rounds.find(lot=>lot.orders[0].date === '2002-07-02');
  assert.equal(deep.referenceHigh,4704.73);
  assert.equal(deep.referenceLow,804.64);
  assert.equal(deep.closed,'2013-09-18');
  const svg = renderNdxDrawdownChart([{round:cycle,days:cycle.days}],cycle,{width:700,unitYuan:100});
  assert.ok(svg.includes('2007-10-31 · 第'));
  assert.ok(svg.includes('本轮低点 804.64 · 反弹 36.78%\\n61.8% 反弹位 3,214.90 点'));
  assert.ok(svg.includes('本轮低点 3,023.42 · 反弹 0.00%\\n61.8% 反弹位 4,062.47 点'));
  assert.equal(result.rounds[0].referenceLow,3023.42);
  assert.deepEqual(cycle.buys.map(buy=>buy.tiers[0].threshold),[-20,-35,-20,-35,-50,-65,-80,-20,-20]);
  assert.deepEqual(cycle.buys.map(b=>b.number),[1,2,1,2,3,4,5,1,1]);
  assert.deepEqual(cycle.sales.map(sale=>[cycle.days[sale.day].date,sale.buys.map(b=>b.number),sale.proceeds]),[
    ['2000-08-31',[1,2],2],['2013-09-18',[2,3,4,5],4],['2014-03-04',[1],1],
    ['2014-06-13',[1],1],['2014-10-17',[1],1],
  ]);
  assert.deepEqual(saleDots(cycle),cycle.sales.flatMap(({day,buys})=>buys.map(b=>[b.tiers.at(-1).key,day,b.number])));
  assert.equal(result.recoveredUnits,9);
  assert.equal(result.netPrincipal,0);
});

test('2000 年固定收益 19% 只在各自首次达标日回本，卖点保留实际买入编号',()=>{
  const {daily} = JSON.parse(readFileSync(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8'));
  const rule = {type:'fixed-return',gain:19};
  const {fullPoints} = ndxTemperatureReplay(daily.filter(row=>row.date <= '2015-11-03'),
    undefined,undefined,ndxDefaultDrawdownBuyRule,undefined,ndxDefaultBuyCycle,rule);
  const round = ndxDrawdownRounds(fullPoints,undefined,rule).find(r=>r.peak.date === '2000-03-27');
  const sales = round.sales.map(s=>[s.point.date,s.buys.map(b=>[b.number,b.point.date]),s.proceeds]);
  assert.deepEqual(sales[0],['2000-06-02',[[2,'2000-05-23']],1]);
  assert.deepEqual(sales.at(-1),['2014-11-28',[[1,'2000-04-12']],1]);
  assert.ok(!sales.some(([date])=>date === '2000-06-19'));
});

test('独立买卖完成后从 1 重新编号，重复编号保留各自的买入日期和档位',()=>{
  const points = pointsFromCloses([100,80,90,60,88,100]);
  points[1].tradeSignal = {referenceHigh:100,buys:[{key:'drawdown-1'}]};
  points[3].tradeSignal = {referenceHigh:100,buys:[{key:'drawdown-2'}]};
  const [round] = ndxDrawdownRounds(points,undefined,{type:'fixed-return',gain:10});
  assert.deepEqual(round.buys.map(b=>b.number),[1,1]);
  assert.deepEqual(round.sales.map(s=>s.buys[0].point.date),[dates[1],dates[3]]);
  assert.deepEqual(saleDots(round),[['drawdown-1',2,1],['drawdown-2',4,1]]);
});

test('交易表合并买卖并按交易日升序排列，同日先卖后买，重用编号仍定位原日期',()=>{
  const points = pointsFromCloses([100,75,83,95,100]);
  for (const i of [1,2]) points[i].tradeSignal = {referenceHigh:100,buys:[{key:'drawdown-1',label:'测试条件'}]};
  const [round] = ndxDrawdownRounds(points,undefined,{type:'fixed-return',gain:10});
  const html = renderNdxDrawdownDetail(round,10000);
  assert.equal(html.match(/<table /g).length,1);
  assert.deepEqual([...html.matchAll(/data-ndx-drawdown-(buy|sell)="(\d+)"/g)].map(m=>m.slice(1)),[
    ['buy','1'],['sell','2'],['buy','2'],['sell','3'],
  ]);
  assert.deepEqual([...html.matchAll(/<time datetime="([^"]+)"/g)].map(m=>m[1]),[dates[0],dates[1],dates[2],dates[2],dates[3]]);
  assert.match(html,/测试条件<small>再跌/);
  assert.match(html,/收回本金<small>10,000\.00 元/);
  assert.doesNotMatch(html,/data-ndx-record|买入记录|卖出记录/);
});

test('部分卖出后继续编号，前面的买入全部卖出后才重置',()=>{
  const points = pointsFromCloses([100,80,50,75,60,76,82,70,100]);
  for (const i of [1,2,4,7]) points[i].tradeSignal = {referenceHigh:100};
  const [round] = ndxDrawdownRounds(points,undefined,{type:'recovery',recovery:50});
  assert.deepEqual(round.buys.map(b=>b.number),[1,2,3,1]);
  assert.deepEqual(round.sales.map(s=>[s.day,s.buys[0].number]),[[3,2],[5,3],[6,1],[8,1]]);
  const [open] = ndxDrawdownRounds(points.slice(0,6),undefined,{type:'recovery',recovery:50});
  assert.deepEqual(open.buys.map(b=>b.number),[1,2,3]);
});

const coreValues = (round,amount) => {
  const html = renderNdxDrawdownDetail(round,amount).split('class="ndx-drawdown-core">')[1].split('</dl>')[0];
  return [...html.matchAll(/<dd>([^<]+)<\/dd>/g)].map(match=>match[1]);
};

test('本轮核心指标独立计入本轮买入，收复日结算，未收复按末日估值',()=>{
  const points = pointsFromCloses([100,80,100,80,60]);
  const dates = ['2024-12-31','2025-01-01','2026-01-01','2026-01-02','2027-01-02'];
  points.forEach((p,i)=>{p.date = dates[i];});
  points[1].tradeSignal = {referenceHigh:100,buys:[{label:'两份',units:2}]};
  points[3].tradeSignal = {referenceHigh:100};
  const [first,second] = ndxDrawdownRounds(points,undefined,{type:'reclaim-high'});
  assert.deepEqual(coreValues(first,10000),['50','5,000.00','365.0','25.00%','20,000.00']);
  assert.deepEqual(coreValues(first,5000),['25','2,500.00','365.0','25.00%','10,000.00']);
  assert.deepEqual(coreValues(second,10000),['0','-2,500.00','365.0','-25.00%','10,000.00']);
  const [empty] = ndxDrawdownRounds(points,{}, {type:'reclaim-high'});
  assert.deepEqual(coreValues(empty,10000),['0','0.00','—','—','0.00']);
});

test('同轮五项核心指标按各自的成交与止盈规则计算，忽略前高日、锁定买点和轮外信号',()=>{
  const points = pointsFromCloses([100,80,90,100,75,60]);
  const signal = {referenceHigh:100};
  const signalsByDate = Object.fromEntries([0,1,4].map(i=>[dates[i],{...points[i],tradeSignal:signal}]));
  const plans = [
    {name:'前高止盈',signalsByDate,sellRule:{type:'reclaim-high'}},
    {name:'固定收益止盈',signalsByDate,sellRule:{type:'fixed-return',gain:10}},
    {name:'未触发',signalsByDate:{[dates[1]]:{...points[1],drawdownCrossing:signal}},sellRule:{type:'reclaim-high'}},
  ];
  const [first,second] = ndxDrawdownRounds(points,signalsByDate,plans[0].sellRule);
  const columns = ndxDrawdownComparison(first,plans,10000,'固定收益止盈');
  assert.deepEqual(columns.map(c=>c.selected),[false,true,false]);
  assert.deepEqual(columns.map(c=>c.metrics.buys),[1,1,0]);
  assert.deepEqual(columns.map(c=>c.metrics.averageDays),[4,3,null]);
  assert.deepEqual(columns.map(c=>c.metrics.peakCapital),[10000,10000,0]);
  assert.ok(Math.abs(columns[0].metrics.retained - 25) < 1e-8);
  assert.ok(columns[1].metrics.retained < columns[0].metrics.retained);
  assert.equal(columns[2].metrics.annualized,null);
  const html = renderNdxEnhancementComparison(columns,{coreOnly:true});
  assert.equal(html.match(/scope="row"/g).length,5);
  assert.equal(html.match(/<td class="is-selected">/g).length,5);
  assert.match(html,/无买入/);
  assert.doesNotMatch(html,/次要指标|辅助指标|交易对账/);
  const open = ndxDrawdownComparison(second,plans,5000,'前高止盈');
  assert.equal(open[0].metrics.peakCapital,5000);
  assert.ok(Math.abs(open[0].metrics.profit + 1000) < 1e-8);
  assert.equal(open[0].metrics.averageDays,1);
});

test('移动止盈的收复后卖出只列入明细，本轮指标截止收复日',()=>{
  const points = pointsFromCloses([100,80,100,110,102]);
  points[1].tradeSignal = {referenceHigh:100};
  const [round] = ndxDrawdownRounds(points,undefined,{type:'trailing',trail:5});
  assert.equal(round.sales[0].day,4);
  assert.deepEqual(coreValues(round,10000).slice(0,3),['0','2,500.00','3.0']);
});

test('按所选策略关联卖出，同日多笔或合并持仓均只计一次，收复后卖出仍归原轮',()=>{
  const points = pointsFromCloses([100,80,65,100,110,102,80]);
  const signals = Object.fromEntries([1,2,6].map(day=>[dates[day],{...points[day],tradeSignal:{referenceHigh:day === 6 ? 110 : 100}}]));
  for (const rule of [{type:'reclaim-high'},{type:'recovery',recovery:80},{type:'trailing',trail:5}]) {
    const [first,next] = ndxDrawdownRounds(points,signals,rule);
    const day = rule.type === 'trailing' ? 5 : 3;
    assert.equal(first.days.length,4);
    assert.deepEqual(first.sales,[{day,point:points[day],buys:first.buys,proceeds:2}]);
    assert.deepEqual(saleDots(first),day === 3 ? [['',3,1],['',3,2]] : []);
    assert.equal(next.buys.length,1);
    assert.deepEqual(next.sales,[]);
  }
});

test('增强收益包含 2005 年的买卖，回撤视角保留回测结束后的买点与收复日', () => {
  const dates = ['2005-12-28','2005-12-29','2005-12-30','2026-12-31','2027-01-04','2027-01-05'];
  const {points,fullPoints,limited} = replay([100,75,100,110,80,110].map((close,i)=>({date:dates[i],close})));
  assert.deepEqual(ndxDrawdownRounds(fullPoints).map(r=>[r.peak.date,r.buys[0].point.date,r.days.at(-1).date,r.recovered]),
    [[dates[0],dates[1],dates[2],true],[dates[3],dates[4],dates[5],true]]);
  assert.deepEqual(points.map(p=>p.date),dates.slice(0,4));
  assert.equal(limited,true);
});

test('缺少行情或最大回撤不足 15% 时无可展示轮次', () => {
  const points = pointsFromCloses([100,98,90,100,87]);
  assert.deepEqual(ndxDrawdownRounds([]),[]);
  assert.deepEqual(ndxDrawdownRounds(points),[]);
});

test('回撤快捷区间从各轮前高按日历取满年，遇闰日对齐月末', () => {
  const days = ['2020-02-29','2021-02-26','2021-02-28','2021-03-01','2023-02-28','2023-03-01']
    .map(date=>({date}));
  const round = {peak:days[0],days};
  assert.deepEqual(ndxDrawdownPeriodDays(round,12),days.slice(0,3));
  assert.deepEqual(ndxDrawdownPeriodDays(round,36),days.slice(0,5));
  assert.equal(ndxDrawdownPeriodDays(round,60),days);
  assert.equal(ndxDrawdownPeriodDays(round,0),days);

  const later = {peak:days[3],days:days.slice(3)};
  assert.deepEqual(ndxDrawdownPeriodDays(later,12),[days[3]]);
});
