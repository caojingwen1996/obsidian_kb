import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { renderLiquidityRows, renderLiquidityChart } from '../src/liquidity-dashboard.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const report = JSON.parse(await readFile(process.env.CDS_REPORT || '/tmp/company-cds-live.json', 'utf8'));
const metrics = report.metrics.filter(metric => metric.companyCredit);
assert.equal(metrics.length, 2);
assert.ok(metrics.every(metric => metric.status === 'ok' && metric.unit === 'bp'));
const output = new URL('../.impeccable/review/company-cds/', import.meta.url);
await mkdir(output, {recursive:true});
const browser = await chromium.launch({headless:true, executablePath});
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  await page.setContent(`<style>${css}</style><main class="liquidity-page" style="max-width:1120px;margin:auto;padding:20px"><section class="liquidity-market panel"><h2>公司信用观察</h2><table class="liquidity-table"><thead><tr><th>指标 / 观测日</th><th>最新值</th><th>信号</th><th>来源与状态</th></tr></thead><tbody>${renderLiquidityRows(metrics,'oracle_cds')}</tbody></table></section><section class="liquidity-detail panel">${renderLiquidityChart(metrics.find(m=>m.id==='oracle_cds'))}</section></main>`);
  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:1000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('[data-liquidity-metric="oracle_cds"]').focus();
    assert.equal(await page.locator('[data-liquidity-metric="oracle_cds"]').evaluate(el=>el===document.activeElement),true);
    await page.screenshot({path:new URL(`${width}.png`,output).pathname,fullPage:true});
  }
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/liquidity') return route.fulfill({json:report});
    if (url.pathname.startsWith('/api/') || url.hostname !== '127.0.0.1') return route.fulfill({status:503,json:{error:'test blocked'}});
    return route.continue();
  });
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:49888/');
  await page.waitForFunction(()=>!document.getElementById('startup-enter').disabled,{}, {timeout:70000});
  if (await page.locator('#startup-enter').isVisible()) await page.locator('#startup-enter').click();
  await page.locator('.nav-item[data-view="liquidity-view"]').click();
  await page.locator('[data-liquidity-market="us"]').click();
  for (const metric of metrics) {
    const button=page.locator(`[data-liquidity-metric="${metric.id}"]`);
    await button.focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(id=>document.querySelector(`[data-liquidity-metric="${id}"]`).getAttribute('aria-pressed')==='true',metric.id);
    assert.match(await page.locator('#liquidity-detail').innerText(), new RegExp(metric.name.replace(/[()]/g,'\\$&')));
    assert.ok(await page.locator('#liquidity-detail a').count()>0);
  }
  await page.locator('#liquidity-detail .liquidity-history > summary').click();
  assert.equal(await page.locator('#liquidity-detail tbody tr').count(), metrics.find(m=>m.id==='oracle_cds').points.length);
  await page.route('**/api/liquidity?refresh=1',route=>route.fulfill({json:{...report,metrics:report.metrics.map(m=>m.companyCredit?{...m,status:'stale',direction:null,reason:'测试：来源暂不可用'}:m)}}));
  await page.locator('#liquidity-refresh').click();
  await page.waitForFunction(()=>!document.getElementById('liquidity-refresh').disabled);
  assert.match(await page.locator('.liquidity-table').innerText(),/旧数据/);
  assert.match(await page.locator('#liquidity-detail').innerText(),/测试：来源暂不可用/);
  assert.deepEqual(errors,[]);
  console.log('Company CDS: live cached data, desktop/mobile, keyboard navigation, history and failed-refresh state passed.');
} finally { await browser.close(); }
