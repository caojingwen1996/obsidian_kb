import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const out=new URL('../.impeccable/review/etf-rsi/',import.meta.url);await mkdir(out,{recursive:true});
const html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const snapshots=Object.fromEntries(await Promise.all(['159915','510500'].map(async code=>[code,JSON.parse(await readFile(new URL(`../data/指标与信号/${code}.json`,import.meta.url),'utf8'))])));
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1050}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));let requests=0,fail=false;
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(u.pathname==='/api/etf-rsi-history'){
   requests++;const code=u.searchParams.get('code');
   return fail&&code==='159915'?route.fulfill({status:503,json:{error:'测试行情不可用'}}):route.fulfill({json:snapshots[code]});
  }
  return route.fulfill({status:503,json:{error:'unrelated source offline in test'}});
 });
 await page.goto('http://127.0.0.1:49889/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
 await page.locator('#startup-enter').click();
 await page.locator('#startup-screen').waitFor({state:'hidden'});
 await page.locator('[data-tree-domain="strategy"]').click();
 assert.equal(await page.locator('#tree-thermometer [data-view="indicator-signals-view"]').count(),0);
 assert.equal(await page.locator('[data-view="indicator-signals-view"]').count(),0);
 await page.locator('[data-view="dual-index-rotation-strategy"]').click();
 assert.deepEqual(await page.locator('#dual-index-rotation-strategy [data-rotation-view]').allTextContents(),['指标与信号','查看']);
 await page.locator('#dual-index-rotation-strategy [data-rotation-view="indicator-signals-view"]').click();
 assert.equal(await page.locator('[data-view="dual-index-rotation-strategy"]').getAttribute('aria-current'),'page');
 await page.waitForFunction(()=>document.querySelector('[data-etf-rsi-refresh]').textContent==='刷新数据');
 assert.equal(requests,2);
 assert.equal(await page.evaluate(()=>localStorage.getItem('a-share-market-dashboard:active-view:v1')),'strategy:indicator-signals-view');
 // Existing bookmarks under the old domain resolve through the current sidebar.
 await page.evaluate(()=>localStorage.setItem('a-share-market-dashboard:active-view:v1','thermometer:indicator-signals-view'));
 await page.reload();
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
 await page.locator('#startup-enter').click();
 await page.locator('#startup-screen').waitFor({state:'hidden'});
 assert.equal(await page.locator('[data-tree-domain="strategy"]').getAttribute('aria-expanded'),'true');
 await page.waitForFunction(()=>document.querySelector('[data-etf-rsi-refresh]').textContent==='刷新数据');
 assert.equal(await page.locator('#indicator-signals-view.is-active').count(),1);
 assert.equal(await page.locator('#indicator-signals-view .rsi-line').count(),2);
 for (const code of ['159915','510500']) {
  assert.deepEqual(await page.locator(`[data-etf-rsi="${code}"] .dividend-rsi-axis span`).allTextContents(),['100','80','50','20','0']);
  assert.equal(await page.locator(`[data-etf-rsi="${code}"] .dividend-detail-metrics`).count(),0);
  const latestDate=snapshots[code].daily.at(-1).date;
  const cardText=await page.locator(`[data-etf-rsi="${code}"]`).innerText();
  assert.ok(cardText.includes(latestDate));
  const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).format(new Date());
  assert.equal(cardText.includes('本月未收盘'),latestDate.slice(0,7)===month);
 }
 for(const code of ['159915','510500']) {
  const card=page.locator(`[data-etf-rsi="${code}"]`);
  for(const range of ['1y','3y','5y','all'])await card.locator(`[data-rsi-range="${range}"]`).click();
  const count=await card.locator('[data-rsi-series]').evaluate(el=>JSON.parse(el.dataset.rsiSeries).length);
  assert.equal(await card.locator('circle.rsi-point').count(),count);
 }
 for (const width of [1440,390]) {
  await page.setViewportSize({width,height:1050});
  const waves=page.locator('#indicator-signals-view .etf-fib-plan');
  const panel=page.locator('[data-etf-rsi-content] > .etf-fib-panel');
  assert.equal(await panel.count(),1);
  assert.equal(await panel.locator('.etf-fib-plan').count(),2);
  assert.equal(await page.locator('[data-etf-rsi] .etf-fib-plan').count(),0);
  const lastRsi=await page.locator('[data-etf-rsi]').last().boundingBox();
  assert.ok((await panel.boundingBox()).y >= lastRsi.y + lastRsi.height);
  const first=await waves.first().boundingBox(), second=await waves.last().boundingBox();
  if (width>900) assert.equal(first.y,second.y);
  else assert.ok(second.y >= first.y+first.height);
  assert.equal(await waves.locator('figure').count(),4);
  for (const chart of await waves.locator('figure').all()) {
   assert.ok(await chart.isVisible());
   assert.ok(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:new URL(`page-${width}.png`,out).pathname,fullPage:true});
 }
 await page.locator('#indicator-signals-view [data-rotation-view="dual-index-rotation-strategy"]').click();
 assert.equal(await page.locator('#dual-index-rotation-strategy.is-active .plan-study').isVisible(),true);
 await page.locator('#dual-index-rotation-strategy [data-rotation-view="indicator-signals-view"]').click();
 await page.waitForFunction(()=>document.querySelector('[data-etf-rsi-refresh]').textContent==='刷新数据');
 fail=true;await page.locator('[data-etf-rsi-refresh]').click();
 await page.waitForFunction(()=>document.querySelector('[data-etf-rsi-refresh]').textContent==='刷新数据');
 assert.match(await page.locator('[data-etf-rsi="159915"]').innerText(),/更新失败/);
 assert.doesNotMatch(await page.locator('[data-etf-rsi="510500"]').innerText(),/更新失败/);
 assert.equal(await page.locator('#indicator-signals-view .rsi-line').count(),2);
 assert.deepEqual(errors,[]);
 console.log('PASS: built app navigation, real ETF snapshots, monthly RSI, desktop/mobile overflow, refresh failure isolation');
} finally { await browser.close(); }
