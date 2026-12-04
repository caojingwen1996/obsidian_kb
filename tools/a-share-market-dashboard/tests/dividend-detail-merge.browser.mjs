import { openDividendSignals } from './dividend-navigation-helper.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { calculateDividendPriceRsi, summarizeDividendPriceRsi, groupDividendPriceRsiEvents } from '../src/dividend-price-rsi.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output = process.env.DASHBOARD_REVIEW_DIR;
await mkdir(output, { recursive: true });
const artifact = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
const payload = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
const view = { schemaVersion: 1, payload, yieldHistory: [], indexHistory: [], indexHistoryMeta: {} };
const asOf = new Date('2026-11-20T11:00:00+08:00');
// Replay only prices available on the morning of the test clock.
for (const key of ['daily', 'unadjustedDaily']) etf[key] = etf[key].filter(row => row.date <= '2026-11-19');
etf.lastPoint = { ...etf.lastPoint, ...etf.unadjustedDaily.at(-1) };
etf.valuation = null;
const summary = summarizeDividendPriceRsi(calculateDividendPriceRsi(etf.daily, { asOf }));
const expected = groupDividendPriceRsiEvents(summary.events);
const targetDate = '2026-06-26';
const target = expected.find(day => day.date === targetDate);
assert.deepEqual(target.events.map(event => event.category), ['down-20', 'lower']);
const errors = [], results = {};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, reducedMotion: 'reduce' });
  await page.clock.install({ time: asOf });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: artifact });
    if (url.pathname === '/api/dividend-dashboard') return route.fulfill({ json: { etf, view, metrics: null, job: null } });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '000922') return route.fulfill({ json: view });
    return route.fulfill({ status: 503, json: { error: 'Request blocked in offline test' } });
  });
  await page.goto('http://127.0.0.1:49886/');
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70000 });
  await page.locator('#startup-enter').click();
  await openDividendSignals(page);
  const card = page.locator('#dividend-price-dashboard');
  const rows = card.locator('[data-price-rsi-detail-rows] tr');
  await rows.first().waitFor();
  await card.locator('[data-price-rsi-scope="all"]').click();
  const seen = [];
  while (true) {
    const current = await rows.evaluateAll(elements => elements.map(row => ({
      date: row.dataset.priceRsiEventDate, categories: row.dataset.priceRsiEventCategory.split(' '),
      dateButtons: row.querySelectorAll('[data-price-rsi-locate]').length,
      prices: row.querySelectorAll('.price-rsi-event-price').length,
      details: row.querySelectorAll('[data-label="触发数据"] .price-rsi-event-stack > div').length,
    })));
    assert.ok(current.length <= 10);
    for (const row of current) {
      assert.equal(row.dateButtons, 1);
      assert.equal(row.prices, 1);
      assert.equal(row.details, row.categories.length);
      assert.deepEqual(row.categories, expected.find(day => day.date === row.date).events.map(event => event.category));
    }
    seen.push(...current.map(row => row.date));
    if (await card.locator('[data-price-rsi-page="next"]').isDisabled()) break;
    await card.locator('[data-price-rsi-page="next"]').click();
  }
  assert.deepEqual(seen, expected.map(day => day.date));
  assert.equal(seen.length, new Set(seen).size);
  results.allPagesContainUniqueDatesAndEverySignal = true;
  for (const category of summary.categories) {
    assert.equal(Number(await card.locator(`[data-price-rsi-count="${category.key}"]`).innerText()), category.total);
  }
  results.categoryStatisticsUnchanged = true;
  assert.equal(await card.locator('.is-up-84, [data-price-rsi-category="up-84"]').count(),0);
  assert.equal(await card.locator('[data-price-rsi-category]').count(),6);
  await card.locator('[data-price-rsi-category="down-20"]').click();
  assert.ok((await rows.allTextContents()).every(text => text.includes('周线下穿20') && !text.includes('触及周线下轨')));
  await card.locator(`[data-price-rsi-locate="${targetDate}"]`).click();
  assert.match(await card.locator('[data-price-rsi-anchor]').innerText(), new RegExp(targetDate));
  await card.locator('[data-price-rsi-scope="view"]').click();
  await card.locator('[data-price-rsi-clear-filter]').click();
  const targetRow = card.locator(`[data-price-rsi-event-date="${targetDate}"]`);
  assert.equal(await targetRow.count(), 1);
  assert.match(await targetRow.innerText(), /周线下穿20/);
  assert.match(await targetRow.innerText(), /触及周线下轨/);
  assert.match(await targetRow.innerText(), /26\.00 → 18\.99/);
  assert.match(await targetRow.innerText(), /下轨 1\.3136 元/);
  const bounds = await card.locator('[data-dividend-price-rsi]').evaluate(node => [Number(node.dataset.viewStart), Number(node.dataset.viewEnd)]);
  const visible = expected.filter(day => Date.parse(`${day.date}T00:00:00Z`) >= bounds[0] && Date.parse(`${day.date}T00:00:00Z`) <= bounds[1]);
  assert.match(await card.locator('[data-price-rsi-detail-summary]').innerText(), new RegExp(`${visible.length} 个日期`));
  results.filtersAndDateLocationWork = true;
  for (const width of [1500, 390, 320]) {
    await page.setViewportSize({ width, height: 1100 });
    await page.clock.runFor(250);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 390) {
      await card.locator('.price-rsi-detail-table').screenshot({ path: `${output}/merged-date-${width}.png` });
    } else if (width === 1500) {
      const clip = await targetRow.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height };
      });
      assert.ok(clip.width > 0 && clip.height > 0);
      await page.screenshot({ path: `${output}/merged-date-${width}.png`, fullPage: true, clip });
    }
  }
  results.desktopAndMobileDoNotOverflow = true;
  await card.locator('[data-price-rsi-category="watch-80"]').click();
  assert.equal(await rows.count(), 0);
  assert.ok(await card.locator('[data-price-rsi-detail-empty]').isVisible());
  assert.ok(await card.locator('[data-price-rsi-page="next"]').isDisabled());
  results.emptyStateWorks = true;
  await page.setViewportSize({ width: 1500, height: 1100 });
  await card.locator('[data-price-rsi-scope="all"]').click();
  assert.equal(Number(await card.locator('[data-price-rsi-count="watch-80"]').innerText()), 4);
  assert.equal(await rows.count(), 4);
  assert.match(await rows.last().innerText(), /2023-04-17[\s\S]*1\.0218[\s\S]*79\.26 → 80\.80[\s\S]*日收盘确认/);
  await card.locator('[data-price-rsi-locate="2023-04-17"]').click();
  await card.locator('[data-price-rsi-scope="view"]').click();
  const green = card.locator('.price-rsi-svg [data-price-rsi-date="2023-04-17"].is-watch-80');
  assert.equal(await green.evaluate(node => getComputedStyle(node).fill), 'rgb(255, 255, 255)');
  const vertices = (await green.getAttribute('d')).match(/[\d.]+/g).map(Number);
  assert.ok(vertices[5] < vertices[1]);
  await green.hover();
  await page.waitForFunction(() => document.querySelector('.chart-readout-tooltip')?.textContent.includes('高位观察 · 动态月线 RSI(6) 上穿80'));
  assert.match(await page.locator('.chart-readout-tooltip').innerText(), /2023-04-14 RSI 79\.26 → 80\.80/);
  await page.mouse.move(0,0);
  for (const width of [1500,390,320]) {
    await page.setViewportSize({width,height:1100});
    await page.clock.runFor(250);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width <= 390) {
      assert.equal(await card.locator('.price-rsi-stats').evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length), 2);
      assert.ok((await card.locator('[data-price-rsi-category="watch-80"] > span').boundingBox()).height <= 24);
    }
    if (width !== 320) await card.screenshot({path:`${output}/dynamic-monthly-${width}.png`});
  }
  results.dynamicMonthlyWatch = {count:4, first:'2023-04-17', rsi:'79.26 → 80.80', confirmation:'daily-close'};
  await page.setViewportSize({width:1500,height:1100});
  await card.locator('[data-price-rsi-scope="all"]').click();
  await card.locator('[data-price-rsi-category="exit-80"]').click();
  assert.equal(await rows.count(),4);
  assert.equal(Number(await card.locator('[data-price-rsi-count="exit-80"]').innerText()),4);
  assert.match(await rows.last().innerText(), /2023-05-16[\s\S]*1\.0241[\s\S]*2023-05-15 RSI 81\.64[\s\S]*2023-05-16 RSI 78\.46[\s\S]*观察始于 2023-04-17/);
  await card.locator('[data-price-rsi-locate="2023-05-16"]').click();
  await card.locator('[data-price-rsi-scope="view"]').click();
  const confirmed = card.locator('.price-rsi-svg [data-price-rsi-date="2023-05-16"].is-exit-80');
  assert.equal(await confirmed.evaluate(node => getComputedStyle(node).fill),'rgb(40, 100, 60)');
  const confirmationVertices = (await confirmed.getAttribute('d')).match(/[\d.]+/g).map(Number);
  assert.ok(confirmationVertices[5] < confirmationVertices[1]);
  await confirmed.hover();
  await page.waitForFunction(() => document.querySelector('.chart-readout-tooltip')?.textContent.includes('转弱确认 · 候选减仓'));
  assert.match(await page.locator('.chart-readout-tooltip').innerText(), /2023-05-15 RSI 81\.64 · 2023-05-16 RSI 78\.46/);
  const plot = card.locator('[data-dividend-price-rsi]');
  const spanBefore = await plot.evaluate(node => Number(node.dataset.viewEnd)-Number(node.dataset.viewStart));
  await page.mouse.wheel(0,-180);
  await page.clock.runFor(250);
  assert.ok(await plot.evaluate((node, before) => Number(node.dataset.viewEnd)-Number(node.dataset.viewStart)<before,spanBefore));
  assert.match(await card.locator('[data-price-rsi-anchor]').innerText(), /2023-05-16/);
  await page.mouse.move(0,0);
  for (const width of [1500,390,320]) {
    await page.setViewportSize({width,height:1100});
    await page.clock.runFor(250);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const method = card.locator('[data-dividend-disclosure="price-rsi-method"]');
    if (await method.getAttribute('open') === null) await method.locator('summary').press('Enter');
    await card.locator('[data-price-rsi-preview-note]').waitFor({state:'visible'});
    if(width!==320) await card.screenshot({path:`${output}/exit-preview-${width}.png`});
  }
  results.monthlyExitPreview = {count:4, first:'2023-05-16', rsi:'81.64 → 78.46', scope:'chart-only', zoom:true};
  await page.setViewportSize({width:1500,height:1100});
  await page.locator('#dividend-signal-view .dividend-page-nav [data-dividend-view="dividend-management-view"]').click();
  const plan = page.locator('#dividend-plan');
  await page.waitForFunction(() => document.querySelector('[data-dp-refresh]')?.textContent === '刷新信号');
  assert.match(await plan.innerText(), /动态上穿80/);
  await plan.locator('[data-dp-year]').selectOption('2023');
  const sells = plan.locator('[data-dp-signal][value*="515450:sell:"]');
  assert.equal(await sells.count(), 4);
  await plan.locator('[data-dp-signal][value="515450:sell:2023-04-17"]').check();
  assert.match(await plan.innerText(), /2023-04-17/);
  assert.equal(await plan.locator('[data-dp-sold]').innerText(), '0份');
  results.strategyShowsDynamicDatesWithoutExecutions = true;
  assert.deepEqual(errors, []);
  await writeFile(`${output}/browser-verification.json`, JSON.stringify({ ...results, errors }, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
