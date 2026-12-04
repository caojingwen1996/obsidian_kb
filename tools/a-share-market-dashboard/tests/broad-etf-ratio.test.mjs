import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderEtfRatio} from '../src/broad-etf-ratio.mjs';
const point={date:'2026-11-20',value:12023.196712744411/220185.9112867107*100,assetsYi:12023.196712744411,capYi:220185.9112867107,approximate:false,reason:''};
test('web free-float cap, exact title and dated ratio are explicit',()=>{
 const html=renderEtfRatio({points:[point]});
 assert.match(html,/5\.4605%/);assert.match(html,/<td>22\.02<\/td>/);assert.match(html,/总资产（万亿元）/);assert.match(html,/<td>1\.20<\/td>/);
 assert.match(html,/同日有效观测 1 \/ 1/);assert.match(html,/读取该页面加载的原始值及数据日期/);assert.doesNotMatch(html,/float_mv|待配置|≈ 0/);
 assert.match(html,/>头部宽基ETF总资产占沪深300自由流通市值比率<\/h2>/);
 assert.match(renderEtfRatio({points:[{...point,approximate:true}]}),/≈ 5\.4605%/);
 assert.doesNotMatch(html,/<svg|<select|type="range"|etf-ratio-reading|details="history"/);
 assert.equal((html.match(/2026-11-20/g)||[]).length,1);
 assert.match(html,/慢牛期比例：<strong>10%<\/strong>/);
 assert.match(html,/用户设定的固定参考值/);
});
test('missing denominator remains a gap and never inherits latest cap',()=>{
 const html=renderEtfRatio({points:[{date:'2026-11-19',value:null,assetsYi:11336.391819923989,capYi:null,reason:'缺少同日自由流通市值'},point]});
 assert.match(html,/缺少同日自由流通市值/);assert.match(html,/<td>—<\/td><td>1\.13<\/td><td>—<\/td>/);
 assert.ok(html.indexOf('2026-11-20')<html.indexOf('2026-11-19'));
});
test('latest date stays visible even if incomplete, with older dates in closed history',()=>{
 const newest={...point,date:'2026-11-23',value:null,capYi:null,reason:'缺少同日自由流通市值'};
 const html=renderEtfRatio({points:[point,newest,{...point,date:'2026-11-19'}]});
 const [latest,history]=html.split('<details data-etf-ratio-details="history">');
 assert.match(latest,/2026-11-23/);
 assert.match(latest,/缺少同日自由流通市值/);
 assert.doesNotMatch(latest,/2026-11-(19|20)/);
 assert.match(history,/历史数据（2 个交易日）/);
 assert.ok(history.indexOf(point.date)<history.indexOf('2026-11-19'));
 assert.doesNotMatch(history,/2026-11-23/);
});
test('zero ratios, loading errors, escaped source and no flow labels',()=>{
 assert.doesNotMatch(renderEtfRatio({points:[point]}),/净买入|净流入|净流出|可以为负值/);
 assert.match(renderEtfRatio({points:[point]}),/<td>1\.20<\/td>/);
 assert.match(renderEtfRatio({points:[{...point,value:0,approximate:false}]}),/0\.0000%/);
 assert.match(renderEtfRatio({},true),/正在核对/);
 assert.match(renderEtfRatio({source:'<script>',error:'<secret>'}),/&lt;script&gt;/);
 assert.match(renderEtfRatio({points:[point],status:'stale'}),/旧数据/);
});
test('ratio card immediately follows ETF net buy card',()=>{
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 assert.match(html,/id="broad-etf-card"[^>]*><\/article>\s*<article[^>]*id="broad-etf-ratio-card"/);
});
