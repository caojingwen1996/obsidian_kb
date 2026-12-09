import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const etfPayload=JSON.parse(await readFile(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8'));
const out=new URL('../.impeccable/review/ndx-signals/',import.meta.url);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-20T11:00:00+08:00'));
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(u.pathname==='/api/damodaran-erp')return route.fulfill({json:{date:'2026-11-01',value:3.79,basis:'trailing-12-month-cash-yield'}});
  if(u.pathname==='/api/us-treasury-yield')return route.fulfill({json:{rows:[{date:'2026-11-18',y10:4.89},{date:'2026-11-19',y10:4.93}]}});
  if(u.pathname==='/api/eastmoney-kline'&&u.searchParams.get('secid')==='0.159941')return route.fulfill({json:etfPayload});
  return route.fulfill({status:503,json:{error:'offline navigation test'}});
 });
 const enter=async()=>{
  await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
  // Cached startup may dismiss the overlay as soon as checks finish.
  await page.locator('#startup-enter').evaluate(button=>{ if(button.getClientRects().length) button.click(); });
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
 const header = page.locator('.topbar');
 const tabs = header.getByRole('navigation',{name:'QQQ策略页面'});
 for (const width of [1440,390,320]) {
  await page.setViewportSize({width,height:900});
  for (const y of [1600,900]) {
   await page.evaluate(y=>window.scrollTo(0,y),y);
   const rect = await header.boundingBox();
   const tabRect = await tabs.boundingBox();
   assert.equal(await page.evaluate(()=>window.scrollY),y);
   assert.equal(rect.y,0);
   assert.ok(tabRect.y >= rect.y && tabRect.y + tabRect.height <= rect.y + rect.height + 1);
   assert.ok(await header.locator('#refresh-data').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }));
  }
  await tabs.getByRole('button',{name:'历史数据'}).click();
  assert.equal(await page.evaluate(()=>window.scrollY),0);
  await tabs.getByRole('button',{name:'指标与信号'}).click();
 }
 await page.setViewportSize({width:1440,height:1000});
 assert.deepEqual(await page.locator('[data-nasdaq-tab]').allTextContents(),['指标与信号','历史数据','QQQ策略','任务监控']);
 assert.equal(await page.locator('#nasdaq-signals-panel').isVisible(),true);
 await page.locator('[data-nasdaq-tab="signals"]').click();
 assert.equal(await page.locator('#nasdaq-signals-panel').isVisible(),true);
 assert.equal(await page.locator('#nasdaq-history-panel').isVisible(),false);
 const rates=page.locator('#nasdaq-signals-panel #qqq-rate-scenarios');
 await rates.locator('tbody').waitFor();
 assert.equal(await rates.locator('tbody tr').count(),8);
 assert.match(await rates.locator('.qqq-rate-result').first().innerText(),/9.86%/);
 const beta=rates.getByRole('slider',{name:'Beta系数'}), price=rates.getByLabel('纳斯达克100当前点位');
 const implied = rates.locator('[data-rate-implied]');
 const initialBp = await implied.innerText();
 const premium = rates.getByRole('slider',{name:'股权风险溢价'});
 assert.equal(await premium.inputValue(),'3.79');
 assert.match(await rates.locator('#qqq-erp-note').innerText(), /过去12个月现金收益率.*2026-11-01/);
 await premium.fill('4.25');
 assert.match(await rates.locator('#qqq-erp-note').innerText(),/手动试算/);
 assert.notEqual(await implied.innerText(),initialBp);
 await rates.getByRole('button',{name:'恢复月度值'}).click();
 assert.equal(await implied.innerText(),initialBp);
 await beta.press('ArrowRight');
 assert.notEqual(await implied.innerText(),initialBp);
 assert.match(await rates.locator('.qqq-rate-result').first().innerText(),/9.89%/);
 await beta.press('ArrowLeft');
 const beforePriceEdit = await rates.locator('tbody').innerText();
 await price.fill('27065.43');
 assert.equal(await rates.locator('tbody').innerText(),beforePriceEdit);
 const reference = await implied.locator('../..').innerText();
 const high = Number(reference.match(/最高收盘 ([\d,.]+) 点/)[1].replaceAll(',',''));
 assert.equal(await rates.locator('tbody tr').first().locator('td').nth(1).innerText(), high.toLocaleString('en-US',{maximumFractionDigits:0}));
 assert.equal(await implied.innerText(), ((high / 27065.43 - 1) * 685.7).toFixed(2) + ' BP');
 assert.match(await rates.locator('.qqq-rate-highlight').innerText(),/-3.52%/);
 await rates.getByRole('slider',{name:'无风险利率'}).press('Home');
 await rates.getByRole('slider',{name:'长期增长率'}).press('End');
 assert.equal(await rates.locator('table').count(),0);
 assert.equal(await implied.innerText(),'—');
 await rates.getByRole('slider',{name:'长期增长率'}).fill('3');
 assert.match(await rates.locator('#qqq-yield-note').innerText(), /手动试算/);
 await rates.getByRole('button',{name:'恢复日线值'}).click();
 assert.equal(await rates.getByRole('slider',{name:'无风险利率'}).inputValue(),'4.93');
 assert.match(await rates.locator('#qqq-yield-note').innerText(), /2026-11-19/);
 await rates.getByRole('button',{name:'使用最新收盘'}).click();
 assert.equal(await implied.innerText(),initialBp);
 for(const width of [1440,320]) {
  await page.setViewportSize({width,height:1000});
  assert.ok(await rates.evaluate(el=>el.scrollWidth<=el.clientWidth && el.querySelector('.qqq-rate-bar').clientWidth>0));
  await rates.screenshot({path:new URL(`rate-scenarios-${width}.png`,out).pathname});
 }
 await page.setViewportSize({width:1440,height:1000});
 const card=page.locator('#qqq-weekly-rsi .dividend-market-indicators');
 const chart=card.locator('.price-rsi-svg');
 await chart.waitFor();
 assert.match(await chart.getAttribute('aria-label'),/月线动态下穿39.*达到月线中轨/);
 assert.match(await card.innerText(),/纳斯达克100指数 · NDX/);
 assert.doesNotMatch(await card.innerText(),/159941|零轴上死叉/);
 const segments = chart.locator(':scope > path[class^="dt-segment-"]:not(.dt-segment-missing)');
 assert.ok(await segments.count()>0);
 for (const segment of await segments.all()) {
  const colorClass = await segment.getAttribute('class');
  assert.equal(await segment.evaluate(el=>getComputedStyle(el).stroke),
    await card.locator('.ndx-bt-legend i.'+colorClass).evaluate(el=>getComputedStyle(el).backgroundColor));
 }
 assert.notEqual(await chart.locator(':scope > .dt-segment-missing').evaluate(el=>getComputedStyle(el).strokeDasharray),'none');
 const disclosure = card.locator('details[data-dividend-disclosure="qqq-trigger-details"]');
 const summary = disclosure.locator('summary');
 const stats = disclosure.locator('.price-rsi-statistics');
 await stats.waitFor({state:'hidden'});
 await summary.click();
 await stats.waitFor({state:'visible'});
 await summary.press('Space');
 await stats.waitFor({state:'hidden'});
 await summary.press('Enter');
 await stats.waitFor({state:'visible'});
 const keys = ['down-39','monthly-middle','pullback-82','macd-golden'];
 const toggles = card.locator('.price-rsi-legend button');
 assert.equal(await toggles.count(),keys.length);
 for (const key of keys) {
  const button = card.locator(`[data-price-rsi-toggle="${key}"]`);
  await button.focus();
  await button.press('Space');
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  assert.equal(await chart.locator(key === 'macd-golden' ? '.price-macd-ring' : `path.is-${key}`).count(),0);
 }
 assert.match(await chart.getAttribute('aria-label'),/仅显示指数/);
 assert.ok(await chart.locator(':scope > path[class^="dt-segment-"]').count()>0);
 assert.ok((await chart.evaluate(svg => JSON.parse(svg.dataset.chartReadout))).every(p => p.label.includes('历史高点回撤') && !p.label.includes('日收盘确认')));
 await card.locator('[data-price-rsi-range="12"]').click();
 assert.equal(await chart.locator('.price-rsi-marker').count(),0);
 await card.locator('[data-price-rsi-zoom="reset"]').click();
 for (const key of keys) await card.locator(`[data-price-rsi-toggle="${key}"]`).click();
 const rings = chart.locator('circle.price-macd-ring');
 assert.ok(await rings.count() > 0);
 assert.deepEqual(await rings.first().evaluate(el => [getComputedStyle(el).fill,getComputedStyle(el).stroke]), ['none','rgb(214, 47, 47)']);
 const highRsiMarkers = await chart.locator('path.is-pullback-82').evaluateAll(paths => paths.map(path => {
   const [,base,tip] = path.getAttribute('d').match(/M[^,]+,([^ ]+) L[^ ]+ L[^,]+,([^ ]+) Z/);
   return {pointsUp:Number(tip)<Number(base),label:path.querySelector('title').textContent};
 }));
 assert.ok(highRsiMarkers.some(marker=>marker.pointsUp));
 assert.ok(highRsiMarkers.some(marker=>!marker.pointsUp));
 for (const {pointsUp,label} of highRsiMarkers) assert.match(label,pointsUp ? /上穿82/ : /峰值.*回落/);
 for (const [key,label] of [['monthly-middle',/月线中轨/],['pullback-82',/上穿82|峰值回落1点/],['down-39',/RSI/]]) {
  const count = Number(await card.locator(`[data-price-rsi-count="${key}"]`).innerText());
  assert.ok(count > 10);
  assert.equal(await chart.locator(`path.is-${key}`).count(),count);
  await card.locator(`[data-price-rsi-category="${key}"]`).click();
  const row = card.locator('[data-price-rsi-event-date]').first();
  assert.match(await row.innerText(),label);
  await card.locator('[data-price-rsi-page="next"]').click();
  const date = await row.getAttribute('data-price-rsi-event-date');
  await row.locator('button').click();
  assert.ok((await card.locator('[data-price-rsi-anchor]').innerText()).includes(date));
  await card.locator('[data-price-rsi-zoom="reset"]').click();
  await card.locator('[data-price-rsi-clear-filter]').click();
 }
 await card.locator('[data-price-rsi-year]').selectOption('2022');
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
 assert.equal(await page.locator('#nasdaq-strategy-panel #nasdaq-grid-unit-amount').count(),0);
 assert.deepEqual(await page.locator('#nasdaq-strategy-panel > details > summary').allTextContents(),['613策略','技术面温度计','基本面温度计']);
 await page.locator('#nasdaq-grid-back').click();
 assert.equal(await tabs.isVisible(),false);
 assert.equal(await header.evaluate(el=>getComputedStyle(el).position),'static');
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
 await summary.click();
 await stats.waitFor({state:'visible'});
 await card.locator('[data-price-rsi-category="down-39"]').click();
 assert.equal(await card.locator('[data-price-rsi-event-date]').count(),10);
 await card.locator('[data-price-rsi-category="monthly-middle"]').click();
 assert.equal(await card.locator('[data-price-rsi-event-date]').count(),10);
 // Without a published observation or a real cache, no illustrative rate drives the model.
 await page.route('**/api/damodaran-erp',route=>route.fulfill({status:503,body:'offline'}));
 await page.route('**/api/us-treasury-yield',route=>route.fulfill({status:503,body:'offline'}));
 await page.evaluate(()=>localStorage.clear());
 await page.reload(); await enter();
 assert.equal(await rates.locator('[name="riskFree"]').isDisabled(),true);
 assert.equal(await rates.locator('[data-rate-value="riskFree"]').textContent(),'—');
 assert.equal(await rates.locator('[data-rate-value="premium"]').textContent(),'—');
 assert.equal(await rates.locator('tbody').count(),0);
 // After the December release, an offline copy must disclose its observation date.
 await page.clock.setFixedTime(new Date('2026-12-02T11:00:00+08:00'));
 await page.reload(); await enter();
 assert.equal(await rates.locator('[data-rate-value="premium"]').textContent(),'3.97%');
 assert.match(await rates.locator('#qqq-erp-note').textContent(),/2026-12-01.*已保存月报/);
 assert.deepEqual(errors,[]);
 console.log('PASS: NDX index chart, signal counts, pagination, filters, zoom, desktop/mobile navigation');
} finally {await browser.close();}
