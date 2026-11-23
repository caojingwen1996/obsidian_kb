import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { openDividendSignals } from './dividend-navigation-helper.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const out = process.env.DASHBOARD_REVIEW_DIR;
assert.ok(out);
await mkdir(out, { recursive: true });
const html = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00+08:00'));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname === '/api/dividend-dashboard') return route.fulfill({ json: { etf, view: {}, job: null } });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '515450') return route.fulfill({ json: etf });
    return route.fulfill({ status: 503, json: { error: 'Offline navigation test' } });
  });
  const enter = async () => {
    await page.goto('http://127.0.0.1:49888/');
    await page.waitForFunction(() => !document.querySelector('#startup-enter').disabled, {}, { timeout: 70000 });
    if (await page.locator('#startup-enter').isVisible()) await page.locator('#startup-enter').click();
    await page.locator('#startup-screen').waitFor({ state: 'hidden' });
  };
  const check = async viewId => {
    assert.ok(await page.locator(`#${viewId}`).isVisible());
    assert.equal(await page.locator('[data-tree-domain="strategy"]').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('[data-tree-domain="thermometer"]').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#tree-strategy [data-view="dividend-management-view"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#tree-thermometer [data-view^="dividend-"]').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('a-share-market-dashboard:active-view:v1')), `strategy:${viewId}`);
  };
  await enter();
  await openDividendSignals(page);
  await check('dividend-signal-view');
  for (const viewId of ['dividend-history-view', 'dividend-task-monitor-view', 'dividend-management-view', 'dividend-signal-view']) {
    await page.locator(`.view.is-active .dividend-page-nav [data-dividend-view="${viewId}"]`).click();
    await check(viewId);
    assert.equal(await page.locator(`#${viewId} [data-dividend-view="${viewId}"]`).getAttribute('aria-current'), 'page');
  }
  for (const viewId of ['dividend-signal-view', 'dividend-history-view', 'dividend-task-monitor-view']) {
    await page.evaluate(id => localStorage.setItem('a-share-market-dashboard:active-view:v1', `thermometer:${id}`), viewId);
    await enter();
    await check(viewId);
  }
  await page.locator('.view.is-active [data-dividend-view="dividend-signal-view"]').click();
  await page.locator('[data-tree-domain="thermometer"]').click();
  assert.ok(await page.locator('#market-summary').isVisible());
  await page.locator('[data-tree-domain="strategy"]').click();
  await check('dividend-signal-view');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const toggle = page.locator('#nav-toggle');
    if (await toggle.isVisible()) await toggle.click();
    assert.ok(await page.locator('#tree-strategy [data-view="dividend-management-view"]').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${out}/strategy-menu-${width}.png` });
    if (await toggle.isVisible()) await toggle.click();
  }
  assert.deepEqual(errors, []);
  await writeFile(`${out}/verification.json`, JSON.stringify({ singleEntry: true, tabsStayInStrategy: true,
    legacyRestoreMigrates: true, groupHistoryPreserved: true, desktopAndMobile: true, errors }, null, 2));
  console.log('Dividend navigation, legacy restoration and responsive checks passed.');
} finally { await browser.close(); }
