import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderDividendYearComparison} from '../src/dividend-year-comparison.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read = path=>readFile(new URL(path,import.meta.url),'utf8');
const etf=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json')).daily;
const index=JSON.parse(await read('../../../sources/automations/中证红利信号/历史归档/历史分位来源-2026-10-15/000922.json')).data.map(p=>({date:p.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:p.close}));
const sources=await Promise.all(['monthly-index-chart','cn-trading-calendar','dividend-year-comparison'].map(n=>read(`../src/${n}.mjs`)));
const script=sources.join('\n').replace(/^import .*;\n/gm,'').replaceAll('export function ','function ').replaceAll('export const ','const ');
const css=await read('../src/styles.css');
const out=new URL('../.impeccable/review/dividend-holiday-gaps/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 for(const [namespace,daily] of [['dividend',index],['spdividend',etf]]) {
  const page=await browser.newPage({viewport:{width:1280,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const rows=[2023,2024,2025,2026].map(year=>{const points=daily.filter(p=>p.date.startsWith(String(year)));return {year,startDate:points[0].date,endDate:points.at(-1).date,annualReturn:(points.at(-1).close/points[0].close-1)*100,daily:points};});
  await page.setContent(`<style>${css}</style><main style="padding:20px;background:white">${renderDividendYearComparison(rows,namespace)}</main>`);
  await page.addScriptTag({content:script+'\ninitDividendYearComparisons();'});
  const chart=page.locator('[data-year-comparison]');
  for(const width of [1280,390]) {
   await page.setViewportSize({width,height:850});
   await chart.locator('[data-comparison-line="2026"]').waitFor();
   const paths=await chart.locator('[data-comparison-line]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d')));
   assert.equal(paths.length,4);assert.ok(paths.every(d=>(d.match(/M/g)||[]).length===1),'holidays must not break any year');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await chart.screenshot({path:new URL(`${namespace}-${width}.png`,out).pathname});
  }
  const broken=rows.map(row=>({...row,daily:row.daily.filter(p=>p.date!=='2024-03-05')}));
  await page.locator('main').evaluate((el,html)=>{el.innerHTML=html;},renderDividendYearComparison(broken,namespace));
  await chart.locator('[data-comparison-line="2024"]').waitFor();
  assert.equal(((await chart.locator('[data-comparison-line="2024"]').getAttribute('d')).match(/M/g)||[]).length,2);
  await chart.locator('summary').click();assert.match(await chart.innerText(),/2024-03-05/);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: both instruments, all four years continuous across holidays; deleted trading day creates two real segments and warning; desktop/mobile');
}finally{await browser.close();}
