import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderMonthlyIndexChart} from '../src/monthly-index-chart.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const etf=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json')).daily;
const index=JSON.parse(await read('../../../sources/automations/中证红利信号/历史归档/历史分位来源-2026-10-15/000922.json')).data.map(p=>({date:p.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:p.close}));
const script=(await Promise.all(['cn-trading-calendar','monthly-index-chart'].map(n=>read(`../src/${n}.mjs`)))).join('\n').replace(/^import .*;\n/gm,'').replaceAll('export function ','function ').replaceAll('export const ','const ');
const css=await read('../src/styles.css');
const out=new URL('../.impeccable/review/monthly-holiday-gaps/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 for(const [namespace,daily] of [['dividend',index],['spdividend',etf]]) {
  const points=daily.filter(p=>p.date.startsWith('2026'));
  for(const missing of [null,'2026-02-24']) {
   const page=await browser.newPage({viewport:{width:1280,height:700}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const chartPoints=points.filter(p=>p.date!==missing);
   await page.setContent(`<style>${css}</style><main style="padding:20px;background:white"><div class="monthly-index-row"><div><h2>${namespace==='dividend'?'中证红利':'红利低波ETF'} · 月视图</h2><button data-index-month="2" data-index-start="2026-01-30" data-index-end="2026-02-27">2月</button><button data-index-month="10" data-index-start="2026-09-30" data-index-end="2026-10-14">10月</button></div>${renderMonthlyIndexChart({year:2026},{namespace,points:chartPoints})}</div></main>`);
   await page.addScriptTag({content:script+'\ninitMonthlyIndexCharts();'});
   const chart=page.locator('[data-index-chart]'),svg=chart.locator('.monthly-index-svg');
   const segments=async selector=>((await chart.locator(selector).getAttribute('d')).match(/M/g)||[]).length;
   await chart.locator('.monthly-index-line').waitFor();
   assert.equal(await segments('.monthly-index-line'),missing?2:1);
   await page.locator('[data-index-month="2"]').click();
   assert.equal(await segments('.monthly-index-highlight'),missing?2:1);
   await chart.locator('[data-index-zoom="selection"]').click();
   assert.equal(await svg.getAttribute('data-start'),'2026-01-30');
   await chart.locator('[data-index-zoom="in"]').click();
   await chart.locator('[data-index-zoom="out"]').click();
   assert.equal(await page.locator('[data-index-month="2"]').getAttribute('aria-pressed'),'true');
   assert.equal(await segments('.monthly-index-highlight'),missing?2:1);
   if(!missing)for(const width of [1280,390]) {
    await page.setViewportSize({width,height:700});
    await chart.locator('[data-index-zoom="reset"]').click();
    assert.equal(await segments('.monthly-index-line'),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:new URL(`${namespace}-${width}.png`,out).pathname});
    await chart.locator('[data-index-zoom="selection"]').click();
   }
   await page.locator('[data-index-month="10"]').click();
   assert.equal(await segments('.monthly-index-highlight'),1,'National Day connects');
   assert.deepEqual(errors,[]);await page.close();
  }
 }
 console.log('PASS: both monthly charts bridge Spring Festival/National Day, deleted trading day breaks main/highlight paths, focus/zoom and desktop/mobile pass');
}finally{await browser.close();}
