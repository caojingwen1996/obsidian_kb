import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {annualGainInterval} from '../src/app.mjs';
import {indexYearPoints} from '../src/monthly-index-chart.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const embedded=name=>JSON.parse(html.match(new RegExp(`const ${name} = Object\\.freeze\\(\\s*([\\s\\S]*?)\\n\\);`))[1]);
const daily=embedded('CSI_DIVIDEND_INDEX_HISTORY'), history=embedded('CSI_DIVIDEND_ANNUAL_PERFORMANCE');
for(const row of history.rows) {
 assert.ok(indexYearPoints(daily,row).length>100, `${row.year} must have complete daily coverage`);
 assert.ok(annualGainInterval(row,daily));
}
const recent=JSON.parse(await readFile(new URL('../data/红利信号/中证红利布林日线.json',import.meta.url),'utf8'));
const output=new URL('../.impeccable/review/dividend-history-coverage/',import.meta.url);await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}), errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-11-16T08:00:00Z')});
 let fail=false, calls=0;
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:html});
  if(u.pathname==='/api/csindex-performance' && u.searchParams.get('indexCode')==='000905')return r.fulfill({json:{data:embedded('CSI500_HISTORY').map(p=>({indexCode:'000905',tradeDate:p.date,close:p.close}))}});
  if(u.pathname==='/api/csindex-performance'){calls++;return fail?r.fulfill({status:503,json:{error:'test offline'}}):r.fulfill({json:recent});}
  return r.fulfill({status:503,json:{error:'Unrelated source blocked for offline test'}});
 });
 await page.goto('http://127.0.0.1:49888/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:20000});
 await page.locator('#startup-enter').click();
 await openDividendSignals(page);
 await page.locator('#dividend-signal-view [data-dividend-view="dividend-history-view"]').click();
 const c=page.locator('#dividend-annual-detail');
 await page.waitForFunction(()=>document.querySelector('#dividend-annual-detail .dividend-calendar-live')?.textContent.includes('数据截至'));
 const disclosure=c.locator('xpath=ancestor::details[1]');if(!await disclosure.evaluate(e=>e.open))await disclosure.locator('summary').click();
 await c.locator('[data-dividend-calendar-mode="year"]').click();
 await c.locator('.monthly-index-benchmark').waitFor();
 assert.match(await c.locator('.monthly-index-benchmark-note').textContent(),/中证500指数（000905）/);
 for(const metric of ['max-gain','year-start-high']) {
  await c.locator(`[data-dividend-calendar-metric="${metric}"]`).click();
  const values=await c.locator('.dividend-year-card strong').allTextContents();
  assert.equal(values.length,19);assert.ok(values.every(v=>v!=='—'),`${metric}: all 19 years visible`);
  assert.match(await c.innerText(),/已核验日线覆盖19\/19/);
 }
 await c.locator('[data-index-year="2022"]').click();await c.locator('[data-index-zoom="selection"]').click();
 assert.match(await c.locator('.monthly-index-svg').getAttribute('data-start'),/^2022/);
 await c.locator('[data-dividend-calendar-metric="max-gain"]').click();
 const before=await c.locator('.dividend-year-card strong').allTextContents();
 await c.locator('[data-dividend-calendar-refresh]').click();
 await page.waitForFunction(()=>document.querySelector('#dividend-annual-detail .dividend-calendar-live')?.textContent.includes('数据截至'));
 assert.deepEqual(await c.locator('.dividend-year-card strong').allTextContents(),before);
 fail=true;
 await c.locator('[data-dividend-calendar-refresh]').click();
 await page.waitForFunction(()=>document.querySelector('#dividend-annual-detail .dividend-calendar-live')?.textContent.includes('更新失败'));
 assert.deepEqual(await c.locator('.dividend-year-card strong').allTextContents(),before);
 for(const width of [1440,390]) {
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await c.screenshot({path:new URL(`${width}.png`,output).pathname});
 }
 assert.ok(calls>=3);assert.deepEqual(errors,[]);
 console.log(`PASS: ${daily.length} bundled points; 19/19 years, both gain modes, real recent-history replay, refresh/failure retention, focus, desktop/mobile`);
}finally{await browser.close();}
