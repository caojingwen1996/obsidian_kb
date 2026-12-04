import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output=new URL(process.env.RATIO_REVIEW_DIR || '../.impeccable/review/broad-etf-ratio/',import.meta.url);
await mkdir(output,{recursive:true});
const html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const flow=JSON.parse(await readFile(new URL('../data/资金面日报/cache/broad-etf/series.json',import.meta.url),'utf8'));
const ratio=JSON.parse(await readFile(process.env.RATIO_FIXTURE || '/tmp/codex-etf-ratio-snapshot.json','utf8'));
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 let fail=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/api/liquidity/broad-etf')return route.fulfill({json:flow});
  if(url.pathname==='/api/liquidity/broad-etf-ratio')return fail?route.fulfill({status:503,json:{error:'test'}}):route.fulfill({json:ratio});
  return route.fulfill({status:503,json:{error:'blocked'}});
 });
 await page.goto('http://127.0.0.1:49888/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
 await page.locator('#startup-enter').click();
 await page.locator('.nav-item[data-view="liquidity-view"]').click();
 const card=page.locator('#broad-etf-ratio-card');
 await card.locator('tbody tr').first().waitFor();
 assert.equal(await card.evaluate(el=>el.previousElementSibling.id),'broad-etf-card');
 assert.match(await card.innerText(),/5.4605%/);
 assert.match(await card.innerText(),/慢牛期比例：10%/);
 assert.match(await card.locator('h2').innerText(),/^头部宽基ETF总资产占沪深300自由流通市值比率$/);
 assert.match(await card.locator('tbody tr').first().innerText(),/1\.20\s+22\.02/);
 assert.doesNotMatch(await card.innerText(),/净买入|净流入|净流出/);
 assert.equal(await card.locator('svg, select, input[type="range"]').count(),0);
 assert.equal(await card.locator('tbody tr').count(),5);
 assert.match(await card.locator('tbody tr').first().innerText(),/2026–11–20|2026-11-20/);
 const history=card.locator('[data-etf-ratio-details="history"]');
 assert.equal(await card.locator('tbody tr:visible').count(),1);
 await history.locator('summary').focus();await page.keyboard.press('Enter');
 await history.locator('tbody tr').first().waitFor({state:'visible'});
 assert.equal(await card.locator('tbody tr:visible').count(),5);
 assert.match(await card.locator('tbody tr').last().innerText(),/缺少同日自由流通市值/);
 await card.locator('[data-etf-ratio-details="source"] > summary').focus();await page.keyboard.press('Enter');
 fail=true;await page.locator('#liquidity-refresh').click();
 await page.waitForFunction(()=>document.querySelector('#broad-etf-ratio-card .broad-etf-status').textContent.includes('失败'));
 assert.match(await card.innerText(),/旧数据/);
 assert.equal(await card.locator('[data-etf-ratio-details="source"]').evaluate(el=>el.open),true);
 fail=false;await page.locator('#liquidity-refresh').click();
 await page.waitForFunction(()=>document.querySelector('#broad-etf-ratio-card .broad-etf-status').textContent.includes('尚有'));
 for(const width of [1440,768,390]) {
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok(await card.locator('table').first().isVisible());
  if(width!==768)await card.screenshot({path:new URL(`${width}.png`,output).pathname});
 }
 assert.deepEqual(errors,[]);
 console.log('Ratio card: placement, visible daily table, missing cap, keyboard, retained cache, 1440/768/390 passed.');
} finally {await browser.close();}
