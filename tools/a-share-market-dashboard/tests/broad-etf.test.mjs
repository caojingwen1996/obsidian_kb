import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderBroadEtf,broadEtfRanking} from '../src/broad-etf.mjs';
const point={date:'2026-11-19',previousDate:'2026-11-18',complete:true,value:487.93,partialValue:487.93,received:18,expected:18,groups:[{name:'中证500',value:78.74,received:1,expected:1},{name:'中证A500',value:-19.55,received:5,expected:5}],funds:[{name:'ETF <script>',code:'588000.SH',sharesYi:100,previousSharesYi:99,changeYi:1,average:1.2,value:1.2,reason:''}]};
test('full net total, formula, grouped values and escaped names',()=>{
 const html=renderBroadEtf({points:[point],source:'Tushare'});
 assert.match(html,/合计：\+487\.93/);assert.match(html,/ETF &lt;script&gt;/);
 assert.match(html,/份额变化 × 当日成交均价/);assert.match(html,/中证500/);assert.match(html,/中证A500/);
 assert.match(html,/\-19\.55/);assert.match(html,/前一交易日 2026-11-18/);
});
test('partial coverage never appears as complete total and stays blank on chart',()=>{
 const html=renderBroadEtf({points:[{...point,complete:false,value:null,received:17}]});
 assert.match(html,/完整合计待补齐：—/);assert.match(html,/已取得样本净额 \+487\.93/);
 assert.match(html,/样本不全/);assert.doesNotMatch(html,/<rect/);
});
test('missing loading stale and selected dates',()=>{
 assert.match(renderBroadEtf(),/暂无数据/);assert.match(renderBroadEtf({},'',true),/正在读取/);
 assert.match(renderBroadEtf({status:'stale',points:[point]}),/旧数据/);
 const html=renderBroadEtf({points:[point,{...point,date:'2026-11-20',value:-1}]},'2026-11-19');
 assert.match(html,/value="2026-11-19" selected/);
 assert.match(html,/<strong>合计：\+487\.93/);
 assert.doesNotMatch(html.match(/class="broad-etf-result">([\s\S]*?)<\/div>/)[1],/2026-11-/);
 assert.match(html,/<output aria-live="polite">\+487\.93 亿元<\/output>/);
 assert.match(html,/<caption>所选交易日份额与成交均价；前一交易日 2026-11-18/);
});
test('mounted directly below turnover and included in build',()=>{
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 assert.match(html,/id="market-turnover-card"[^>]*><\/article>\s*<article[^>]*id="broad-etf-card"/);
 assert.match(readFileSync(new URL('../scripts/build.mjs',import.meta.url),'utf8'),/'broad-etf.mjs'/);
});

test('line shows daily points and restarts after missing observations',()=>{
 const rows=[point,{...point,date:'2026-11-20',value:null,complete:false},
   {...point,date:'2026-11-23',value:-30},{...point,date:'2026-11-24',value:20}];
 const html=renderBroadEtf({points:rows});
 const path=html.match(/class="broad-etf-line" d="([^"]*)"/)[1];
 assert.equal((path.match(/M/g)||[]).length,2);
 assert.equal((path.match(/L/g)||[]).length,1);
 assert.equal((html.match(/class="broad-etf-point/g)||[]).length,3);
 assert.doesNotMatch(html,/<rect/);
 assert.match(html,/每个点代表一个交易日/);
 assert.match(html,/broad-etf-point is-selected/);
});

test('ranking sorts signed flows, ties and unavailable values without changing data',()=>{
 const points=[{...point,date:'2026-11-16',value:-12},{...point,date:'2026-11-17',value:0},
 {...point,date:'2026-11-18',value:0},{...point,date:'2026-11-19',value:null,complete:false}];
 assert.deepEqual(broadEtfRanking(points).map(p=>[p.date,p.rank]),[['2026-11-16',1],['2026-11-18',2],['2026-11-17',2],['2026-11-19',null]]);
 assert.deepEqual(broadEtfRanking(points,'desc').map(p=>p.value),[0,0,-12,null]);
 assert.equal(points[0].date,'2026-11-16');
});
test('turnover two-column layout shares all dates between line and ranking',()=>{
 const points=Array.from({length:25},(_,i)=>({...point,date:`2026-10-${String(i+1).padStart(2,'0')}`,value:i}));
 const html=renderBroadEtf({points},'',false,{order:'desc'});
 assert.match(html,/turnover-layout broad-etf-layout/);
 assert.match(html,/turnover-ranking broad-etf-ranking/);
 assert.match(html,/aria-sort="descending"/);
 assert.equal((html.match(/data-broad-etf-row=/g)||[]).length,10);
 assert.equal((html.match(/class="broad-etf-point/g)||[]).length,25);
 assert.equal((renderBroadEtf({points},'',false,{expanded:true}).match(/data-broad-etf-row=/g)||[]).length,25);
 assert.doesNotMatch(html,/data-broad-etf-disclosure="history"/);
});

test('cumulative summary stays under total and keeps latest cutoff and fixed amount',()=>{
 const data={points:[point,{...point,date:'2026-11-20'}],cumulative:{startDate:'2026-11-19',throughDate:'2026-11-20',targetYi:4000,netInflowYi:1399.996346211217,complete:true}};
 const html=renderBroadEtf(data,'2026-11-19');
 assert.match(html,/自11.19起，累计宽基净流入 1,400\.00亿 \/（慢牛期生产队还需买入的额度）4000亿/);
 assert.match(html,/累计截至 2026-11-20/);
 assert.doesNotMatch(renderBroadEtf(data),/累计截至/);
 assert.match(html,/class="broad-etf-result">[\s\S]*?<span class="broad-etf-cumulative">[\s\S]*?<\/span><\/p><\/div>/);
 assert.doesNotMatch(html,/<section class="broad-etf-cumulative"|占比 35/);
 for(const value of [-400,4400,0]){
  const text=value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  assert.ok(renderBroadEtf({...data,cumulative:{...data.cumulative,netInflowYi:value}}).includes(`累计宽基净流入 ${text}亿`));
 }
 const missing=renderBroadEtf({...data,cumulative:{...data.cumulative,complete:false,netInflowYi:null,reason:'区间内缺少交易日数据，累计待补齐。'}});
 assert.match(missing,/累计待补齐/);assert.doesNotMatch(missing,/1,400/);
 assert.match(renderBroadEtf({...data,status:'stale'}),/旧数据 · 自11.19起/);
});
