import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output = process.env.DASHBOARD_REVIEW_DIR || fileURLToPath(new URL('../.impeccable/review/dividend-current-signal/', import.meta.url));
await mkdir(output, { recursive: true });
const artifact = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
// Keep the saved price history within the test clock's trading date.
for (const key of ['daily','unadjustedDaily']) etf[key] = etf[key].filter(row => row.date <= '2026-11-19');
etf.lastPoint = {...etf.lastPoint, ...etf.unadjustedDaily.at(-1)};
etf.valuation = null;
const scored = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
const index = JSON.parse(await readFile(new URL('../data/红利信号/中证红利布林日线.json', import.meta.url), 'utf8'));
const errors = [], results = {};
let mode = 'ready', csiCalls = 0, etfCalls = 0;
function csiPayload() {
  const payload = structuredClone(scored);
  Object.assign(payload.latest.input, { dividendYield: mode === 'missing' ? null : mode === 'recovered' ? 5.01 : 4.246, bondYield: mode === 'missing' ? null : mode === 'recovered' ? 2.03 : 1.583 });
  Object.assign(payload.latest.dates, { index: mode === 'missing' ? '' : mode === 'recovered' ? '2026-11-19' : '2026-11-18', bond: mode === 'missing' ? '' : mode === 'recovered' ? '2026-11-18' : '2026-11-17' });
  return {schemaVersion:1,payload,yieldHistory:[],indexHistory:index.data,indexHistoryMeta:{}};
}
const browser = await chromium.launch({headless:true,executablePath});
try {
  const page = await browser.newPage({viewport:{width:1600,height:1100},hasTouch:true,reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-11-19T16:00:00+08:00'));
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { if (!localStorage.getItem('a-share-market-dashboard:dividend-instrument:v1')) localStorage.setItem('a-share-market-dashboard:dividend-instrument:v1','000922'); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:artifact});
    if (url.pathname === '/api/dividend-dashboard') { etfCalls++; csiCalls++; return mode === 'failed' ? route.fulfill({status:503,json:{error:'Test offline'}}) : route.fulfill({json:{view:csiPayload(),etf,metrics:null,job:null}}); }
    if (url.pathname === '/api/dividend-metrics/refresh') return route.fulfill({json:{metrics:{status:'success',checkedAt:'2026-11-19T16:00:00+08:00',message:'已保存到现有Excel'},view:csiPayload()}});
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '515450') { etfCalls++; return route.fulfill({json:etf}); }
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '000922') { csiCalls++; return mode === 'failed' ? route.fulfill({status:503,json:{error:'Test offline'}}) : route.fulfill({json:csiPayload()}); }
    return route.fulfill({status:503,json:{error:'Unrelated request blocked'}});
  });
  await page.goto('http://127.0.0.1:49889/');
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, {timeout:70000});
  await page.locator('#startup-enter').click();
  await openDividendSignals(page);
  const view = page.locator('#dividend-signal-view'), card = view.locator('#dividend-price-dashboard .dividend-market-indicators');
  const chart = card.locator('.price-rsi-svg'), year = card.locator('[data-price-rsi-year]');
  const history = page.locator('#dividend-history-view');
  const yieldValue = card.locator('[data-price-csi-yield-value]'), bondValue = card.locator('[data-price-csi-bond-value]');
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent === '4.25%');
  assert.equal(await bondValue.innerText(),'1.58%');
  assert.match(await card.locator('[data-price-csi-yield]').innerText(), /估值日 2026-11-18 · 000922/);
  assert.match(await card.locator('[data-price-csi-bond]').innerText(), /数据日 2026-11-17/);
  assert.equal(await view.locator('#dividend-current-signal,[data-dividend-instrument-picker],[data-dividend-instrument-select],.dividend-buy-decision').count(),0);
  assert.equal(await view.locator('.dividend-market-indicators').count(),1);
  assert.doesNotMatch(await card.locator('.price-rsi-heading-meta').innerText(), /南方红利低波|515450/);
  assert.ok(etfCalls > 0 && csiCalls > 0);
  await year.selectOption('2024');
  const bounds = () => card.locator('[data-dividend-price-rsi]').evaluate(n => [n.dataset.viewStart,n.dataset.viewEnd]);
  const saved = await bounds();
  for (const width of [1600,768,390,320]) {
    await page.setViewportSize({width,height:1100});
    await page.waitForFunction(() => { const n=document.querySelector('#dividend-price-dashboard [data-dividend-price-rsi]'); return Math.abs(n.clientWidth-Number(n.querySelector('svg').getAttribute('width')))<2; });
    assert.deepEqual(await bounds(),saved);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
    const positions = await card.locator('.price-rsi-metrics > p').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().y));
    assert.equal(positions.length,4);
    assert.equal(new Set(positions).size,width===1600?1:2);
    const viewWidth=(await view.boundingBox()).width,cardWidth=(await card.boundingBox()).width;
    assert.ok(Math.abs(viewWidth-cardWidth)<2);
    if(!process.env.DASHBOARD_SKIP_VISUAL && (width===1600||width===390)) await card.screenshot({path:`${output}/fullwidth-metrics-${width}.png`});
  }
  results.fourMetricsFullWidthDesktopMobile = true;
  results.independentCsiValuesAndDates = true;
  results.initialCsiSelectionStillLoadsETF = true;
  const beforeTimer = etfCalls;
  await page.clock.fastForward(60001);
  await page.waitForTimeout(100);
  assert.ok(etfCalls>beforeTimer);
  assert.equal(await year.inputValue(),'2024');
  results.visibleMinuteRefreshWithCsiPreference = true;
  // Choices on other pages no longer replace the fixed price dashboard.
  await view.locator('[data-dividend-view="dividend-history-view"]').click();
  const picker = history.locator('[data-dividend-instrument-select]');
  assert.equal(await picker.inputValue(),'000922');
  for(const code of ['515450','000922']) {
    await picker.selectOption(code);
    await history.locator('[data-dividend-view="dividend-signal-view"]').click();
    assert.doesNotMatch(await card.locator('.price-rsi-heading-meta').innerText(), /南方红利低波|515450/);
    await page.waitForFunction(() => document.querySelector('#dividend-price-dashboard [data-price-rsi-year]')?.value === '2024');
    assert.equal(await year.inputValue(),'2024');
    await view.locator('[data-dividend-view="dividend-history-view"]').click();
  }
  results.otherPageChoicesDoNotChangeDashboard = true;
  async function reloadMetrics(nextMode,minute) {
    mode=nextMode;
    await page.clock.setFixedTime(new Date(`2026-11-19T16:${String(minute).padStart(2,'0')}:00+08:00`));
    await history.locator('[data-dividend-view="dividend-signal-view"]').click();
  }
  await reloadMetrics('failed',3);
  await page.waitForFunction(() => document.querySelector('[data-price-csi-error]')?.textContent.includes('更新失败'));
  assert.equal(await yieldValue.innerText(),'4.25%');
  assert.equal(await bondValue.innerText(),'1.58%');
  assert.match(await card.locator('[data-price-csi-yield]').innerText(),/2026-11-18/);
  assert.match(await card.locator('[data-price-csi-bond]').innerText(),/2026-11-17/);
  assert.equal(await year.inputValue(),'2024');
  await view.locator('[data-dividend-view="dividend-history-view"]').click();
  await reloadMetrics('missing',4);
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent==='暂无数据');
  assert.equal(await bondValue.innerText(),'暂无数据');
  assert.equal(await card.locator('[data-price-csi-error]').count(),0);
  await view.locator('[data-dividend-view="dividend-history-view"]').click();
  await reloadMetrics('recovered',5);
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent==='5.01%');
  assert.equal(await bondValue.innerText(),'2.03%');
  assert.match(await card.locator('[data-price-csi-yield]').innerText(),/2026-11-19/);
  assert.match(await card.locator('[data-price-csi-bond]').innerText(),/2026-11-18/);
  assert.equal(await card.locator('[data-price-csi-error]').count(),0);
  results.failureRetentionMissingAndRecovery = true;
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent==='5.01%',{}, {timeout:70000});
  assert.doesNotMatch(await card.locator('.price-rsi-heading-meta').innerText(), /南方红利低波|515450/);
  assert.equal(await view.locator('[data-dividend-instrument-select]').count(),0);
  results.reloadFixedDashboard = true;
  assert.deepEqual(errors,[]);
  results.pageErrors=errors;
  await writeFile(`${output}/browser-verification.json`,JSON.stringify(results,null,2)+'\n');
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
