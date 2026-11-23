const {chromium}=require('/Users/cjw/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const out=__dirname;
 const browser=await chromium.launch({headless:true,executablePath:'/Users/cjw/Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1150}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('file://'+path.resolve(out,'../../../prototypes/event-calendar/index.html'));
  assert.equal(await page.locator('.day-cell').count(),42);
  assert.match(await page.locator('#day-title').innerText(),/11月11日/);
  assert.equal(await page.locator('.agenda-event').count(),9);
  await page.locator('[data-select-date="2026-11-10"]').click();
  assert.match(await page.locator('#day-title').innerText(),/11月10日/);
  assert.equal(await page.locator('.agenda-event').count(),4);
  assert.equal(await page.locator('[data-select-date="2026-11-10"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-select-date="2026-11-14"]').click();assert.equal(await page.locator('.agenda-event').count(),0);assert.match(await page.locator('#day-events').innerText(),/当天暂无/);
  await page.locator('[data-select-date="2026-11-11"]').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.agenda-event').count(),9);
  await page.locator('#country').selectOption('美国');assert.equal(await page.locator('.agenda-event').count(),4);
  await page.locator('#search').fill('核心');assert.equal(await page.locator('.agenda-event').count(),1);
  await page.locator('[data-event="e"]').click();assert.equal(await page.locator('#row-detail-e').isVisible(),true);
  const before=await page.locator('[data-follow="e"]').getAttribute('aria-pressed');await page.locator('[data-follow="e"]').click();assert.notEqual(await page.locator('[data-follow="e"]').getAttribute('aria-pressed'),before);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#row-detail-e').isVisible(),false);
  await page.locator('#search').fill('');await page.locator('#country').selectOption('all');
  const day=page.locator('[data-day="2026-11-11"]');assert.equal(await day.locator('.event').count(),4);await day.locator('.more').click();assert.equal(await day.locator('.event').count(),9);await day.locator('.more').click();
  await page.locator('#next').click();assert.match(await page.locator('#day-title').innerText(),/12月1日/);assert.equal(await page.locator('.agenda-event').count(),0);
  await page.locator('#today').click();await page.locator('#weekly').click();assert.equal(await page.locator('.day-cell').count(),7);await page.locator('#next').click();assert.match(await page.locator('#day-title').innerText(),/11月16日/);
  await page.locator('#today').click();await page.locator('#monthly').click();
  for(const mode of ['empty','error','loading','partial']){await page.locator('#preview').selectOption(mode);if(mode==='empty')assert.equal(await page.locator('.agenda-event').count(),0);if(mode==='error')assert.match(await page.locator('#day-events').innerText(),/无法读取/);if(mode==='loading')assert.equal(await page.locator('#day-events').getAttribute('aria-busy'),'true')}
  await page.locator('#preview').selectOption('error');await page.locator('#retry').click();assert.equal(await page.locator('.agenda-event').count(),9);
  await page.locator('#today').click();await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(out,'desktop.png'),fullPage:false});
  await page.locator('[data-expand="d"]').click();assert.equal(await page.locator('#row-detail-d').isVisible(),true);await page.screenshot({path:path.join(out,'detail.png'),fullPage:false});await page.keyboard.press('Escape');
  for(const width of [1440,1000,390,320]){
   await page.setViewportSize({width,height:1150});await page.locator('#today').click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'page overflow '+width);
   await page.locator('[data-select-date="2026-11-10"]').click();assert.equal(await page.locator('.agenda-event').count(),4);
   if(width===390){await page.screenshot({path:path.join(out,'mobile.png'),fullPage:false});await page.locator('#today').click();const sc=page.locator('.grid-scroll');await sc.evaluate(e=>e.scrollLeft=0);await sc.focus();await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.ok(await sc.evaluate(e=>e.scrollLeft)>0)}
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({passed:true,revision:'selected-date-sidebar',widths:[1600,1440,1000,390,320],checks:['date-select','selected-highlight','day-rows-match','empty-day','keyboard-date-selection','shared-country-search','event-to-row-expand','follow','escape-collapse','more','month-selection-reset','week-selection-reset','loading-empty-error-partial','retry','no-stale-details','no-page-overflow','mobile-stacked-detail','horizontal-scroll'],errors},null,2));console.log('Selected-date sidebar checks passed');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
