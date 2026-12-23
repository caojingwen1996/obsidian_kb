import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const browser = await chromium.launch({ executablePath, headless: true });
const server = spawn('python3', ['-B', '-u', '-c', `
from tempfile import TemporaryDirectory
from tests.test_dividend_strategy_api import strategy_server
import sys
with TemporaryDirectory() as directory, strategy_server(directory) as base:
    print(base, flush=True)
    sys.stdin.readline()
`], { cwd: new URL('../', import.meta.url), stdio: ['pipe', 'pipe', 'inherit'] });
try {
  const lines = createInterface({ input: server.stdout });
  const [base] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) });
  const page = await browser.newPage({ viewport: { width: 1560, height: 940 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const url = base + '/';
  const mockPage = (route) =>
    ['api/pendulum-settings','api/pendulum-v2-settings'].includes(route.request().url().slice(url.length)) ? route.continue() :
    route.request().url().split('#')[0] === url
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.fulfill({ status: 503, json: { error: 'offline' } });
  await page.route('**/*', mockPage);
  await page.goto(url);
  await page.locator('#startup-enter').click({ timeout: 75000 });
  const card = page.locator('#pendulum-card');
  const view = page.locator('#pendulum-view');
  const menu = page.locator('[data-view="pendulum-view"]');
  const back = page.locator('#pendulum-back');
  const picker = view.locator('#pendulum-year');
  const prev = view.locator('#pendulum-prev');
  const next = view.locator('#pendulum-next');
  const replay = view.locator('#pendulum-replay');
  const capture = async (element, name) => {
    if (process.env.PENDULUM_CAPTURE_DIR) {
      await element.screenshot({ path: join(process.env.PENDULUM_CAPTURE_DIR, 'pendulum-' + name + '.png') });
    }
  };
  await card.scrollIntoViewIfNeeded();
  assert.match(await card.innerText(), /数据截至 2025 年/);
  await capture(page.locator('.summary-shortcut-grid'), 'overview');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  await page.evaluate(() => {
    window.framesDrawn = [];
    window.longTasks = [];
    new PerformanceObserver((list) => window.longTasks.push(...list.getEntries().map((e) => e.duration))).observe({
      type: 'longtask',
    });
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (this.canvas.closest('#pendulum-view') && args[1] === 0 && args[2] === 0)
        window.framesDrawn.push(performance.now());
      return draw.apply(this, args);
    };
  });
  const frames = () => page.evaluate(() => window.framesDrawn.length);
  // Compare brightness around the two possible bob positions, independent of high-DPI scale.
  const checkSide = async (side) => {
    const difference = await view.locator('#pendulum-current canvas').evaluate((canvas) => {
      const ctx = canvas.getContext('2d');
      const mobile = canvas.width < canvas.height;
      const scale = canvas.width / (mobile ? 760 : 1260);
      const radius = (mobile ? 270 : 337) * scale;
      function brightness(direction) {
        const x = canvas.width / 2 + direction * radius * Math.sin(0.3 * Math.PI);
        const y = 90 * scale + radius * Math.cos(0.3 * Math.PI);
        const r = Math.round(20 * scale);
        const data = ctx.getImageData(x - r, y - r, 2 * r, 2 * r).data;
        return data.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / (12 * r * r);
      }
      return brightness(1) - brightness(-1);
    });
    assert.ok(side * difference > 50, 'bob brightness difference ' + difference);
  };
  const v2Start = await metrics();
  await card.click();
  await view.waitFor();
  await page.waitForTimeout(1720);
  const v2End = await metrics();
  console.log('V2', await page.evaluate(() => {
    const gaps = framesDrawn.slice(1).map((t,i)=>t-framesDrawn[i]).sort((a,b)=>a-b);
    return { frames:framesDrawn.length, p95:gaps[Math.floor(gaps.length*.95)], max:gaps.at(-1), longTasks };
  }), {layout:1000*(v2End.LayoutDuration-v2Start.LayoutDuration),script:1000*(v2End.ScriptDuration-v2Start.ScriptDuration)});
  assert.equal(await page.locator('#p2-year').inputValue(),'2025');
  assert.equal(await page.locator('#p2-result canvas').getAttribute('data-angle'),'54');
  await capture(page,'v2');
  for(const y of [2025,2021,1999,2021,2022]) await page.selectOption('#p2-year',String(y));
  assert.ok(await page.locator('#p2-result canvas').isHidden());
  assert.match(await page.locator('#p2-summary').innerText(), /31\.57 – 39\.57/);
  assert.equal(await page.locator('#p2-evidence [data-id="R01-A08"] [data-label="年度值"]').innerText(), '—');
  assert.equal(await page.locator('#p2-evidence [data-id="R01-A08"] a').count(), 0);
  assert.ok(await page.locator('#p2-evidence .p2-eps-estimate').isHidden());
  await page.selectOption('#p2-year', '2025');
  const checkSourceColumns = async (root) => {
    const headers = await page.locator(root + ' .p2-head').first().locator('span').allTextContents();
    assert.deepEqual(headers.slice(1, 3), ['数据源', '更新频率']);
    const rows = page.locator(root + ' .p2-metric .p2-line');
    assert.equal(await rows.count(), 27);
    assert.equal(await page.locator(root + ' [data-id="E01-A09"]').count(), 0);
    const annualValues = await rows.locator('[data-label="年度值"]').allTextContents();
    assert.equal(annualValues.length, 27);
    assert.ok(annualValues.some(value => value !== '—'));
    for (const value of annualValues) assert.match(value, /^(?:—|-?\d+\.\d{2}(?:%| 倍| 个百分点)(?:阶段值)?)$/);
    const eps = page.locator(root + ' [data-id="R01-A08"]');
    assert.equal(await eps.locator('a').innerText(), '纳斯达克官方月报');
    assert.equal(await eps.locator('a').getAttribute('href'), 'https://www.nasdaq.com/articles/global-indexes/index-monthly-scorecard-february-2026');
    assert.equal(await eps.locator('[data-label="年度值"]').textContent(), '17.20%阶段值');
    assert.match(await eps.innerText(), /已披露 95\/100 家，暂不计分/);
    assert.deepEqual(await eps.locator('[data-label="得分"],[data-label="贡献"]').allTextContents(), ['—','—']);
    await capture(eps, 'nasdaq-'+root.slice(1)+'-'+page.viewportSize().width);
    const growth = page.locator(root + ' [data-id="E01-A08"]');
    assert.equal(await growth.locator('a').first().innerText(), '美股编年史');
    assert.match(await growth.innerText(), /缺少 2025 年末同口径 EPS/);
    assert.equal(await growth.locator('a').first().getAttribute('href'), 'https://historyofmarket.com/zh-cn/nasdaq/ndx-forward-pe/');
    assert.equal(await growth.locator('a').last().getAttribute('href'), 'https://historyofmarket.com/api/ndx/forward-pe.json');
    assert.match(await growth.locator('.p2-eps-estimate').innerText(), /PE 推算 -?\d+\.\d{2}%.*不计入年度得分/s);
    assert.equal(await growth.locator('[data-label="年度值"]').innerText(), '—');
    assert.equal(await growth.locator('[data-label="得分"]').innerText(), '—');
    await capture(growth, 'eps-estimate-'+root.slice(1)+'-'+page.viewportSize().width);
    assert.ok(await rows.evaluateAll(lines => lines.every(line => {
      const [, source, period] = line.children;
      const a = source.getBoundingClientRect(), b = period.getBoundingClientRect();
      return source.dataset.label === '数据源' && period.dataset.label === '更新频率' &&
        a.right < b.left && Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom) &&
        source.scrollWidth <= source.clientWidth && period.scrollWidth <= period.clientWidth;
    })));
    assert.equal(await rows.first().locator('[data-label="数据源"] a').innerText(), 'FRED · GDPC1');
    const frequencies = await rows.locator('[data-label="更新频率"]').allTextContents();
    assert.deepEqual(frequencies, [
      '季度','月度','季度','季度','月度','月度','季度','月度',
      '月度','季度','日度','季度','月度 / 年度','年度',
      '季度','季度','季度','季度','季度','季度','季度','日度',
      '日度','日度','年度','月度','日度',
    ]);
  };
  await checkSourceColumns('#p2-evidence');
  assert.doesNotMatch(await page.locator('#p2-template').getAttribute('href'), /newEstimate|oldEstimate|priorDate|priorTarget/);
  assert.match(await page.locator('#p2-summary').innerText(), /56\.22 – 64\.22/);
  const method = page.locator('#p2-method');
  const formulas = method.locator('.p2-group tbody tr');
  const openMethod = async () => {
    await page.click('#p2-formulas');
    assert.equal(await page.locator('#p2-formulas').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#pendulum-v2 .ps-nav [aria-current="page"]').count(), 1);
    assert.ok(await method.isVisible());
    assert.equal(await page.locator('#p2-controls:visible, #p2-result:visible, #p2-form:visible, #p2-evidence:visible').count(), 0);
    assert.equal(await formulas.count(), 27);
  };
  await openMethod();
  assert.match(await method.innerText(), /当前结果 · V2.0 基准/);
  assert.equal(await method.locator('[data-id="E01-A08"] a').innerText(), 'History of Market (historyofmarket.com)');
  assert.match(await method.locator('.p2-example').innerText(), /66\.67 分.*6\.67 分/s);
  assert.deepEqual(await method.locator('.p2-bands tbody th').allTextContents(), ['75 分','25 分','50 分']);
  assert.equal(await method.locator('.p2-contents button').count(), 9);
  assert.match(await method.innerText(), /低于当年值.*高于当年值.*通胀.*实际利率.*贡献 = 得分 × 权重 ÷ 100.*75 点.*上限 < 分界算弱/s);
  assert.doesNotMatch(await method.innerText(), /undefined|NaN|2[.]775961|2025 年|E01-A09|EPS 预测修正/);
  assert.deepEqual(await method.locator('.p2-group tbody').evaluateAll(groups=>groups.map(g=>g.rows.length)), [8,6,8,5]);
  for (const text of await formulas.locator('td:nth-child(2)').allTextContents()) assert.match(text, /.+ =.+/);
  assert.match(await formulas.first().innerText(), /同比增速 =.*数值越高，得分越高/s);
  for (const width of [1560,1024,390,320]) {
    await page.setViewportSize({width,height:940});
    await page.evaluate(()=>window.scrollTo(0,0));
    await capture(page, 'method-'+width);
    const chapter = method.locator('[data-chapter="权重与贡献"]');
    if (width === 1560) {
      await method.getByRole('button', { name: '权重与贡献' }).press('Enter');
      await method.locator('.p2-contents button[aria-current="location"]').filter({hasText:'权重与贡献'}).waitFor({timeout:3000});
    } else {
      await method.getByLabel('跳转到章节').selectOption({label:'权重与贡献'});
    }
    assert.equal(new URL(page.url()).hash, '#market-pendulum');
    assert.ok(await chapter.evaluate(el => el.querySelector('h3') === document.activeElement && el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().top < 100));
    await capture(page, 'method-example-'+width);
    if (width === 1560) {
      await method.getByRole('button', { name: '市场隐含预期' }).click();
      await method.locator('.p2-contents button[aria-current="location"]').filter({hasText:'市场隐含预期'}).waitFor({timeout:3000});
    }
    await capture(method.locator('.p2-group').first(), 'method-group-'+width);
    assert.ok(await method.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await page.locator('#pendulum-v2 .ps-nav').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.setViewportSize({width:1560,height:940});
  await page.click('#p2-current');
  assert.ok(await method.isHidden());
  assert.equal(await page.inputValue('#p2-year'), '2025');
  assert.equal(await page.locator('#p2-evidence .p2-metric details').count(), 0);
  await page.click('#p2-edit');
  await page.locator('#p2-editor .p2-metric').first().waitFor({timeout:4000});
  assert.equal(await page.locator('#p2-editor .p2-metric').count(),27);
  assert.equal(await page.locator('#p2-editor select').count(),24);
  const rules = page.locator('#p2-rules');
  const resultElements = rules.locator('td[aria-current], .p2-axis, .p2-bar, .p2-map-reading');
  assert.equal(await rules.locator('summary').count(), 0);
  assert.ok(await rules.getByRole('heading', {name:'四象限判断规则'}).isVisible());
  await rules.locator('table').waitFor({timeout:3000});
  assert.deepEqual(await rules.locator('td strong').allTextContents(), ['乐观动摇','乐观强化','悲观强化','悲观修复']);
  assert.equal(await resultElements.count(), 0);
  const ruleText = await rules.innerText();
  await page.selectOption('#p2-year', '2022');
  assert.equal(await rules.innerText(), ruleText);
  assert.equal(await page.locator('#p2-year option:checked').innerText(), '2022 年');
  await page.selectOption('#p2-year', '2025');
  const threshold = axis => rules.getByRole('slider', {name:axis === 'R' ? '经济现实强弱分界' : '经济预期强弱分界'});
  const reality = threshold('R');
  await reality.scrollIntoViewIfNeeded();
  const track = await reality.boundingBox();
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.75, track.y + track.height / 2, {steps:10});
  await page.mouse.up();
  const dragged = Number(await reality.inputValue());
  assert.ok(dragged > 70 && dragged < 80);
  assert.equal(await rules.locator('.p2-cutoff strong').first().innerText(), dragged + ' 分');
  assert.equal(await threshold('E').inputValue(), '50');
  await reality.press('Home');
  assert.equal(await reality.inputValue(), '1');
  await reality.press('ArrowRight');
  assert.equal(await reality.inputValue(), '2');
  await reality.press('End');
  assert.equal(await reality.inputValue(), '99');
  for (const [r,e] of [[50,80],[80,80],[80,50],[50,50]]) {
    await threshold('R').fill(String(r));
    await threshold('E').fill(String(e));
    assert.equal(await resultElements.count(), 0);
    assert.deepEqual(await rules.locator('th[scope="row"] span').allTextContents(), [`≥ ${r} 分`, `< ${r} 分`]);
    assert.deepEqual(await rules.locator('th[scope="col"] span').allTextContents(), [`< ${e} 分`, `≥ ${e} 分`]);
    assert.deepEqual(await rules.locator('.p2-cutoff > span').allTextContents(),
      [r,e].flatMap(n => [`低于 ${n} 分算弱`, `达到 ${n} 分算强`]));
  }
  for(const width of [1560,1024,390,320]) {
    await page.setViewportSize({width,height:940});
    await rules.evaluate(el=>el.scrollIntoView({block:'center'}));
    await capture(rules,'quadrants-'+width);
    assert.ok(await rules.evaluate(el=>el.scrollWidth <= el.clientWidth));
  }
  await page.setViewportSize({width:1560,height:940});
  assert.equal(await page.locator('#p2-editor .p2-metric details').count(), 0);
  const direction = page.locator('#p2-editor [name="R01-A01-rule"]');
  const gdpWeight = page.locator('#p2-editor [name="R01-A01"]');
  await direction.selectOption('-');
  await gdpWeight.fill('12');
  await openMethod();
  assert.match(await method.locator('.ps-error').innerText(), /参数无效.*基准.*合计 60/);
  await page.click('#p2-edit');
  assert.equal(await gdpWeight.inputValue(), '12');
  await page.fill('#p2-editor [name="R01-A02"]','6');
  await threshold('E').fill('55');
  await openMethod();
  assert.match(await method.innerText(), /实验方案 · 未保存.*经济预期达到 55 分/s);
  assert.match(await method.locator('.p2-example').innerText(), /33\.33 分.*4\.00 分/s);
  assert.match(await formulas.first().innerText(), /数值越低，得分越高.*12 点/s);
  await page.click('#p2-current');
  await openMethod();
  assert.match(await method.innerText(), /V2.0 基准.*经济预期达到 50 分/s);
  await page.click('#p2-edit');
  assert.equal(await direction.inputValue(), '-');
  assert.equal(await threshold('E').inputValue(), '55');
  await page.click('#p2-defaults');
  await page.fill('#p2-form [name="E"]','55');
  assert.equal(await resultElements.count(),0);
  assert.equal(await rules.locator('th[scope="col"] span').last().innerText(), '≥ 55 分');
  assert.ok(await rules.locator('table').isVisible());
  await page.click('#p2-save');
  await page.locator('#p2-status').filter({hasText:'已保存'}).waitFor({timeout:5000});
  for(const width of [1560,1024,390,320]) {
    await page.setViewportSize({width,height:940});
    await page.evaluate(()=>window.scrollTo(0,0));
    await checkSourceColumns('#p2-editor');
    await capture(page,'v2-edit-'+width);
    await capture(page.locator('#p2-editor .p2-metric').first(), 'v2-columns-'+width);
    assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth),'V2 overflow '+width);
  }
  await page.setViewportSize({width:1560,height:940});
  await page.evaluate(()=>{window.framesDrawn=[];window.longTasks=[];});
  const start = await metrics();
  await page.selectOption('#pendulum-model','v1');
  assert.equal(await menu.getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('#page-title').innerText(), '市场心理钟摆');
  assert.ok(await back.isVisible());
  assert.ok(await page.locator('#market-summary').isHidden());
  assert.equal(new URL(page.url()).hash, '#market-pendulum');
  assert.equal(await picker.inputValue(), '2025');
  assert.ok(await next.isDisabled());
  assert.ok(await view.locator('#pendulum-mode').isVisible());
  await page.waitForTimeout(1800);
  const end = await metrics();
  const { times, longTasks } = await page.evaluate(() => ({ times: window.framesDrawn, longTasks: window.longTasks }));
  const intervals = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b);
  console.log(browser.version(), {
    frames: times.length,
    p95: intervals[Math.floor(intervals.length * 0.95)],
    max: intervals.at(-1),
    longTasks,
    scriptMs: 1000 * (end.ScriptDuration - start.ScriptDuration),
    layoutMs: 1000 * (end.LayoutDuration - start.LayoutDuration),
  });
  assert.ok(times.length > 2);
  await checkSide(1);
  await capture(page, 'navigation');
  await capture(view, 'desktop');
  assert.equal(await view.locator('.ps-score strong').innerText(), '84.0');
  assert.equal(await view.locator('.ps-indicator').count(), 6);
  const sentiment = ['越高越乐观', '越低越乐观', '越低越乐观', '越高越乐观', '越高越乐观', '越高越乐观'];
  const readings = await view.locator('.ps-indicator summary > :nth-child(3)').allTextContents();
  assert.deepEqual(readings.map(value => value.split(' · ')[0]), sentiment);
  const years = view.locator('#pendulum-v1 .ps-years button');
  assert.equal(await years.count(), 27);
  assert.equal(await years.first().getAttribute('data-year'), '1999');
  assert.equal(await years.last().getAttribute('data-year'), '2025');
  assert.equal(await picker.locator('option').last().getAttribute('value'), '1999');
  await capture(view.locator('#pendulum-history'), 'history');
  await years.first().click();
  assert.equal(await picker.inputValue(), '1999');
  assert.ok(await prev.isDisabled());
  assert.ok(await view.locator('#pendulum-current canvas').isHidden());
  assert.match(await view.locator('#pendulum-result').innerText(), /1984–1996/);
  assert.equal(await view.locator('.ps-indicator summary b').count(), 6);
  assert.ok((await view.locator('.ps-indicator summary b').allTextContents()).every((v) => v !== '—'));
  await capture(view, '1999');
  await next.click();
  assert.equal(await picker.inputValue(), '2000');
  await picker.selectOption('2025');
  await page.waitForTimeout(1800);
  const settled = await frames();
  await view.locator('.ps-indicator summary').nth(4).click();
  await view.locator('.ps-indicator[open] .ps-evidence').waitFor({ timeout: 3000 });
  assert.match(await view.locator('.ps-indicator[open]').innerText(), /1225597/);
  assert.equal(await view.locator('.ps-indicator[open] .ps-observations span').count(), 16);
  await view.locator('.ps-indicator summary').nth(4).click();
  await prev.click();
  assert.equal(await frames(), settled);
  assert.match(await view.locator('#pendulum-result').innerText(), /延续乐观/);
  await page.waitForTimeout(200);
  for (const year of ['2022', '2024', '2025', '2012', '2025', '2012']) await picker.selectOption(year);
  assert.ok(await prev.isEnabled());
  await page.waitForTimeout(1800);
  await checkSide(-1);
  await next.click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await replay.waitFor({ state: 'hidden' });
  await checkSide(1);
  await picker.selectOption('2012');
  await checkSide(-1);
  const stopped = await frames();
  await page.waitForTimeout(200);
  assert.equal(await frames(), stopped);
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await page.waitForTimeout(150);
    assert.ok(
      await view.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth),
    );
    await checkSide(-1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, 'navigation-' + width);
    await capture(view, String(width));
    await view.locator('.ps-indicator summary').first().click();
    await capture(view, String(width) + '-details');
    assert.ok(await view.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await view.locator('.ps-indicator summary').first().click();
    await picker.selectOption('1999');
    assert.ok(await view.locator('#pendulum-current canvas').isHidden());
    assert.ok(await view.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (width === 390) await capture(view.locator('#pendulum-history'), 'history-mobile');
    await picker.selectOption('2012');
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await back.click();
  await view.waitFor({ state: 'hidden' });
  assert.ok(await card.evaluate((el) => el.ownerDocument.activeElement === el));
  await capture(card, 'card');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await card.scrollIntoViewIfNeeded();
  const originalTop = await page.evaluate(() => window.scrollY);
  await card.press('Enter');
  await page.selectOption('#pendulum-model','v1');
  await view.waitFor();
  assert.equal(await picker.inputValue(), '2025');
  await replay.click();
  await back.click();
  await view.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.scrollY), originalTop);
  const closed = await frames();
  await page.waitForTimeout(250);
  assert.equal(await frames(), closed);

  await page.locator('#nav-toggle').click();
  await menu.click();
  await view.waitFor();
  assert.equal(await page.locator('#nav-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await menu.getAttribute('aria-current'), 'page');
  await page.setViewportSize({ width: 1560, height: 940 });
  await page.reload();
  await page.locator('#startup-enter').click({ timeout: 75000 });
  await view.waitFor();
  assert.equal(await menu.getAttribute('aria-current'), 'page');
  const lab = page.locator('#pendulum-lab');
  const openLab = async (tab) => {
    await tab.selectOption('#pendulum-model','v1');
    await tab.locator('#pendulum-lab-tab').click();
    await tab.locator('#pendulum-comparison tbody tr').first().waitFor({ timeout: 5000 });
  };
  await page.click('#p2-edit');
  await page.locator('#p2-editor .p2-metric').first().waitFor();
  assert.equal(await page.inputValue('#p2-form [name="E"]'),'55');
  assert.equal(await rules.locator('.p2-cutoff strong').last().innerText(), '55 分');
  await page.fill('#p2-form [name="R01-A01"]','12');
  await page.click('#p2-form [type="submit"]');
  assert.match(await page.innerText('#p2-status'),/合计 60/);
  await page.click('#p2-defaults');
  assert.equal(await rules.locator('.p2-cutoff strong').last().innerText(), '50 分');
  await page.selectOption('#p2-form [name="mode"]','vintage');
  assert.ok(await page.locator('#p2-editor .p2-eps-estimate').isHidden());
  await page.click('#p2-form [type="submit"]');
  assert.equal(await page.locator('#p2-report tbody tr').count(),27);
  assert.match(await page.locator('#p2-report tbody tr').first().innerText(),/数据不足/);
  await openLab(page);
  assert.equal(await lab.locator('tbody tr').count(), 27);
  assert.match(await lab.locator('tbody tr').first().innerText(), /84.0 乐观/);
  assert.ok(await picker.isHidden());
  assert.deepEqual(await lab.locator('#pendulum-weights option:checked').allTextContents(), sentiment);
  const checkStackedLayout = async () => {
    const params = await lab.locator('#pendulum-form').boundingBox();
    const report = await lab.locator('.ps-report').boundingBox();
    const area = await lab.boundingBox();
    assert.ok(report.y >= params.y + params.height, '历年对照应位于实验参数下方');
    for (const block of [params, report]) {
      assert.equal(block.x, area.x);
      assert.equal(block.width, area.width);
    }
    assert.ok(await lab.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  };
  await checkStackedLayout();
  await capture(page, 'lab');
  const windowSize = lab.locator('[name="windowSize"]');
  const info = lab.locator('.ps-source-info');
  assert.equal(await lab.locator('#pendulum-sources').count(), 0);
  assert.deepEqual(await lab.locator('.ps-source-head span:visible').allTextContents(), ['数据源', '更新频率与年度取值']);
  assert.equal(await lab.locator('.ps-source-info:visible').count(), 6);
  assert.equal(await info.locator('a[href^="https://"]').count(), 8);
  assert.match(await info.nth(3).innerText(), /季度，取第四季度末/);
  assert.match(await info.nth(4).innerText(), /FINRA.*月度.*世界银行.*年度/s);
  assert.match(await lab.locator('#pendulum-checked').textContent(), /最近检查（北京时间）/);
  await windowSize.fill('10');
  assert.ok(await info.first().isVisible());
  assert.equal(await windowSize.inputValue(), '10');
  assert.equal(await lab.locator('tbody tr').count(), 0);
  await lab.locator('[name="weightP01"]').fill('10');
  await page.locator('#pendulum-run').click();
  assert.match(await page.locator('#pendulum-error').innerText(), /100%/);
  await lab.locator('[name="weightP02"]').fill('30');
  await lab.getByRole('combobox', { name: '周期调整市盈率与市场情绪的关系' }).selectOption({ label: '越低越乐观' });
  assert.equal(await lab.locator('[name="signP01"]').inputValue(), '-1');
  await page.locator('#pendulum-run').click();
  assert.match(await page.locator('#pendulum-stats').innerText(), /19 \/ 27/);
  await page.locator('#pendulum-save').click();
  await page.getByText('实验方案已保存到项目 · 版本 1').waitFor({ timeout: 4000 });
  await page.locator('#pendulum-current-tab').click();
  assert.equal(await view.locator('.ps-score strong').innerText(), '84.0');
  await page.reload();
  await page.locator('#startup-enter').click({ timeout: 75000 });
  await openLab(page);
  assert.equal(await windowSize.inputValue(), '10');
  assert.equal(await lab.locator('[name="signP01"] option:checked').textContent(), '越低越乐观');
  await lab.locator('[name="mode"]').selectOption('vintage');
  await page.locator('#pendulum-run').click();
  assert.match(await page.locator('#pendulum-stats').innerText(), /1 \/ 27/);
  await page.locator('#pendulum-defaults').click();
  assert.equal(await windowSize.inputValue(), '15');
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkStackedLayout();
    await capture(page, 'lab-' + width);
    assert.equal(await lab.locator('.ps-source-info:visible a:visible').count(), 8);
    await capture(lab.locator('#pendulum-weights'), 'sources-' + width);
    if (width === 1024 || width === 320) {
      await page.locator('#pendulum-run').click();
      assert.ok(await page.locator('#pendulum-report-title').evaluate(el => el.getBoundingClientRect().top < innerHeight / 2));
      await capture(page, 'lab-table-' + width);
    }
  }
  const fresh = await browser.newPage({ reducedMotion: 'reduce' });
  await fresh.route('**/*', mockPage);
  await fresh.goto(url + '#market-pendulum');
  await fresh.locator('#startup-enter').click({ timeout: 75000 });
  await fresh.click('#p2-edit');
  await fresh.locator('#p2-editor .p2-metric').first().waitFor();
  assert.equal(await fresh.inputValue('#p2-form [name="E"]'),'55');
  await fresh.route('**/api/pendulum-v2-settings', route=>route.fulfill({status:500,json:{error:'模拟失败'}}));
  await fresh.fill('#p2-form [name="E"]','56');
  await fresh.click('#p2-save');
  await fresh.locator('#p2-status').filter({hasText:'未保存'}).waitFor({timeout:3000});
  assert.ok(await fresh.evaluate(()=>[localStorage,sessionStorage].every(store=>!Object.values(store).some(x=>x.includes('US_MARKET_PENDULUM_V2_0')))));
  await openLab(fresh);
  assert.equal(await fresh.locator('[name="windowSize"]').inputValue(), '10');
  await fresh.route('**/api/pendulum-settings', route => route.fulfill({ status: 500, json: { error: '模拟写入失败' } }));
  await fresh.locator('[name="windowSize"]').fill('7');
  await fresh.locator('#pendulum-save').click();
  await fresh.getByText(/未保存.*模拟写入失败/).waitFor({ timeout: 3000 });
  assert.ok(await fresh.evaluate(() => [localStorage, sessionStorage].every(storage =>
    !Object.values(storage).some(value => value.includes('PENDULUM_EXPERIMENT_V1')))));
  await fresh.close();
  await page.setViewportSize({ width: 1560, height: 940 });
  await page.locator('[data-view="market-summary"]').click();
  assert.ok(await back.isHidden());
  assert.equal(new URL(page.url()).hash, '');
  await menu.click();
  await view.waitFor();
  await page.locator('[data-view="macro-liquidity-risk"]').click();
  assert.notEqual(new URL(page.url()).hash, '#market-pendulum');
  assert.ok(await view.isHidden());
  await menu.click();
  await back.click();
  assert.ok(await card.isVisible());

  // Mount the same modules in an isolated document to exercise synthetic snapshots and failed refreshes.
  const fixture = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 390, height: 750 } });
  fixture.on('pageerror', (e) => errors.push(e.message));
  await fixture.route('**/*', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body:
          html.split('<body')[0] +
          '<body>' +
          html.match(/<button [^>]*id="pendulum-card"[\s\S]*?<\/button>/)[0] +
          '<section class="view pendulum-page panel" id="pendulum-view">' +
          html.split('<div id="pendulum-v1" hidden>')[1].split('<section class="view liquidity-page"')[0],
      });
    if (
      ![
        '/startup-checks.mjs',
        '/market-pendulum.mjs',
        '/pendulum.mjs', '/pendulum-v2.mjs', '/pendulum-v2-view.mjs',
        '/pendulum-strategy.mjs',
        '/pendulum-data.mjs',
        '/pendulum-backtest.mjs',
        '/motion.mjs',
      ].includes(path)
    )
      return route.abort();
    return route.fulfill({
      contentType: 'text/javascript',
      body: await readFile(new URL('../src' + path, import.meta.url), 'utf8'),
    });
  });
  await fixture.goto(url);
  await fixture.evaluate(async () => {
    const { initLegacyPendulum:initMarketPendulum } = await import('/market-pendulum.mjs');
    const { PENDULUM_FIELDS, pendulumTarget } = await import('/pendulum-strategy.mjs');
    const target = pendulumTarget(new Date().toISOString());
    const observations = [];
    for (let k = 1; k <= 16; k++) {
      const year = target - 16 + k;
      const values =
        k === 16
          ? [24, 2.35, 0.8, 33, 2.15, 29]
          : [10 + k, 2 + k / 10, (3 + k) / 10, 20 + k, (10 + k) / 10, 10 + 2 * k];
      PENDULUM_FIELDS.forEach((f, i) =>
        observations.push({
          indicatorId: f.id,
          year,
          value: String(values[i]),
          source: 'fixture',
          sourcePeriod: year + f.period,
          unit: f.unit,
          sourceRef: 'fixture',
          availableAt: '2026-01-01T08:00:00Z',
          availabilityBasis: 'PUBLISHED',
          revision: 1,
        }),
      );
    }
    window.sample = { observations, checkedAt: new Date().toISOString() };
    window.ctl = initMarketPendulum(document, null, async () => window.sample);
    document.getElementById('pendulum-card').onclick = () => {
      document.getElementById('pendulum-view').classList.add('is-active');
      window.ctl.setActive(true);
    };
  });
  const entry = fixture.locator('#pendulum-card');
  assert.match(await entry.innerText(), /暂无有效年度结论/);
  await fixture.evaluate(() => window.ctl.refresh(true));
  await entry.click();
  assert.equal(await fixture.locator('.ps-score strong').innerText(), '78.0');
  assert.ok(
    await fixture.locator('[data-state="OPTIMISTIC"].ps-score, #pendulum-result[data-state="OPTIMISTIC"]').count(),
  );
  assert.ok(await fixture.locator('canvas').isVisible());
  assert.ok(await fixture.locator('#pendulum-view').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await fixture.evaluate(async () => {
    window.sample = null;
    await window.ctl.refresh(true);
  });
  assert.match(await fixture.locator('#pendulum-warning').innerText(), /服务读取失败/);
  assert.equal(await fixture.locator('.ps-score strong').innerText(), '78.0');
  await fixture.selectOption('#pendulum-year', '2022');
  assert.ok(await fixture.locator('canvas').isHidden());
  assert.equal(await fixture.locator('.ps-score').count(), 0);
  assert.ok((await fixture.locator('.ps-error').count()) > 0);
  await fixture.locator('#pendulum-current .pendulum-tools summary').click();
  await fixture.locator('#pendulum-asof').fill('2000-06-01T12:00');
  await fixture.locator('#pendulum-query').click();
  assert.equal(await fixture.locator('#pendulum-mode').innerText(), '历史时点');
  assert.equal(await fixture.locator('#pendulum-year').inputValue(), '1999');
  assert.equal(await fixture.locator('.ps-score').count(), 0);
  await fixture.locator('#pendulum-reset').click();
  assert.equal(await fixture.locator('.ps-score strong').innerText(), '78.0');
  const csv =
    'indicatorId,year,value,unit,source,sourcePeriod,availableAt,availabilityBasis,revision,sourceRef,withdrawn\nP06,2025,,PERCENT,Test,2025,,FIRST_SEEN,2,table9,true';
  await fixture
    .locator('#pendulum-file')
    .setInputFiles({ name: 'update.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await fixture.locator('#pendulum-clear').waitFor({ timeout: 3000 });
  assert.ok(await fixture.locator('canvas').isHidden());
  assert.match(await fixture.locator('#pendulum-indicators').innerText(), /已撤回/);
  fixture.once('dialog', (d) => d.accept());
  await fixture.locator('#pendulum-clear').click();
  assert.equal(await fixture.locator('.ps-score strong').innerText(), '78.0');
  const angles=await fixture.evaluate(async()=>{
    const {createPendulum}=await import('/pendulum.mjs');
    const {P2_STATES}=await import('/pendulum-v2.mjs');
    const canvas=document.createElement('canvas');
    canvas.style.width='340px';
    document.body.prepend(canvas);
    const dial=createPendulum(canvas);
    const positions=Object.keys(P2_STATES).map(key=>{
      dial.show(key);
      return Number(canvas.dataset.angle);
    });
    dial.destroy();
    return positions;
  });
  assert.deepEqual(angles,[54,-18,-54,18]);
  assert.deepEqual(errors, []);
  console.log('Pendulum browser checks passed');
} finally {
  server.stdin.end();
  await browser.close();
}
