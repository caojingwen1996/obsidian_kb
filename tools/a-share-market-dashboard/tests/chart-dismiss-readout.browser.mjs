import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderMonthlyIndexChart} from '../src/monthly-index-chart.mjs';
import {renderDividendYearComparison} from '../src/dividend-year-comparison.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
const daily=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json')).daily;
const rows=[2023,2024,2025,2026].map(year=>{const points=daily.filter(p=>p.date.startsWith(String(year)));return {year,startDate:points[0].date,endDate:points.at(-1).date,annualReturn:(points.at(-1).close/points[0].close-1)*100,daily:points};});
const script=(await Promise.all(['cn-trading-calendar','monthly-index-chart','dividend-year-comparison'].map(n=>read(`../src/${n}.mjs`)))).join('\n').replace(/^import .*;\n/gm,'').replaceAll('export function ','function ').replaceAll('export const ','const ');
const css=await read('../src/styles.css');
const browser=await chromium.launch({headless:true,executablePath});
try {
 for(const namespace of ['dividend','spdividend'])for(const period of ['year','month']) {
  const page=await browser.newPage({viewport:{width:1100,height:1200},hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const points=period==='month'?rows.at(-1).daily:daily;
  const field=period==='month'?'month':'year',selected=period==='month'?2:2026;
  await page.setContent(`<style>${css}</style><button id="outside">图外区域</button><main><div class="monthly-index-row"><button data-index-${field}="${selected}">选中区间</button>${renderMonthlyIndexChart({year:2026},{namespace,points,period})}</div>${renderDividendYearComparison(rows,namespace)}</main>`);
  // Dismissal must also work outside a custom initialization root.
  await page.addScriptTag({content:script+"\ninitMonthlyIndexCharts(document.querySelector('main'));initDividendYearComparisons(document.querySelector('main'));"});
  const chart=page.locator('[data-index-chart]'),svg=chart.locator('.monthly-index-svg'),comparison=page.locator('[data-year-comparison]'),weekly=comparison.locator('svg');
  await page.locator(`[data-index-${field}]`).click();await chart.locator('[data-index-zoom="selection"]').click();
  await svg.focus();await page.keyboard.press('ArrowRight');
  assert.equal(await chart.locator('[data-index-cursor]').getAttribute('visibility'),'visible');
  const before=await svg.evaluate(el=>({start:el.dataset.start,end:el.dataset.end,path:el.querySelector('.monthly-index-highlight').getAttribute('d')}));
  await page.locator('#outside').click();
  assert.equal(await chart.locator('.monthly-index-readout').innerText(),'');
  assert.equal(await chart.locator('[data-index-cursor]').getAttribute('visibility'),'hidden');
  assert.deepEqual(await svg.evaluate(el=>({start:el.dataset.start,end:el.dataset.end,path:el.querySelector('.monthly-index-highlight').getAttribute('d')})),before);
  assert.equal(await page.locator(`[data-index-${field}]`).getAttribute('aria-pressed'),'true');
  await svg.focus();await page.keyboard.press('ArrowRight');assert.notEqual(await chart.locator('.monthly-index-readout').innerText(),'');
  await weekly.scrollIntoViewIfNeeded();await weekly.hover({position:{x:250,y:100}});
  assert.ok(await comparison.locator('[data-comparison-label]').count()>0);
  await weekly.click({position:{x:250,y:100}});assert.ok(await comparison.locator('[data-comparison-label]').count()>0,'inside click retains readout');
  const paths=await comparison.locator('[data-comparison-line]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d')));
  await page.locator('#outside').tap();
  assert.equal(await comparison.locator('[data-comparison-label]').count(),0);
  assert.equal(await comparison.locator('[data-comparison-marker]').count(),0);
  assert.equal(await comparison.locator('[stroke-dasharray]').count(),0);
  assert.equal(await comparison.locator('.year-comparison-readout').textContent(),'');
  assert.deepEqual(await comparison.locator('[data-comparison-line]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d'))),paths);
  await page.setViewportSize({width:390,height:1200});
  assert.equal(await comparison.locator('[data-comparison-label]').count(),0,'resize cannot restore dismissed readout');
  await weekly.scrollIntoViewIfNeeded();await weekly.hover({position:{x:200,y:100}});assert.ok(await comparison.locator('[data-comparison-label]').count()>0);
  await page.locator('#outside').click();await weekly.focus();await page.keyboard.press('ArrowRight');
  assert.match(await comparison.locator('.year-comparison-readout').textContent(),/第2周/);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: both namespaces/year-month charts dismiss labels/cursors/readouts on outside click/tap, preserve selection/zoom/series, restore on hover/keyboard, stay hidden after resize');
}finally{await browser.close();}
