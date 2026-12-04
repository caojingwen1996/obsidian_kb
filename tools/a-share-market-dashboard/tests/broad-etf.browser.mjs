import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output=new URL('../.impeccable/review/broad-etf/',import.meta.url);
await mkdir(output,{recursive:true});
const artifact=await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const names=['华夏科创50ETF','易方达创业板ETF','易方达科创50ETF','华安创业板50ETF','华泰柏瑞沪深300ETF','易方达沪深300ETF','华夏沪深300ETF','嘉实沪深300ETF','南方中证500ETF','华泰柏瑞中证A500ETF','南方中证A500ETF','易方达中证A500ETF','国泰中证A500ETF','华夏中证A500ETF','南方中证1000ETF','华夏中证1000ETF','广发中证1000ETF','华夏上证50ETF'];
const point={date:'2026-11-19',previousDate:'2026-11-18',complete:true,value:487.93,partialValue:487.93,received:18,expected:18,funds:names.map((name,i)=>({name,code:`测试${i}`,sharesYi:438.56,previousSharesYi:361.70,changeYi:76.86,average:1.2895,value:99.11097,reason:''})),groups:['科创50','创业板','创业板50','沪深300','中证500','中证A500','中证1000','上证50'].map(name=>({name,value:42.31,received:1,expected:1}))};
let payload={basis:'reference18_share_change_vwap_v1',status:'ok',source:'浏览器验证样本（非实际行情）',fetchedAt:'2026-11-23T06:00:00Z',points:[{...point,date:'2026-11-18',previousDate:'2026-11-17',value:-30.1},point]};
if(process.env.BROAD_ETF_FIXTURE) payload=JSON.parse(await readFile(process.env.BROAD_ETF_FIXTURE,'utf8'));
let fail=false,requests=0;
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:artifact});
  if(url.pathname==='/api/liquidity/broad-etf'){requests++;return fail?route.fulfill({status:503,json:{error:'test'}}):route.fulfill({json:payload});}
  return route.fulfill({status:503,json:{error:'test blocked'}});
 });
 await page.goto('http://127.0.0.1:49888/');
 await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
 await page.locator('#startup-enter').click();
 await page.locator('.nav-item[data-view="liquidity-view"]').click();
 const card=page.locator('#broad-etf-card');
 await card.locator('select').waitFor();
 const progress=card.locator('.broad-etf-cumulative');
 if(payload.cumulative?.complete){
  assert.match(await progress.innerText(),/自11.19起，累计宽基净流入 1,400\.00亿 \/（慢牛期生产队还需买入的额度）4000亿/);
  assert.equal(await card.locator('.broad-etf-result .broad-etf-cumulative').count(),1);
 }
 const progressText=(await progress.innerText()).split('（累计截至')[0];
 const first=payload.points[0].date;
 await card.locator('select').selectOption(first);
 assert.equal((await progress.innerText()).split('（累计截至')[0],progressText);
 await card.locator('[data-broad-etf-disclosure="funds"] > summary').focus();
 await page.keyboard.press('Enter');
 assert.equal(await card.locator('[data-broad-etf-disclosure="funds"] tbody tr').count(),18);
 await card.locator('[data-broad-etf-order="desc"]').click();
 assert.equal(await card.locator('th[aria-sort]').getAttribute('aria-sort'),'descending');
 await card.locator('[data-broad-etf-select]').first().click();
 const highest=[...payload.points].filter(p=>p.value!==null).sort((a,b)=>b.value-a.value)[0];
 assert.equal(await card.locator('select').inputValue(),highest.date);
 await card.locator('[data-broad-etf-slider]').focus();await page.keyboard.press('Home');
 assert.equal(await card.locator('select').inputValue(),first);
 assert.doesNotMatch(await card.locator('output').innerText(),/\d{4}-\d{2}-\d{2}/);
 assert.doesNotMatch(await card.locator('.broad-etf-result strong').innerText(),/\d{4}-\d{2}-\d{2}/);
 assert.match(await card.locator('[data-broad-etf-slider]').getAttribute('aria-valuetext'),new RegExp(first));
 const before=requests;fail=true;
 await page.locator('#liquidity-refresh').click();
 await page.waitForFunction(()=>document.querySelector('#broad-etf-card .broad-etf-status').textContent.includes('失败'));
 assert.ok(requests>before);
 assert.equal(await card.locator('select').inputValue(),first);
 assert.equal(await card.locator('[data-broad-etf-disclosure="funds"]').evaluate(el=>el.open),true);
 assert.match(await card.innerText(),/旧数据/);
 assert.match(await progress.innerText(),/旧数据/);
 fail=false;await page.locator('#liquidity-refresh').click();
 await page.waitForFunction(()=>document.querySelector('#broad-etf-card .broad-etf-status').textContent==='');
 await card.locator('select').selectOption(payload.points.at(-1).date);
 for(const width of [1440,768,390]) {
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const prev=await card.evaluate(el=>el.previousElementSibling.id);
  assert.equal(prev,'market-turnover-card');
  assert.ok(await card.locator('select').isVisible());
  const count=await card.locator('[data-broad-etf-disclosure="funds"] tbody tr').count();
  assert.equal(count,18);
  const left=await card.locator('.turnover-trend').boundingBox(),right=await card.locator('.turnover-ranking').boundingBox();
  if(width>1100){assert.ok(right.x>=left.x+left.width);assert.ok(Math.abs(left.y-right.y)<2);}
  else assert.ok(right.y>=left.y+left.height);
  if(width!==768) await card.screenshot({path:new URL(`${width}.png`,output).pathname});
 }
 await card.locator('[data-broad-etf-disclosure="funds"] > summary').click();
 await card.screenshot({path:new URL('mobile-collapsed.png',output).pathname});
 assert.deepEqual(errors,[]);
 console.log('Broad ETF: placement, selected date, 18 rows, keyboard disclosure, refresh/failed-cache retention, 1440/768/390 passed.');
} finally {await browser.close();}
