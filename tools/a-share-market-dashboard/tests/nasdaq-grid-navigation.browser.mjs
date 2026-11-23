import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const etfPayload=JSON.parse(await readFile(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
const out=new URL('../.impeccable/review/qqq-macd-signals/',import.meta.url);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-20T11:00:00+08:00'));
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(u.pathname==='/api/eastmoney-kline'&&u.searchParams.get('secid')==='0.159941')return route.fulfill({json:etfPayload});
  return route.fulfill({status:503,json:{error:'offline navigation test'}});
 });
 const enter=async()=>{
  await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
  await page.locator('#startup-enter').click();
  await page.locator('#startup-screen').waitFor({state:'hidden'});
 };
 const check=async()=>{
  assert.equal(await page.locator('#nasdaq-grid-view').isVisible(),true);
  assert.equal(await page.locator('#tree-strategy [data-view="nasdaq-grid-view"]').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('[data-tree-domain="strategy"]').getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('#page-title').innerText(),'QQQ策略');
  assert.equal(await page.locator('.topbar .eyebrow').isVisible(),false);
 };
 await page.goto('http://127.0.0.1:49888/');await enter();
 await page.locator('[data-tree-domain="strategy"]').click();
 await page.locator('#tree-strategy [data-view="nasdaq-grid-view"]').click();await check();
 assert.deepEqual(await page.locator('[data-nasdaq-tab]').allTextContents(),['指标与信号','历史数据','QQQ策略','任务监控']);
 assert.equal(await page.locator('#nasdaq-signals-panel').isVisible(),true);
 await page.locator('[data-nasdaq-tab="signals"]').click();
 assert.equal(await page.locator('#nasdaq-signals-panel').isVisible(),true);
 assert.equal(await page.locator('#nasdaq-history-panel').isVisible(),false);
 const card=page.locator('#qqq-weekly-rsi .dividend-market-indicators');
 const chart=card.locator('.price-rsi-svg');
 await chart.waitFor();
 assert.match(await chart.getAttribute('aria-label'),/月线RSI\(6\)动态下穿39.*日收盘确认.*MACD\(6,13,5\)零轴下金叉/);
 assert.match(await page.locator('#qqq-weekly-rsi').innerText(),/159941[\s\S]*近1年/);
 assert.equal(await card.locator('[data-price-rsi-count="down-20"]').count(),0);
 assert.doesNotMatch(await card.innerText(),/周线下穿20/);
 assert.equal(await card.locator('[data-price-rsi-latest-value]').isVisible(),true);
 assert.equal(await card.locator('[data-price-rsi-count="down-39"]').innerText(),'22');
 assert.equal(await card.locator('[data-price-rsi-count="macd-golden"]').innerText(),'11');
 assert.equal(await chart.locator('[data-price-macd-date]').count(),43);
 assert.equal(await card.locator('[data-price-rsi-count="macd-death"]').innerText(),'32');
 assert.equal(await chart.locator('.is-macd-death').first().evaluate(n=>getComputedStyle(n).fill),'rgb(40, 100, 60)');
 assert.match(await card.locator('[data-price-rsi-category="macd-golden"]').innerText(),/周线MACD零轴下金叉/);
 assert.equal(await chart.locator('[data-price-macd-date="2026-03-27"], [data-price-macd-date="2026-04-03"], [data-price-macd-date="2026-08-14"]').count(),0);
 assert.equal(await chart.locator('[data-price-rsi-timeframe="week"]').count(),0);
 assert.equal(await chart.locator('[data-price-rsi-timeframe="month"]').count(),22);
 assert.equal(await chart.locator('.is-down-20').count(),0);
 assert.equal(await chart.locator('.is-down-39').first().evaluate(n=>getComputedStyle(n).fill),'rgb(184, 38, 75)');
 assert.equal(await chart.locator('.is-macd-golden').first().evaluate(n=>getComputedStyle(n).fill),'rgb(255, 219, 114)');
 assert.equal(await card.locator('[data-price-rsi-category]').count(),3);
 await card.locator('[data-price-rsi-category="macd-golden"]').click();
 const macdDates=[];
 for(let i=0;i<2;i++) {
  macdDates.push(...await card.locator('[data-price-rsi-event-date]').evaluateAll(nodes=>nodes.map(n=>n.dataset.priceRsiEventDate)));
  assert.ok((await card.locator('[data-price-rsi-detail-rows]').innerText()).includes('DIF'));
  if(i<1)await card.locator('[data-price-rsi-page="next"]').click();
 }
 assert.equal(macdDates.length,11);assert.equal(new Set(macdDates).size,11);
 assert.equal(macdDates[0],'2026-04-10');assert.equal(macdDates.at(-1),'2016-03-04');
 await card.locator('[data-price-rsi-page="prev"]').click();
 assert.match(await card.locator('[data-price-rsi-event-date="2026-04-10"]').innerText(),/1\.34700/);
 await card.locator('[data-price-rsi-locate="2026-04-10"]').click();
 assert.match(await card.locator('[data-price-rsi-anchor]').innerText(),/2026-04-10/);
 await chart.locator('[data-price-macd-date="2026-04-10"]').hover();
 await page.waitForFunction(()=>document.querySelector('.chart-readout-tooltip')?.textContent.includes('MACD(6,13,5)'));
 assert.match(await page.locator('.chart-readout-tooltip').innerText(),/零轴下金叉[\s\S]*DIF[\s\S]*DEA[\s\S]*柱值 -0\.013177 → 0\.004172/);
 await card.locator('[data-price-rsi-zoom="reset"]').click();
 await card.locator('[data-price-rsi-category="macd-death"]').click();
 const sellDates=[];
 for(let i=0;i<4;i++) {
  sellDates.push(...await card.locator('[data-price-rsi-event-date]').evaluateAll(nodes=>nodes.map(n=>n.dataset.priceRsiEventDate)));
  if(i<3)await card.locator('[data-price-rsi-page="next"]').click();
 }
 assert.equal(sellDates.length,32);assert.equal(new Set(sellDates).size,32);
 assert.equal(sellDates[0],'2026-10-23');assert.equal(sellDates.at(-1),'2016-01-08');
 for(let i=0;i<3;i++)await card.locator('[data-price-rsi-page="prev"]').click();
 const june=card.locator('[data-price-rsi-event-date="2026-06-26"]');
 assert.match(await june.innerText(),/1\.60900/);assert.match(await june.innerText(),/零轴上死叉 · 卖出标记/);
 await card.locator('[data-price-rsi-locate="2026-06-26"]').click();
 await card.locator('[data-price-rsi-scope="view"]').click();
 const green=chart.locator('[data-price-macd-date="2026-06-26"].is-macd-death');
 const vertices=(await green.getAttribute('d')).match(/[\d.]+/g).map(Number);
 assert.ok(vertices[5]<vertices[1]);
 await green.hover();
 await page.waitForFunction(()=>document.querySelector('.chart-readout-tooltip')?.textContent.includes('零轴上死叉'));
 assert.match(await page.locator('.chart-readout-tooltip').innerText(),/2026-06-26[\s\S]*1\.60900[\s\S]*卖出标记[\s\S]*DIF 0\.075188 → 0\.063302[\s\S]*柱值 0\.015762 → -0\.005341/);
 await page.mouse.move(0,0);
 for(const width of [1440,390,320]) {
  await page.setViewportSize({width,height:1000});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width!==320)await card.screenshot({path:new URL(`sell-${width}.png`,out).pathname});
 }
 await page.setViewportSize({width:1440,height:1000});
 await card.locator('[data-price-rsi-zoom="reset"]').click();await card.locator('[data-price-rsi-clear-filter]').click();
 await card.locator('[data-price-rsi-category="down-39"]').click();
 const redDates=[];
 for(let i=0;i<3;i++) {
  redDates.push(...await card.locator('[data-price-rsi-event-date]').evaluateAll(nodes=>nodes.map(n=>n.dataset.priceRsiEventDate)));
  if(i<2)await card.locator('[data-price-rsi-page="next"]').click();
 }
 assert.equal(redDates.length,22);assert.equal(new Set(redDates).size,22);assert.ok(redDates.includes('2025-04-07'));
 await card.locator('[data-price-rsi-page="prev"]').click();await card.locator('[data-price-rsi-page="prev"]').click();
 const april=await card.locator('[data-price-rsi-event-date="2025-04-07"]').innerText();
 assert.match(april,/0\.95900/);assert.match(april,/43\.58 → 30\.52/);assert.match(april,/日收盘确认/);
 await card.locator('[data-price-rsi-locate="2025-04-07"]').click();
 assert.match(await card.locator('[data-price-rsi-anchor]').innerText(),/2025-04-07/);
 await card.locator('[data-price-rsi-zoom="reset"]').click();
 await card.locator('[data-price-rsi-clear-filter]').click();
 await chart.locator('[data-price-rsi-date="2025-04-07"]').hover();
 await page.waitForFunction(()=>document.querySelector('.chart-readout-tooltip')?.textContent.includes('月线 RSI(6)'));
 assert.match(await page.locator('.chart-readout-tooltip').innerText(),/月线 RSI\(6\) 动态值 30\.52.*下穿39[\s\S]*2025-04-03 RSI 43\.58 · 日收盘确认/);
 await page.mouse.move(0,0);
 await page.screenshot({path:new URL('desktop.png',out).pathname,fullPage:true});
 await card.locator('[data-price-rsi-year]').selectOption('2022');
 assert.equal(await card.locator('[data-price-rsi-count="down-20"]').count(),0);
 assert.equal(await card.locator('[data-price-rsi-count="down-39"]').innerText(),'12');
 assert.equal(await card.locator('[data-price-rsi-count="macd-golden"]').innerText(),'3');
 assert.equal(await card.locator('[data-price-rsi-count="macd-death"]').innerText(),'1');
 await card.locator('[data-price-rsi-zoom="in"]').click();
 assert.equal(await chart.evaluate(n=>n.classList.contains('is-zoomed')),true);
 await card.locator('[data-price-rsi-zoom="reset"]').click();

 await page.reload();await enter();await check();
 assert.equal(await page.locator('#qqq-weekly-rsi [data-price-rsi-count="down-20"]').count(),0);
 assert.equal(await page.locator('#nasdaq-signals-panel').isVisible(),true);
 await page.locator('[data-nasdaq-tab="history"]').focus();await page.keyboard.press('Enter');
 assert.equal(await page.locator('#nasdaq-history-panel').isVisible(),true);
 for (const tab of ['strategy','monitor','history']) {
  await page.locator(`[data-nasdaq-tab="${tab}"]`).click();
  assert.equal(await page.locator(`[data-nasdaq-panel="${tab}"]`).isVisible(),true);
  assert.equal(await page.locator('#page-title').innerText(),'QQQ策略');
  assert.equal(await page.locator('.topbar .eyebrow').isVisible(),false);
 }
 assert.equal(await page.locator('#nasdaq-history-panel #nasdaq-grid-unit-amount').count(),0);
 assert.equal(await page.locator('#nasdaq-strategy-panel #nasdaq-grid-unit-amount').count(),1);
 await page.locator('#nasdaq-grid-back').click();
 await page.locator('[data-open-nasdaq-grid]').first().click();await check();
 await page.evaluate(()=>localStorage.setItem('a-share-market-dashboard:active-view:v1','thermometer:nasdaq-grid-view'));
 await page.evaluate(()=>localStorage.setItem('a-share-market-dashboard:nasdaq-tab:v1','view'));
 await page.reload();await enter();await check();
 assert.equal(await page.evaluate(()=>localStorage.getItem('a-share-market-dashboard:active-view:v1')),'strategy:nasdaq-grid-view');
 assert.equal(await page.locator('#nasdaq-history-panel').isVisible(),true);
 await page.setViewportSize({width:390,height:1000});
 await page.locator('#nav-toggle').click();
 assert.equal(await page.locator('#tree-strategy [data-view="nasdaq-grid-view"]').isVisible(),true);
 await page.locator('#tree-strategy [data-view="nasdaq-grid-view"]').click();await check();
 assert.equal(await page.locator('#nav-toggle').getAttribute('aria-expanded'),'false');
 await page.locator('[data-nasdaq-tab="signals"]').click();
 await page.screenshot({path:new URL('mobile.png',out).pathname,fullPage:true});

 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.setViewportSize({width:320,height:1000});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await card.locator('[data-price-rsi-category="down-39"]').click();
 assert.equal(await card.locator('[data-price-rsi-event-date]').count(),10);
 await card.locator('[data-price-rsi-category="macd-golden"]').click();
 assert.equal(await card.locator('[data-price-rsi-event-date]').count(),10);
 await card.locator('[data-price-rsi-year]').selectOption('2026');
 await chart.locator('[data-price-macd-date="2026-04-10"]').click();
 assert.match(await card.locator('[data-price-rsi-anchor]').innerText(),/2026-04-10/);
 assert.deepEqual(errors,[]);
 console.log('PASS: QQQ 22 dynamic monthly RSI/11 yellow MACD buys/32 green MACD sells; June 26 sell price and values, April 7 price and RSI, filters, pagination, location, tooltips, zoom, navigation, desktop/mobile; no page errors');
} finally {await browser.close();}
