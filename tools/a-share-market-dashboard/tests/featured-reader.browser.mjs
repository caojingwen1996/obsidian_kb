import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const browser=await chromium.launch({headless:true,executablePath});
const out=new URL('../.impeccable/review/featured-reader/',import.meta.url);await mkdir(out,{recursive:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,route=>route.abort());
 await page.goto(new URL('../a-share-market-dashboard.html',import.meta.url).href);
 await page.locator('#startup-enter').click({timeout:45000});
 await page.locator('[data-view="featured-digest"]').click();
 const section=page.locator('#featured-digest');
 let root=section.locator('#featured-author-bbxm'),reader=root.locator('.featured-reader');
 await reader.waitFor({state:'visible'});
 const verify=async()=>{
  const selected=root.locator('.featured-card.is-reading');
  assert.equal(await selected.count(),1);
  assert.equal(await reader.locator('h3').innerText(),await selected.locator('h3').innerText());
  const original=await selected.locator('[data-featured-original]').getAttribute('data-featured-original');
  assert.equal(await reader.locator('pre').textContent(),Buffer.from(original,'base64').toString('utf8'));
  assert.equal(await selected.locator('.featured-original').isVisible(),false,'original is no longer expanded in list');
 };
 await verify();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await root.locator('.featured-hot-item a').nth(1).click();await verify();
  const layout=await root.evaluate(el=>{const l=el.querySelector('.featured-list').getBoundingClientRect(),r=el.querySelector('.featured-reader').getBoundingClientRect();return {left:l.x,right:r.x,listBottom:l.bottom,readerTop:r.top};});
  if(width>900)assert.ok(layout.right>layout.left+200);else assert.ok(layout.readerTop>=layout.listBottom);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await root.locator('.featured-list').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'article list does not clip horizontally');
  await root.locator('.featured-hot-item a').first().click();await verify();
  await reader.locator('pre').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.ok(await reader.locator('pre').evaluate(el=>el.scrollTop>0),'long article scrolls');
  await root.locator('.featured-hot-item a').nth(1).click();assert.equal(await reader.locator('pre').evaluate(el=>el.scrollTop),0);
  await page.screenshot({path:new URL(`${width}.png`,out).pathname,fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});
 for(const filter of ['macro','industry','trade','market','all']){
  await section.locator(`[data-featured-filter="${filter}"]`).click();
  const remaining=await root.locator('.featured-card:not([hidden]) [data-featured-original]').count();
  if(remaining)await verify();else {assert.equal(await root.locator('.featured-card.is-reading').count(),0);assert.match(await reader.locator('pre').textContent(),/暂无可阅读/);}
 }
 await root.locator('.featured-card.is-reading .featured-original-toggle').focus();await page.keyboard.press('Enter');await verify();
 const bbxmTitle=await reader.locator('h3').innerText();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await section.locator('#featured-tab-laomujiang').click();
  root=section.locator('#featured-author-laomujiang');reader=root.locator('.featured-reader');
  await verify();
  assert.equal(await section.locator('#featured-author-bbxm').isVisible(),false);
  assert.equal(await section.locator('#featured-tab-laomujiang').getAttribute('aria-selected'),'true');
  assert.equal(await root.locator('.featured-delete').count(),0);
  assert.match(await reader.locator('.featured-reader-meta').innerText(),/整理|归档/);
  const originalIds=await root.locator('.featured-card').evaluateAll(cards=>cards.map(c=>c.dataset.featuredId));
  assert.equal(originalIds.filter(id=>id.includes('2026-11-10')).length,1,'MD/TXT duplicate omitted');
  assert.match(await root.locator('.featured-day').first().innerText(),/11月10日/);
  await root.locator('.featured-hot-item a').nth(1).click();await verify();
  const remembered=await reader.locator('h3').innerText();
  await section.locator('#featured-tab-bbxm').click();
  assert.equal(await section.locator('#featured-author-bbxm .featured-reader h3').innerText(),bbxmTitle);
  await section.locator('#featured-tab-laomujiang').click();
  assert.equal(await reader.locator('h3').innerText(),remembered);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await root.locator('.featured-list').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await page.screenshot({path:new URL(`laomujiang-${width}.png`,out).pathname,fullPage:true});
 }
 for(const filter of ['macro','unclassified','all']){
  await section.locator(`[data-featured-filter="${filter}"]`).click();
  if(await root.locator('.featured-card:not([hidden]) [data-featured-original]').count())await verify();
  else assert.match(await reader.locator('pre').textContent(),/暂无可阅读/);
 }
 await section.locator('#featured-tab-laomujiang').focus();await page.keyboard.press('ArrowLeft');
 assert.equal(await section.locator('#featured-tab-bbxm').getAttribute('aria-selected'),'true');
 await page.keyboard.press('End');
 assert.equal(await section.locator('#featured-tab-laomujiang').getAttribute('aria-selected'),'true');
 const ids=await section.locator('[id]').evaluateAll(nodes=>nodes.map(node=>node.id));
 assert.equal(ids.length,new Set(ids).size,'unique panel and reader IDs');
 assert.deepEqual(errors,[]);
 console.log('PASS integrated daily reader: exact archive text, switching, category empty state, long-text scrolling, keyboard, desktop/mobile layout');
}finally{await browser.close();}
