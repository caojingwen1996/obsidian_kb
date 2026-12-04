import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const browser=await chromium.launch({headless:true,executablePath});
const out=new URL('../.impeccable/review/featured-reader/',import.meta.url);
await mkdir(out,{recursive:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route(/^https?:/,route=>route.abort());
 await page.goto(new URL('../a-share-market-dashboard.html',import.meta.url).href);
 await page.locator('#startup-enter').click({timeout:45000});
 await page.locator('[data-view="featured-digest"]').click();
 const root=page.locator('#featured-author-bbxm'), reader=root.locator('.featured-reader');
 const htmlCard=root.locator('.featured-card').filter({hasText:'2026-11-24 15:10 哪怕能够规避风险'}).first();
 await htmlCard.locator('h3 a').click();
 const prose=reader.locator('.reader-prose');
 assert.doesNotMatch(await prose.innerText(), /<br|<img|assets\.imedao|height="24"/);
 assert.match(await prose.innerText(), /\[摊手\]/);
 assert.ok(await prose.locator('br').count()>=5);
 assert.doesNotMatch(await htmlCard.innerText(), /<br|<img/);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:new URL(`html-post-${width}.png`,out).pathname,fullPage:true});
 }
 await reader.locator('[data-reader-focus]').click();

 await page.setViewportSize({width:1440,height:1000});
 const stockCard=root.locator('.featured-card').filter({hasText:'2026-11-24 14:55 St大面积涨停'}).first();
 await stockCard.locator('h3 a').click();
 assert.equal(await reader.getByRole('link',{name:'文投控股'}).getAttribute('href'),'https://xueqiu.com/S/SH600715?from=status_stock_match');
 assert.doesNotMatch(await stockCard.innerText(), /<a href|xq_stock/);
 assert.deepEqual(errors,[]);
 console.log('PASS archived Xueqiu HTML: breaks, emoji, stock links, clean excerpts, desktop/mobile layout');
} finally { await browser.close(); }
