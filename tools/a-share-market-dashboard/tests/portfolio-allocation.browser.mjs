import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || 'playwright'
);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html = await readFile(
  new URL('../a-share-market-dashboard.html', import.meta.url),
  'utf8',
);
const browser = await chromium.launch({ executablePath, headless: true });
const fixture = await mkdtemp(join(tmpdir(), 'portfolio-allocation-'));
const dashboard = join(fixture, 'tools', 'dashboard', 'index.html');
const configPath = join(fixture, 'tools', 'dashboard', 'data', 'portfolio-allocation.json');
const readConfig = async () => JSON.parse(await readFile(configPath, 'utf8'));
const balances = async () => (await readConfig()).accounts.map(({ strategies, ...account }) => {
  if (!strategies) return { ...account, investment: 0 };
  const holdings = strategies.flatMap(strategy => strategy.holdings);
  return {
    ...account,
    cash: strategies.reduce((sum, strategy) => sum + strategy.cash, 0),
    investment: strategies[0].unlistedInvestment + holdings.reduce((sum, holding) => sum + holding.amount, 0),
    holdings,
  };
});
const server = spawn('python3', ['-B', '-u', '-c',
  'import sys; from scripts.local_proxy import create_server; s=create_server(port=0,dashboard_path=sys.argv[1]); print(s.server_port); s.serve_forever()',
  dashboard], { cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] });
const closed = once(server, 'exit');
const lines = createInterface({ input: server.stdout });
try {
  const port = await Promise.race([
    once(lines, 'line').then(([line]) => Number(line)),
    closed.then(() => { throw new Error('仓位测试服务启动失败'); }),
  ]);
  const base = 'http://127.0.0.1:' + port;
  const endpoint = base + '/api/portfolio-allocation';
  let failNextSave = false;
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === endpoint) {
      if (failNextSave && route.request().method() === 'POST') {
        failNextSave = false;
        return route.fulfill({status:503, json:{error:'写入失败'}});
      }
      return route.continue();
    }
    return new URL(url).pathname === '/'
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.fulfill({ status: 503, json: { error: 'offline fixture' } });
  });
  await page.goto(base + '/');
  const enter = page.locator('#startup-enter');
  await enter.click({ timeout: 75000 });
  await page.locator('[data-tree-domain="personal"]').click();
  const menu = page.locator('[data-view="portfolio-allocation"]');
  // Old browser records predate style tags and store the original display names.
  await page.evaluate(() => {
    const accounts = [
      {name:'进取账户',investment:280000,cash:70000,target:30,cashTarget:25},
      {name:'稳健账户',investment:210000,cash:90000,target:35,cashTarget:30},
      {name:'防守账户',investment:119900,cash:80100,target:20,cashTarget:37},
      {name:'公共现金储备',investment:0,cash:150000,target:15,cashTarget:100},
    ];
    localStorage.setItem('a-share-market-dashboard:portfolio-allocation:v1',JSON.stringify({accounts,tolerance:4}));
  });
  await menu.click();
  const view = page.locator('#portfolio-allocation');
  const field = (selector) => view.locator(selector);
  const settled = () => page.waitForFunction(() =>
    document.querySelector('#portfolio-allocation-host')?.shadowRoot?.querySelector('.shell').inert === false);
  async function clickAndSettle(button) {
    await button.click();
    await settled();
  }
  await field('#cur0').waitFor();
  assert.match(await field('#storageState').innerText(), /已将浏览器里的仓位导入/);
  const records = field('#historyList details');
  assert.equal(await records.count(), 0);
  assert.ok(await field('#historyEmpty').isVisible());
  assert.ok(await field('#rebalance + #rebalanceHistory').isVisible());
  assert.equal(await field('#distribution, a[href="#distribution"]').count(), 0);
  assert.equal(await field('#overview, .kpis, nav a[href="#overview"]').count(), 0);
  assert.ok(await field('nav + #allocation').isVisible());
  await field('nav a[href="#allocation"]').press('Enter');
  assert.ok(await field('#allocation').evaluate(el => el.getRootNode().activeElement === el));
  assert.equal(await field('.allocation-chart .section-heading > h2').count(), 1);
  assert.deepEqual(await field('.allocation-chart-grid figure.panel > figcaption:first-child').allTextContents(),
    ['按功能分布', '按风险分布']);
  assert.equal(await field('.allocation-chart .panel h2').count(), 0);
  assert.equal(await field('#accounts #edit').count(), 1);
  assert.equal(await view.getByRole('button', {name:'编辑资产', exact:true}).count(), 1);
  const accountLegend = field('#accountAllocationChart tbody tr');
  const riskLegend = field('#riskAllocationChart tbody tr');
  assert.equal(await field('.allocation-chart select').count(), 0);
  assert.equal(await field('#allocation-chart-title').innerText(), '金融账户资产分布');
  assert.deepEqual(await accountLegend.locator('span:first-child').allTextContents(),
    ['投资账户', '现金流账户', '现金储备账户', '交易账户']);
  assert.deepEqual(await riskLegend.locator('span:first-child').allTextContents(), ['进取', '稳健', '防守']);
  assert.match(await accountLegend.first().textContent(), /投资账户35万元41\.2%/);
  assert.match(await riskLegend.last().textContent(), /防守20万元23\.5%/);
  assert.deepEqual(await field('#targetBody tr strong').allTextContents(),
    ['投资账户', '现金流账户', '现金储备账户', '交易账户']);
  assert.equal(await field('[data-target="4"]').count(), 0);
  assert.match(await field('#targetTotal').innerText(), /全部账户目标比例 100\.0%（含生活账户 15\.0%）/);
  const rings = field('.allocation-ring');
  assert.equal(await rings.count(), 2);
  for (const ring of await rings.all()) {
    assert.ok(await ring.isVisible());
    assert.equal(await ring.locator('strong').innerText(), '85万元');
    assert.ok(await ring.evaluate(el => getComputedStyle(el).backgroundImage.includes('conic-gradient')));
  }
  const totalAssets = async () => (await balances()).reduce((sum, account) =>
    sum + account.cash + account.investment, 0);
  assert.equal(await totalAssets(), 1000000);
  assert.equal(await page.locator('#page-title').innerText(), '仓位管理');
  const names = ['投资账户', '现金流账户', '现金储备账户', '交易账户'];
  assert.equal(await field('#accounts').getByText('生活账户', { exact: true }).count(), 0);
  const tags = field('.account-style');
  assert.deepEqual(await field('.account-top h3').allTextContents(), names);
  assert.deepEqual(await field('#from option').allTextContents(), [...names, '生活账户']);
  assert.deepEqual(await tags.allTextContents(), ['进取', '稳健', '防守', '进取']);
  await view.getByRole('button', {name:'编辑持仓 · 交易账户',exact:true}).click();
  await field('#holdingStrategyMode').check();
  const unassigned = field('#holdingStrategies [data-strategy="0"]');
  assert.equal(await unassigned.count(), 0);
  assert.ok(await field('#emptyHoldingStrategies').isVisible());
  await field('#addStrategyHolding').click();
  const strategyEditor = field('#strategyEditor');
  await strategyEditor.getByLabel('标的名称').fill('待建仓标的');
  assert.equal(await strategyEditor.getByLabel('归属策略').inputValue(), '0');
  await strategyEditor.getByRole('button', {name:'确认',exact:true}).click();
  assert.ok(await unassigned.isVisible(), 'A zero-value holding remains visible in the group');
  await unassigned.getByRole('button', {name:/编辑/}).click();
  await strategyEditor.getByRole('button', {name:'移除标的',exact:true}).click();
  assert.equal(await unassigned.count(), 0);
  assert.ok(await field('#addStrategyHolding').evaluate(el => el.getRootNode().activeElement === el));
  await field('#cancelHoldings').click();
  await field('#edit').click();
  assert.equal(await field('#cash2').inputValue(), '8.01');
  assert.deepEqual(await field('#modal thead th').allTextContents(),
    ['账户', '风格标签', '投资市值（万元）', '待归属现金（万元）']);
  assert.equal(await field('#editBody tr:first-child td').count(), 4);
  assert.doesNotMatch(await field('#accountCards').textContent(), /目标现金|现金不足|现金超配/);
  assert.deepEqual((await field('#editBody tr td:first-child').allTextContents()).map(name => name.trim()), names);
  assert.equal(await field('#inv3').inputValue(), '0');
  assert.equal(await field('#cash3').inputValue(), '0');
  assert.ok(await field('#inv3').isEnabled());
  await field('#style1').selectOption('进取');
  await field('#cancel').click();
  assert.equal(await tags.nth(1).innerText(), '稳健');
  assert.equal(await field('#act0 .warn').innerText(), '超配 · 35%');
  assert.equal(await field('#act1 .low').innerText(), '低配 · 30%');
  assert.equal(await field('#act2 .ok').innerText(), '正常 · 20%');
  const target = field('[data-target="0"]');
  await target.fill('29');
  assert.ok(await field('#apply').isDisabled());
  await target.fill('30');
  await target.press('Tab');
  assert.equal(await field('#transferLimit').innerText(), '可用现金 7万元');
  await field('#transferRange').fill('1.2345');
  assert.equal(await field('#transferAmount').inputValue(), '1.2345');
  await field('#transferAmount').fill('7.0001');
  assert.ok(await field('#apply').isDisabled());
  await field('#targetTransfer').click();
  assert.equal(await field('#transferAmount').inputValue(), '5');
  assert.equal(await records.count(), 0);
  failNextSave = true;
  await clickAndSettle(field('#apply'));
  assert.match(await field('#simError').innerText(), /保存失败/);
  assert.equal(await records.count(), 0);
  assert.equal(await field('#cur0').innerText(), '35万元');
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), 1000000);
  assert.equal(await field('#cur0').innerText(), '30万元');
  assert.equal(await records.count(), 1);
  assert.ok(await field('#historyEmpty').isHidden());
  assert.ok(await field('#apply').isDisabled());
  const firstTransfer = records.last();
  assert.match(await firstTransfer.locator('summary').textContent(), /投资账户 → 现金流账户5万元/);
  assert.ok(Date.parse(await firstTransfer.locator('time').getAttribute('datetime')));
  await firstTransfer.locator('summary').press('Enter');
  const firstRow = firstTransfer.locator('tbody tr').first();
  assert.ok(await firstRow.isVisible());
  const firstSnapshot = ['投资账户', '−5万元', '35.0%', '30.0%', '30.0%'];
  assert.deepEqual(await firstRow.locator('td').allTextContents(), firstSnapshot);
  await field('#to').selectOption({label:'交易账户'});
  await field('#transferAmount').fill('0.1');
  await clickAndSettle(field('#apply'));
  assert.equal(await field('#cur3').innerText(), '0.1万元');
  assert.equal(await field('#act0 .ok').innerText(), '正常 · 29.9%');
  assert.equal((await balances())[4].cash, 150000);
  assert.match(await riskLegend.first().textContent(), /进取30万元35\.3%/);
  await field('#to').selectOption({label:'生活账户'});
  await field('#transferAmount').fill('1');
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), 1000000);
  assert.equal((await balances())[4].cash, 160000);
  assert.deepEqual(await rings.locator('strong').allTextContents(), ['84万元', '84万元']);
  assert.match(await riskLegend.first().textContent(), /进取29万元34\.5%/);
  assert.match(await accountLegend.first().textContent(), /投资账户28.9万元34\.4%/);
  await field('#incrementTab').click();
  assert.equal(await field('#incrementControls button, #incrementControls .note').count(), 0);
  const recipient = view.getByLabel('入账账户', { exact: true });
  assert.deepEqual(await recipient.locator('option:not([disabled])').allTextContents(), names);
  assert.ok(await field('#apply').isDisabled());
  const previewChanges = field('#preview tbody td:nth-child(2)');
  for (const [i, name] of names.entries()) {
    await recipient.selectOption({ label: name });
    assert.deepEqual(await previewChanges.allTextContents(),
      [...names, '生活账户'].map((_, index) => index === i ? '+20万元' : '—'));
  }
  await recipient.selectOption({label:'现金流账户'});
  await field('#addedRange').fill('0.0001');
  assert.equal(await field('#previewTotal').innerText(), '100.0001万元');
  await field('#addedAmount').fill('0.1001');
  const changes = await previewChanges.allTextContents();
  assert.deepEqual(changes, ['—', '+0.1001万元', '—', '—', '—']);
  const beforeDeposit = await balances();
  assert.equal(await totalAssets(), 1000000);
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), 1001001);
  assert.deepEqual(await balances(), beforeDeposit.map(account =>
    account.name === '现金流账户' ? { ...account, cash: account.cash + 1001 } : account));
  assert.equal(await records.count(), 4);
  assert.match(await records.first().locator('summary').textContent(), /增量入账 → 现金流账户0\.1001万元/);
  assert.deepEqual(await records.first().locator('tbody td:nth-child(2)').allTextContents(), changes);
  assert.equal(await field('#deviation, #tolerance, nav a[href="#deviation"]').count(), 0);
  assert.ok(await field('#accounts + #rebalance').isVisible());
  await field('#edit').click();
  await field('#cash0').fill('-1');
  await clickAndSettle(field('#save'));
  assert.ok(await field('#editError').innerText());
  await field('#cancel').click();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const [accountBox, riskBox] = await field('.allocation-chart-grid figure').evaluateAll(
      figures => figures.map(figure => figure.getBoundingClientRect().toJSON()),
    );
    if (width === 1440) {
      assert.equal(accountBox.top, riskBox.top);
      assert.ok(accountBox.right <= riskBox.left);
    } else {
      assert.ok(accountBox.bottom <= riskBox.top);
    }
    assert.ok(
      await field('.shell').evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1,
      ),
      'page overflow at ' + width,
    );
    await field('#edit').click();
    assert.ok(
      await field('#modal').evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1,
      ),
    );
    await field('#close').press('Escape');
  }
  await field('#edit').click();
  await field('#style0').selectOption('防守');
  await field('#style2').selectOption('稳健');
  await field('#style3').selectOption('稳健');
  await field('#inv3').fill('0.25');
  const poolBeforeEdit = (await balances())[4].cash;
  await field('#cash0').fill('1.2345');
  await clickAndSettle(field('#save'));
  assert.match(await riskLegend.first().textContent(), /进取0万元0.0%/);
  assert.match(await accountLegend.nth(3).textContent(), /交易账户0.35万元/);
  const savedAccounts = await balances();
  assert.ok(savedAccounts.every(account => !Object.hasOwn(account, 'cashTarget')));
  assert.equal(savedAccounts[0].cash, 12345);
  assert.equal(savedAccounts[3].investment, 2500);
  const edited = await totalAssets();
  await page.reload();
  await enter.click({ timeout: 75000 });
  await field('#cur0').waitFor();
  assert.equal(await totalAssets(), edited);
  assert.deepEqual(await records.locator('summary strong').allTextContents(), [
    '增量入账 → 现金流账户', '投资账户 → 生活账户', '投资账户 → 交易账户', '投资账户 → 现金流账户',
  ]);
  assert.deepEqual(await firstRow.locator('td').allTextContents(), firstSnapshot);
  assert.equal((await balances())[4].cash, poolBeforeEdit);
  assert.equal(await field('#cur3').innerText(), '0.35万元');
  assert.deepEqual(await tags.allTextContents(), ['防守', '稳健', '稳健', '稳健']);
  assert.equal((await readConfig()).tolerance, 4);
  assert.equal(await view.getByRole('button', { name: '恢复示例' }).count(), 0);
  assert.equal(await field('#storageState').innerText(), '已读取本机仓位 JSON 文件');
  await page.setViewportSize({ width: 1440, height: 900 });
  await field('#mixTab').click();
  assert.deepEqual(await field('#mixAccount option').allTextContents(), names);
  await field('#mixAccount').selectOption({label:'交易账户'});
  assert.ok(await field('#apply').isDisabled());
  const original = await balances();
  await field('#mixAmount').fill('0.3501');
  assert.ok(await field('#apply').isDisabled());
  await field('#mixRange').fill('20');
  assert.equal(await field('#mixAmount').inputValue(), '0.07');
  assert.match(await field('#preview').innerText(), /投资转回现金 0.18万元/);
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), edited);
  assert.deepEqual(await balances(), original.map(a => a.name === '交易账户'
    ? { ...a, investment: 700, cash: 2800 } : a));
  assert.ok(await field('#apply').isDisabled());
  await field('#mixAmount').fill('0.2501');
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), edited);
  assert.equal((await balances())[3].cash, 999);
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  assert.equal(await records.count(), 6);
  assert.match(await records.first().locator('summary').textContent(), /交易账户 · 现金转投资0.1801万元/);
  await records.first().locator('summary').click();
  assert.deepEqual(await records.first().locator('tbody tr').last().locator('td').allTextContents(),
    ['现金储备', '0.28万元', '0.0999万元', '−0.1801万元']);
  assert.match(await records.nth(1).locator('summary').textContent(), /交易账户 · 投资转现金0.18万元/);
  await field('#mixTab').click();
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await field('#rebalance').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const editHoldings = view.getByRole('button', { name: '编辑持仓 · 投资账户', exact: true });
  const holdingDialog = field('#holdingDialog');
  const strategyMode = holdingDialog.getByRole('switch', { name: '启用策略' });
  const editor = field('#strategyEditor');
  const confirm = editor.getByRole('button', { name: '确认', exact: true });
  const saveHoldings = holdingDialog.getByRole('button', { name: '保存', exact: true });
  const group = index => holdingDialog.locator('[data-strategy="' + index + '"]');
  const action = (index, name) => group(index).locator('[data-action="' + name + '"]').first().click();
  const addPlan = async name => {
    await field('#addStrategy').click();
    assert.equal(await editor.locator('[name=cash]').count(), 0);
    await editor.getByLabel('策略名称').fill(name);
    await confirm.click();
  };
  const addPosition = async (name, code, amount, strategy) => {
    await field('#addStrategyHolding').click();
    const groupPicker = editor.getByLabel('归属策略');
    assert.equal(await groupPicker.inputValue(), '0');
    await editor.getByLabel('标的名称').fill(name);
    await editor.getByLabel('代码（选填）').fill(code);
    await editor.getByLabel('市值（万元）').fill(amount);
    if (strategy) await groupPicker.selectOption({label:strategy});
    await confirm.click();
  };
  const selectFunding = async (label, amount, returning = false) => {
    await field('#transferTab').click();
    await field('#from').selectOption({label: returning ? '投资账户' : '现金储备账户'});
    await field('#to').selectOption({label: returning ? '现金储备账户' : '投资账户'});
    await field(returning ? '#fromStrategy' : '#toStrategy').selectOption({label});
    await field('#transferAmount').fill(amount);
  };
  await editHoldings.click();
  assert.ok(await strategyMode.isChecked());
  assert.equal(await field('.strategy-toolbar-actions button').count(), 2);
  assert.equal(await holdingDialog.locator('.strategy-body').getByRole('button', {name:/添加标的/}).count(), 0);
  assert.equal(await field('#holdingCash').innerText(), '1.2345万元');
  assert.match(await group(0).innerText(), /未细分市值 28万元/);
  assert.ok(await saveHoldings.isDisabled());
  await addPlan('基线定投');
  await addPlan('温度计定投');
  const rename = index => group(index).getByRole('button', {name:'编辑策略',exact:true});
  const strategyName = editor.getByLabel('策略名称');
  assert.equal(await rename(0).count(), 0);
  await rename(1).click();
  assert.equal(await strategyName.inputValue(), '基线定投');
  await strategyName.fill('   ');
  await confirm.click();
  assert.match(await field('#strategyEditError').innerText(), /请输入名称/);
  await strategyName.fill(' 温度计定投 ');
  await confirm.click();
  assert.match(await field('#strategyEditError').innerText(), /已存在/);
  await strategyName.fill('分批买入');
  await field('#cancelStrategyEdit').click();
  assert.equal(await group(1).locator('.strategy-name').innerText(), '基线定投');
  await addPosition('纳指ETF', '159941', '5.0001');
  assert.match(await group(0).locator('tbody').innerText(), /159941/);
  await action(0, 'edit');
  await editor.getByLabel('归属策略').selectOption({label:'基线定投'});
  await confirm.click();
  assert.equal(await group(0).locator('tbody tr').count(), 0);
  assert.match(await group(1).locator('tbody').innerText(), /159941/);
  await addPosition('纳指ETF', '159941', '2', '温度计定投');
  await action(2, 'edit');
  assert.equal(await editor.getByLabel('归属策略').inputValue(), '2');
  await field('#cancelStrategyEdit').click();
  await addPosition('重复录入', '159941', '2', '温度计定投');
  assert.match(await field('#strategyEditError').innerText(), /已包含/);
  await field('#cancelStrategyEdit').click();
  assert.equal(await holdingDialog.locator('[data-action=cash],[data-action=transfer]').count(), 0);
  assert.equal(await group(1).locator('[data-strategy-cash]').innerText(), '0万元');
  await clickAndSettle(saveHoldings);
  const beforeFunding = await readConfig();
  const assetsBeforeFunding = await totalAssets();
  const reserveBefore = (await balances())[2].cash;
  await field('#transferTab').click();
  await field('#from').selectOption({label:'现金流账户'});
  await field('#to').selectOption({label:'投资账户'});
  assert.ok(await field('#toStrategy').isHidden());
  await selectFunding('基线定投', '9');
  assert.ok(await field('#apply').isDisabled());
  await field('#transferAmount').fill('0.06');
  assert.match(await field('#preview').innerText(), /基线定投/);
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await field('#rebalance').evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    if (process.env.DASHBOARD_REVIEW_DIR)
      await field('#rebalance').screenshot({path:join(process.env.DASHBOARD_REVIEW_DIR,'funding-'+width+'.png')});
  }
  failNextSave = true;
  await clickAndSettle(field('#apply'));
  assert.match(await field('#simError').innerText(), /保存失败/);
  assert.deepEqual(await readConfig(), beforeFunding);
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(), assetsBeforeFunding);
  assert.match(await records.first().locator('summary').innerText(), /现金储备账户 → 投资账户 · 基线定投/);
  await selectFunding('温度计定投','0.1');
  await clickAndSettle(field('#apply'));
  assert.equal((await balances())[2].cash, reserveBefore-1600);
  const investmentBefore = (await balances())[0];
  await editHoldings.click();
  assert.equal(await field('#holdingCash').innerText(), '1.3945万元');
  assert.equal(await field('#unassignedCash').innerText(), '1.2345万元');
  assert.equal(await group(1).locator('[data-strategy-cash]').innerText(), '0.06万元');
  await action(2, 'buy');
  await editor.getByLabel('买入金额（万元）').fill('0.1001');
  await confirm.click();
  assert.match(await field('#strategyEditError').innerText(), /超过/);
  await editor.getByLabel('买入金额（万元）').fill('0.03');
  await confirm.click();
  assert.equal(await field('#holdingCash').innerText(), '1.3645万元');
  assert.equal(await group(2).locator('[data-strategy-cash]').innerText(), '0.07万元');
  assert.equal(await group(2).locator('[data-strategy-value]').innerText(), '2.03万元');
  assert.equal(await field('#holdingTotal').innerText(), '35.0301万元');
  assert.deepEqual((await balances())[0], investmentBefore);
  await strategyMode.uncheck();
  assert.ok(await field('#holdingStrategies').isHidden());
  assert.ok(await field('#addStrategy').isHidden());
  assert.equal(await field('#holdingTotal').innerText(), '35.0301万元');
  assert.equal(await field('#holdingCash').innerText(), '1.3645万元');
  const flatRows = field('#holdingFlat tbody tr:not(.flat-sources)');
  assert.equal(await flatRows.count(), 1);
  assert.equal(await flatRows.first().locator('td').nth(1).innerText(), '7.0301');
  await holdingDialog.getByRole('button', { name: '编辑纳指ETF的分策略持仓' }).click();
  await holdingDialog.getByRole('button', { name: '编辑温度计定投的纳指ETF' }).click();
  assert.equal(await editor.getByLabel('市值（万元）').inputValue(), '2.03');
  assert.equal(await editor.getByLabel('归属策略').count(), 0);
  await field('#cancelStrategyEdit').click();
  await strategyMode.check();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await holdingDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await clickAndSettle(saveHoldings);
  const stored = (await readConfig()).accounts[0];
  assert.equal((await readConfig()).version, 2);
  assert.ok(!Object.hasOwn(stored, 'cash'));
  assert.deepEqual(stored.strategies.map(strategy => strategy.cash), [12345, 600, 700]);
  assert.equal((await balances())[0].investment, 350301);
  assert.equal((await balances())[0].cash, 13645);
  await field('#transferTab').click();
  await field('#from').selectOption({label:'投资账户'});
  await field('#to').selectOption({label:'现金流账户'});
  assert.ok(await field('#fromStrategy').isHidden());
  assert.equal(await field('#transferAmount').getAttribute('max'), '1.2345');
  await field('#transferAmount').fill('1.3');
  assert.ok(await field('#apply').isDisabled());
  await field('#mixTab').click();
  await field('#mixAccount').selectOption({label:'投资账户'});
  await field('#mixAmount').fill('6');
  assert.ok(await field('#apply').isDisabled());
  assert.match(await field('#simError').innerText(), /已登记标的市值/);
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  await editHoldings.click();
  assert.equal(await field('#holdingCash').innerText(), '1.3645万元');
  assert.equal(await group(2).locator('[data-strategy-value]').innerText(), '2.03万元');
  await action(1, 'delete');
  assert.ok(await field('#confirmStrategyEdit').isDisabled());
  assert.match(await field('#strategyEditHint').innerText(), /划回现金储备账户/);
  await field('#cancelStrategyEdit').click();
  await field('#cancelHoldings').click();
  assert.deepEqual((await readConfig()).accounts[0], stored);
  for (const name of names) {
    const dialog = view.getByRole('dialog', { name: name + ' · 编辑持仓', exact: true });
    await view.getByRole('button', { name: '编辑持仓 · ' + name, exact: true }).click();
    assert.equal(await strategyMode.isChecked(), name === '投资账户');
    assert.equal(await dialog.locator('[data-action=cash],[data-action=transfer]').count(), 0);
    await field('#cancelHoldings').click();
  }
  const cashFlowHoldings = view.getByRole('button', {name:'编辑持仓 · 现金流账户',exact:true});
  await cashFlowHoldings.click();
  await strategyMode.check();
  await field('#cancelHoldings').click();
  await cashFlowHoldings.click();
  assert.ok(!await strategyMode.isChecked());
  await strategyMode.check();
  await clickAndSettle(saveHoldings);
  assert.deepEqual((await readConfig()).accounts.map(account => account.strategyEnabled),
    [true,true,false,false,undefined]);
  await field('[data-target="0"]').fill('31');
  await field('[data-target="0"]').press('Tab');
  await settled();
  assert.equal((await balances())[0].target, 31);

  const remote = await fetch(endpoint).then(response => response.json());
  remote.config.accounts[1].strategies[0].cash += 100;
  const response = await fetch(endpoint, {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(remote),
  });
  assert.equal(response.status, 200);
  await editHoldings.click();
  await rename(1).click();
  await strategyName.fill('未保存的名称');
  await confirm.click();
  await clickAndSettle(saveHoldings);
  assert.match(await field('#holdingError').innerText(), /配置已更新/);
  assert.deepEqual(await readConfig(), remote.config);
  await holdingDialog.getByRole('button', { name: '取消' }).click();
  await page.evaluate(() => localStorage.removeItem('a-share-market-dashboard:portfolio-allocation:v1'));
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  assert.equal(await field('[data-target="0"]').inputValue(), '31');
  assert.equal(await records.count(), 8);
  assert.match(await records.first().locator('summary').innerText(), /温度计定投/);
  const assetsBeforeReturn = await totalAssets();
  await selectFunding('基线定投','0.0601',true);
  assert.ok(await field('#apply').isDisabled());
  assert.equal(await field('#transferAmount').getAttribute('max'),'0.06');
  await field('#transferAmount').fill('0.06');
  await clickAndSettle(field('#apply'));
  await selectFunding('温度计定投','0.07',true);
  await clickAndSettle(field('#apply'));
  assert.equal(await totalAssets(),assetsBeforeReturn);
  assert.equal((await balances())[2].cash,reserveBefore-300);
  assert.match(await records.first().locator('summary').innerText(), /投资账户 · 温度计定投 → 现金储备账户/);
  assert.deepEqual((await readConfig()).accounts[0].strategies.map(item=>item.cash),[12345,0,0]);
  await cashFlowHoldings.click();
  assert.ok(await strategyMode.isChecked());
  await field('#cancelHoldings').click();
  const beforeDelete = await readConfig();
  const deleteButton = index => group(index).getByRole('button', { name: '删除策略', exact: true });
  const confirmDelete = editor.getByRole('button', { name: '确认删除', exact: true });
  await editHoldings.click();
  assert.equal(await deleteButton(0).count(), 0);
  await page.setViewportSize({ width: 320, height: 900 });
  await deleteButton(1).click();
  assert.match(await field('#strategyEditHint').innerText(), /基线定投.*待归属/);
  assert.equal(await editor.getByRole('button', { name: '取消', exact: true }).evaluate(el =>
    el.getRootNode().activeElement === el), true);
  await field('#cancelStrategyEdit').click();
  assert.equal(await holdingDialog.locator('[data-strategy]').count(), 3);

  await deleteButton(1).click();
  await confirmDelete.click();
  assert.equal(await holdingDialog.locator('[data-strategy]').count(), 2);
  assert.match(await group(1).locator('.strategy-name').innerText(), /温度计定投/);
  assert.equal(await field('#holdingCash').innerText(), '1.2345万元');
  assert.equal(await field('#holdingTotal').innerText(), '35.0301万元');
  assert.deepEqual(await readConfig(), beforeDelete);
  await field('#cancelHoldings').click();
  await editHoldings.click();
  assert.equal(await holdingDialog.locator('[data-strategy]').count(), 3);

  await deleteButton(1).click();
  await confirmDelete.click();
  await deleteButton(1).click();
  await confirmDelete.click();
  await clickAndSettle(saveHoldings);
  assert.deepEqual((await readConfig()).accounts[0].strategies, [{
    name:'待归属', cash:12345, unlistedInvestment:280000,
    holdings:[{ name:'纳指ETF', code:'159941', amount:70301 }],
  }]);
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  await editHoldings.click();
  assert.equal(await holdingDialog.locator('[data-strategy]').count(), 1);
  assert.equal(await field('#holdingCash').innerText(), '1.2345万元');
  assert.equal(await holdingDialog.locator('[data-action=cash]').count(), 0);
  await field('#cancelHoldings').click();
  await field('#edit').click();
  await field('#inv0').fill('7.9301');
  await clickAndSettle(field('#save'));
  const beforeClear = await readConfig();
  const clearUnlisted = holdingDialog.getByRole('button', { name: '清除未细分市值', exact: true });
  const confirmClear = editor.getByRole('button', { name: '确认清除', exact: true });
  await editHoldings.click();
  assert.match(await group(0).locator('[data-unlisted]').innerText(), /0\.9万元/);
  await clearUnlisted.click();
  assert.match(await field('#strategyEditHint').innerText(), /扣除 0\.9万元/);
  await field('#cancelStrategyEdit').click();
  assert.equal(await field('#holdingTotal').innerText(), '7.9301万元');
  await clearUnlisted.click();
  await confirmClear.click();
  assert.ok(await clearUnlisted.isHidden());
  assert.equal(await field('#holdingTotal').innerText(), '7.0301万元');
  assert.deepEqual(await readConfig(), beforeClear);
  await field('#cancelHoldings').click();
  await editHoldings.click();
  await clearUnlisted.click();
  await confirmClear.click();
  await clickAndSettle(saveHoldings);
  const afterClear = await readConfig();
  assert.deepEqual(afterClear.accounts[0].strategies[0],
    { ...beforeClear.accounts[0].strategies[0], unlistedInvestment: 0 });
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  await editHoldings.click();
  assert.ok(await clearUnlisted.isHidden());
  assert.equal(await field('#holdingTotal').innerText(), '7.0301万元');
  await field('#cancelHoldings').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00Z'));
  await editHoldings.click();
  const buyPanel = holdingDialog.getByRole('region', {name:'实盘买入'});
  assert.ok(await buyPanel.isVisible());
  assert.equal(await buyPanel.getByRole('button', {name:/登记买入/}).count(), 0);
  await addPlan('温度计');
  await addPlan('日定投');
  await addPosition('场内纳指', '999001', '0', '温度计');
  await addPosition('场外纳指', '999002', '0', '日定投');
  await group(2).getByRole('button', {name:'每日定投 0 元',exact:true}).click();
  await editor.getByLabel('场外纳指（元/交易日）').fill('150');
  await confirm.click();
  assert.ok(await group(2).getByRole('button', {name:'每日定投 150 元',exact:true}).isVisible());
  assert.equal(await group(1).getByRole('button', {name:'模拟买入',exact:true}).count(), 0);
  await group(1).getByRole('button', {name:'登记买入',exact:true}).click();
  assert.equal(await editor.getByLabel('标的', {exact:true}).locator('option').count(), 1);
  assert.equal(await editor.getByLabel('标的', {exact:true}).locator('option').textContent(), '场内纳指');
  await editor.getByLabel('买入日期', {exact:true}).fill('2026-12-10');
  await editor.getByLabel('成交时间（选填，北京时间）').fill('14:35');
  await editor.getByLabel('买入金额（万元）').fill('0.3');
  await confirm.click();
  assert.match(await field('#portfolioBuySelection').innerText(), /2026-12-10.*0\.3万元/);
  assert.match(await field('#portfolioBuyLedger').innerText(), /手工登记/);
  assert.equal(await field('#holdingTotal').innerText(), '7.0301万元');
  await clickAndSettle(saveHoldings);
  const liveBuys = (await readConfig()).liveBuys;
  assert.equal(liveBuys.manual[0].time, '14:35');
  assert.equal(liveBuys.manual[0].amount, 3000);
  assert.deepEqual(liveBuys.dailyPlans, [{
    from:'2026-12-11',
    allocations:[{ name:'场外纳指', code:'999002', amount:150 }],
  }]);
  await page.clock.setFixedTime(new Date('2026-12-11T08:00:00Z'));
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  await editHoldings.click();
  assert.equal(await field('#portfolioBuyCount').innerText(), '2 笔');
  assert.match(await field('#portfolioBuyLedger').innerText(), /按设置自动记录/);
  await buyPanel.getByRole('button', {name:'累计买入',exact:true}).click();
  assert.equal(await field('#portfolioBuyTotal').innerText(), '区间累计买入 0.315万元');
  const beforeRename = await readConfig();
  const renameTo = async (index, value) => {
    await rename(index).click();
    await strategyName.fill(value);
    await strategyName.press('Enter');
  };
  await renameTo(1, ' 临时名称 ');
  assert.equal(await group(1).locator('.strategy-name').innerText(), '临时名称');
  await field('#cancelHoldings').click();
  await editHoldings.click();
  assert.equal(await group(1).locator('.strategy-name').innerText(), '温度计');
  assert.deepEqual(await readConfig(), beforeRename);
  await renameTo(1, '温度计买入');
  await renameTo(2, '纳指定投');
  assert.deepEqual(await readConfig(), beforeRename);
  assert.ok(await group(2).getByRole('button', {name:'每日定投 150 元',exact:true}).isVisible());
  assert.match(await field('#portfolioBuyLedger').innerText(), /纳指定投/);
  assert.match(await field('#portfolioBuyLedger').innerText(), /温度计买入/);
  await clickAndSettle(saveHoldings);
  const renamed = structuredClone(beforeRename);
  Object.assign(renamed.accounts[0].strategies[1], {name:'温度计买入',buyMode:'manual'});
  Object.assign(renamed.accounts[0].strategies[2], {name:'纳指定投',buyMode:'daily'});
  assert.deepEqual(await readConfig(), renamed);
  await page.reload();
  await enter.click({timeout:75000});
  await field('#cur0').waitFor();
  await editHoldings.click();
  assert.equal(await group(1).locator('.strategy-name').innerText(), '温度计买入');
  assert.equal(await group(2).locator('.strategy-name').innerText(), '纳指定投');
  assert.ok(await saveHoldings.isDisabled());
  await action(1, 'record');
  assert.match(await field('#strategyEditHint').innerText(), /温度计买入/);
  await field('#cancelStrategyEdit').click();
  await action(2, 'daily');
  assert.equal(await editor.getByLabel('场外纳指（元/交易日）').inputValue(), '150');
  await field('#cancelStrategyEdit').click();
  assert.equal(await field('#portfolioBuyTotal').innerText(), '区间累计买入 0.315万元');
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    await rename(1).scrollIntoViewIfNeeded();
    assert.ok(await holdingDialog.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    if (process.env.DASHBOARD_REVIEW_DIR)
      await group(1).screenshot({path:join(process.env.DASHBOARD_REVIEW_DIR,'actions-'+width+'.png')});
    await rename(1).click();
    assert.ok(await editor.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    if (process.env.DASHBOARD_REVIEW_DIR)
      await editor.screenshot({path:join(process.env.DASHBOARD_REVIEW_DIR,'editor-'+width+'.png')});
    await field('#cancelStrategyEdit').click();
  }
  await page.setViewportSize({width:1440,height:900});
  await field('#cancelHoldings').click();
  await page.locator('[data-view="position-manager"]').click();
  assert.ok(await page.locator('#todo-board').isVisible());
  console.log(
    'PASS portfolio navigation, targets, transfers, deposits, strategy reserve funding, returns, renaming and deletion, rollups, persistence and responsive layout',
  );
} finally {
  await browser.close();
  server.kill();
  await closed;
  await rm(fixture, {recursive:true, force:true});
}
