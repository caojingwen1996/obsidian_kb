import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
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
const browser=await chromium.launch({headless:true,executablePath});const output=new URL('../.impeccable/review/monthly-three-views/',import.meta.url);await mkdir(output,{recursive:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:HOME_DAILY_CACHE_KEY,value:storage.getItem(HOME_DAILY_CACHE_KEY)});
 await page.route('**/*',route=>{const u=new URL(route.request().url());return u.pathname.startsWith('/api/')||u.hostname!=='127.0.0.1'?route.fulfill({status:503,json:{error:'Offline test'}}):route.continue();});
 await page.goto('http://127.0.0.1:49888/');await page.locator('#dashboard-shell').waitFor({state:'visible'});
 await page.locator('[data-open-nasdaq-grid]').first().click();
 const calendar=page.locator('#nasdaq-annual-detail'),details=calendar.locator('xpath=ancestor::details[1]');if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
 const card=calendar.locator('[data-index-month="2"]');
 assert.equal(await card.locator('strong').innerText(),'+50%');await card.click();
 await calendar.locator('[data-nasdaq-calendar-metric="drawdown"]').click();
 assert.match(await card.innerText(),/−?[-]?33.33%/);assert.match(await card.innerText(),/高点 2026-02-03\n低点 2026-02-04/);
 await calendar.locator('[data-nasdaq-calendar-metric="year-start-low"]').click();
 assert.match(await card.innerText(),/−?[-]?20%/);assert.match(await card.innerText(),/月初 2026-02-02\n最低点 2026-02-04/);assert.equal(await card.getAttribute('aria-pressed'),'true');
 await calendar.locator('[data-nasdaq-calendar-mode="year"]').click();assert.match(await calendar.locator('[data-nasdaq-calendar-metric="year-start-low"]').innerText(),/年初/);
 await calendar.locator('[data-nasdaq-calendar-mode="month"]').click();assert.match(await calendar.locator('[data-nasdaq-calendar-metric="year-start-low"]').innerText(),/月初/);assert.equal(await card.getAttribute('aria-pressed'),'true');
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);if([1440,390].includes(width))await calendar.screenshot({path:new URL(`${width}.png`,output).pathname});}
 assert.deepEqual(errors,[]);console.log('PASS: three real metric clicks, numerical/date baselines, selected month, year/month switching, 4 widths, no script errors');
}finally{await browser.close();}
