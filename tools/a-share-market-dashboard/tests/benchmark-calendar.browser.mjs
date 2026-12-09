import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
const html=await read('../a-share-market-dashboard.html');
const etf=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json'));
const bundledDaily=JSON.parse(html.match(/const CSI_DIVIDEND_INDEX_HISTORY = Object\.freeze\(\s*([\s\S]*?)\n\);/)[1]);
const recent={data:bundledDaily.map(p=>({indexCode:'000922',tradeDate:p.date,close:p.close}))};
const benchmarks=Object.fromEntries(await Promise.all([['000905','csi500'],['399006','chinext']].map(async([code,name])=>[code,JSON.parse(await read(`../data/市场总览/${name}-history.json`)).daily])));
const out=new URL('../.impeccable/review/benchmark-calendar/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date(`${etf.daily.at(-1).date}T23:00:00Z`));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url()),code=url.searchParams.get('indexCode');
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/api/dividend-signal'&&url.searchParams.get('code')==='515450')return route.fulfill({json:etf});
  if(url.pathname==='/api/csindex-performance') {
   if(benchmarks[code]) {
    requests.push(code);
    // One unavailable upstream must retain the bundled ChiNext curve.
    if(code==='399006')return route.fulfill({status:503,json:{error:'test unavailable'}});
    return route.fulfill({json:{data:benchmarks[code].map(p=>({indexCode:code,tradeDate:p.date,close:p.close}))}});
   }
   return route.fulfill({json:recent});
  }
  return route.fulfill({status:503,json:{error:'Unrelated source blocked'}});
 });
 await page.goto('http://127.0.0.1:49888/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:20000});
 await page.locator('#startup-enter').click();
 await openDividendSignals(page);
 await page.locator('#dividend-signal-view [data-dividend-view="dividend-history-view"]').click();
 const view=page.locator('#dividend-history-view');
 for(const [code,namespace] of [['000922','dividend'],['515450','spdividend']]) {
  await view.locator('[data-dividend-instrument-select]').selectOption(code);
  const c=namespace==='dividend'?page.locator('#dividend-annual-detail'):view.locator('[data-dividend-alternate-content="view"]');
  const year=c.locator(`[data-${namespace}-calendar-mode="year"]`);
  await year.waitFor({state:'attached'});
  await year.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
  for(const period of ['year','month']) {
   await c.locator(`[data-${namespace}-calendar-mode="${period}"]`).click();
   // A complete year isolates navigation from independently refreshed latest-day snapshots.
   if(period==='month')await c.locator(`[data-${namespace}-calendar-year]`).selectOption('2025');
   if(namespace==='spdividend') {
    await c.locator('.monthly-index-line').waitFor();
    assert.equal(await c.locator('.monthly-index-benchmark,.monthly-index-growth-benchmark').count(),0);
    assert.doesNotMatch(await c.locator('.monthly-index-benchmark-note').innerText(),/中证500|创业板/);
    await c.locator('[data-index-metric="price"]').click();
    assert.match(await c.locator('.monthly-index-benchmark-note').innerText(),/前复权/);
    await c.locator('[data-index-metric="return"]').click();
    await c.locator('[data-index-zero]').waitFor({state:'attached'});
   } else {
    await c.locator('.monthly-index-growth-benchmark').waitFor();
    assert.equal(await c.locator('.monthly-index-benchmark').count(),1);
    assert.match(await c.locator('.monthly-index-benchmark-note').innerText(),/创业板指数（399006）/);
   }
   if(period==='month')await c.locator('[data-index-month="2"]').click();
   const svg=c.locator('.monthly-index-svg');await svg.focus();await page.keyboard.press('ArrowRight');
   const reading=await c.locator('.monthly-index-readout').innerText();
   if(namespace==='spdividend')assert.match(reading,/^\d{4}-\d{2}-\d{2} · 红利低波ETF -?[\d.]+%$/);
   else assert.match(reading,/中证500 .*创业板/);
   for(const width of [1440,390]) {
    await page.setViewportSize({width,height:1100});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await c.locator('[data-index-chart]').screenshot({path:new URL(`${namespace}-${period}-${width}.png`,out).pathname});
   }
  }
 }
 assert.ok(requests.includes('000905')&&requests.includes('399006'));
 assert.doesNotMatch(await view.locator('[data-dividend-alternate-content="view"] .monthly-index-benchmark-note').innerText(),/创业板刷新失败，保留已保存日线/);
 assert.deepEqual(errors,[]);
 console.log('PASS: built dashboard switches both instruments and year/month views, ETF-only returns and price, dividend benchmark curves/readouts, desktop/mobile');
}finally{await browser.close();}
