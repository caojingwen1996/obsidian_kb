import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openDividendSignals} from './dividend-navigation-helper.mjs';
import etf from '../data/红利信号/南方红利低波50ETF.json' with {type:'json'};
import bonds from '../data/红利信号/中国10年期国债收益率.json' with {type:'json'};

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const artifact = await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const payload = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json',import.meta.url),'utf8'));
const view = {schemaVersion:1,payload,yieldHistory:[],indexHistory:[]};
const browser = await chromium.launch({headless:true,executablePath});
try {
  const page = await browser.newPage({viewport:{width:1440,height:1000},hasTouch:true});
  const errors = [];
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message);});
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:artifact});
    if (url.pathname==='/api/dividend-dashboard') return route.fulfill({json:{view,etf,metrics:{status:'success'}}});
    if (url.pathname==='/api/dividend-signal') return route.fulfill({json:url.searchParams.get('code')==='515450' ? etf : view});
    return route.fulfill({status:503,json:{error:'offline'}});
  });
  await page.goto('http://127.0.0.1:49888/');
  await page.locator('#startup-enter').click({timeout:75000});
  await openDividendSignals(page);
  await page.locator('#dividend-signal-view [data-dividend-view="dividend-history-view"]').click();
  const root = page.locator('#dividend-history-view #dividend-market-trend');
  const plot = root.getByRole('slider');
  const period = root.locator('.mc-period');
  const gain = root.locator('[data-mc-return]');
  await plot.locator('svg').waitFor();
  assert.equal(await root.locator('.mc-index-line,.mc-rate-line').count(),2);
  assert.doesNotMatch(await root.innerText(),/政策利率|纳指|美联储/);
  const full = await period.textContent();
  const first = etf.daily[0], last = etf.daily.at(-1);
  assert.equal(full,first.date+' 至 '+last.date);
  assert.equal(parseFloat(await gain.textContent()),Number(((last.close/first.close-1)*100).toFixed(1)));
  await plot.press('Home');
  assert.equal(await root.locator('[data-mc-close]').textContent(),first.close.toFixed(4)+' 元');
  assert.equal(await root.locator('[data-mc-rate]').textContent(),bonds.points.find(p=>p.date===first.date).value.toFixed(4)+'%');
  await plot.press('ArrowRight');
  assert.equal(await root.locator('time').textContent(),etf.daily[1].date);
  await plot.press('Escape');
  assert.equal(await root.locator('time').textContent(),last.date);
  await root.getByRole('button',{name:'全部'}).click();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:1000});
    await page.emulateMedia({reducedMotion:width===320 ? 'reduce' : 'no-preference'});
    await page.waitForFunction(()=>{
      const el = document.querySelector('#dividend-market-trend .mc-plot');
      return el.clientWidth===el.querySelector('svg').viewBox.baseVal.width;
    });
    assert.ok(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1));
    if (process.env.DASHBOARD_SCREENSHOTS) await root.screenshot({path:process.env.DASHBOARD_SCREENSHOTS+'/trend-'+width+'.png'});
  }
  await plot.tap({position:{x:105,y:240}});
  assert.match(await plot.getAttribute('aria-valuetext'),/已锁定/);
  await plot.tap({position:{x:105,y:240}});
  assert.doesNotMatch(await plot.getAttribute('aria-valuetext'),/已锁定/);
  for (const years of [1,5,3]) {
    await root.getByRole('button',{name:'近'+years+'年'}).click();
    assert.notEqual(await period.textContent(),full);
  }
  const three = await period.textContent();
  const box = await plot.boundingBox();
  const move = x=>page.mouse.move(box.x+box.width*x,box.y+80);
  await move(.45);
  const hover = await root.locator('time').textContent();
  assert.notEqual(hover,last.date);
  await page.mouse.down();
  await page.mouse.up();
  await move(.8);
  assert.equal(await root.locator('time').textContent(),hover);
  await page.mouse.down();
  await move(.35);
  await page.mouse.up();
  assert.notEqual(await period.textContent(),three);
  await root.getByRole('button',{name:'全部'}).click();
  assert.equal(await period.textContent(),full);
  await page.locator('#dividend-history-view [data-dividend-instrument-select]').selectOption('515450');
  assert.ok(await plot.isVisible());
  assert.deepEqual(errors,[]);
  console.log('PASS 515450 trend',full,'desktop, phone widths, readouts, touch, keyboard, range, pin and drag');
} finally { await browser.close(); }
