import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateDividendMonthlyRsi, renderEtfRsiCards, initEtfRsiPage } from '../src/app.mjs';
const snapshots=Object.fromEntries(['159915','510500'].map(code=>[code,JSON.parse(readFileSync(new URL(`../data/指标与信号/${code}.json`,import.meta.url),'utf8'))]));
const latest=Object.values(snapshots).map(data=>data.daily.at(-1).date).sort().at(-1);
const asOf=new Date(`${latest}T08:00:00Z`);
test('real ETF monthly RSI agrees with an independent Wilder calculation over month-end closes',()=>{
 for(const data of Object.values(snapshots)){
  const monthly=[...new Map(data.daily.map(row=>[row.date.slice(0,7),row.close])).values()];
  let gain=0,loss=0;
  for(let i=1;i<monthly.length;i++){
   const change=monthly[i]-monthly[i-1];
   if(i<=6){gain+=Math.max(0,change)/6;loss+=Math.max(0,-change)/6;}
   else {gain=(gain*5+Math.max(0,change))/6;loss=(loss*5+Math.max(0,-change))/6;}
  }
  const expected=100*gain/(gain+loss);
  const result=calculateDividendMonthlyRsi(data.daily,{asOf});
  assert.ok(Math.abs(result.rsi-expected)<1e-10);
  assert.equal(result.isPartialMonth,result.date.slice(0,7)===latest.slice(0,7));
  assert.equal(result.date,data.daily.at(-1).date);
 }
});
test('cards have separate identities and monthly-only output; missing values are not fabricated',()=>{
 const html=renderEtfRsiCards({'159915':{data:snapshots['159915']}},{asOf});
 assert.match(html,/etf-159915-monthly-rsi/); assert.match(html,/etf-510500-monthly-rsi/);
 assert.match(html,/data-status="missing"/);assert.doesNotMatch(html,/日线折线图|NaN|Infinity/);
});
test('one failed refresh retains its snapshot while the other updates; concurrent loads coalesce',async()=>{
 const content={innerHTML:''},button={addEventListener(){}};
 const root={querySelector:s=>s==='[data-etf-rsi-content]'?content:button};
 let calls=0;
 const controller=initEtfRsiPage(root,{snapshots,location:{protocol:'http:',hostname:'127.0.0.1',origin:'http://127.0.0.1:49889'},fetcher:async url=>{
  calls++;if(url.includes('159915'))throw new Error('测试断网');return snapshots['510500'];
 }});
 const first=controller.load();assert.equal(controller.load(),first);await first;
 assert.equal(calls,2);assert.equal(button.disabled,false);
 assert.match(content.innerHTML,/测试断网/);assert.match(content.innerHTML,/保留本地数据/);
 assert.equal((content.innerHTML.match(/class="rsi-line"/g)||[]).length,2);
});

test('ETF wave charts calculate separate rebound and retracement prices in yuan', () => {
  const daily = [1, 3, 2, 2.3].map((close, i) => ({date: `2026-11-0${i + 2}`, close}));
  const states = {'159915': {data: {daily}}, '510500': {data: {daily: daily.map(row => ({...row, close: row.close * 2}))}}};
  const html = renderEtfRsiCards(states, {asOf: new Date('2026-11-06T08:00:00Z')});
  for (const [code, rebound, retracement] of [['159915', '2.618', '1.764'], ['510500', '5.236', '3.528']]) {
    const plan = html.split(`id="etf-${code}-fib-title"`)[1].split('</article>')[0];
    assert.ok(plan.includes(`data-fib-resistance="0.618">${rebound} 元`));
    assert.ok(plan.includes(`data-fib-price="0.618">${retracement} 元`));
    assert.doesNotMatch(plan, /NDX|调整波段/);
  }
  const empty = renderEtfRsiCards();
  assert.match(empty, /等待读取日收盘数据/);
  assert.doesNotMatch(empty, /data-fib-price=/);
});
