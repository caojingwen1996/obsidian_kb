import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const out=new URL('../.impeccable/review/five-year-plan-layout/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath});
try{
 const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const source=(await readFile(new URL('../src/five-year-plan.mjs',import.meta.url),'utf8')).replaceAll('export ','');
 const events=JSON.parse(await readFile(new URL('../data/市场总览/five-year-policy-events.json',import.meta.url),'utf8')).events;
 const css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
 const daily=JSON.parse(await readFile(new URL('../data/市场总览/chinext-history.json',import.meta.url),'utf8')).daily;
 await page.setContent(`<style>${css}</style><main style="padding:20px"><section id="study"></section></main>`);
 await page.addScriptTag({content:source+`\ninitFiveYearPlan(document.getElementById('study'),${JSON.stringify(daily)},${JSON.stringify(events)});`});
 assert.equal(await page.locator('.plan-intro').count(),0);
 for (const selector of ['.plan-meta','[data-plan-description]','.plan-policy-note','.plan-zoom-note','.plan-scroll-hint']) {
  assert.equal(await page.locator(`.plan-method ${selector}`).count(),1);
  assert.equal(await page.locator(selector).isVisible(),false);
 }
 await page.locator('.plan-method summary').click();
 assert.match(await page.locator('.plan-method').innerText(),/数据截至/);
 await page.locator('.plan-method summary').click();
 assert.equal(await page.locator('tbody tr').count(),4);
 assert.equal(await page.locator('.plan-plot svg path').count(),4);
 await page.locator('.plan-plot svg').focus();await page.keyboard.press('ArrowRight');assert.match(await page.locator('.plan-readout').textContent(),/十二五/);
 for(const width of [1280,390])for(const mode of ['history','compare']){
  await page.setViewportSize({width,height:1000});await page.locator(`[data-plan-mode="${mode}"]`).click();
  assert.equal(await page.locator(`[data-plan-mode="${mode}"]`).getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const controls=await page.locator('.plan-controls').boundingBox(),pickerBox=await page.locator('.plan-picker').boundingBox();
  assert.ok(width>700?Math.abs(controls.y-pickerBox.y)<2:pickerBox.y>=controls.y+controls.height);
  const toggleBox=await page.locator('.plan-policy-toggle').boundingBox();
  assert.ok(Math.abs(pickerBox.y+pickerBox.height/2-toggleBox.y-toggleBox.height/2)<2,'policy toggle shares picker row');
  await page.screenshot({path:new URL(`layout-${mode}-${width}.png`,out).pathname});
  const plot=page.locator('.plan-plot svg'),cursorLine=plot.locator('[data-plan-cursor]');
  const originalWidth=await plot.evaluate(el=>el.getBoundingClientRect().width);
  await page.locator('[data-plan-zoom="out"]').click();
  assert.ok((await plot.evaluate(el=>el.getBoundingClientRect().width))<originalWidth);
  await page.locator('[data-plan-zoom="in"]').click();
  assert.ok(Math.abs((await plot.evaluate(el=>el.getBoundingClientRect().width))-originalWidth)<2);
  await page.locator('[data-plan-zoom="fit"]').click();
  assert.equal(await page.locator('.plan-plot').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),true,'fit shows entire chart');
  await page.locator('[data-policy-key="2016-2016-03-17"] rect').click();
  assert.match(await page.locator('.plan-policy-detail').innerText(),/十三五规划纲要/,'event click still works after fit');
  await page.locator('[data-policy-close]').click();
  await plot.focus();await page.keyboard.press('Home');
  assert.equal(await cursorLine.getAttribute('x1'),'64','zoom does not change data origin');
  await page.screenshot({path:new URL(`zoom-fit-${mode}-${width}.png`,out).pathname,fullPage:true});
  await page.locator('[data-plan-zoom="width"]').click();
  assert.equal(await page.locator('.plan-plot').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await plot.focus();await page.keyboard.press('+');
  const keyboardWidth=await plot.evaluate(el=>el.getBoundingClientRect().width);
  await page.keyboard.press('-');assert.ok((await plot.evaluate(el=>el.getBoundingClientRect().width))<keyboardWidth);
  await page.keyboard.press('0');assert.ok(Math.abs((await plot.evaluate(el=>el.getBoundingClientRect().width))-originalWidth)<2);

  await plot.focus();await page.keyboard.press('ArrowRight');
  assert.equal(await cursorLine.getAttribute('visibility'),'visible');
  await page.locator('.plan-study h2').click();
  assert.equal(await cursorLine.getAttribute('visibility'),'hidden','outside click hides cursor');
  await plot.hover({position:{x:100,y:100}});
  assert.equal(await cursorLine.getAttribute('visibility'),'visible','pointer restores cursor');
  await plot.click({position:{x:100,y:100}});
  assert.equal(await cursorLine.getAttribute('visibility'),'visible','inside click keeps cursor');
  await page.mouse.click(5,5);
  assert.equal(await cursorLine.getAttribute('visibility'),'hidden','outside component also dismisses');
  await plot.focus();await page.keyboard.press('ArrowRight');
  assert.equal(await cursorLine.getAttribute('visibility'),'visible','keyboard restores cursor');
  await page.locator('.plan-study h2').click();

  if(mode==='compare'){
   await plot.focus();await page.keyboard.press('Home');
   assert.equal(await page.locator('[data-plan-readout]').count(),4);
  }
  for(const item of await page.locator('[data-plan-readout]').all()){
   const key=await item.getAttribute('data-plan-readout');
   assert.equal(await item.evaluate(el=>getComputedStyle(el).color),await plot.locator(`[data-plan-series="${key}"]`).evaluate(el=>getComputedStyle(el).stroke),'detail color matches its curve');
  }
  await page.locator('.plan-study h2').click();

  assert.equal(await page.locator('[data-policy-key]').count(),23);
  assert.match(await page.locator('[data-policy-key="2016-2019-06-06"] text').textContent(),/工信部发放5G商用牌照/);
  const labelBoxes=await page.locator('.plan-policy-marker rect').evaluateAll(els=>els.map(el=>({x:+el.getAttribute('x'),y:+el.getAttribute('y'),w:+el.getAttribute('width'),h:+el.getAttribute('height')})));
  for(let i=0;i<labelBoxes.length;i++){
   const a=labelBoxes[i];assert.ok(a.x>=64&&a.x+a.w<=976&&a.y>=46&&a.y+a.h<=616);
   for(const b of labelBoxes.slice(i+1))assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,'text labels do not overlap');
  }
  assert.equal(await plot.evaluate(svg=>{
   const boxes=[...svg.querySelectorAll('.plan-policy-marker rect')].map(el=>el.getBBox());
   return [...svg.querySelectorAll('[data-plan-series]')].every(path=>{
    for(let length=0;length<=path.getTotalLength();length+=3){const p=path.getPointAtLength(length);if(boxes.some(b=>p.x>b.x&&p.x<b.x+b.width&&p.y>b.y&&p.y<b.y+b.height))return false;}
    return true;
   });
  }),true,'labels do not cover price curves');
  assert.equal(await page.locator('.plan-policy-marker text').evaluateAll(els=>els.every(el=>{const text=el.getBBox(),box=el.parentElement.querySelector('rect').getBBox();return text.x>=box.x&&text.x+text.width<=box.x+box.width&&text.y>=box.y&&text.y+text.height<=box.y+box.height;})),true,'label text fits');

  await page.locator('[data-policy-select]').selectOption('2021-2023-08-28');
  assert.match(await page.locator('.plan-policy-detail').innerText(),/2023-08-27/);
  assert.match(await page.locator('.plan-policy-detail').innerText(),/2023-08-28/);
  assert.equal(await page.locator('.plan-policy-detail article').count(),2);
  if(mode==='compare')await page.screenshot({path:new URL(`policy-detail-${width}.png`,out).pathname,fullPage:true});
  await page.locator('[data-policy-close]').click();
  await page.locator('[data-policy-show]').uncheck();assert.equal(await page.locator('[data-policy-key]').count(),0);
  await page.locator('[data-policy-show]').check();assert.equal(await page.locator('[data-policy-key]').count(),23);
  await page.screenshot({path:new URL(`${mode}-${width}.png`,out).pathname,fullPage:true});
  if(width===390&&mode==='compare'){
   assert.equal(await page.locator('.plan-plot svg text').filter({hasText:'第5年末'}).getAttribute('text-anchor'),'end');
   await page.locator('.plan-plot').evaluate(el=>el.scrollLeft=el.scrollWidth);
   await page.screenshot({path:new URL('compare-390-end.png',out).pathname,fullPage:true});
  }
 }
 await page.locator('.plan-plot svg').focus();await page.keyboard.press('End');
 assert.doesNotMatch(await page.locator('.plan-readout').textContent(),/十五五/,'no future points');
 await page.setViewportSize({width:390,height:1000});
 const picker=page.locator('.plan-picker');
 await picker.locator('summary').click();
 await picker.locator('input[value="2016"]').uncheck();
 await picker.locator('input[value="2026"]').uncheck();
 assert.equal(await page.locator('.plan-plot svg path').count(),2);
 assert.equal(await page.locator('tbody tr:visible').count(),2);
 assert.equal(await page.locator('[data-policy-key]').count(),11,'only selected 十四五 events remain');
 assert.match(await picker.locator('summary').innerText(),/十二五、十四五/);
 await page.screenshot({path:new URL('multiselect-390.png',out).pathname,fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.keyboard.press('Escape');assert.equal(await picker.getAttribute('open'),null);
 await page.locator('[data-plan-mode="history"]').click();
 assert.equal(await page.locator('.plan-plot svg path').count(),2,'selection persists across modes');
 await picker.locator('summary').click();await picker.locator('[data-plan-select="none"]').click();
 assert.equal(await page.locator('.plan-empty').isVisible(),true);
 assert.equal(await page.locator('.plan-plot svg path').count(),0);
 await picker.locator('[data-plan-select="all"]').click();
 assert.equal(await page.locator('.plan-plot svg path').count(),4);
 assert.equal(await page.locator('tbody tr:visible').count(),4);
 await page.locator('.plan-study h2').click();assert.equal(await picker.getAttribute('open'),null);
 await page.setViewportSize({width:1280,height:1000});
 await page.locator('[data-policy-key="2016-2016-03-17"] rect').click();
 assert.match(await page.locator('.plan-policy-detail').innerText(),/十三五规划纲要/);
 await page.locator('[data-policy-close]').click();
 await page.locator('[data-policy-key="2016-2016-03-17"]').focus();await page.keyboard.press('Enter');
 assert.match(await page.locator('.plan-policy-detail').innerText(),/十三五规划纲要/);
 await page.locator('[data-policy-close]').click();
 await picker.locator('summary').focus();await page.keyboard.press('Enter');
 await page.screenshot({path:new URL('multiselect-1280.png',out).pathname,fullPage:true});
 await page.keyboard.press('Tab');await page.keyboard.press('Tab');await page.keyboard.press('Tab');await page.keyboard.press('Space');
 assert.equal(await picker.locator('input[value="2011"]').isChecked(),false,'keyboard toggles checkbox');
 await page.keyboard.press('Escape');
 await page.evaluate(()=>initFiveYearPlan(document.getElementById('study'),[]));assert.match(await page.locator('[role=status]').innerText(),/数据不足/);
 assert.deepEqual(errors,[]);console.log('PASS: real data, both modes, keyboard, desktop/mobile overflow, partial cycle, empty state');
}finally{await browser.close();}
