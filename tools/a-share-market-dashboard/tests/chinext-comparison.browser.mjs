import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderMonthlyIndexChart,commonBaseReturns} from '../src/monthly-index-chart.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
const benchmark=JSON.parse(await read('../data/市场总览/csi500-history.json')).daily;
const growthBenchmark=JSON.parse(await read('../data/市场总览/chinext-history.json')).daily;
const etf=JSON.parse(await read('../data/红利信号/南方红利低波50ETF.json')).daily;
const index=JSON.parse(await read('../../../sources/automations/中证红利信号/历史归档/历史分位来源-2026-10-15/000922.json')).data.map(p=>({date:p.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),close:p.close}));
const source=(await Promise.all(['cn-trading-calendar','monthly-index-chart'].map(name=>read(`../src/${name}.mjs`)))).join('\n').replace(/^import .*;\n/gm,'').replaceAll('export const ','const ').replaceAll('export function ','function ');
const css=await read('../src/styles.css');const out=new URL('../.impeccable/review/chinext-comparison/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try {
 for(const [namespace,daily] of [['spdividend',etf],['dividend',index]]) for(const period of ['year','month']) {
  const points=period==='month'?daily.filter(p=>p.date.startsWith('2026')):daily;
  const field=period==='year'?'year':'month',selected=period==='year'?'2024':'2';
  const start=period==='year'?'2024-01-02':'2026-01-30',end=period==='year'?'2024-12-31':'2026-02-27';
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const range={year:2026,startDate:points[0].date,endDate:points.at(-1).date};
  await page.setContent(`<style>${css}</style><main style="padding:20px"><div class="monthly-index-row"><button data-index-${field}="${selected}" data-index-start="${start}" data-index-end="${end}">${selected}${period==='year'?'年':'月'}</button>${renderMonthlyIndexChart(range,{namespace,points,period,benchmark,growthBenchmark})}</div></main>`);
  await page.addScriptTag({content:source+'\ninitMonthlyIndexCharts();'});
  const chart=page.locator('[data-index-chart]'),svg=chart.locator('.monthly-index-svg');
  await chart.locator('.monthly-index-benchmark').waitFor();await chart.locator('.monthly-index-growth-benchmark').waitFor();assert.match(await svg.textContent(),/%/);
  const normalized=commonBaseReturns(points,benchmark,growthBenchmark);assert.equal(normalized.points[0].close,0);assert.equal(normalized.benchmark[0].close,0);assert.equal(normalized.growthBenchmark[0].close,0);
  assert.match(await chart.locator('.monthly-index-benchmark-note').innerText(),new RegExp(normalized.baseDate));
  if(period==='month')for(const selector of ['.monthly-index-line','.monthly-index-benchmark','.monthly-index-growth-benchmark'])assert.equal(((await chart.locator(selector).getAttribute('d')).match(/M/g)||[]).length,1,'holidays connect all three lines');
  await page.locator(`[data-index-${field}]`).click();await chart.locator('[data-index-zoom="selection"]').click();
  assert.equal(await svg.getAttribute('data-start'),start);
  assert.equal(await svg.getAttribute('data-base-date'),start);
  await svg.focus();await page.keyboard.press('ArrowLeft');
  const startReadout=await chart.locator('.monthly-index-readout').textContent();
  assert.equal((startReadout.match(/0\.00%/g)||[]).length,3,'focused first date is zero for all curves');
  for(const [series,selector] of [['primary','.monthly-index-highlight'],['benchmark','.monthly-index-benchmark'],['growthBenchmark','.monthly-index-growth-benchmark']]) {
    const color=await chart.locator(`[data-index-series="${series}"]`).evaluate(el=>getComputedStyle(el).color);
    assert.equal(color,await chart.locator(selector).evaluate(el=>getComputedStyle(el).stroke),'readout matches its curve');
  }
  assert.equal(await chart.locator('[data-index-zero]').count(),1);
  assert.ok(Number(await svg.getAttribute('data-low'))<=0);
  assert.ok(Number(await svg.getAttribute('data-high'))>=0);
  await chart.screenshot({path:new URL(`${namespace}-${period}-focused.png`,out).pathname});
  await chart.locator('[data-index-zoom="in"]').click();assert.ok((await svg.getAttribute('data-start'))>start);
  await svg.focus();await page.keyboard.press('ArrowRight');assert.match(await chart.locator('.monthly-index-readout').textContent(),/中证500 .*%.*创业板 .*%/);
  assert.equal(await svg.getAttribute('data-base-date'),start,'zoom preserves focused base');
  const baseText=await chart.locator('.monthly-index-benchmark-note').textContent();
  await chart.locator('[data-index-metric="price"]').click();assert.equal(await chart.locator('.monthly-index-benchmark').count(),0);assert.equal(await chart.locator('.monthly-index-growth-benchmark').count(),0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await svg.focus();await page.keyboard.press('ArrowRight');assert.match(await chart.locator('.monthly-index-readout').textContent(),/收盘/);
  await chart.locator('[data-index-metric="return"]').click();assert.equal(await chart.locator('.monthly-index-benchmark-note').textContent(),baseText);
  await chart.locator('[data-index-zoom="reset"]').click();
  assert.equal(await svg.getAttribute('data-base-date'),normalized.baseDate,'reset restores history base');
  for(const width of [1280,390]) {
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await chart.screenshot({path:new URL(`${namespace}-${period}-${width}.png`,out).pathname});
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 const page=await browser.newPage({viewport:{width:1000,height:700}});
 const rising=[{date:'2025-12-31',close:100},{date:'2026-01-05',close:150},{date:'2026-01-06',close:160}];
 await page.setContent(`<style>${css}</style><div class="monthly-index-row"><button data-index-year="2026">2026年</button>${renderMonthlyIndexChart({year:2026},{namespace:'dividend',points:rising,period:'year',benchmark:rising,growthBenchmark:rising})}</div>`);
 await page.addScriptTag({content:source+'\ninitMonthlyIndexCharts();'});
 await page.locator('[data-index-year]').click();await page.locator('[data-index-zoom="selection"]').click();
 assert.equal(await page.locator('.monthly-index-svg').getAttribute('data-low'),'0','nonnegative focused returns start at zero');
 await page.close();
 console.log('PASS: both instruments and year/month views, CSI500/ChiNext real data, common zero base, percentage/price switch, selection/zoom/keyboard, desktop/mobile');
}finally{await browser.close();}
