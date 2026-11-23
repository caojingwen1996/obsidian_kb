import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out=new URL('../.impeccable/review/event-calendar-production/',import.meta.url);
await mkdir(out,{recursive:true});
const live=JSON.parse(await readFile(new URL('live-calendar.json',out),'utf8'));
let html=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined});
try {
 const page=await browser.newPage({viewport:{width:1600,height:1100}}), errors=[];
 let state='live', delayNext=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-11T05:00:00Z'));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/api/economic-calendar'){
   const current=state, delay=delayNext;delayNext=0;
   if(delay)await new Promise(r=>setTimeout(r,delay));
   if(current==='error')return route.fulfill({status:503,json:{error:'test unavailable'}});
   const month=url.searchParams.get('month'),country=url.searchParams.get('country');
   const rows=current==='empty'?[]:live.rows.filter(r=>r.date.startsWith(month)&&(!country||r.country===country));
   return route.fulfill({json:{...live,rows,possible_upstream_truncation:current==='partial',capped_dates:current==='partial'?['2026-11-11']:[]}});
  }
  return route.fulfill({status:503,json:{error:'unrelated API disabled in calendar test'}});
 });
 await page.goto('http://calendar.test/');
 await page.locator('#startup-enter:not([disabled])').waitFor({timeout:60000});
 await page.locator('#startup-enter').click();
 const widget=page.locator('#event-calendar-widget');await widget.scrollIntoViewIfNeeded();
 await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 assert.equal(await widget.locator('.day-cell').count(),42);
 assert.match(await page.locator('#ec-day-title').innerText(),/11月11日/);
 const expected=date=>live.rows.filter(r=>r.date===date).length;
 assert.equal(await widget.locator('.agenda-event').count(),expected('2026-11-11'));
 await page.locator('[data-select-date="2026-11-10"]').click();
 assert.equal(await widget.locator('.agenda-event').count(),expected('2026-11-10'));
 await widget.locator('.agenda-title').first().click();
 assert.equal(await widget.locator('.row-detail:visible').count(),1);
 await page.keyboard.press('Escape');assert.equal(await widget.locator('.row-detail:visible').count(),0);
 await widget.locator('.agenda-star').first().click();
 assert.equal(await widget.locator('.agenda-star').first().getAttribute('aria-pressed'),'true');
 await page.locator('#ec-refresh').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 assert.equal(await widget.locator('.agenda-star').first().getAttribute('aria-pressed'),'true');
 await page.locator('#ec-country').selectOption('中国');await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 assert.equal(await widget.locator('.agenda-event').count(),live.rows.filter(r=>r.date==='2026-11-10'&&r.country==='中国').length);
 await page.locator('#ec-country').selectOption('all');await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 await page.locator('#ec-search').fill('not-an-event');assert.equal(await widget.locator('.agenda-event').count(),0);
 await page.locator('#ec-clear').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 await page.locator('#ec-weekly').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();assert.equal(await widget.locator('.day-cell').count(),7);
 await page.locator('#ec-monthly').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 await page.locator('#ec-today').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 for(const width of [1600,1440,1000,390,320]){
  await page.setViewportSize({width,height:1100});
  await widget.scrollIntoViewIfNeeded();
  assert.equal(await widget.evaluate(el=>el.scrollWidth<=el.clientWidth),true,'widget overflow '+width);
  const boxes=await widget.evaluate(el=>{const a=el.querySelector('.calendar-map').getBoundingClientRect(),b=el.querySelector('.day-detail').getBoundingClientRect();return {side:b.x>=a.right-1,stack:b.y>=a.bottom-1}});
  assert.ok(width>1300?boxes.side:boxes.stack,JSON.stringify({width,boxes}));
  if(width===1600&&!process.env.SKIP_SCREENSHOTS)await widget.screenshot({path:new URL('desktop.png',out).pathname});
  if(width===390){await page.locator('[data-select-date="2026-11-10"]').click();assert.match(await page.locator('#ec-day-title').innerText(),/11月10日/);if(!process.env.SKIP_SCREENSHOTS)await page.screenshot({path:new URL('mobile.png',out).pathname});await page.locator('#ec-back-to-grid').click();assert.equal(await page.locator('[data-select-date="2026-11-10"]').evaluate(e=>e===document.activeElement),true);}
 }
 await page.setViewportSize({width:1440,height:1100});
 for(const next of ['empty','partial','error']){
  // Move to a new refresh month so each upstream-state fixture is actually requested.
  await page.clock.setFixedTime(new Date({empty:'2026-12-01T05:00:00Z',partial:'2027-01-01T05:00:00Z',error:'2027-02-01T05:00:00Z'}[next]));
  state=next;await page.locator('#ec-refresh').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
  if(next==='empty')assert.match(await page.locator('#ec-state').innerText(),/暂无事件/);
  if(next==='partial')assert.match(await page.locator('#ec-notice').innerText(),/可能不完整/);
  if(next==='error')assert.equal(await page.locator('#ec-retry').isVisible(),true);
 }
 state='live';await page.locator('#ec-retry').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 delayNext=400;await page.locator('#ec-next').click();assert.equal(await page.locator('#ec-grid').getAttribute('aria-busy'),'true');
 await page.locator('#ec-prev').click();await page.locator('#ec-grid[aria-busy="false"]').waitFor();await page.waitForTimeout(500);
 assert.equal(await page.locator('#ec-month').inputValue(),'2026-11');assert.equal(await widget.locator('.day-cell').count(),42);
 // A failing upstream must still allow navigating local dates; raw notes are text.
 const localTitle='<img src=x onerror="globalThis.calendarXss=true">';
 html=html.replace('const EVENT_CALENDAR = Object.freeze(\n[]\n);','const EVENT_CALENDAR = Object.freeze('+JSON.stringify([{date:'2026-11-11',title:localTitle,type:'复核',note:'<script>test</script>'}]).replaceAll('<','\\u003c')+');');
 await page.clock.setFixedTime(new Date('2026-11-11T05:00:00Z'));
 await page.evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('event-calendar-monthly-v1:')||key.startsWith('event-calendar-daily-v1:'))localStorage.removeItem(key);});
 state='error';await page.reload();await page.locator('#startup-enter:not([disabled])').waitFor();await page.locator('#startup-enter').click();await widget.scrollIntoViewIfNeeded();await page.locator('#ec-grid[aria-busy="false"]').waitFor();
 assert.equal(await widget.locator('.agenda-event').count(),1);
 await page.locator('[data-select-date="2026-11-10"]').click();assert.equal(await widget.locator('.agenda-event').count(),0);
 await page.locator('[data-select-date="2026-11-11"]').click();assert.equal(await widget.locator('.agenda-event').count(),1);
 assert.ok((await widget.innerText()).includes(localTitle));assert.equal(await widget.locator('img,script').count(),0);assert.equal(await page.evaluate(()=>Boolean(globalThis.calendarXss)),false);
 assert.deepEqual(errors,[]);
 await writeFile(new URL('verification.json',out),JSON.stringify({passed:true,realRows:live.row_count,widths:[1600,1440,1000,390,320],checks:['built-page integration','date selection','source details','keyboard Escape','watch persistence','country search','month week','desktop sidebar','mobile stacking','no widget overflow','empty partial error retry','loading','stale request rejection','local dates on API error','HTML injection escaping','mobile return to calendar'],errors},null,2));
 console.log('Production calendar browser checks passed');
} finally { await browser.close(); }
