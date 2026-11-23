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
const payload = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
const view = { schemaVersion: 1, payload, yieldHistory: [], indexHistory: [], indexHistoryMeta: {} };
const anchor = etf.unadjustedDaily.find(row => row.date === etf.daily.at(-1).date);
let quoteTime = new Date('2026-11-20T10:30:00+08:00').getTime() / 1000, quotePrice = anchor.close * .99, fail = false;
const errors = [], results = {};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-11-20T10:30:00+08:00') });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: artifact });
    if (url.pathname === '/api/dividend-dashboard') return route.fulfill({ json: { etf, view, metrics: null, job: null } });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '000922') return route.fulfill({ json: view });
    if (url.pathname === '/api/stock-quote' && url.searchParams.get('secid') === '1.515450') return fail
      ? route.fulfill({ status: 503, json: { error: '报价源测试中断' } })
      : route.fulfill({ json: { data: { code: '515450', price: quotePrice, prevClose: anchor.close, quoteTimestamp: quoteTime }, proxySource: '测试参考报价' } });
    return route.fulfill({ status: 503, json: { error: 'Unrelated request blocked' } });
  });
  await page.goto('http://127.0.0.1:49886/');
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70000 });
  await page.locator('#startup-enter').click();
  await openDividendSignals(page);
  const card = page.locator('#dividend-price-dashboard'), weekly = card.locator('[data-price-rsi-latest]'), monthly = card.locator('[data-price-rsi-monthly]');
  await page.waitForFunction(() => document.querySelector('[data-price-rsi-latest]')?.textContent.includes('报价 2026-11-20 10:30:00'));
  assert.match(await monthly.innerText(), /报价 2026-11-20 10:30:00/);
  assert.match(await weekly.innerText(), /本周未收盘（报价估算，可能延迟）/);
  const weekBefore = await weekly.locator('strong').innerText(), monthBefore = await monthly.locator('strong').innerText();
  const closedState = () => card.locator('[data-dividend-price-rsi]').evaluate(node => {
    const { data } = JSON.parse(node.dataset.dividendPriceRsi);
    return { points: data.points, signals: data.signals, lower: data.lowerBandTouches, weeklyThrough: data.weeklyThrough, monthlyThrough: data.monthlyThrough };
  });
  const saved = await closedState();
  await card.locator('[data-price-rsi-year]').selectOption('2026');
  quotePrice *= .98; quoteTime += 60;
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.querySelector('[data-price-rsi-latest]')?.textContent.includes('报价 2026-11-20 10:31:00'));
  assert.notEqual(await weekly.locator('strong').innerText(), weekBefore);
  assert.notEqual(await monthly.locator('strong').innerText(), monthBefore);
  assert.deepEqual(await closedState(), saved);
  assert.equal(await card.locator('[data-price-rsi-year]').inputValue(), '2026');
  results.bothPeriodsUpdateFromSameQuote = true;
  results.quoteDoesNotChangeClosedPricesOrSignals = true;
  const nextWeek = await weekly.locator('strong').innerText(), nextMonth = await monthly.locator('strong').innerText();
  for (const width of [1500, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await card.locator('.price-rsi-metrics').screenshot({ path: `${output}/weekly-quote-${width}.png` });
  }
  fail = true;
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.querySelector('[data-price-rsi-quote-status]')?.textContent.includes('报价更新失败'));
  assert.equal(await weekly.locator('strong').innerText(), nextWeek);
  assert.equal(await monthly.locator('strong').innerText(), nextMonth);
  assert.match(await weekly.innerText(), /10:31:00/);
  results.failureRetainsQuoteAndActualTimestamp = true;
  assert.deepEqual(errors, []);
  await writeFile(`${output}/browser-verification.json`, JSON.stringify({ ...results, errors }, null, 2) + '\n');
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
