import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {renderMarketTurnoverCard,renderDividendRsiChart} from '../src/app.mjs';
import {renderFundingTrend,renderLiquidityChart,renderFinancingBalanceChanges} from '../src/liquidity-dashboard.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output=new URL('../.impeccable/review/chart-readouts/',import.meta.url);await mkdir(output,{recursive:true});
const points=[{date:'2026-11-12',value:100},{date:'2026-11-13',value:90},{date:'2026-11-16',value:110}];
const metric={name:'融资余额',unit:'亿元',value:110,date:'2026-11-16',points,change:null};
const rsi=points.map(p=>({date:p.date,rsi:p.value/2}));
const content=[renderMarketTurnoverCard({data:{points:points.map(p=>({date:p.date,amount:p.value}))}}),renderDividendRsiChart(rsi),renderDividendRsiChart(rsi,{monthly:true}),renderFundingTrend(metric,{balance:true}),renderFundingTrend(metric),renderLiquidityChart(metric),renderFinancingBalanceChanges(metric)].map((html,i)=>`<section id="example-${i}" style="padding:24px;margin-bottom:24px;background:white">${html}</section>`).join('');
const css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
const script=(await readFile(new URL('../src/chart-readout.mjs',import.meta.url),'utf8')).replaceAll('export function','function');
const browser=await chromium.launch({headless:true,executablePath});
try{
 const page=await browser.newPage({viewport:{width:1200,height:900},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
 await page.setContent(`<style>${css}</style><main style="max-width:1000px;margin:auto">${content}</main>`);
 await page.addScriptTag({content:script+'\ninitChartReadouts(document);initChartReadouts(document);'});
 const charts=page.locator('svg[data-chart-readout]'),tip=page.locator('.chart-readout-tooltip');
 assert.equal(await charts.count(),8);assert.equal(await tip.count(),1);
 for(let i=0;i<8;i++){
  const chart=charts.nth(i);await chart.scrollIntoViewIfNeeded();
  const data=JSON.parse(await chart.getAttribute('data-chart-readout'));
  for(const index of [0,data.length-1]){
   const pt=await chart.evaluate((svg,p)=>{const q=new DOMPoint(p.x,p.y).matrixTransform(svg.getScreenCTM());return {x:q.x,y:q.y};},data[index]);
   await page.mouse.move(pt.x,pt.y);
   assert.equal(await tip.innerText(),data[index].label);
  }
  await chart.focus();await page.keyboard.press('Home');assert.equal(await tip.innerText(),data[0].label);
  await page.keyboard.press('ArrowRight');assert.equal(await tip.innerText(),data[1].label);
  await page.keyboard.press('Escape');assert.equal(await tip.isVisible(),false);
 }
 await page.setViewportSize({width:390,height:850});
 const chart=charts.nth(1);await chart.scrollIntoViewIfNeeded();await page.waitForTimeout(100);
 const last=JSON.parse(await chart.getAttribute('data-chart-readout')).at(-1);
 const pt=await chart.evaluate((svg,p)=>{const q=new DOMPoint(p.x,p.y).matrixTransform(svg.getScreenCTM());return {x:q.x,y:q.y};},last);
 await page.touchscreen.tap(pt.x,pt.y);
 await page.waitForTimeout(100);
 assert.equal(await tip.isVisible(),true);
 assert.equal(await tip.innerText(),last.label);
 const bounds=await tip.boundingBox();assert.ok(bounds.x>=0 && bounds.x+bounds.width<=390);assert.ok(bounds.width>=140);
 await page.screenshot({path:new URL('mobile.png',output).pathname});
 await page.setViewportSize({width:1200,height:900});await chart.scrollIntoViewIfNeeded();await chart.focus();await page.keyboard.press('End');
 await page.screenshot({path:new URL('desktop.png',output).pathname});
 await chart.evaluate(svg=>svg.remove());await page.waitForTimeout(30);assert.equal(await tip.isVisible(),false);
 assert.deepEqual(errors,[]);console.log('8 chart instances: hover endpoints, keyboard, mobile synthetic touch, bounds, redraw cleanup passed.');
}finally{await browser.close();}
