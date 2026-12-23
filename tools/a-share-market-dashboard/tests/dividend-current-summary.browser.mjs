import { DIVIDEND_TEMPERATURE_DEFAULTS } from '../src/dividend-temperature.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const output = process.env.DASHBOARD_REVIEW_DIR;
await mkdir(output, { recursive: true });
const artifact = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const etf = JSON.parse(await readFile(new URL('../data/红利信号/南方红利低波50ETF.json', import.meta.url), 'utf8'));
const scored = JSON.parse(await readFile(new URL('../../../sources/automations/中证红利信号/评分记录.json', import.meta.url), 'utf8'));
// Keep fixture closes within the mocked morning's previous trading day.
etf.daily = etf.daily.filter(row => row.date <= '2026-11-19');
etf.unadjustedDaily = etf.unadjustedDaily.filter(row => row.date <= '2026-11-19');
etf.lastPoint = { ...etf.lastPoint, ...etf.unadjustedDaily.at(-1) };
etf.valuation = null;
etf.distributions = etf.distributions.filter(row => row.exDate <= '2026-11-19');
const temperatureHistory=JSON.parse(await readFile(new URL('../data/红利信号/中证红利AKShare日线.json', import.meta.url),'utf8'));
temperatureHistory.data=temperatureHistory.data.filter(row=>row.date<='2026-11-19');
let temperatureConfig=structuredClone(DIVIDEND_TEMPERATURE_DEFAULTS), revision=1;
let meterLoads = 0;
let mode = 'ready', polls = 0, collections = 0;
const errors = [], results = {};
const view = () => {
  const payload = structuredClone(scored);
  payload.latest.input.dividendYield = mode === 'updated' ? 4.5 : 4.26;
  return { schemaVersion: 1, payload, yieldHistory: [], indexHistory: [], indexHistoryMeta: {} };
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 }, reducedMotion: 'reduce' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://wap.southernfund.com') {
      meterLoads++;
      return route.fulfill({contentType:'text/html; charset=utf-8', body:'<p>官方温度计测试页</p>'});
    }
    if(url.pathname==='/api/dividend-temperature-settings') {
      if(route.request().method()==='POST'){temperatureConfig=route.request().postDataJSON().config;revision++;}
      return route.fulfill({json:{schemaVersion:1,revision,config:temperatureConfig}});
    }
    if(url.pathname==='/api/dividend-index-history') return route.fulfill({json:{...temperatureHistory,status:'updated',instrumentId:'000922',provider:'akshare'}});
    if (url.pathname === '/api/nasdaq100') return route.fulfill({ json: { data: {
      currentPoint: 26312.86, highPoint: 31224.47, drawdownPercent: -15.73,
      dayChangePercent: 1.28, weekChangePercent: -2.17, monthChangePercent: -2.78,
    } } });
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: artifact });
    if (url.pathname === '/api/dividend-dashboard') {
      polls++;
      if (mode === 'failed') return route.fulfill({ status: 503, json: { error: '测试读取失败' } });
      const prices = structuredClone(etf);
      if (mode === 'updated') prices.daily.at(-1).close += 0.012;
      return route.fulfill({ json: { view: view(), etf: prices, metrics: { status: 'success', checkedAt: '2026-11-20T09:00:10+08:00' }, job: { status: 'success', runDate: '2026-11-20', endedAt: '2026-11-20T09:00:20+08:00' } } });
    }
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '000922') return route.fulfill({ json: view() });
    if (url.pathname === '/api/dividend-signal' && url.searchParams.get('code') === '515450') { collections++; return route.fulfill({ json: etf }); }
    if (url.pathname === '/api/dividend-metrics/refresh') { collections++; return route.fulfill({ json: { metrics: { status: 'success', checkedAt: '2026-11-20T09:00:10+08:00' }, view: view() } }); }
    return route.fulfill({ status: 503, json: { error: 'Unrelated request blocked' } });
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-11-20T09:10:00+08:00') });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:49886/');
  await page.waitForFunction(() => !document.getElementById('startup-enter').disabled, {}, { timeout: 70000 });
  await page.locator('#startup-enter').click();
  const overview = page.locator('#dividend-signal-card');
  await overview.locator('.dcs-temperature-reading').waitFor();
  await page.locator('#nasdaq-overview-drawdown').getByText('-15.73%', { exact: true }).waitFor();
  assert.equal(await overview.locator('[data-dcs-rule]').count(), 2);
  assert.doesNotMatch(await overview.innerText(), /观察区间|综合分 \/ 100/);
  for (const width of [1500, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await overview.evaluate(el => el.scrollWidth <= el.clientWidth));
    const styles = await page.locator('.overview-grid > div > .overview-card').evaluateAll(cards =>
      cards.map(card => {
        const style = getComputedStyle(card);
        return [card.offsetHeight, style.backgroundColor, style.borderRadius, style.padding, style.boxShadow];
      }));
    assert.ok(await overview.locator('a').evaluate(el => el.scrollHeight <= el.clientHeight));
    assert.equal(styles.length, 3);
    assert.deepEqual(styles[1], styles[0]);
    const nasdaq = page.locator('#nasdaq100-card');
    const boxes = await page.locator('.overview-grid > div > .overview-card').evaluateAll(cards =>
      cards.map(card => card.getBoundingClientRect().toJSON()));
    for (const box of boxes) {
      assert.equal(box.height, 412);
      assert.ok(Math.abs(box.width - boxes[0].width) < 1);
    }
    if (width === 1500) assert.ok(boxes.every(box => box.y === boxes[0].y));
    else assert.ok(boxes[2].top >= boxes[1].bottom);
    assert.deepEqual(styles[2], styles[1]);
    const headlineStyles = await page.locator('.overview-grid .overview-card-head strong').evaluateAll(headlines =>
      headlines.map(el => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight]));
    assert.deepEqual(headlineStyles, Array(3).fill(headlineStyles[1]));
    const track = nasdaq.locator('.dt-temperature-segments');
    assert.equal(await track.locator('span').count(), 5);
    const referenceTrack = overview.locator('.dt-temperature-segments');
    assert.equal((await track.boundingBox()).height, (await referenceTrack.boundingBox()).height);
    assert.ok(await nasdaq.evaluate(el => el.scrollWidth <= el.clientWidth));
    const signal = nasdaq.locator('[data-qqq-daily-verdict]');
    assert.equal(await signal.textContent(), await page.locator('#ndx-temperature [data-qqq-daily-verdict]').textContent());
    assert.equal(await nasdaq.getByText('查看各温区份额', {exact:true}).count(), 0);
    assert.equal(await nasdaq.getByText('估值与位置', {exact:true}).count(), 0);
    const nasdaqText = await nasdaq.innerText();
    assert.doesNotMatch(nasdaqText, /当[日周月]涨[跌幅]|1\.28%|2\.17%|2\.78%/);
    assert.match(nasdaqText, /日定投信号[\s\S]*距样本高点回撤[\s\S]*查看指标与信号/);
    await nasdaq.screenshot({ path: `${output}/overview-nasdaq-${width}.png` });
    if (width === 1500) await page.locator('.overview-grid').screenshot({ path: `${output}/overview-row.png` });
    await overview.screenshot({ path: `${output}/overview-temperature-${width}.png` });
  }
  await page.setViewportSize({ width: 1500, height: 1100 });
  const nasdaqEntry = page.locator('#nasdaq100-card [data-open-nasdaq-grid]');
  await nasdaqEntry.click();
  const scaleToggle = page.locator('#ndx-temperature').getByText('查看各温区份额', {exact:true});
  await scaleToggle.press('Enter');
  assert.equal(await page.locator('#ndx-temperature details[open] [data-qqq-daily-scale] dd').count(), 5);
  await scaleToggle.press('Space');
  const signalSummary = page.locator('#qqq-weekly-rsi .ndx-cycle-summary');
  await signalSummary.waitFor({state:'visible'});
  assert.match(await signalSummary.innerText(), /当前方案.*本轮回撤.*下一档买入.*止盈/s);
  assert.doesNotMatch(await page.locator('#qqq-weekly-rsi').innerText(), /估值与位置|PE-TTM|周线 RSI|月线 RSI/);
  await page.setViewportSize({width:390,height:1000});
  assert.ok(await signalSummary.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({width:1500,height:1100});
  await page.locator('[data-nasdaq-tab="history"]').click();
  await page.locator('#nasdaq-grid-back').click();
  await nasdaqEntry.press('Enter');
  await page.locator('#nasdaq-signals-panel').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-nasdaq-tab="signals"]').evaluate(el => document.activeElement === el),true);
  await page.locator('[data-nasdaq-tab="history"]').click();
  await page.locator('#nasdaq-grid-back').click();
  await overview.locator('a.dcs-overview').focus();
  await page.keyboard.press('Enter');
  await page.locator('#dividend-signal-view.is-active').waitFor();
  assert.equal(await page.locator('#dividend-signal-view .dividend-page-nav [aria-current="page"]').evaluate(el => document.activeElement === el),true);
  results.overviewOpensStrategySignalHome = true;
  const summary = page.locator('#dividend-current-summary');
  await page.waitForFunction(() => document.querySelector('#dividend-current-summary')?.textContent.includes('更新完成'));
  await summary.locator('.dcs-temperature-reading').waitFor();
  assert.doesNotMatch(await summary.locator('.dcs-today').innerText(),/当前综合温度|当前市场温度|按项目已保存参数计算|随收盘数据更新|最近收盘未满足/);
  assert.doesNotMatch(await summary.locator('.dcs-temperature').innerText(),/000922|515450|中证红利/);
  assert.equal(await summary.locator('[data-dcs-bought]').innerText(), '0 / 10份');
  assert.deepEqual(await summary.locator('.dcs-quota-line span').allTextContents(), ['已触发', '已买入', '剩余额度']);
  assert.equal(await summary.locator('[data-dcs-triggered]').innerText(), '16份');
  assert.equal(await summary.locator('[data-dcs-purchased]').innerText(), '0份');
  assert.equal(await summary.locator('[data-dcs-remaining]').innerText(), '10份');
  assert.doesNotMatch(await summary.locator('.dcs-grid').innerText(), /20[0-9]{2}|[0-9]{2}:[0-9]{2}/);
  await summary.locator('[data-dcs-times] > summary').click();
  await summary.locator('[data-dcs-times][open] dd').first().waitFor();
  assert.match(await summary.locator('[data-dcs-times] dd').first().textContent(), /2026-11-19/);
  await summary.locator('[data-dcs-times] > summary').click();
  assert.equal(collections, 0);
  assert.equal(await summary.locator('input,select,[data-dp-confirm]').count(), 0);
  assert.match(await summary.locator('[data-dcs-rule="buy"]').innerText(), /未触发加仓/);
  assert.match(await summary.locator('[data-dcs-rule="sell"]').innerText(), /未触发减仓/);
  assert.equal(await summary.locator('.dcs-today button').count(),0);
  assert.equal(await summary.locator('.dcs-progress [data-dividend-view]').innerText(),'前往策略页处理');
  assert.equal(await summary.locator('[data-dcs-details]').evaluate(el => el.open), false);
  assert.doesNotMatch(await summary.locator('.dcs-grid').innerText(), /2026-07-03|2024-09-30/);
  await summary.locator('[data-dcs-details] > summary').click();
  await summary.locator('[data-dcs-details][open] .dcs-history').waitFor();
  assert.match(await summary.locator('.dcs-history').textContent(), /历史最近一次/);
  await summary.locator('[data-dcs-details] > summary').click();
  results.readOnlyAndNoPageTriggeredCollection = true;
  await summary.locator('.dcs-temperature-link').focus();await page.keyboard.press('Enter');
  await page.locator('#dividend-management-view.is-active').waitFor();
  assert.equal(await page.locator('.dividend-plan-legacy').evaluate(el=>el.open),true);
  await page.waitForFunction(() => document.activeElement.id === 'dt-simulator-title');
  assert.equal(await page.locator('[data-dt-component]').count(),4);
  assert.match(await page.locator('#dividend-management-view .dt-indicator-breakdown').innerText(),/实际值.*评分.*权重.*加权分/s);
  assert.ok((await page.locator('#dt-simulator-title').boundingBox()).y>=0);
  await page.locator('#dividend-management-view [data-dividend-view="dividend-signal-view"]').click();
  results.thermometerKeyboardLinkOpensAndFocusesBreakdown=true;
  const chart = page.locator('#dividend-price-dashboard');
  await chart.locator('[data-price-rsi-year]').selectOption('2026');
  const bounds = await chart.locator('[data-dividend-price-rsi]').evaluate(node => [node.dataset.viewStart, node.dataset.viewEnd]);
  const oldPath = await chart.locator('.price-rsi-svg').innerHTML();
  mode = 'updated';
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.querySelector('[data-price-csi-yield-value]')?.textContent === '4.50%');
  assert.ok(polls >= 2);
  const meter = summary.locator('.dcs-grid > section').nth(2);
  await meter.scrollIntoViewIfNeeded();
  await meter.frameLocator('iframe').getByText('官方温度计测试页').waitFor();
  const crop = meter.locator('.dcs-meter-card');
  const official = meter.getByRole('link',{name:'在南方基金官网查看当前及历史红利温度'});
  assert.equal(await official.getAttribute('href'),await meter.locator('iframe').getAttribute('src'));
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:960});
    await page.waitForFunction(()=>{const c=document.querySelector('.dcs-meter-card'); return Math.abs(parseFloat(c.style.getPropertyValue('--meter-scale'))*374-c.getBoundingClientRect().width)<0.1;});
    const box = await crop.boundingBox();
    const frameBox = await meter.locator('iframe').boundingBox();
    const scale = frameBox.width / 400;
    assert.ok(Math.abs(frameBox.x + 13 * scale - box.x) < 1);
    assert.ok(Math.abs(frameBox.y + 158 * scale - box.y) < 1);
    assert.ok(Math.abs(box.height - 334 * scale) < 1);
  }
  await page.setViewportSize({width:1500,height:1100});
  const initialLoads = meterLoads;
  await page.clock.fastForward(61000);
  await meter.frameLocator('iframe').getByText('官方温度计测试页').waitFor();
  assert.equal(meterLoads,initialLoads);
  await Promise.all([page.waitForResponse(r=>new URL(r.url()).origin === 'https://wap.southernfund.com'), meter.getByRole('button',{name:'刷新南方基金温度计'}).click()]);
  assert.equal(meterLoads,initialLoads+1);
  assert.equal(collections, 0);
  assert.notEqual(await chart.locator('.price-rsi-svg').innerHTML(), oldPath);
  assert.deepEqual(await chart.locator('[data-dividend-price-rsi]').evaluate(node => [node.dataset.viewStart, node.dataset.viewEnd]), bounds);
  results.timerUpdatesMetricsAndChartPreservesZoom = true;
  await page.clock.setFixedTime(new Date('2026-11-20T15:10:00+08:00'));
  await page.clock.fastForward(61000);
  await page.waitForFunction(()=>document.querySelector('.dcs-date-primary')?.textContent.includes('2026-11-19'));
  assert.doesNotMatch(await summary.locator('.dcs-actions').innerText(), /等待更新/);
  assert.match(await summary.locator('[data-dcs-rule="buy"]').innerText(), /未触发加仓/);
  results.afterCloseRetainsSavedCloseHints=true;
  await summary.locator('[data-dcs-details] > summary').click();
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.querySelector('[data-dcs-details]')?.open);
  assert.ok(await summary.locator('[data-dcs-details]').evaluate(node => node.open));
  await summary.locator('[data-dcs-details] > summary').click();
  for (const width of [1500, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1100 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.match(await summary.locator('[data-dcs-rule="buy"]').innerText(), /未触发加仓/);
  assert.match(await summary.locator('[data-dcs-rule="sell"]').innerText(), /未触发减仓/);
  assert.equal(await summary.locator('.dcs-today button').count(),0);
  assert.equal(await summary.locator('.dcs-progress [data-dividend-view]').innerText(),'前往策略页处理');
    assert.equal(await summary.locator('[data-dcs-details]').evaluate(node => node.open), false);
    if (width === 1500 || width === 390) await summary.screenshot({ path: `${output}/current-signal-${width}.png` });
  }
  results.responsive = true;
  results.todayPrimaryAndHistoryDisclosurePersist = true;
  await page.setViewportSize({ width: 1500, height: 1100 });
  await summary.locator('.dcs-progress [data-dividend-view]').click();
  const plan = page.locator('#dividend-plan');
  await page.waitForFunction(() => document.querySelector('[data-dp-refresh]')?.textContent === '刷新信号');
  await plan.locator('[data-dp-field="quantity"]').fill('9');
  await plan.locator('[data-dp-confirm]').click();
  await page.waitForFunction(() => document.querySelector('[data-dcs-bought]')?.textContent === '9 / 10份');
  await page.locator('#dividend-management-view [data-dividend-view="dividend-signal-view"]').click();
  assert.equal(await summary.locator('.dcs-dial-fill').getAttribute('stroke-dasharray'), '90 100');
  assert.equal(await summary.locator('[data-dcs-triggered]').innerText(), '16份');
  assert.equal(await summary.locator('[data-dcs-purchased]').innerText(), '9份');
  assert.equal(await summary.locator('[data-dcs-remaining]').innerText(), '1份');
  results.annualTriggersIndependentOfConfirmedPurchases = true;
  results.strategyConfirmationImmediatelySyncsSummary = true;
  await summary.locator('.dcs-progress [data-dividend-view]').click();
  await page.locator('.dividend-plan-legacy').evaluate(el=>el.open=true);
  const oldScore=await summary.locator('.dcs-temperature-reading').innerText();
  for(const [key,value] of Object.entries({dividend:100,spread:0,deviation:0,rsi:0})) await page.locator(`[data-dt-weight="${key}"]`).fill(String(value));
  assert.match(await summary.locator('.dcs-temperature').innerText(),/参数调整预览/);
  assert.notEqual(await summary.locator('.dcs-temperature-reading').innerText(),oldScore);
  await page.locator('[data-dt-parameters-save]').click();
  await summary.getByText('参数调整预览', { exact: false }).waitFor({ state: 'hidden' });
  assert.equal(revision, 2);
  const modelScore=await page.locator('.dt-calculator-reading>div:first-child>strong').innerText();
  assert.equal(await summary.locator('.dcs-temperature-reading>div:first-child>strong').innerText(),modelScore);
  await page.locator('#dividend-management-view [data-dividend-view="dividend-signal-view"]').click();
  results.thermometerConfigEditsSaveAndSharedCalculation=true;
  mode = 'failed';
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.querySelector('#dividend-current-summary')?.textContent.includes('读取失败'));
  assert.equal(await summary.locator('[data-dcs-bought]').innerText(), '9 / 10份');
  assert.equal(await chart.locator('[data-price-csi-yield-value]').innerText(), '4.50%');
  results.failureRetainsConfirmedProgressAndPrices = true;
  const other = await context.newPage();
  await other.goto('http://127.0.0.1:49886/');
  await other.evaluate(() => localStorage.setItem('a-share-market-dashboard:515450-plan:v1', '{bad'));
  await page.waitForFunction(() => document.querySelector('#dividend-current-summary')?.textContent.includes('确认记录无法读取'));
  assert.equal(await summary.locator('[data-dcs-triggered]').innerText(), '16份');
  assert.equal(await summary.locator('[data-dcs-purchased]').innerText(), '—份');
  assert.equal(await summary.locator('[data-dcs-remaining]').innerText(), '—份');
  results.crossTabCorruptionNotShownAsZero = true;
  assert.deepEqual(errors, []);
  await writeFile(`${output}/browser-verification.json`, JSON.stringify({ ...results, errors }, null, 2) + '\n');
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
