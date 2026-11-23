import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output=new URL('../.impeccable/review/turnover-ranking/',import.meta.url);
await mkdir(output,{recursive:true});
const payload={scope:'沪深股票',unit:'亿元',source:'浏览器测试数据',startDate:'2025-11-17',today:'2026-11-17',points:[{date:'2025-11-17',amount:22000},{date:'2026-06-01',amount:39440.63},{date:'2026-11-16',amount:14853.97}]};
payload.points.splice(1,0,...Array.from({length:20},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,amount:18000+i*100})));
if(process.env.TURNOVER_FIXTURE){payload.points=JSON.parse(await readFile(process.env.TURNOVER_FIXTURE,'utf8'));payload.today='2026-11-19';payload.startDate='2025-11-19';}
const artifact=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let requests=0,fail=false;
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:artifact});
  if(url.pathname==='/api/market-turnover'){requests++;return fail?route.fulfill({status:503,json:{error:'测试断网'}}):route.fulfill({json:payload});}
  if(url.pathname.startsWith('/api/') || url.hostname!=='127.0.0.1')return route.fulfill({status:503,json:{error:'test blocked'}});
  return route.continue();
 });
 await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:49888/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
 await page.locator('#startup-enter').click();
 await page.locator('#startup-screen').waitFor({state:'hidden'});
 assert.equal(await page.locator('#overview-view #market-turnover-card').count(),0);
 await page.locator('.nav-item[data-view="liquidity-view"]').click();
 const card=page.locator('#liquidity-view #market-turnover-card');
 await card.waitFor({state:'visible'});
 assert.equal(await card.locator('[data-turnover-row]').count(),10);
 const slider=card.locator('input[type="range"]');
 await slider.focus();await page.keyboard.press('Home');
 assert.ok((await card.locator('output').innerText()).includes(payload.points[0].date));
 const before=requests;
 await page.locator('#liquidity-refresh').click();
 await page.waitForFunction(()=>!document.querySelector('#market-turnover-card')?.textContent.includes('正在加载'));
 await page.waitForTimeout(100);
 assert.ok(requests>before);
 await card.locator('[data-turnover-order="desc"]').click();
 assert.equal(await card.locator('th[aria-sort]').getAttribute('aria-sort'),'descending');
 const max=[...payload.points].sort((a,b)=>b.amount-a.amount)[0];
 assert.match(await card.locator('tbody tr').first().innerText(),new RegExp(max.date));
 await card.locator('tbody button').first().click();
 assert.ok((await card.locator('output').innerText()).includes(max.date));
 await card.locator('[data-turnover-months]').selectOption('3');
 assert.ok(!await card.locator(`[data-turnover-row="${payload.points[0].date}"]`).count());
 await card.locator('[data-turnover-locate]').click();
 assert.ok((await card.locator('output').innerText()).includes(payload.points.at(-1).date));
 fail=true;await page.locator('#liquidity-refresh').click();
 await card.locator('.turnover-refresh-error').waitFor();
 assert.equal(await card.locator('[data-turnover-months]').inputValue(),'3');
 assert.equal(await card.locator('th[aria-sort]').getAttribute('aria-sort'),'descending');
 fail=false;await page.locator('#liquidity-refresh').click();
 await card.locator('.turnover-refresh-error').waitFor({state:'detached'});
 await card.locator('[data-turnover-months]').selectOption('12');
 await card.locator('[data-turnover-order="asc"]').click();
 for(const width of [1440,768,390]){
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const trendBox=await card.locator('.turnover-trend').boundingBox(),rankBox=await card.locator('.turnover-ranking').boundingBox();
  if(width>1100) { assert.ok(rankBox.x>=trendBox.x+trendBox.width); assert.ok(Math.abs(rankBox.y-trendBox.y)<2); }
  else assert.ok(rankBox.y>=trendBox.y+trendBox.height);
  if(width!==768)await card.screenshot({path:new URL(`${width}.png`,output).pathname});
 }
 assert.deepEqual(errors,[]);
 console.log('Turnover ranking, ties/range, chart link, latest location, failed-refresh retention and 1440/768/390 layouts passed.');
}finally{await browser.close();}
