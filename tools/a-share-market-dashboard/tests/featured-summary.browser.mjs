import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { findBbxmDigestGroups } from '../scripts/bbxm-digest-files.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const browser = await chromium.launch({ headless: true, executablePath });
const output = new URL('../.impeccable/review/featured-summary/', import.meta.url);
await mkdir(output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.goto(new URL('../a-share-market-dashboard.html', import.meta.url).href);
  await page.locator('#startup-enter').click({ timeout: 45000 });
  await page.locator('.startup-screen').waitFor({ state: 'hidden' });
  await page.locator('[data-view="featured-digest"]').click();
  const root = page.locator('#featured-author-bbxm');
  const groups = await findBbxmDigestGroups(fileURLToPath(new URL('../../../sources/automations/BBXM每日汇总/', import.meta.url)));
  let checked = 0;
  for (const group of groups.filter(group => group.summaryPath)) {
    const source = (await readFile(group.summaryPath, 'utf8')).replace(/<!--[\s\S]*?-->/g, '').trim();
    const day = root.locator(`[data-featured-date="${group.date}"]`);
    const card = day.locator('.featured-summary-card');
    assert.equal(await card.count(), source ? 1 : 0, group.date);
    if (!source) continue;
    checked++;
    const encoded = await card.locator('[data-featured-original]').getAttribute('data-featured-original');
    assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), source, `${group.date}: full document preserved`);
    assert.match(await day.locator('.featured-date-row').innerText(), /1 份汇总/);
    assert.equal(await day.locator('.featured-card:not(.featured-summary-card)').count(), group.files.length);
  }
  assert.ok(checked > 0);
  const calendar = page.locator('[data-featured-calendar]');
  await calendar.locator('[data-featured-year]').selectOption('2026');
  await calendar.locator('[data-featured-month="2026-11"]').click();
  const day = root.locator('[data-featured-date="2026-11-24"]');
  const card = day.locator('.featured-summary-card');
  await day.evaluate(node => { node.open = true; });
  assert.match(await card.textContent(), /2026-11-24 短文原文合集/);
  await card.waitFor({state:'visible'});
  assert.equal(await card.locator('.featured-delete').count(), 0);
  const archive = card.getByRole('link', { name: '在 Obsidian 打开' });
  assert.match(decodeURIComponent(await archive.getAttribute('href')), /2026-11-24_summary\.md/);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await card.scrollIntoViewIfNeeded();
    assert.equal(await card.isVisible(), true);
    const collection = card.locator('.featured-collection');
    const markdown = await readFile(groups.find(group => group.date === '2026-11-24').summaryPath, 'utf8');
    const times = [...markdown.matchAll(/^## (\d{2}:\d{2})/gm)].map(match => match[1]);
    assert.deepEqual((await collection.locator('h4').allInnerTexts()).map(title => title.slice(0, 5)), times);
    assert.equal(await collection.locator('p').evaluateAll(nodes => nodes.every(p => p.scrollHeight <= p.clientHeight + 1)), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: new URL(`${width}.png`, output).pathname });
    await card.locator('.featured-original-toggle').click();
    const body = root.locator('.featured-reader-body');
    assert.equal(await body.isVisible(), true);
    assert.match(await body.innerText(), /目前的流动性不足以支撑这么多同时大涨/);
    assert.doesNotMatch(await body.innerText(), /capture-metadata/);
    await root.locator('[data-reader-focus]').click();
    assert.equal(await card.isVisible(), true);
  }
  assert.deepEqual(errors, []);
  console.log(`PASS: ${checked} summary documents, full text, document counts, desktop/mobile reading and return`);
} finally {
  await browser.close();
}
