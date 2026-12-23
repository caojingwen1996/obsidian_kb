import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDividendSignals } from './dividend-navigation-helper.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const artifact = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json',import.meta.url),'utf8'));
const dashboardUrl = 'http://127.0.0.1:49887/';
const browser = await chromium.launch({ executablePath, headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const snapshotTime = Date.parse(`${etf.daily.at(-1).date}T16:00:00+08:00`);
  await page.clock.setFixedTime(new Date(Math.max(snapshotTime,Date.parse(etf.fetchedAt) || 0)));
  await page.route('**/*', route => route.request().url() === dashboardUrl
    ? route.fulfill({ contentType: 'text/html', body: artifact })
    : route.fulfill({ status: 503, json: { error: 'Offline browser test' } }));
  await page.goto(dashboardUrl);
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70_000 });
  await page.locator('#startup-enter').click();
  if (!await page.locator('#dividend-management-view').isVisible()) {
    await openDividendSignals(page);
    await page.locator('#dividend-signal-view .dividend-page-nav [data-dividend-view="dividend-management-view"]').click();
  }

  const management = page.locator('#dividend-management-view');
  assert.equal(await management.getByRole('heading', {name:'日定投策略'}).count(), 0);
  assert.ok(await management.locator('.dividend-page-nav + details #dividend-plan').isVisible());
  const card = page.locator('#dividend-monthly-backtest');
  const nameInput = card.getByRole('textbox', { name: '方案名称' });
  const list = card.getByRole('list', { name: '红利月定投策略列表' });
  assert.equal(await page.locator('#dividend-management-view #dividend-daily-strategy').count(), 0);
  const run = card.getByRole('button', { name: '收益率回测' });
  const dateInput = card.getByRole('spinbutton', { name: '定投日期（每月）' });
  const amountInput = card.getByRole('spinbutton', { name: '定投金额（元）' });
  const inputError = card.locator('[data-dividend-monthly-error]');
  const year = card.getByRole('combobox', { name: '按自然年查看收益率走势' });
  const view = card.locator('[data-dividend-monthly-result]');
  const value = key => card.locator(`[data-dividend-monthly-value="${key}"]`);
  const plot = card.locator('[data-dividend-price-rsi]');
  assert.equal(await dateInput.inputValue(), '15');
  assert.equal(await amountInput.inputValue(), '1000');
  assert.equal(await view.isVisible(), false);
  const localRecords = () => page.evaluate(() => localStorage.getItem('a-share-market-dashboard:515450-plan:v1'));
  const recordsBefore = await localRecords();
  await run.press('Enter');
  await plot.locator('svg .monthlyInvestment').waitFor();
  const allPurchases = Number(await value('purchases').innerText());
  assert.ok(allPurchases > 70);
  assert.equal(await value('principal').innerText(), (allPurchases * 1000).toLocaleString('en-US', { minimumFractionDigits: 2 }));
  assert.match(await value('monthlyInvestment').innerText(), /\d+\.\d{2}%/);
  assert.match(await card.locator('[data-dividend-monthly-status]').innerText(), /日线更新失败.*已保存行情/);

  await year.selectOption('2025');
  assert.equal(await value('purchases').innerText(), '12');
  assert.equal(await value('principal').innerText(), '12,000.00');
  const defaultAnnualReturn = await value('monthlyInvestment').innerText();
  assert.equal(await card.locator('[data-price-rsi-window]').innerText(), '2025-01-01 — 2025-12-31');
  await card.getByRole('button', { name: '近1年' }).click();
  assert.equal(await value('purchases').innerText(), '12');
  for (let i = 0; i < 5; i += 1) await card.getByRole('button', { name: '放大', exact: true }).click();
  assert.ok(Number(await value('purchases').innerText()) < 12);
  await card.getByRole('button', { name: '缩小', exact: true }).click();
  await card.getByRole('button', { name: '全部区间' }).press('Space');
  assert.equal(await value('purchases').innerText(), String(allPurchases));
  await run.click();
  assert.equal(await value('purchases').innerText(), String(allPurchases));

  await dateInput.fill('32');
  await run.click();
  assert.match(await inputError.innerText(), /1 至 31 日/);
  assert.equal(await dateInput.getAttribute('aria-invalid'), 'true');
  assert.equal(await dateInput.evaluate(input => input === document.activeElement), true);
  await dateInput.fill('1');
  await amountInput.fill('500.251');
  await run.press('Enter');
  assert.match(await inputError.innerText(), /最多两位小数/);
  assert.equal(await amountInput.getAttribute('aria-invalid'), 'true');
  assert.equal(await value('purchases').innerText(), String(allPurchases));
  await amountInput.fill('500.25');
  assert.equal(await inputError.isVisible(), false);
  assert.match(await card.locator('[data-dividend-monthly-status]').innerText(), /参数已修改/);
  await year.selectOption('2025');
  assert.equal(await value('principal').innerText(), '12,000.00');
  await run.press('Enter');
  assert.equal(await value('principal').innerText(), '6,003.00');
  assert.notEqual(await value('monthlyInvestment').innerText(), defaultAnnualReturn);
  assert.match(await card.locator('.return-legend').innerText(), /每月 1 日 · 500.25 元/);
  await card.getByRole('button', { name: '全部区间' }).click();
  await year.selectOption('2025');
  assert.equal(await value('principal').innerText(), '6,003.00');
  assert.equal(await localRecords(), recordsBefore);

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForFunction(() => {
      const plot = document.querySelector('#dividend-monthly-backtest [data-dividend-price-rsi]');
      return Number(plot.querySelector(':scope > svg').getAttribute('width')) === Math.round(plot.getBoundingClientRect().width);
    });
    assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const [listRect, editorRect] = await card.locator('.dividend-monthly-layout').evaluate(node => {
      return [...node.children].map(el => el.getBoundingClientRect().toJSON());
    });
    if (width === 1440) assert.ok(listRect.right < editorRect.left && listRect.top === editorRect.top);
    else assert.ok(listRect.bottom < editorRect.top);
    if (process.env.DASHBOARD_REVIEW_DIR && width !== 320) {
      await card.locator('.dividend-monthly-layout').screenshot({ path: join(process.env.DASHBOARD_REVIEW_DIR, `dividend-monthly-editor-${width}.png`) });
    }
  }
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70_000 });
  await page.locator('#startup-enter').click();
  assert.equal(await card.isVisible(), true);
  assert.equal(await dateInput.inputValue(), '15');
  assert.equal(await amountInput.inputValue(), '1000');
  await run.click();
  assert.equal(await value('purchases').innerText(), String(allPurchases));
  await card.getByRole('button', { name: '新建方案' }).click();
  await nameInput.fill('月初方案');
  await dateInput.fill('1');
  await amountInput.fill('500.25');
  await card.getByRole('button', { name: '保存方案' }).click();
  await list.getByRole('button', { name: /默认月定投/ }).click();
  assert.equal(await dateInput.inputValue(), '15');
  await list.getByRole('button', { name: /月初方案/ }).click();
  await amountInput.fill('900');
  await card.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal(await amountInput.inputValue(), '500.25');
  await page.reload();
  await page.locator('#startup-enter').click({timeout: 70000});
  assert.equal(await nameInput.inputValue(), '月初方案');
  assert.equal(await dateInput.inputValue(), '1');
  assert.deepEqual(errors, []);
  console.log('Monthly dividend backtest passed: cached ETF data, ranges, zoom, keyboard, refresh and desktop/390/320px layout.');
} finally {
  await browser.close();
}
