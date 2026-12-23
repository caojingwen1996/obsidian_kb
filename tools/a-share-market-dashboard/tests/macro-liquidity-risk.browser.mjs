import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const browser = await chromium.launch({headless: true, executablePath});
const reviewDir = process.env.MACRO_LIQUIDITY_REVIEW_DIR;
const stored = JSON.parse(await readFile(new URL('../data/宏观流动性/observations.json', import.meta.url), 'utf8'));
const refreshed = structuredClone(stored);
const refreshRow = refreshed.rows.find(row => row.id === 'L01-03');
refreshRow.points = [{date: '2025-09-30', value: 412.345}];
refreshRow.unit = '万亿元';
const groupSizes = [7, 5, 3, 10, 5, 6];
const marketIndicators = {
  L01: {cn: ['L01-03', 'L01-05', 'L01-06', 'L01-07'], us: ['L01-01', 'L01-02', 'L01-04']},
  L02: {cn: ['L02-02', 'L02-04', 'L02-05'], us: ['L02-01', 'L02-03']},
  L03: {cn: ['L03-01', 'L03-02', 'L03-03'], us: []},
  L04: {cn: ['L04-06', 'L04-03', 'L05-01', 'L04-04', 'L04-05', 'L04-02'], us: ['L04-08', 'L04-01', 'L04-07', 'L04-09']},
  L05: {cn: ['L05-01', 'L05-02', 'L05-03', 'L05-04', 'L05-05'], us: []},
  L06: {cn: ['L06-03', 'L06-05', 'L06-06'], us: ['L06-01', 'L06-02', 'L06-04']},
};
assert.equal(stored.rows.length, 35);
assert.ok(stored.rows.some(row => row.points.length));

try {
  const page = await browser.newPage({viewport: {width: 1440, height: 960}, reducedMotion: 'reduce'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let refreshes = 0;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'file:') return route.continue();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    if (url.pathname === '/api/macro-liquidity' && url.search === '?refresh=1') {
      refreshes += 1;
      return route.fulfill({json: refreshed});
    }
    return route.fulfill({status: 503, body: 'offline'});
  });
  const address = 'http://127.0.0.1:49888/';
  const enter = async () => {
    const button = page.locator('#startup-enter');
    if (await button.isVisible()) await button.click({timeout: 75000});
  };
  await page.goto(address);
  await enter();

  const parent = page.locator('[data-view="risk-monitor"]');
  const menu = page.locator('button[data-view="macro-liquidity-risk"]');
  assert.equal(await menu.evaluate(el => el.previousElementSibling?.dataset.view), 'risk-monitor');
  await parent.click();
  await page.getByRole('heading', {name: '风险源监测中心'}).waitFor();
  const panelEdges = async panel => panel.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return [rect.left, rect.top + scrollY, rect.right];
  });
  const sizes = [[1880, 825], [1366, 768], [1440, 960]];
  const reference = new Map();
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    reference.set(width, await panelEdges(page.locator('#risk-source-center')));
  }
  await menu.press('Enter');
  assert.equal(await menu.getAttribute('aria-current'), 'page');

  const view = page.getByRole('region', {name: '宏观流动性风险', exact: true});
  const overview = view.getByRole('navigation', {name: '六维流动性状态'});
  const cards = overview.getByRole('link');
  const marketGroups = view.locator('.macro-liquidity-market-groups');
  const market = key => marketGroups.locator(`[data-macro-market="${key}"]`);
  const checkMarketRows = async id => {
    assert.equal(await marketGroups.locator('[data-macro-market]').count(), 2);
    for (const [key, title] of [['cn', '中国'], ['us', '美国']]) {
      const group = market(key);
      const expected = marketIndicators[id][key].map(key => {
        const row = stored.rows.find(row => row.id === key);
        return row.displayName || row.name;
      });
      const label = id === 'L04' ? `${title} · 央行投放渠道` : title;
      assert.equal(await group.getByRole('heading', {name: label, exact: true}).count(), 1);
      assert.deepEqual(await group.getByRole('rowheader').allTextContents(), expected);
      if (expected.length) assert.equal(await group.getByRole('table', {name: label, exact: true}).count(), 1);
      else assert.equal(await group.getByText('暂无已接入指标', {exact: true}).count(), 1);
    }
  };
  const heading = name => view.getByRole('heading', {name, exact: true, level: 2});
  const noOverflow = async () => assert.ok(await view.evaluate(el =>
    el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
  const refresh = page.getByRole('button', {name: '刷新数据', exact: true});
  const checkShell = async () => {
    await page.locator('#page-title').filter({hasText: '宏观流动性风险'}).waitFor();
    assert.equal(await refresh.count(), 1);
    assert.equal(await refresh.getAttribute('id'), 'macro-liquidity-refresh');
    if (page.viewportSize().width > 760) {
      assert.ok(await menu.isVisible());
      assert.ok(await page.locator('.sidebar-footer').isVisible());
      assert.equal(await page.locator('#nav-toggle').isVisible(), false);
      const edges = await panelEdges(view.locator('.macro-liquidity-surface'));
      const expected = reference.get(page.viewportSize().width);
      edges.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) <= 1, JSON.stringify({edges, expected})));
    }
    await noOverflow();
  };
  assert.equal(await cards.count(), 6);
  await view.getByRole('status').filter({hasText: '读取失败，显示已保存的快照'}).waitFor();
  assert.doesNotMatch(await view.innerText(), /模拟数据|示例值/);
  const assessment = view.getByRole('region', {name: '宏观流动性综合评估'});
  assert.ok((await assessment.innerText()).includes(`${stored.rows.filter(row => row.points.length).length} / ${stored.rows.length} 项有读数`));
  assert.match(await assessment.innerText(), /待评估[\s\S]*评分口径待定义/);
  const goals = ['流动性充裕程度', '流动性扩张强度', '资金期限稳定性', '资金获取能力', '信用传导有效性', '流动性维持能力'];
  assert.deepEqual(await cards.locator('.macro-liquidity-card-title').allTextContents(), goals);
  for (const [i, id] of ['L01-03','L02-02','L03-01','L04-03','L05-01','L06-01'].entries()) {
    const row = stored.rows.find(item => item.id === id);
    const period = row.points.at(-1).date.slice(0, row.frequency === 'monthly' ? 7 : 10);
    const card = overview.getByRole('link', {name: goals[i], exact: true});
    assert.equal(await card.getAttribute('href'), `#macro-liquidity/${id.slice(0, 3)}`);
    assert.equal(await card.locator('time').getAttribute('datetime'), period);
    assert.equal(await card.locator('time').textContent(), period);
    assert.ok((await card.locator('time').boundingBox()).y > (await card.locator('.macro-liquidity-result').boundingBox()).y);
  }
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkShell();
    assert.equal(await cards.evaluateAll(items => new Set(items.map(el => el.offsetTop)).size), 2);
  }
  if (reviewDir) await view.locator('[data-macro-overview]').screenshot({path: `${reviewDir}/cards-desktop.png`});
  await refresh.click();
  await page.waitForFunction(() => document.querySelector('#macro-liquidity-refresh').getAttribute('aria-disabled') === 'false');
  assert.equal(refreshes, 1);
  assert.match(await cards.first().getAttribute('title'), /412\.345 万亿元/);
  assert.match(await cards.first().locator('.macro-liquidity-result').innerText(), /412\.345\s+万亿元/);
  assert.match(await cards.first().innerText(), /缺少上期读数/);
  assert.equal(await cards.first().locator('[data-direction]').count(), 0);
  assert.match(await cards.first().innerText(), /2025-09/);
  assert.equal(await cards.evaluateAll(links => links.filter(link => link.offsetTop === links[0].offsetTop).length), 3);
  if (reviewDir) await page.screenshot({path: `${reviewDir}/overview-1440.png`});

  await cards.first().press('Enter');
  await heading('L01 · 供给规模').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'L01 · 供给规模');
  await checkMarketRows('L01');
  assert.ok((await market('us').boundingBox()).x > (await market('cn').boundingBox()).x);
  if (reviewDir) await marketGroups.screenshot({path: `${reviewDir}/markets-L01-desktop.png`});
  await page.setViewportSize({width: 390, height: 844});
  await noOverflow();
  assert.ok((await market('us').boundingBox()).y >= (await market('cn').boundingBox()).y + (await market('cn').boundingBox()).height);
  if (reviewDir) await marketGroups.screenshot({path: `${reviewDir}/markets-L01-mobile.png`});
  await page.setViewportSize({width: 1440, height: 960});
  await view.getByRole('combobox').selectOption('L01-01');
  assert.match(await view.locator('.macro-liquidity-reading h2').textContent(), /准备金/);
  await view.locator('.macro-liquidity-trend').waitFor();
  assert.match(await view.getByRole('img').getAttribute('aria-describedby'), /chart-values/);
  await view.getByText('来源与口径', {exact: true}).click();
  assert.ok((await view.locator('details a').getAttribute('href')).startsWith('https://'));
  const dimensions = view.getByRole('navigation', {name: '切换研究维度'});
  const names = ['扩张与收缩', '期限结构', '供给渠道', '配置方向', '持续性'];
  for (const [index, name] of names.entries()) {
    const id = `L0${index + 2}`;
    await dimensions.getByRole('link', {name: new RegExp(name)}).click();
    await heading(`${id} · ${name}`).waitFor();
    assert.equal(await dimensions.locator('[aria-current="page"]').getAttribute('href'), `#macro-liquidity/${id}`);
    await checkMarketRows(id);
    assert.equal(await view.getByRole('combobox').locator('option').count(), groupSizes[index + 1]);
    const psl = view.getByRole('region', {name: 'PSL 抵押补充贷款趋势'});
    assert.equal(await psl.count(), id === 'L03' ? 1 : 0);
    if (id === 'L03') {
      if (reviewDir) await marketGroups.screenshot({path: `${reviewDir}/markets-L03-desktop.png`});
      const plot = psl.getByRole('img');
      assert.equal(await psl.locator('path.psl-line').count(), 2);
      await plot.focus();
      await plot.press('Home');
      const tooltip = page.locator('.chart-readout-tooltip');
      assert.match(await tooltip.textContent(), /2015-05[\s\S]*6,459 亿元[\s\S]*净投放　暂无数据/);
      await plot.press('ArrowRight');
      assert.match(await tooltip.textContent(), /2015-06[\s\S]*净投放　\+1,576 亿元/);
      await plot.press('End');
      const latest = refreshed.rows.find(row => row.id === 'L05-01').points.at(-1);
      assert.ok((await tooltip.textContent()).includes(latest.date.slice(0, 7)));
      await plot.press('Escape');
      await plot.blur();
      if (reviewDir) await psl.screenshot({path: `${reviewDir}/psl-desktop.png`});
      for (const width of [390, 320]) {
        await page.setViewportSize({width, height: 844});
        await noOverflow();
        assert.ok((await plot.boundingBox()).width > 125);
        if (reviewDir && width === 390) await psl.screenshot({path: `${reviewDir}/psl-mobile.png`});
      }
      await page.setViewportSize({width: 1440, height: 960});
    }
  }
  const maturity = stored.rows.find(row => row.maturitySchedule?.length);
  if (maturity) {
    await view.getByRole('combobox').selectOption(maturity.id);
    assert.equal(await view.locator('.macro-liquidity-maturities dd').count(), 3);
  }
  await page.goBack();
  await heading('L05 · 配置方向').waitFor();
  await page.goForward();
  await heading('L06 · 持续性').waitFor();
  if (reviewDir) await page.screenshot({path: `${reviewDir}/detail-1440.png`, fullPage: true});
  await view.getByRole('link', {name: '返回总览'}).press('Enter');
  await heading('宏观流动性风险总览').waitFor();
  assert.equal(await cards.first().evaluate(el => el === document.activeElement), true);

  await page.goto(`${address}#macro-liquidity/L04`);
  await heading('L04 · 供给渠道').waitFor();
  await page.reload();
  await enter();
  await heading('L04 · 供给渠道').waitFor();

  const china = view.getByRole('region', {name: '中国 · 央行投放渠道'});
  const us = view.getByRole('region', {name: '美国 · 央行投放渠道'});
  assert.equal(await china.getByRole('row').count(), 7);
  assert.equal(await us.getByRole('row').count(), 5);
  assert.match(await china.innerText(), /PSL月度净投放额/);
  assert.match(await us.innerText(), /贴现窗口初级信贷余额/);
  const rmp = us.getByRole('row', {name: /RMP 准备金管理购买计划额/});
  const rmpPoint = stored.rows.find(row => row.id === 'L04-08').points.at(-1);
  assert.ok(rmpPoint?.periodEnd);
  assert.match(await rmp.innerText(), new RegExp(`${rmpPoint.date} 至 ${rmpPoint.periodEnd}`));
  assert.equal(await rmp.getByRole('link').count(), 1);
  assert.ok((await us.boundingBox()).x > (await china.boundingBox()).x);
  if (reviewDir) await marketGroups.screenshot({path: `${reviewDir}/channels-desktop.png`});
  await view.getByRole('combobox').selectOption('L04-08');
  assert.match(await view.locator('.macro-liquidity-reading').innerText(), /按操作期/);
  const rmpMethod = view.locator('.macro-liquidity-reading details');
  await rmpMethod.locator('summary').press('Enter');
  await rmpMethod.getByText('排除再投资', {exact: false}).waitFor();

  for (const [width, columns] of [[390, 2], [320, 1]]) {
    await page.setViewportSize({width, height: 844});
    await noOverflow();
    assert.ok((await us.boundingBox()).y > (await china.boundingBox()).y);
    const table = us;
    assert.ok(await table.evaluate(el => el.scrollWidth > el.clientWidth));
    await table.press('End');
    await table.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
    if (width === 390) {
      await refresh.click();
      await page.waitForFunction(() => document.querySelector('#macro-liquidity-refresh').getAttribute('aria-disabled') === 'false');
      assert.equal(await view.getByRole('combobox').inputValue(), 'L04-08');
      assert.ok(await table.evaluate(el => el.scrollLeft > 0));
    }
    if (reviewDir && width === 390) {
      await page.screenshot({path: `${reviewDir}/detail-390.png`, fullPage: true});
    }
    await view.getByRole('link', {name: '返回总览'}).click();
    await noOverflow();
    await checkShell();
    assert.equal(await cards.evaluateAll(links => links.filter(link => link.offsetTop === links[0].offsetTop).length), columns);
    assert.ok((await cards.first().boundingBox()).height >= 44);
    assert.equal(await cards.first().evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    if (reviewDir) await page.screenshot({path: `${reviewDir}/overview-${width}.png`, fullPage: true});
    await cards.nth(3).click();
    await heading('L04 · 供给渠道').waitFor();
  }

  await page.locator('#nav-toggle').click();
  await parent.click();
  await page.getByRole('heading', {name: '风险源监测中心'}).waitFor();
  assert.equal(await page.evaluate(() => location.hash), '');
  await page.locator('#nav-toggle').click();
  await menu.click();
  await heading('宏观流动性风险总览').waitFor();
  const offline = new URL('../a-share-market-dashboard.html#macro-liquidity/L02', import.meta.url);
  await page.goto(offline.href);
  await enter();
  await heading('L02 · 扩张与收缩').waitFor();
  assert.match(await view.innerText(), /离线快照/);
  assert.equal(await refresh.count(), 0);
  await checkMarketRows('L02');
  assert.deepEqual(errors, []);
  console.log('Macro liquidity browser test passed: six dimensions, hash recovery, history, keyboard focus, 1440/390/320px.');
} finally {
  await browser.close();
}
