import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderMonthlyIndexChart,commonBaseReturns} from '../src/monthly-index-chart.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
const benchmark=JSON.parse(await read('../data/市场总览/csi500-history.json')).daily;
const etf=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json')).daily;
const index=JSON.parse(await read('../../../sources/automations/中证红利信号/历史归档/历史分位来源-2026-10-15/000922.json')).data.map(p=>({date:p.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:p.close}));
const source=(await Promise.all(['cn-trading-calendar','monthly-index-chart'].map(name=>read(`../src/${name}.mjs`)))).join('\n').replace(/^import .*;\n/gm,'').replaceAll('export const ','const ').replaceAll('export function ','function ');
const css=await read('../src/styles.css');const out=new URL('../.impeccable/review/csi500-comparison/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 for(const [namespace,points] of [['spdividend',etf],['dividend',index]]) {
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const range={startDate:points[0].date,endDate:points.at(-1).date};
  await page.setContent(`<style>${css}</style><main style="padding:20px"><div class="monthly-index-row"><button data-index-year="2024" data-index-start="2024-01-02" data-index-end="2024-12-31">2024年</button>${renderMonthlyIndexChart(range,{namespace,points,period:'year',benchmark})}</div></main>`);
  await page.addScriptTag({content:source+'\ninitMonthlyIndexCharts();'});
  const chart=page.locator('[data-index-chart]'),svg=chart.locator('.monthly-index-svg');
  await chart.locator('.monthly-index-benchmark').waitFor();assert.match(await svg.textContent(),/%/);
  const normalized=commonBaseReturns(points,benchmark);assert.equal(normalized.points[0].close,0);assert.equal(normalized.benchmark[0].close,0);
  await page.locator('[data-index-year]').click();await chart.locator('[data-index-zoom="selection"]').click();
  assert.equal(await svg.getAttribute('data-start'),'2024-01-02');
  await chart.locator('[data-index-zoom="in"]').click();assert.ok((await svg.getAttribute('data-start'))>'2024-01-02');
  await svg.focus();await page.keyboard.press('ArrowRight');assert.match(await chart.locator('.monthly-index-readout').textContent(),/中证500 .*%/);
  const baseText=await chart.locator('.monthly-index-benchmark-note').textContent();
  await chart.locator('[data-index-metric="price"]').click();assert.equal(await chart.locator('.monthly-index-benchmark').count(),0);
  await svg.focus();await page.keyboard.press('ArrowRight');assert.match(await chart.locator('.monthly-index-readout').textContent(),/收盘/);
  await chart.locator('[data-index-metric="return"]').click();assert.equal(await chart.locator('.monthly-index-benchmark-note').textContent(),baseText);
  await chart.locator('[data-index-zoom="reset"]').click();
  for(const width of [1280,390]) {
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await chart.screenshot({path:new URL(`${namespace}-${width}.png`,out).pathname});
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: both instruments, CSI500 real data, common zero base, percentage/price switch, selection/zoom/keyboard, desktop/mobile');
}finally{await browser.close();}
