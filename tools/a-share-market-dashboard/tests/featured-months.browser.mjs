import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {findBbxmDigestGroups} from '../scripts/bbxm-digest-files.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const browser=await chromium.launch({headless:true,executablePath});
const out=new URL('../.impeccable/review/featured-months/',import.meta.url);
await mkdir(out,{recursive:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route(/^https?:/,route=>route.abort());
 await page.goto(new URL('../a-share-market-dashboard.html',import.meta.url).href);
 await page.locator('#startup-enter').click({timeout:45000});await page.locator('.startup-screen').waitFor({state:'hidden'});
 await page.locator('[data-view="featured-digest"]').click();
 const root=page.locator('#featured-author-bbxm');
 const calendar=page.locator('[data-featured-calendar]');
 const groups=await findBbxmDigestGroups(fileURLToPath(new URL('../../../sources/automations/BBXM每日汇总/',import.meta.url)));
 const dates=await root.locator('[data-featured-date]').evaluateAll(nodes=>nodes.map(node=>node.dataset.featuredDate));
 for(const group of groups.filter(group=>group.files.length))assert.ok(dates.includes(group.date),`archive day ${group.date} is present`);
 assert.ok(dates.length>10);
 assert.equal(await calendar.locator('button[data-featured-month]').count(),12);
 assert.equal(await root.locator('.featured-hot').count(),0);
 const allDates=await page.locator('#featured-digest [data-featured-date]').evaluateAll(nodes=>nodes.map(node=>node.dataset.featuredDate));
 const latest=allDates.sort().at(-1).slice(0,7);
 assert.equal(await calendar.count(),1,'one calendar shared by both authors');
 assert.equal(await root.getAttribute('data-featured-month'),latest);
 const checkMonth=async month=>{
  const shown=await root.locator('.featured-day:not([hidden])').evaluateAll(nodes=>nodes.map(node=>node.dataset.featuredDate));
  assert.ok(shown.every(date=>date.startsWith(month)));
  const selected=root.locator('.featured-card.is-reading');
  if(await selected.count())assert.equal((await selected.locator('xpath=ancestor::details').getAttribute('data-featured-date')).slice(0,7),month);
 };
 await checkMonth(latest);
 assert.deepEqual(await calendar.locator('[data-featured-year] option').allTextContents(),[...new Set(allDates.map(date=>date.slice(0,4)))].sort().map(year=>year+'年'));
 await calendar.locator('[data-featured-year]').selectOption('2025');
 await calendar.locator('[data-featured-month="2025-03"]').click();
 await checkMonth('2025-03');
 assert.equal(await root.locator('[data-featured-date="2025-03-14"]').isVisible(),true);
 await calendar.locator('[data-featured-year-step="-1"]').click();
 assert.equal(await calendar.locator('[data-featured-year]').inputValue(),'2024');
 await calendar.locator('[data-featured-month="2024-03"]').click();
 await checkMonth('2024-03');
 assert.equal(await root.locator('[data-featured-date="2024-03-20"]').isVisible(),true);
 await calendar.locator('[data-featured-year]').selectOption(latest.slice(0,4));

 const older=[...new Set(dates.map(date=>date.slice(0,7)))].filter(month=>month!==latest).at(-1);
 await calendar.locator('[data-featured-year]').selectOption(older.slice(0,4));
 await calendar.locator(`[data-featured-month="${older}"]`).click();
 await checkMonth(older);
 assert.equal(await root.locator('.featured-day:not([hidden])').count(),dates.filter(date=>date.startsWith(older)).length);
 assert.equal(await page.locator('[data-featured-filter]').count(),0);
 assert.equal(await root.locator('.featured-day:not([hidden]) .featured-card[hidden]').count(),0);
 const verifyPreviews=async panel=>{
  const rows=await panel.locator('.featured-day:not([hidden])').evaluateAll(days=>days.map(day=>{
   const article=day.querySelector('.featured-card:not([hidden]):not(.featured-summary-card)') ?? day.querySelector('.featured-card:not([hidden])');
   return [day.querySelector('.featured-day-preview').textContent,article.querySelector('h3').textContent.trim()];
  }));
  for(const [preview,title] of rows)assert.equal(preview,title);
 };
 await verifyPreviews(root);
 const empty=await calendar.locator('button[data-featured-month]').evaluateAll(nodes=>nodes.find(node=>node.textContent.includes('暂无'))?.dataset.featuredMonth);
 assert.ok(empty);
 await calendar.locator(`[data-featured-month="${empty}"]`).focus();await page.keyboard.press('Enter');
 assert.equal(await root.locator('.featured-day:not([hidden])').count(),0);
 assert.equal(await root.locator('.featured-empty-results').isVisible(),true);
 assert.match(await root.locator('.featured-reader-body').innerText(),/暂无/);
 await calendar.locator(`[data-featured-month="${older}"]`).click();
 await page.locator('#featured-tab-laomujiang').click();
 const laomujiang=page.locator('#featured-author-laomujiang');
 assert.equal(await calendar.isVisible(),true);
 assert.equal(await laomujiang.getAttribute('data-featured-month'),older,'switching author retains shared month');
 await page.locator('[data-tag-mode="tag"]').click();
 const selectedTopic=page.locator('#ft-selected-topic');
 assert.equal(await selectedTopic.locator('button').count(),0);
 const topic=page.locator('#ft-rows .topics button').first();
 if(await topic.count()){
  const name=await topic.getAttribute('data-val');
  await topic.click();
  assert.equal(await selectedTopic.innerText(),name);
  await selectedTopic.locator('button').click();
  assert.equal(await selectedTopic.isVisible(),false);
 }
 await page.locator('[data-tag-mode="date"]').click();
 const checkBoth=async month=>{
  for(const panel of [root,laomujiang]){
   assert.equal(await panel.getAttribute('data-featured-month'),month);
   const shown=await panel.locator('.featured-day:not([hidden])').evaluateAll(nodes=>nodes.map(node=>node.dataset.featuredDate));
   assert.ok(shown.every(date=>date.startsWith(month)));
  }
 };
 await checkBoth(older);
 await calendar.locator('[data-featured-year]').selectOption(latest.slice(0,4));
 await calendar.locator(`[data-featured-month="${latest}"]`).click();
 const checkAuthorCounts=async panel=>{
  for(let month=1;month<=12;month++){
   const key=`${latest.slice(0,4)}-${String(month).padStart(2,'0')}`;
   const count=await panel.locator(`[data-featured-date^="${key}"] [data-featured-original]`).count();
   assert.equal(await calendar.locator(`[data-featured-month="${key}"] span`).innerText(),count?`${count}篇`:'暂无');
  }
 };
 await checkAuthorCounts(laomujiang);
 await verifyPreviews(laomujiang);
 await page.locator('#featured-tab-bbxm').click();
 await checkAuthorCounts(root);
 await checkBoth(latest);
 await page.locator('#featured-tab-bbxm').focus();
 await page.keyboard.press('ArrowRight');
 await checkAuthorCounts(laomujiang);
 assert.equal(await calendar.locator(`[data-featured-month="${latest}"]`).getAttribute('aria-pressed'),'true');
 await checkBoth(latest);
 await calendar.locator('[data-featured-year]').selectOption('2024');
 await calendar.locator('[data-featured-month="2024-03"]').click();
 await checkBoth('2024-03');
 assert.equal(await laomujiang.locator('.featured-empty-results').isVisible(),true,'author without articles stays in the selected month');
 assert.equal(await calendar.locator('[data-featured-month="2024-03"] span').innerText(),'暂无');
 await page.locator('#featured-tab-bbxm').click();
 assert.equal(await root.getAttribute('data-featured-month'),'2024-03');
 assert.equal(await root.locator('[data-featured-date="2024-03-20"]').isVisible(),true);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await calendar.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await root.locator('.featured-list').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await page.screenshot({path:new URL(`${width}.png`,out).pathname,fullPage:false});
 }
 assert.deepEqual(errors,[]);
 console.log(`PASS month calendar: ${dates.length} archived days, month/category filtering, empty state, keyboard, author state, desktop/mobile`);
} finally { await browser.close(); }
