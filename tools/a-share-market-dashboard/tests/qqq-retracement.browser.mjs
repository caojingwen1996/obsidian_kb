import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {parseNasdaqEtfHistory} from '../src/app.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const envelope={status:'snapshot',data:parseNasdaqEtfHistory(JSON.parse(await fs.readFile(new URL('../data/市场总览/nasdaq-etf-history.json',import.meta.url),'utf8')))};
const css=await fs.readFile(new URL('../src/styles.css',import.meta.url),'utf8');
const out=new URL('../.impeccable/review/qqq-retracement/',import.meta.url);await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath,headless:true});
try{
 const page=await browser.newPage();
 await page.route('http://qqq.test/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/') return route.fulfill({contentType:'text/html',body:'<html lang="zh"><meta charset="utf-8"><section class="panel qqq-retracement" id="test"></section></html>'});
  if (/^\/src\/[a-z0-9-]+\.mjs$/.test(path)) return route.fulfill({contentType:'text/javascript',body:await fs.readFile(new URL('..' + path,import.meta.url))});
  return route.abort();
 });
 await page.goto('http://qqq.test/');
 const ndx=JSON.parse(await fs.readFile(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8'));
 await page.addStyleTag({content:css});
 await page.evaluate(async ({envelope,ndx})=>{
  const {updateQqqRetracement} = await import('/src/qqq-fibonacci.mjs');
  updateQqqRetracement(document.getElementById('test'),envelope,{data:{returnHistory:{rows:[{daily:ndx.daily}],source:ndx.source}}});
 },{envelope,ndx});
 assert.equal(await page.locator('tbody tr').count(),14);
 assert.deepEqual(await page.locator('thead th').allTextContents(),['回撤比例','159941（元）','纳斯达克100指数（点）','上涨趋势','反弹比例','159941（元）','纳斯达克100指数（点）','下跌趋势']);
 assert.equal(await page.locator('input,button').count(),0);
 assert.match(await page.locator('tbody tr').first().innerText(),/¥[0-9.]+（0.00%）.*[0-9.]+（0.00%）/s);
 const scales=await page.locator('tbody').evaluateAll(bodies=>{
  const ctx=document.createElement('canvas').getContext('2d');
  function luminance(color){
   ctx.fillStyle=color;
   ctx.fillRect(0,0,1,1);
   const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3)
    .map(byte=>byte/255).map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
   return .2126*r+.7152*g+.0722*b;
  }
  return bodies.map(body=>Array.from(body.rows,row=>{
   const background=luminance(getComputedStyle(row).backgroundColor);
   const contrasts=Array.from(row.cells,cell=>(background+.05)/(luminance(getComputedStyle(cell).color)+.05));
   return {ratio:parseFloat(row.cells[0].textContent),background,contrast:Math.min(...contrasts)};
  }));
 });
 const [retracement,rebound]=scales;
 assert.deepEqual(retracement,[...rebound].reverse());
 for(const [i,row] of retracement.entries()){
  assert.ok(row.contrast>=4.5);
  if(i>0) assert.ok(row.ratio>retracement[i-1].ratio && row.background<retracement[i-1].background);
 }
 for(const width of [1200,390]){
  await page.setViewportSize({width,height:950});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:new URL(`${width}.png`,out).pathname,fullPage:true});
 }
 console.log('PASS two seven-row tables, four columns and inline peak declines, automatic anchors, desktop/mobile overflow');
}finally{await browser.close();}
