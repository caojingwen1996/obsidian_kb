import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderDividendAnnualPerformance} from '../src/app.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const daily=[100,120,90,110].map((close,i)=>({date:`2026-01-0${i+5}`,close}));
const row={year:2026,startDate:daily[0].date,endDate:daily.at(-1).date,annualReturn:10,maxDrawdown:-25,status:'年内',daily};
const html=renderDividendAnnualPerformance({rows:[row],firstDate:row.startDate,lastDate:row.endDate},{mode:'year',metric:'year-start-low'});
const css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
const script = (await Promise.all(['cn-trading-calendar','monthly-index-chart'].map(name=>readFile(new URL(`../src/${name}.mjs`,import.meta.url),'utf8')))).join('\n').replace(/^import .*;\n/gm,'').replaceAll('export const ','const ');
const output=new URL('../.impeccable/review/annual-start-low/',import.meta.url);await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 const page=await browser.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent(`<style>${css}</style><main style="padding:16px"><p>布局测试样本</p>${html}</main>`);
 await page.addScriptTag({content:script.replaceAll('export function ','function ')+'\ninitMonthlyIndexCharts();'});
 for(const width of [1440,768,390,320]) {
  await page.setViewportSize({width,height:1000});await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const card=page.locator('[data-index-year="2026"]');
  assert.match(await card.innerText(),/年初 2026-01-05\n最低点 2026-01-07/);
  assert.match(await card.innerText(), /−?[-]?10%/);
  assert.equal(await page.locator('[data-dividend-calendar-metric="year-start-low"]').getAttribute('aria-pressed'),'true');
  await card.click();assert.equal(await card.getAttribute('aria-pressed'),'true');await card.click();
  await page.screenshot({path:new URL(`${width}.png`,output).pathname,fullPage:true});
 }
 assert.deepEqual(errors,[]);console.log('PASS: dates and label, year selection, 1440/768/390/320px, no overflow/errors');
} finally {await browser.close();}
