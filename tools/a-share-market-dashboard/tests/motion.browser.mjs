import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const browser = await chromium.launch({ headless: true, executablePath });
const out = new URL('../.impeccable/review/motion/', import.meta.url);
await mkdir(out, { recursive: true });
const report = { browser: await browser.version(), environment: 'headless isolated Chromium; desktop hardware, not a physical phone', scenarios: [] };
try {
  const fixture = await browser.newPage();
  const source = await readFile(new URL('../src/motion.mjs', import.meta.url), 'utf8');
  await fixture.setContent('<style>:root{--motion-enter:220ms;--motion-change:160ms;--motion-exit:120ms;--motion-ease:cubic-bezier(.16,1,.3,1);--motion-ease-exit:cubic-bezier(.4,0,1,1)}[hidden]{display:none}.box{height:80px;width:200px;background:#abc}</style><button id="opener">open</button><div id="overlay" class="box" hidden><div class="diary-dialog">dialog</div></div><div id="content" class="box" data-motion-content>ready</div><div id="destination"></div>');
  await fixture.addScriptTag({ content: source.replace(/^export /gm, '') + '\nwindow.motion={initMotion,setMotionVisibility,revealMotion,moveWithMotion};window.controller=motion.initMotion(document);' });
  await fixture.locator('#opener').focus();
  await fixture.evaluate(() => {
    const el = document.querySelector('#overlay');
    motion.setMotionVisibility(el, true);
    motion.setMotionVisibility(el, false);
    motion.setMotionVisibility(el, true);
  });
  await fixture.waitForFunction(() => document.getAnimations().length === 0);
  assert.equal(await fixture.locator('#overlay').isVisible(), true, 'stale exit does not hide reopened dialog');
  assert.equal(await fixture.locator('#overlay').evaluate(el => el.inert), false);
  await fixture.evaluate(() => motion.setMotionVisibility(document.querySelector('#overlay'), false));
  assert.equal(await fixture.locator('#overlay').evaluate(el => el.inert), true, 'closing content stops accepting input immediately');
  await fixture.emulateMedia({ reducedMotion: 'reduce' });
  await fixture.waitForFunction(() => document.querySelector('#overlay').hidden);
  assert.equal(await fixture.evaluate(() => document.getAnimations().length), 0, 'changing preference cancels active motion and commits final visibility');
  await fixture.evaluate(() => motion.setMotionVisibility(document.querySelector('#overlay'), true));
  assert.equal(await fixture.locator('#overlay').isVisible(), true);
  assert.equal(await fixture.evaluate(() => document.getAnimations().length), 0);
  await fixture.emulateMedia({ reducedMotion: 'no-preference' });
  await fixture.evaluate(() => {
    const content = document.querySelector('#content');
    for (let i=0;i<20;i++) { content.textContent=String(i);motion.revealMotion(content); }
  });
  assert.ok(await fixture.locator('#content').evaluate(el => el.getAnimations().length) <= 1, 'repeated updates replace, never queue');
  await fixture.waitForFunction(() => document.getAnimations().length === 0);
  assert.equal(await fixture.locator('#content').innerText(), '19', 'real value commits immediately');
  await fixture.evaluate(() => motion.moveWithMotion(document.querySelector('#content'), () => document.querySelector('#destination').append(document.querySelector('#content'))));
  await fixture.waitForFunction(() => document.getAnimations().length === 0);
  assert.equal(await fixture.locator('#content').evaluate(el => getComputedStyle(el).transform), 'none');
  await fixture.close();

  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.goto(new URL('../a-share-market-dashboard.html', import.meta.url).href);
  await page.locator('#startup-enter').click({ timeout: 45000 });
  await page.locator('#startup-screen').waitFor({ state: 'hidden' });
  await page.locator('[data-view="featured-digest"]').click();
  await page.waitForFunction(() => document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).length===0);
  const archiveCount = await page.locator('#featured-author-bbxm .featured-card').count();
  assert.ok(archiveCount > 300);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  for (const {reduced,width,cpu} of (process.env.MOTION_SMOKE_ONLY ? [] : [{reduced:'reduce',width:1440,cpu:1},{reduced:'no-preference',width:1440,cpu:1},{reduced:'reduce',width:390,cpu:4},{reduced:'no-preference',width:390,cpu:4}])) {
    await page.setViewportSize({width,height:1000});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
    await page.emulateMedia({ reducedMotion: reduced });
    const before = (await cdp.send('Performance.getMetrics')).metrics;
    const sample = await page.evaluate(async () => {
      const frames=[],tasks=[],shifts=[]; let previous=performance.now(),alive=true;
      const taskObserver=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));
      taskObserver.observe({type:'longtask',buffered:false});
      const shiftObserver=new PerformanceObserver(list=>shifts.push(...list.getEntries().filter(e=>!e.hadRecentInput).map(e=>e.value)));
      shiftObserver.observe({type:'layout-shift',buffered:false});
      const tick=now=>{frames.push(now-previous);previous=now;if(alive)requestAnimationFrame(tick);};
      requestAnimationFrame(tick);
      const calendar=document.querySelector('[data-featured-calendar]');
      const start=performance.now();
      for(let i=0;i<16;i++){
        calendar.querySelector(`[data-featured-month="2026-${i%2?'11':'10'}"]`).click();
        await new Promise(resolve=>setTimeout(resolve,90));
      }
      await new Promise(resolve=>setTimeout(resolve,300));alive=false;
      taskObserver.disconnect();shiftObserver.disconnect();
      const sorted=frames.slice(2).sort((a,b)=>a-b);
      return {elapsedMs:performance.now()-start,frames:sorted.length,p50Ms:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.floor(sorted.length*.95)],maxMs:sorted.at(-1),over34Ms:sorted.filter(n=>n>34).length,longTasksMs:tasks,layoutShift:shifts.reduce((a,b)=>a+b,0),activeAnimations:document.getAnimations().length};
    });
    const after = (await cdp.send('Performance.getMetrics')).metrics;
    const delta = name => (after.find(m=>m.name===name)?.value||0)-(before.find(m=>m.name===name)?.value||0);
    report.scenarios.push({ name: '16 month switches with full archive', reducedMotion: reduced, viewport: `${width}x1000`,cpuThrottle:cpu, archiveCount, ...sample, scriptMs:delta('ScriptDuration')*1000,layoutMs:delta('LayoutDuration')*1000,layoutCount:delta('LayoutCount') });
    assert.equal(sample.activeAnimations,0,'no animation remains after rapid changes');
    assert.equal(await page.locator('#featured-author-bbxm').getAttribute('data-featured-month'),'2026-11');
  }
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  for(const [width, scheme] of [[1440,'light'],[390,'dark'],[1024,'light'],[1920,'dark']]){
    await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:scheme,reducedMotion:'no-preference'});
    await page.evaluate(()=>{document.querySelector('[data-view="featured-digest"]').click();window.scrollTo(0,0);});
    await page.waitForFunction(()=>document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).length===0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px no overflow`);
    if (!process.env.MOTION_SKIP_SCREENSHOTS) await page.screenshot({path:new URL(`list-${width}.png`,out).pathname});
    await page.evaluate(()=>document.querySelector('[data-view="risk-monitor"]').click());
    await page.waitForFunction(()=>document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).length===0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px dark risk page no overflow`);
    if (!process.env.MOTION_SKIP_SCREENSHOTS) await page.screenshot({path:new URL(`risk-${width}.png`,out).pathname});
  }
  await page.evaluate(()=>{
    const dialog=document.querySelector('#dividend-monthly-dialog');
    dialog.showModal();dialog.close();dialog.showModal();
  });
  assert.equal(await page.locator('#dividend-monthly-dialog').isVisible(),true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#dividend-monthly-dialog').open);
  await page.setViewportSize({width:390,height:1000});
  assert.equal(await page.locator('#sidebar .nav-stack').evaluate(el=>el.inert),true,'closed mobile navigation is inert');
  await page.locator('#nav-toggle').click();
  assert.equal(await page.locator('#nav-toggle').getAttribute('aria-expanded'),'true');
  await page.locator('#nav-toggle').click();
  await page.waitForFunction(()=>document.querySelector('#sidebar .nav-stack').inert);
  await page.setViewportSize({width:1440,height:1000});
  await page.waitForFunction(()=>!document.querySelector('#sidebar .nav-stack').inert);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{document.querySelector('[data-view="featured-digest"]').click();document.querySelector('[data-featured-filter="industry"]').click();});
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0,'reduced motion covers the complete app');
  assert.deepEqual(errors,[]);
  report.checks=['interrupted show/hide/show','closing inert','live reduced-motion change','one animation per target','final values immediate','FLIP cleanup','263-day archive rapid filtering','light/dark surfaces at 390/1024/1440/1920','no horizontal overflow','no script errors'];
  if (!process.env.MOTION_SMOKE_ONLY) await writeFile(new URL('results.json',out),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close(); }
