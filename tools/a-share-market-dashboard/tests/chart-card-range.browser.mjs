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
const browser=await chromium.launch({headless:true,executablePath});const output=new URL('../.impeccable/review/chart-card-range/',import.meta.url);await mkdir(output,{recursive:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:HOME_DAILY_CACHE_KEY,value:storage.getItem(HOME_DAILY_CACHE_KEY)});
 await page.route('**/*',route=>{const u=new URL(route.request().url());return u.pathname.startsWith('/api/')||u.hostname!=='127.0.0.1'?route.fulfill({status:503,json:{error:'Offline test'}}):route.continue();});
 await page.goto('http://127.0.0.1:49888/');await page.locator('#dashboard-shell').waitFor({state:'visible'});
 await page.locator('[data-open-nasdaq-grid]').first().click();
 const calendar=page.locator('#nasdaq-annual-detail'),details=calendar.locator('xpath=ancestor::details[1]');if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
 const card=calendar.locator('[data-index-month="2"]'),svg=calendar.locator('.monthly-index-svg');
 const view=()=>svg.evaluate(el=>({...el.dataset}));
 const assertRange=async (button,start,end)=>{
  assert.equal(await button.getAttribute('data-index-start'),start);assert.equal(await button.getAttribute('data-index-end'),end);
  const data=await view();assert.equal(data.selectedStart,start);assert.equal(data.selectedEnd,end);
 };
 await card.click();await assertRange(card,'2026-01-30','2026-02-27');
 const full=await view();
 await calendar.locator('[data-nasdaq-calendar-metric="year-start-low"]').click();
 await assertRange(card,'2026-02-02','2026-02-04');
 await calendar.locator('[data-index-zoom="selection"]').click();
 let focused=await view();assert.equal(focused.start,'2026-02-02');assert.equal(focused.end,'2026-02-04');
 assert.ok(Number(focused.high)-Number(focused.low)<Number(full.high)-Number(full.low));
 const endpoints=await calendar.locator('.monthly-index-highlight').evaluate(el=>({first:el.getPointAtLength(0).x,last:el.getPointAtLength(el.getTotalLength()).x}));
 assert.ok(Math.abs(endpoints.first-64)<.1);assert.ok(Math.abs(endpoints.last-(await svg.evaluate(el=>el.clientWidth))-(-18))<.1);
 await calendar.locator('[data-nasdaq-calendar-metric="drawdown"]').click();
 await assertRange(card,'2026-02-03','2026-02-04');focused=await view();assert.equal(focused.start,'2026-02-03');assert.equal(focused.end,'2026-02-04');
 await calendar.locator('[data-index-zoom="reset"]').click();assert.equal((await view()).low,full.low);assert.equal((await view()).high,full.high);
 await calendar.locator('[data-nasdaq-calendar-mode="year"]').click();
 const year=calendar.locator('[data-index-year="2026"]');await year.click();await assertRange(year,'2026-02-03','2026-02-04');
 await calendar.locator('[data-nasdaq-calendar-metric="year-start-low"]').click();await assertRange(year,'2026-01-05','2026-01-07');
 await calendar.locator('[data-index-zoom="selection"]').click();focused=await view();assert.equal(focused.end,'2026-01-07');assert.ok(Number(focused.high)<Number(full.high));
 const chart=calendar.locator('[data-index-chart]');
 assert.equal(await chart.locator('h3,p,.monthly-index-summary,.monthly-index-legend,.monthly-index-window').count(),0);
 await calendar.locator('[data-index-month-detail]').click();assert.equal(await calendar.locator('[data-index-month]').count(),12);
 await calendar.locator('[data-nasdaq-calendar-mode="year"]').click();
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);if([1440,390].includes(width))await calendar.screenshot({path:new URL(`${width}.png`,output).pathname});}
 assert.deepEqual(errors,[]);console.log('PASS: card dates match highlighted endpoints, all 3 metrics/year/month, XY focus, metric-follow, reset, concise chart, month detail, 4 widths');
}finally{await browser.close();}
