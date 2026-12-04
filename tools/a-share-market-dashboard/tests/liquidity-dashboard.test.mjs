import test from 'node:test';
import assert from 'node:assert/strict';
import { financingBalanceChanges, renderFinancingBalanceChanges, liquidityVerdict, renderLiquidityRows, renderLiquidityChart, renderLiquiditySources, renderFundingMonitor, liquidityUpdateTime } from '../src/liquidity-dashboard.mjs';

test('missing and partial coverage are explicit; zero is a valid score', () => {
  assert.equal(liquidityVerdict({score: null}), '数据不足');
  assert.match(liquidityVerdict({score: 0, label: '中性', complete: false}), /部分指标.*0 分/);
});
test('optional unavailable flow is hidden, ordinary unavailable metrics remain visible', () => {
  const html=renderLiquidityRows([
    {id:'flow',name:'主力',status:'missing',optional:true},
    {id:'vix',name:'VIX',status:'missing',score:null},
    {id:'south',name:'南向',status:'ok',reference:true,score:null,value:0}
  ],'vix');
  assert.doesNotMatch(html,/主力/);assert.match(html,/VIX/);assert.match(html,/不计分/);assert.match(html,/参考项/);assert.match(html,/>0<\/strong>/);
});
test('source strings are escaped and non-https links are not rendered', () => {
  const html=renderLiquidityChart({name:'<img onerror=x>',rule:'<script>',reason:'<error>',points:[],sourceUrls:['javascript:alert(1)']});
  assert.doesNotMatch(html,/<img|<script|javascript:/);assert.match(html,/&lt;img/);assert.match(html,/历史观测不足/);
});
test('flat data has finite geometry and history exposes actual observations', () => {
  const html=renderLiquidityChart({id:'vix',name:'VIX',rule:'',unit:'点',change:null,baseline:null,points:[{date:'2026-11-03',value:20},{date:'2026-11-04',value:20}]});
  assert.doesNotMatch(html,/NaN|Infinity/);assert.match(html,/2026-11-04/);assert.match(html,/2 条/);
});

test('source disclosure separates configured fallback from actual cached or missing source', () => {
  const html=renderLiquiditySources({provider:'free',metrics:[
    {id:'yield',source:'东财 · 美国国债收益率',date:'2026-11-04',status:'ok',cached:true,sourceUrls:['https://data.eastmoney.com/cjsj/zmgzsyl.html']},
    {id:'walcl',source:'待获取',status:'missing',reason:'取数失败 <error>',sourceUrls:[]},
    {id:'flow',source:'待获取',status:'missing',optional:true}
  ]});
  assert.match(html,/Tushare-data Python us_tycr/);
  assert.match(html,/东财 · 美国国债收益率/);
  assert.match(html,/读取有效缓存 · 观测日期 2026-11-04/);
  assert.match(html,/未取得数据/);
  assert.match(html,/取数失败 &lt;error&gt;/);
  assert.match(html,/主力资金净流入/);
  assert.match(html,/本页当前没有使用 Wind 数据/);
  assert.doesNotMatch(renderLiquiditySources({provider:'wind',metrics:[]}),/本页当前没有使用 Wind 数据/);
});

test('funding monitoring distinguishes missing, stale, zero and actual prior dates', () => {
  const base = {unit:'亿元',rule:'订单代理 <说明>',points:[],change:null,baseline:null,previous:null,percentile:null,sampleCount:0};
  const monitor = {cards:[
    {...base,id:'cn_margin_net',name:'融资',value:0,date:'2026-11-04',status:'ok',direction:'净额为零',percentile:50,sampleCount:60,previous:{date:'2026-10-30',value:1}},
    {...base,id:'cn_super_flow',name:'超大单',value:2,status:'stale',reason:'旧数据'},
    {...base,id:'cn_etf_flow',name:'ETF配置盘',value:null,status:'missing',reason:'尚未接入申赎数据'},
  ],breadth:[],note:'观察项，不计分',percentileRule:'不足60个不计算'};
  const html=renderFundingMonitor(monitor);
  assert.match(html,/前次 \+1 亿元 · 2026-10-30/);
  assert.match(html,/近60次分位 P50/);
  assert.match(html,/净额为零/);
  assert.match(html,/旧数据 · 暂不判断分位/);
  assert.match(html,/尚未接入申赎数据/);
  assert.match(html,/&lt;说明&gt;/);
  assert.doesNotMatch(html,/NaN|undefined|Infinity/);
  const source=renderLiquiditySources({provider:'free',metrics:[],fundingMonitor:monitor});
  assert.match(source,/fund_share \+ fund_nav/);
  assert.match(source,/尚未接入申赎数据/);
});

test('Wind ETF source, coverage and background progress are explicit', () => {
  const metric={id:'cn_etf_flow',name:'ETF配置盘',value:12,status:'ok',date:'2026-11-04',
    transport:'wind-mcp',source:'Wind MCP',updatedAt:'2026-11-06T01:03:00Z',cached:true,percentile:null,sampleCount:2,points:[],
    change:null,baseline:null,coverage:{received:1370,expected:1370,universeDate:'2026-11-05'},
    refresh:{running:true,message:'正在读取Wind申赎数据',completedBatches:5,totalBatches:28}};
  const monitor={cards:[metric],breadth:[]};
  const sources=renderLiquiditySources({provider:'free',metrics:[],fundingMonitor:monitor});
  assert.match(sources,/ETF已启用Wind MCP后台取数/);
  assert.match(sources,/1,370 \/ 1,370 只ETF/);
  assert.match(sources,/完成 5 \/ 28 批/);
  assert.doesNotMatch(sources,/本页当前没有使用 Wind 数据|读取本地导入/);
  const card=renderFundingMonitor(monitor);
  assert.match(card,/完成后自动更新/);
  assert.match(card,/分位待积累 · 2 \/ 60/);
  assert.match(card,/数据日期：2026-11-04/);
  assert.match(card,/更新时间：2026\/11\/06 09:03:00（北京时间）/);
  assert.match(card,/每日09:00自动更新/);
  assert.match(sources,/不是Wind发布时间/);
});

test('successful update time is formatted in Shanghai, missing times are not invented', () => {
  assert.equal(liquidityUpdateTime('2026-11-05T16:05:00Z'),'2026/11/06 00:05:00');
  assert.equal(liquidityUpdateTime(null),'暂无成功记录');
  assert.equal(liquidityUpdateTime('bad'),'暂无成功记录');
});

test('breadth does not silently combine counts from different observation dates', () => {
  const html=renderFundingMonitor({cards:[],breadth:[
    {id:'cn_breadth_ratio',value:80,date:'2026-11-05',status:'ok'},
    {id:'cn_breadth_limit_up',value:123,date:'2026-11-04',status:'ok'},
    {id:'cn_breadth_limit_down',value:0,date:'2026-11-05',status:'ok'},
  ]});
  assert.match(html,/>80%<\/strong>/);
  assert.doesNotMatch(html,/>123</);
  assert.match(html,/跌停<\/dt><dd>0/);
  assert.match(html,/首次采集尚无对比/);
});

test('legacy breadth source labels display plain wording without changing cached data', () => {
  const metric={id:'cn_breadth_ratio',source:'乐咕乐股 · 沪深赚钱效应 <来源>',status:'ok',value:50};
  const report={metrics:[],fundingMonitor:{cards:[],breadth:[metric]}};
  const html=renderLiquiditySources(report)+renderLiquidityRows([metric],'cn_breadth_ratio')+renderFundingMonitor(report.fundingMonitor);
  assert.match(html,/市场涨跌分布/);
  assert.match(html,/&lt;来源&gt;/);
  assert.doesNotMatch(html,/赚钱效应/);
  assert.equal(metric.source,'乐咕乐股 · 沪深赚钱效应 <来源>');
});


test('ETF sample estimate exposes coverage and exclusions without a percentile claim', () => {
  const html=renderFundingMonitor({cards:[{id:'cn_etf_flow',name:'ETF申赎净流入（样本估算）',estimate:true,value:12,status:'ok',direction:'净流入',percentile:null,sampleCount:0,coverage:{received:1530,expected:1531,unknown_listing_date:['158905.SZ']},excluded:[{ts_code:'512220.SH',name:'<ETF>',reason:'corporate_action_review'}],rule:'份额变化×净值',reason:'样本非全市场'}],breadth:[]});
  assert.match(html,/1,530 \/ 1,531/);
  assert.match(html,/份额折算或分红待核实/);
  assert.match(html,/&lt;ETF&gt;/);
  assert.match(html,/158905.SZ/);
  assert.match(html,/份额变化×净值/);
  assert.doesNotMatch(html,/近60次分位|Wind MCP|每日09:00/);
});

test('funding trends expose sorted valid observations and accurate extrema without mutating input', async () => {
  const { renderFundingTrend } = await import('../src/liquidity-dashboard.mjs');
  const points = [{date:'2026-11-03',value:10},{date:'2026-11-01',value:-10},{date:'2026-11-02',value:null}];
  const html = renderFundingTrend({name:'融资', value:10, date:'2026-11-03', points});
  assert.match(html,/2026-11-01 至 2026-11-03/);
  assert.match(html,/区间均值<\/dt><dd>0/);
  assert.match(html,/2 条有效观测/);
  assert.match(html,/funding-zero/);
  assert.match(html,/区间最高<\/dt><dd>\+10/);
  assert.match(html,/区间最低<\/dt><dd>-10/);
  assert.equal(points[0].date, '2026-11-03');
  assert.doesNotMatch(html,/NaN|Infinity|undefined/);
});

test('funding trends handle no observations, one observation and flat histories', async () => {
  const { renderFundingTrend } = await import('../src/liquidity-dashboard.mjs');
  for (const values of [[], [0], [0,0], [-15,-15]]) {
    const html = renderFundingTrend({name:'<ETF>',value:null,points:values.map((value,i)=>({date:`2026-11-0${i+1}`,value}))});
    assert.doesNotMatch(html,/NaN|Infinity|undefined|<ETF>/);
    assert.equal(html.includes('<svg'), values.length >= 2);
    assert.match(html,/最新净额<\/dt><dd>—/);
  }
});

test('funding groups default open and navigation has a direct submenu', async () => {
  const { readFile } = await import('node:fs/promises');
  const html=renderFundingMonitor({cards:[{name:'融资',id:'cn_margin_net',points:[],value:0,status:'ok'}]});
  assert.match(html, /<details class="liquidity-funding-section" open><summary class="liquidity-funding-heading">/);
  assert.ok(html.indexOf('funding-trend-chart') < html.indexOf('<details class="liquidity-funding-history"'));
  const template=await readFile(new URL('../src/index.html',import.meta.url),'utf8');
  assert.match(template, /class="nav-item nav-subitem"[^>]*data-view="liquidity-view"/);
});

test('margin balance is a separate stock series with unsigned labels and its own dates', () => {
  const monitor={cards:[{id:'cn_margin_net',name:'杠杆资金 · 融资',status:'ok',unit:'亿元',value:-50,date:'2026-11-16',points:[{date:'2026-11-13',value:10},{date:'2026-11-16',value:-50}]}]};
  const marginBalance={id:'margin',name:'沪深融资余额',unit:'亿元',status:'stale',value:22000,date:'2026-11-13',points:[{date:'2026-11-12',value:21000},{date:'2026-11-13',value:22000}]};
  const html=renderFundingMonitor(monitor,{marginBalance});
  const balance=html.match(/<section class="funding-margin-balance"[\s\S]*?<\/section>/)[0];
  assert.match(balance,/融资余额总额/);
  assert.match(balance,/余额（亿元）/);
  assert.match(balance,/最新余额<\/dt><dd>22,000/);
  assert.match(balance,/前次余额<\/dt><dd>21,000/);
  assert.match(balance,/余额为旧数据/);
  assert.doesNotMatch(balance,/最新净额|每日净额|\+22,000|2026-11-16/);
  assert.match(html,/每日融资净买入/);
  assert.match(html,/最新净额<\/dt><dd>-50/);
  assert.equal((html.match(/class="funding-trend-chart"/g)||[]).length,2);
  const missing=renderFundingMonitor(monitor);
  assert.match(missing,/最新余额<\/dt><dd>—/);
  assert.doesNotMatch(missing,/NaN|Infinity/);
});

test('balance changes compare trading days, keep true signs and count consecutive declines', () => {
 const metric={points:[{date:'2026-11-16',value:80},{date:'2026-11-12',value:100},{date:'2026-11-13',value:90}]};
 const result=financingBalanceChanges(metric);
 assert.deepEqual(result.changes.map(p=>p.change),[-10,-10]);
 assert.ok(Math.abs(result.changes[0].percent+10)<1e-10);
 assert.equal(result.changes[1].daily,true);
 assert.equal(result.declineDays,2);
 const html=renderFinancingBalanceChanges(metric);
 assert.match(html,/较上一交易日减少 10亿元/);
 assert.match(html,/连续减少 2 个交易日/);
 assert.match(html,/对比 2026-11-13：90亿元/);
 assert.equal((html.match(/class="funding-change-bar is-decrease"/g)||[]).length,2);
 assert.equal(metric.points[0].date,'2026-11-16');
});
test('missing sessions are interval changes and invalid points, duplicates and zero bases are safe', () => {
 const result=financingBalanceChanges({points:[{date:'2026-11-12',value:100},{date:'2026-11-16',value:80},{date:'2026-11-16',value:70},{date:'2026-11-17',value:70},{date:'bad',value:5},{date:'2026-11-18',value:null}]});
 assert.equal(result.changes.length,2);
 assert.equal(result.changes[0].daily,false);
 assert.equal(result.changes[0].change,-30);
 assert.equal(result.declineDays,0);
 for(const points of [[],[{date:'2026-11-12',value:0}],[{date:'2026-11-12',value:0},{date:'2026-11-13',value:10}],[{date:'2026-11-12',value:0},{date:'2026-11-13',value:0}]]) assert.doesNotMatch(renderFinancingBalanceChanges({points}),/NaN|Infinity|undefined/);
 assert.match(renderFinancingBalanceChanges({points:[{date:'2026-11-12',value:100},{date:'2026-11-16',value:80}]}),/区间变化，不计连续减少天数/);
});

test('credit spread shows dated bp changes and suppresses stale direction', () => {
  const m = {id:'hy_oas',name:'美国高收益债信用利差（OAS）',unit:'%',value:3.52,date:'2026-11-19',status:'ok',reference:true,score:null,change:null,baseline:null,direction:'走阔',rule:'仅观察，不计分',points:[{date:'2026-11-18',value:3.47},{date:'2026-11-19',value:3.52}],comparisons:[{observations:1,fromDate:'2026-11-18',toDate:'2026-11-19',changeBp:5},{observations:5,fromDate:null,toDate:'2026-11-19',changeBp:null}],sourceUrls:['https://fred.stlouisfed.org/series/BAMLH0A0HYM2']};
  assert.match(renderLiquidityRows([m],'hy_oas'),/观察项 · 走阔/);
  const chart = renderLiquidityChart(m);
  for (const re of [/\+5 bp/,/2026-11-18 → 2026-11-19/,/样本不足/,/BAMLH0A0HYM2/]) assert.match(chart,re);
  assert.doesNotMatch(renderLiquidityRows([{...m,status:'stale'}],'hy_oas'),/观察项 · 走阔/);
  assert.match(renderLiquidityChart({...m,status:'stale'}),/旧数据不代表当前方向/);
  assert.match(renderLiquiditySources({metrics:[m]}),/FRED BAMLH0A0HYM2/);
});

test('missing credit names configured FRED and exposes failure reason', () => {
  const html = renderLiquidityRows([{id:'hy_oas',name:'信用利差',status:'missing',source:'待获取',configuredSource:'FRED · BAMLH0A0HYM2',reason:'取数失败（timeout）；可稍后刷新',value:null,unit:'%',reference:true,score:null}], 'hy_oas');
  assert.match(html,/FRED · BAMLH0A0HYM2/);
  assert.match(html,/取数失败（timeout）/);
  assert.doesNotMatch(html,/待获取|已更新/);
});

test('company CDS distinguishes trades from settlement and preserves stale dates', () => {
  const metric = {id:'oracle_cds',name:'甲骨文 5Y CDS（成交）',unit:'bp',value:365,date:'2026-11-24',
    status:'ok',reference:true,companyCredit:true,score:null,change:null,baseline:null,direction:'走阔',
    changeBp:48,changeLabel:'较前次观测',tradeCount:3,basis:'成交利差日中位数（非日终报价）',
    tapeThrough:'2026-11-24',rule:'公开成交，非日终报价',source:'All of These Words · DTCC成交整理',
    points:[{date:'2026-11-23',value:317},{date:'2026-11-24',value:365}],
    comparisons:[{observations:1,fromDate:'2026-11-23',toDate:'2026-11-24',changeBp:48}],sourceUrls:[]};
  const row=renderLiquidityRows([metric],'oracle_cds');
  for(const pattern of [/365/, /2026-11-24/, /较前次观测 \+48 bp/, /当日 3 笔 · 非日终报价/]) assert.match(row,pattern);
  assert.doesNotMatch(row,/\+4,800|undefined/);
  const chart=renderLiquidityChart(metric);
  assert.match(chart,/2026-11-23 → 2026-11-24/);
  assert.match(chart,/公开报告覆盖至 2026-11-24/);
  const stale=renderLiquidityRows([{...metric,status:'stale',reason:'取数失败'}],'oracle_cds');
  assert.match(stale,/历史较前次观测/); assert.match(stale,/取数失败/);
  assert.doesNotMatch(stale,/观察项 · 走阔/);
  const empty=renderLiquidityRows([{...metric,value:null,date:null,changeBp:null,tradeCount:null,status:'missing'}],'oracle_cds');
  assert.doesNotMatch(empty,/NaN|undefined|当日 3 笔/);
  assert.match(renderLiquiditySources({metrics:[metric]}),/JSCC.*Markit日终报告/);
});

test('indicator detail keeps stale status visible and puts method and source inside disclosure',()=>{
 const html=renderLiquidityChart({name:'示例指标',rule:'测试阈值',status:'stale',reason:'数据已过期',points:[],sourceUrls:['https://example.org/series']});
 const [main,detail]=html.split('<details class="liquidity-history">');
 assert.match(main,/数据已过期/);
 assert.doesNotMatch(main,/测试阈值|example.org/);
 assert.match(detail,/测试阈值/);
 assert.match(detail,/example.org/);
});
