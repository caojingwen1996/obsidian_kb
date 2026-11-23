import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { renderFundingMonitor } from '../src/liquidity-dashboard.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output = new URL('../.impeccable/review/liquidity-trends/', import.meta.url);
await mkdir(output, {recursive:true});
const cards = await Promise.all(['cn_margin_net','cn_super_flow','cn_small_flow','cn_etf_flow'].map(async (id,i) => {
  const cached=JSON.parse(await readFile(new URL(`../data/资金面日报/cache/${id}.json`,import.meta.url),'utf8'));
  const points=(cached.points ?? []).slice(-60);
  return {...cached,id,points,name:['融资净买入','超大单资金','小单资金','ETF申赎净流入（样本估算）'][i],value:points.at(-1)?.value ?? null,date:points.at(-1)?.date,status:'stale',previous:points.at(-2),percentile:null,sampleCount:points.length,estimate:i===3,reason:'浏览器验证：本地历史缓存，不代表最新行情'};
}));
const balanceCache=JSON.parse(await readFile(new URL('../data/资金面日报/cache/cn_margin.json',import.meta.url),'utf8'));
const balancePoints=balanceCache.points.slice(-260);
const marginBalance={...balanceCache,id:'margin',name:'沪深融资余额',status:'stale',points:balancePoints,value:balancePoints.at(-1).value,date:balancePoints.at(-1).date};
const browser=await chromium.launch({headless:true,executablePath});
try {
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.abort());
  const css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
  await page.setContent(`<style>${css}</style><main class="liquidity-page" style="max-width:1120px;margin:auto;padding:20px">${renderFundingMonitor({cards,breadth:[],note:'各资金序列按各自日期观察',percentileRule:'不足60次有效观测不计算分位'},{marginBalance})}</main>`);
  for (const width of [1440,768,390]) {
    await page.setViewportSize({width,height:1000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.locator('.liquidity-funding-card').count(),4);
    assert.equal(await page.locator('[data-funding-id="cn_margin_net"] svg').count(),3);
    assert.equal(await page.locator('.funding-margin-balance svg').count(),2);
    assert.match(await page.locator('.funding-margin-balance').innerText(), /最新余额/);
    assert.ok(await page.locator('.funding-trend-chart').first().isVisible());
    if(width!==768) await page.locator('[data-funding-id="cn_margin_net"]').screenshot({path:new URL(`balance-${width}.png`,output).pathname});
    if(width!==768) await page.screenshot({path:new URL(`${width}.png`,output).pathname,fullPage:true});
  }
  const lastBar=page.locator('.funding-change-bar').last();
  assert.match(await lastBar.getAttribute('aria-label'),/余额.*对比.*减少/);
  await lastBar.focus();
  assert.equal(await lastBar.evaluate(el=>el===document.activeElement),true);
  await page.locator('.funding-balance-change-details > summary').click();
  assert.ok(await page.locator('.funding-balance-change-details tbody tr').count()>200);
  await page.locator('.liquidity-funding-history > summary').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.liquidity-funding-history').first().evaluate(el=>el.open),true);
  const groups=page.locator('.liquidity-funding-section');
  assert.equal(await groups.count(),4);
  for(let i=0;i<4;i++) {
    const group=groups.nth(i), summary=group.locator(':scope > summary');
    await summary.focus(); await page.keyboard.press('Enter');
    assert.equal(await group.evaluate(el=>el.open),false);
    assert.equal(await group.locator(':scope > .liquidity-funding-body').isVisible(),false);
    await page.keyboard.press('Enter');
    assert.equal(await group.evaluate(el=>el.open),true);
  }
  await groups.first().locator(':scope > summary').click();
  await page.screenshot({path:new URL('collapsed-mobile.png',output).pathname,fullPage:true});
  // Verify real refresh rendering preserves the outer and nested disclosures.
  await page.unroute('**/*');
  const summary={score:0,label:'中性',complete:true,valid:1,total:1};
  const report={schemaVersion:1,provider:'tushare',fetchedAt:'2026-11-17T08:00:00Z',markets:{cn:summary,us:summary},alerts:[],alertsComplete:true,metrics:[{...marginBalance,market:'cn',score:0,change:null,baseline:null}],fundingMonitor:{cards,breadth:[]}};
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/api/liquidity')return route.fulfill({json:report});
    if(url.pathname.startsWith('/api/') || url.hostname!=='127.0.0.1')return route.fulfill({status:503,json:{error:'test blocked'}});
    return route.continue();
  });
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:49888/');
  await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
  await page.locator('#startup-enter').click();
  await page.locator('.nav-item[data-view="liquidity-view"]').click();
  const liveGroup=page.locator('#liquidity-content .liquidity-funding-section').first();
  await liveGroup.waitFor();
  await liveGroup.locator('.funding-balance-change-details > summary').click();
  await liveGroup.locator(':scope > summary').click();
  const response=page.waitForResponse(r=>r.url().includes('/api/liquidity?refresh=1'));
  await page.locator('#liquidity-refresh').click();await response;
  await page.waitForFunction(()=>!document.getElementById('liquidity-refresh').disabled);
  assert.equal(await liveGroup.evaluate(el=>el.open),false);
  await liveGroup.locator(':scope > summary').click();
  assert.equal(await liveGroup.locator('.funding-balance-change-details').evaluate(el=>el.open),true);
  assert.deepEqual(errors,[]);
  console.log('Funding trends: 1440 / 768 / 390px, no overflow; keyboard disclosure passed.');
} finally { await browser.close(); }
