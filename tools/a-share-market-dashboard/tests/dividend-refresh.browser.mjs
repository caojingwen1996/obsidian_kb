import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {createExampleSnapshot, createMemoryStorage} from '../src/data-service.mjs';
import {HOME_DAILY_CACHE_KEY, HOME_DAILY_FIELDS, saveHomeDailyCache} from '../src/startup-checks.mjs';
import {signalFromDividendPayload} from '../src/app.mjs';
import {DIVIDEND_INSTRUMENT_STORAGE_KEY} from '../src/dividend-instruments.mjs';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const saved = JSON.parse(await readFile(new URL('../data/红利信号/中证红利布林日线.json', import.meta.url), 'utf8'));
// Isolated fixture value proves the restored view performs a request instead of just displaying the build snapshot.
const daily = {...saved, data: saved.data.map((row, index) => index === saved.data.length - 1 ? {...row, close: 5511.11} : row)};
const storage = createMemoryStorage(), now = Date.now();
const state = Object.fromEntries(HOME_DAILY_FIELDS.map(key => [key, {status:'missing', data:null}]));
state.dividendPayload = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
state.dividendSignal = signalFromDividendPayload(state.dividendPayload); state.snapshot = createExampleSnapshot(); state.snapshot.mode = 'live';
for (const item of Object.values(state.snapshot.domains)) item.status = 'latest';
assert.equal(saveHomeDailyCache(storage, state, [{id:'market',status:'warning',detail:'test'}], null, now, now), true);
const record = storage.getItem(HOME_DAILY_CACHE_KEY);
const browser = await chromium.launch({headless:true, executablePath});
try {
 for (const instrument of ['000922', '515450']) {
  const context = await browser.newContext({viewport:{width:1440,height:1000}});
  const page = await context.newPage(), calls = [], errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
  await page.addInitScript(({key,record,instrumentKey,instrument}) => {
   localStorage.setItem(key,record);
   localStorage.setItem('a-share-market-dashboard:active-view:v1','thermometer:dividend-signal-view');
   localStorage.setItem(instrumentKey,instrument);
  }, {key:HOME_DAILY_CACHE_KEY,record,instrumentKey:DIVIDEND_INSTRUMENT_STORAGE_KEY,instrument});
  await page.route('**/*', route => {
   const url = new URL(route.request().url());
   if (url.pathname === '/api/csindex-performance' && url.searchParams.get('indexCode') === '000922') {
    calls.push(url.pathname); return route.fulfill({json:daily});
   }
   if (url.pathname === '/api/dividend-task-monitor') return route.continue();
   if (url.pathname.startsWith('/api/') || url.hostname !== '127.0.0.1') return route.fulfill({status:503,json:{error:'Isolated test'}});
   return route.continue();
  });
  await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:49888/');
  await page.locator('#dashboard-shell').waitFor({state:'visible'});
  await page.waitForFunction(() => document.querySelector('#dividend-price-dashboard [data-price-csi-yield]')?.textContent.includes('中证红利'));
  assert.ok(calls.length > 0);
  assert.match(await page.locator('#dividend-price-dashboard').innerText(), /中证红利指数股息率2/);
  assert.equal(await page.locator('#dividend-current-signal').count(),0);
  await page.locator('#dividend-signal-view [data-dividend-view="dividend-history-view"]').click();
  if (instrument === '000922') {
   await page.waitForFunction(() => document.querySelector('#dividend-task-summary')?.textContent.includes('估值待更新'));
   assert.match(await page.locator('.dividend-yield-chart-head:visible').innerText(), /指数截至 2026-11-13 · 股息率截至 2026-11-11/);
   const output = new URL('../.impeccable/review/dividend-refresh/', import.meta.url); await mkdir(output,{recursive:true});
   await page.locator('.dividend-yield-chart-card:visible').screenshot({path:new URL('desktop.png',output).pathname});
   await page.setViewportSize({width:390,height:900});
   assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
   await page.locator('.dividend-yield-chart-card:visible').screenshot({path:new URL('mobile.png',output).pathname});
  }
  await page.locator('#dividend-history-view [data-dividend-view="dividend-signal-view"]').click();
  const before = calls.length; await page.reload();
  await page.waitForFunction(() => document.querySelector('#dividend-price-dashboard [data-price-csi-yield]')?.textContent.includes('中证红利'));
  assert.ok(calls.length > before);
  assert.deepEqual(errors,[]);
  console.log(`PASS restored ${instrument}: CSI requested on entry/reload, latest values rendered`);
  await context.close();
 }
} finally {await browser.close();}
