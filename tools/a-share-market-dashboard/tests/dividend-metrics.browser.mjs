import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output = process.env.DASHBOARD_REVIEW_DIR;
await mkdir(output, { recursive: true });
const artifact = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
const saved = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
const index = JSON.parse(await readFile(new URL('../data/红利信号/中证红利布林日线.json', import.meta.url), 'utf8'));
const errors = [], requests = [], results = {};
let mode = 'ready', polls = 0;
function payload(live = false) {
  const data = structuredClone(saved);
  data.latest.input = { dividendYield: live ? mode === 'recovered' ? 4.5 : 4.42 : 4.24, bondYield: live ? 1.55 : 1.5892 };
  data.latest.dates = { index: live ? '2026-11-19' : '2026-11-18', bond: '2026-11-18' };
  return { schemaVersion: 1, payload: data, yieldHistory: [], indexHistory: index.data, indexHistoryMeta: {} };
}
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 }, reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-11-19T16:00:00+08:00') });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: artifact });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '515450') return route.fulfill({ json: etf });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '000922') return route.fulfill({ json: payload() });
    if (url.pathname === '/api/dividend-dashboard') { polls++; return route.fulfill({ json: { view: payload(true), etf, metrics: {status:'success',checkedAt:'2026-11-19T16:00:00+08:00'}, job:null } }); }
    if (url.pathname === '/api/dividend-metrics/refresh') {
      assert.equal(route.request().method(), 'POST');
      requests.push(route.request().postDataJSON());
      if (mode === 'failed') return route.fulfill({ status: 502, json: { error: 'AKShare测试连接失败' } });
      return route.fulfill({ json: { metrics: { status: 'success', checkedAt: '2026-11-19T16:00:00+08:00', message: '已保存到现有Excel' }, view: payload(true) } });
    }
    return route.fulfill({ status: 503, json: { error: 'Unrelated request blocked' } });
  });
  await page.goto('http://127.0.0.1:49886/');
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70000 });
  await page.locator('#startup-enter').click();
  await openDividendSignals(page);
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent === '4.42%');
  assert.deepEqual(requests, []);
  const card = page.locator('#dividend-price-dashboard');
  const sources = card.locator('[data-dividend-disclosure="price-rsi-method"]');
  assert.equal(await sources.evaluate(node => node.open), false);
  assert.equal(await card.locator('[data-price-csi-refresh]').isVisible(), false);
  assert.doesNotMatch(await card.innerText(), /核对时间|已保存到现有Excel/);
  await sources.locator('summary').click();
  assert.equal(await sources.locator('[data-price-csi-refresh]').isVisible(), true);
  assert.match(await sources.locator('[data-price-csi-refresh]').innerText(), /已保存到现有Excel.*核对时间/);
  await sources.locator('summary').click();
  results.bookkeepingOnlyInCollapsedSources = true;
  assert.match(await card.locator('[data-price-csi-yield]').innerText(), /2026-11-19/);
  assert.match(await card.locator('[data-price-csi-bond]').innerText(), /2026-11-18/);
  results.enterReadsSavedAndDisplaysDates = true;
  await card.locator('[data-price-rsi-year]').selectOption('2024');
  for (const width of [1500, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    await card.evaluate(node => node.scrollIntoView({ block: 'start' }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.equal(await card.locator('[data-price-csi-refresh]').isVisible(), false);
    await page.screenshot({ path: `${output}/metrics-${width}.png` });
  }
  await page.setViewportSize({ width: 1500, height: 1050 });
  mode = 'failed';
  await page.locator('#refresh-data').click();
  await page.waitForFunction(() => document.querySelector('[data-price-csi-error]')?.textContent.includes('AKShare测试连接失败'));
  assert.equal(requests.at(-1).force, true);
  assert.equal(await card.locator('[data-price-csi-yield-value]').innerText(), '4.42%');
  assert.equal(await card.locator('[data-price-csi-error]').isVisible(), true);
  assert.equal(await card.locator('[data-price-csi-error]').evaluate(node => Boolean(node.closest('details'))), false);
  assert.equal(await card.locator('[data-price-rsi-year]').inputValue(), '2024');
  results.manualFailureRetainsValuesAndZoom = true;
  mode = 'recovered';
  await page.waitForFunction(() => !document.getElementById('refresh-data').disabled);
  await page.locator('#refresh-data').click();
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent === '4.50%');
  assert.equal(await card.locator('[data-price-csi-error]').count(), 0);
  results.manualRecovery = true;
  const count = requests.length, beforePoll = polls;
  await sources.locator('summary').click();
  const automatic = page.waitForResponse(response => response.url().includes('/api/dividend-dashboard'));
  await page.clock.fastForward(16 * 60_000);
  await automatic;
  assert.equal(requests.length, count);
  assert.ok(polls > beforePoll);
  assert.equal(await sources.evaluate(node => node.open), true);
  assert.equal(await sources.locator('[data-price-csi-refresh]').isVisible(), true);
  results.sourcesDisclosurePreservesStateOnRefresh = true;
  results.visibleReadOnlyPolling = true;
  assert.deepEqual(errors, []);
  await writeFile(`${output}/verification.json`, JSON.stringify({ ...results, requests, pageErrors: errors }, null, 2) + '\n');
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
