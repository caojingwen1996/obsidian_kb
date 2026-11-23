import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {createExampleSnapshot,createMemoryStorage} from '../src/data-service.mjs';
import {HOME_DAILY_CACHE_KEY,HOME_DAILY_FIELDS,saveHomeDailyCache} from '../src/startup-checks.mjs';
import {calculateDividendMonthlyReturns} from '../src/app.mjs';
const daily=[['2026-01-05',100],['2026-01-06',120],['2026-01-07',90],['2026-01-30',110],['2026-02-02',150],['2026-02-03',180],['2026-02-04',120],['2026-02-27',165]].map(([date,close])=>({date,close}));
const row={year:2026,startDate:daily[0].date,endDate:daily.at(-1).date,annualReturn:65,maxDrawdown:-100/3,daily};row.monthlyReturns=calculateDividendMonthlyReturns(daily,row);
const state=Object.fromEntries(HOME_DAILY_FIELDS.map(k=>[k,{status:'missing',data:null}]));state.dividendSignal=null;state.dividendPayload=null;
state.snapshot=createExampleSnapshot();state.snapshot.mode='live';for(const e of Object.values(state.snapshot.domains))e.status='latest';
state.nasdaq100={status:'latest',data:{currentPoint:165,marketDate:row.endDate,returnHistory:{rows:[row],firstDate:row.startDate,lastDate:row.endDate}}};
const storage=createMemoryStorage();saveHomeDailyCache(storage,state,[{id:'market',label:'测试样本',status:'warning'}],null,Date.now());
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const browser=await chromium.launch({headless:true,executablePath});const output=new URL('../.impeccable/review/etf-yield-history/',import.meta.url);await mkdir(output,{recursive:true});

const actual=JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json',import.meta.url),'utf8'));
const {etfDividendYieldHistory}=await import('../src/dividend-instruments.mjs');
const expected=etfDividendYieldHistory(actual);
assert.ok(expected.length>500);
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:HOME_DAILY_CACHE_KEY,value:storage.getItem(HOME_DAILY_CACHE_KEY)});
 await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/api/dividend-signal' && u.searchParams.get('code')==='515450')return route.fulfill({json:actual});
   return u.pathname.startsWith('/api/')||u.hostname!=='127.0.0.1'?route.fulfill({status:503,json:{error:'Offline test'}}):route.continue();
 });
 await page.goto('http://127.0.0.1:49888/');
 await page.locator('#dashboard-shell').waitFor({state:'visible'});
 await openDividendSignals(page);
 await page.locator('#dividend-signal-view [data-dividend-view="dividend-history-view"]').click();
 const view=page.locator('#dividend-history-view');
 await view.locator('[data-dividend-instrument-select]').selectOption('515450');
 const content=view.locator('[data-sp-index-view]');
 await content.waitFor();
 assert.equal(await content.locator('.dividend-yield-chart-card').count(),0);
 assert.equal(await content.locator('.dividend-buy-decision').count(),0);
 assert.equal(await page.locator('#dividend-current-signal').count(),0);
 assert.equal(await page.locator('#dividend-price-dashboard [data-price-csi-yield]').count(),1);
 assert.equal(await content.locator('.dividend-history-disclosure').filter({has:page.locator('summary', {hasText:'年度收益与历史统计'})}).count(),1);
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 await view.locator('[data-dividend-instrument-select]').selectOption('000922');
 assert.equal(await view.locator('[data-dividend-csi-content] .dividend-yield-chart-card').count(),1);
 assert.deepEqual(errors,[]);
 console.log('PASS: ETF chart removed, surrounding modules and CSI chart retained, desktop/mobile without overflow');
}finally{await browser.close();}
