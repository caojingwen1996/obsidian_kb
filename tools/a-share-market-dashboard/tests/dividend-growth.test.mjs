import test from 'node:test';
import {renderDividendConstituents} from '../scripts/dividend-constituents.mjs';
import snapshot from '../data/红利信号/515450成分股分类快照.json' with {type:'json'};
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {renderDividendGrowth, initDividendGrowth, renderDividendTemperaturePage} from '../src/dividend-temperature-view.mjs';

const day='2026-12-31';
const sample={date:day,instrumentId:'515450',listed:50,positive:49,quarter:'2026-09-30',year:2025,
  source:'清单',profit:{coverage:100,value:-2,count:49},dividend:{coverage:100,value:0,count:49}};

test('growth shows dated observations outside the score table',()=>{
  const html=renderDividendGrowth(sample,{day});
  for(const label of ['2026年前三季度','2025年度','49/50','-2.00%','0.00%','仅观察，不计分']) assert.ok(html.includes(label));
  assert.doesNotMatch(html,/data-dt-component|data-dt-weight/);
  assert.match(renderDividendTemperaturePage(undefined,{live:true}),/data-dt-growth/);
  assert.doesNotMatch(renderDividendTemperaturePage(),/data-dt-growth/);
});

test('insufficient coverage remains missing and stale dates are explicit',()=>{
  const html=renderDividendGrowth({...sample,dividend:{coverage:85,value:null,count:40}},{day:'2027-01-04'});
  assert.match(html,/覆盖不足/);
  assert.match(html,/未对齐/);
  assert.match(html,/<dd>—<\/dd>/);
  assert.match(renderDividendGrowth(null),/暂无有效快照/);
});

test('late response cannot replace a newer snapshot, failed refresh retains the value',async()=>{
  const root={querySelector:()=>null, ownerDocument:{activeElement:{}},innerHTML:''};
  const calls=[];
  const refresh=initDividendGrowth([root],null,()=>new Promise(resolve=>calls.push(resolve)));
  const early=refresh('2026-12-30');
  const latest=refresh(day);
  calls[1]({ok:true,json:async()=>sample});await latest;
  calls[0]({ok:false,json:async()=>({error:'late error'})});await early;
  assert.doesNotMatch(root.innerHTML,/late error/);
  const failed=refresh(day,true);
  calls[2]({ok:false,json:async()=>({error:'<失效>'})});await failed;
  assert.match(root.innerHTML,/&lt;失效&gt;，保留上次读数/);
  assert.match(root.innerHTML,/-2.00%/);
});

test('四类观察只在指标与信号显示，按分类日名单覆盖全部50只，含申赎股数为零的股票',()=>{
  const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
  const html=read('../src/index.html');
  const panel=html.split('class="dt-classes"');
  assert.equal(panel.length,2);
  assert.match(panel[0],/id="dividend-signal-view"[^]*<div data-dt-growth><\/div>\s*<section $/);
  assert.match(panel[1].split('</section>')[0],/<!-- DT_STOCK_TABLES -->/);
  const groups=renderDividendConstituents(snapshot,String);
  const rows=[...groups.matchAll(/<details>([^]*?)<\/details>/g)].map(m=>m[1]);
  const codes=rows.map(row=>[...row.matchAll(/<small>(\d{6})<\/small>/g)].map(m=>m[1]));
  assert.deepEqual(codes.map(c=>c.length),[8,15,19,8]);
  assert.deepEqual(rows.map(row=>row.match(/<summary><b>([^<]+)/)?.[1]),
    ['享受资本冗余对金融资产的正面影响','靠竞争优势抵御需求不足和价格战','低利率利好估值，也挤压净息差','盈利易受需求不足和产能过剩冲击']);
  rows.forEach((row,i)=>{
    assert.ok(row.includes('<span>'+codes[i].length+' 只</span>'));
    assert.ok(row.includes(['长江电力','贵州茅台','招商银行','中国中车'][i]));
  });
  const basket=JSON.parse(read('../data/红利信号/515450历史申赎清单.json')).baskets['2026-12-30'];
  assert.deepEqual(codes.flat().sort(),Object.keys(basket).sort());
  assert.equal(snapshot.date,'2026-12-31');
  assert.equal(snapshot.profitPeriod,'2026-09-30');
  assert.equal(snapshot.priorPeriod,'2025-09-30');
  assert.equal(groups.match(/<th scope="row">/g).length,50);
  assert.equal(groups.match(/<td>/g).length,150);
  assert.doesNotMatch(groups,/NaN|undefined|<td>—/);
  for(const label of ['标的','指数权重','股息率','利润增长'])
    assert.equal(groups.split('<th scope="col">'+label+'</th>').length,5);
  assert.match(groups,/中国移动 <small>600941<\/small><\/th>\s*<td>2\.68%<\/td><td>4\.42%<\/td><td>-7\.94%<\/td>/);
  assert.match(groups,/贵州茅台 <small>600519<\/small><\/th>\s*<td>2\.35%<\/td>/);
  assert.match(groups,/美的集团 <small>000333<\/small><\/th>\s*<td>2\.77%<\/td><td>4\.56%<\/td><td>\+9\.27%<\/td>/);
  assert.doesNotMatch(groups,/data-dt-weight|data-dt-component/);
});

test('分类快照拒绝重复证券及权重异常，缺数和无效同比基数不补零',()=>{
  const copy=structuredClone(snapshot);
  const [a,b]=copy.groups[0].industries[0].stocks;
  const {code,weight}=a;
  a.code=b.code;
  assert.throws(()=>renderDividendConstituents(copy,String),/证券代码/);
  a.code=code;
  a.weight+=1;
  assert.throws(()=>renderDividendConstituents(copy,String),/指数权重/);
  Object.assign(a,{weight,yieldTTM:null,profitPrior:0});
  assert.match(renderDividendConstituents(copy,String),/<td>2\.68%<\/td><td>—<\/td><td>—<\/td>/);
});
