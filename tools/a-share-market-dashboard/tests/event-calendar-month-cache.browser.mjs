import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-13T07:00:00Z'));
 let calls=0,release;const pending=new Promise(resolve=>{release=resolve;});let fail=false;
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/economic-calendar'){
   calls++;if(calls===1)await pending;
   if(fail)return route.fulfill({status:503,json:{error:'Test unavailable'}});
   const month=url.searchParams.get('month');
   return route.fulfill({json:{dataset:'eco_cal',served_at:'2026-11-13T07:00:00Z',rows:[{date:month+'-13',event:'CPI',country:'中国',time:'09:30'}]}});
  }
  if(url.pathname.startsWith('/api/')||url.hostname!=='127.0.0.1')return route.fulfill({status:503,json:{error:'Offline test'}});
  return route.continue();
 });
 const enter=async()=>{await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});await page.locator('#startup-enter').click();await page.locator('#event-calendar-widget').scrollIntoViewIfNeeded();};
 const ready=()=>page.locator('#ec-grid[aria-busy="false"]').waitFor();
 await page.goto('http://127.0.0.1:49888/');await enter();
 await page.locator('#ec-grid[aria-busy="true"]').waitFor({state:'attached'});
 await page.locator('#ec-refresh').click();assert.equal(calls,1);assert.match(await page.locator('#ec-notice').innerText(),/请勿重复刷新/);
 release();await ready();
 await page.locator('#ec-refresh').click();await ready();assert.equal(calls,1);assert.match(await page.locator('#ec-notice').innerText(),/本月已刷新/);
 await page.reload();await enter();await ready();assert.equal(calls,1);
 await page.locator('#ec-country').selectOption('中国');await ready();assert.equal(calls,2);
 await page.locator('#ec-refresh').click();await ready();assert.equal(calls,2);
 await page.locator('#ec-country').selectOption('all');await ready();assert.equal(calls,2);
 fail=true;await page.locator('#ec-next').click();await ready();assert.equal(calls,3);
 fail=false;await page.locator('#ec-refresh').click();await ready();assert.equal(calls,4);
 await page.locator('#ec-refresh').click();await ready();assert.equal(calls,4);
 await page.clock.setFixedTime(new Date('2026-11-30T16:00:00Z'));
 await page.locator('#ec-refresh').click();await ready();assert.equal(calls,5);
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 assert.deepEqual(errors,[]);console.log('PASS: duplicate clicks, monthly message, reload, filters, failure retry, Beijing month rollover, responsive widths');
}finally{await browser.close();}
