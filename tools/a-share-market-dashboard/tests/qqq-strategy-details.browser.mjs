import {testInvestmentServer} from './qqq-config-server.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html = await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const browser = await chromium.launch({headless:true, executablePath});
const configServer = await testInvestmentServer();
try {
  const page = await browser.newPage({viewport:{width:1440,height:920},reducedMotion:'reduce'});
  await page.addInitScript(() => {
    const saved = 'a-share-market-dashboard:qqq-strategy-details:v1';
    if (!localStorage.getItem(saved)) localStorage.setItem(saved, JSON.stringify({
      buy:[{condition:'旧买入条件', threshold:5, unit:'%', units:2}], sell:[], enhancementName:'旧增强策略', buyUnits:2.5, annualUnits:null, planNote:'',
      investmentUnits:{冷:3,凉:2,平:1,温:0.5,热:8}
    }));
    const key = 'a-share-market-dashboard:ndx-temperature:thresholds:v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      rsi:[30,40,60,70], deviation:[-15,-5,5,15], retracementCold:78.6, drawdownCold:39
    }));
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).pathname === '/'
    ? route.fulfill({contentType:'text/html',body:html}) : route.fulfill({status:503,body:'offline'}));
  const waitForSave = () => page.waitForFunction(() => !document.getElementById('qqq-daily-investment').hasAttribute('aria-busy'));
  await configServer.attach(page);
  await page.goto('http://127.0.0.1:49888/');
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-open-nasdaq-grid]').click(); await page.locator('[data-nasdaq-tab="strategy"]').click();
  const group = page.locator('#nasdaq-strategy-panel > details:has(> #qqq-strategy-details)');
  const toggle = group.locator(':scope > summary');
  assert.equal(await group.evaluate(el=>el.open),false);
  await toggle.press('Enter');
  const card = page.getByRole('region', {name:'增强仓位交易策略',exact:true});
  await card.waitFor({state:'visible'});
  const reloadAndOpenStrategy = async () => {
    await page.reload();
    await page.locator('#startup-enter').click({timeout:75000});
    assert.equal(await group.evaluate(el=>el.open),false);
    await toggle.click();
    await card.waitFor({state:'visible'});
  };
  const buy = card.locator('[data-qqq-rules="buy"]'), sell = card.locator('[data-qqq-rules="sell"]');
  assert.equal(await card.getByRole('button',{name:'编辑策略'}).count(),0);
  const save = card.locator('button[type=submit]');
  const indicators = card.getByRole('table',{name:'交易指标'});
  await indicators.waitFor({state:'visible'});
  assert.deepEqual(await indicators.locator('thead th').allTextContents(), ['指标','门槛']);
  const rsiCut = indicators.getByRole('spinbutton',{name:'动态月线 RSI(6) 下穿门槛'});
  const ddCut = indicators.getByRole('row',{name:/距波段高点跌幅/}).getByRole('spinbutton');
  const maPeriod = indicators.getByRole('spinbutton',{name:'收盘价均线周期（交易日）'});
  const band = indicators.getByRole('row',{name:/市场温度/}).getByRole('combobox');
  assert.equal(await rsiCut.inputValue(),'39');
  assert.equal(await ddCut.inputValue(),'39');
  assert.equal(await band.inputValue(),'冷');
  assert.deepEqual(await band.locator('option').allTextContents(),['冷','凉','平','温','热']);
  assert.equal(await card.getByLabel('距波段高点跌幅门槛（%）').count(),1);
  const panic = indicators.getByRole('spinbutton',{name:'VXN 收盘点位下限'});
  assert.equal(await panic.inputValue(),'');
  await panic.fill('-1'); await save.click();
  assert.equal(await panic.getAttribute('aria-invalid'),'true');
  await panic.fill('30.5');
  assert.equal(await maPeriod.inputValue(),'250');
  for (const value of ['', '0', '2.5']) {
    await maPeriod.fill(value); await save.click();
    assert.equal(await maPeriod.getAttribute('aria-invalid'),'true');
  }
  await maPeriod.fill('200');
  const investment = page.getByRole('region',{name:'日定投策略',exact:true});
  const saveUnits = investment.locator('button[type=submit]');
  assert.equal(await investment.locator('button[type=submit]').count(),1);
  const hotUnits = investment.getByRole('spinbutton',{name:'热区每日定投份额'});
  assert.equal(await hotUnits.inputValue(),'8');
  await hotUnits.fill(''); await saveUnits.click(); await waitForSave();
  assert.equal(await hotUnits.getAttribute('aria-invalid'),'true');
  await hotUnits.fill('-0.25');
  await toggle.press('Enter');
  await investment.waitFor({state:'hidden'});
  await toggle.press('Space');
  await investment.waitFor({state:'visible'});
  assert.equal(await hotUnits.inputValue(),'-0.25');
  await saveUnits.click(); await waitForSave();
  assert.equal(await maPeriod.inputValue(),'200');
  await band.selectOption('凉');
  for (const invalid of ['', '-1','100']) {
    await rsiCut.fill(invalid); await save.click();
    assert.match(await card.getByRole('status').innerText(), /RSI 下穿门槛/);
  }
  await rsiCut.fill('36');
  await ddCut.fill('100'); await save.click();
  assert.match(await card.getByRole('status').innerText(), /门槛须小于 100/);
  await ddCut.fill('35');
  assert.equal(await buy.count(),0);
  assert.equal(await card.getByRole('button',{name:'添加买入规则'}).count(),0);
  await sell.getByLabel('触发条件').fill('卖出条件'); await sell.getByLabel('数值',{exact:true}).fill('0');
  await sell.getByLabel('卖出份数').fill('1.5'); await save.click();
  assert.match(await card.getByRole('status').innerText(), /卖出份数应为正整数/);
  await sell.getByLabel('卖出份数').fill('1');
  assert.equal(await card.getByRole('heading',{name:'加仓计划'}).count(),0);
  assert.equal(await card.getByLabel('年度计划额度').count(),0);
  await save.click();
  await reloadAndOpenStrategy();
  assert.equal(await sell.getByLabel('触发条件').inputValue(),'卖出条件');
  assert.equal(await sell.getByLabel('数值',{exact:true}).inputValue(),'0');
  assert.equal(await card.getByLabel('执行说明').count(),0);
  assert.equal(await ddCut.inputValue(),'35');
  assert.equal(await rsiCut.inputValue(),'36');
  assert.equal(await band.inputValue(),'凉');
  await sell.getByRole('button',{name:'添加卖出规则'}).click();
  assert.equal(await hotUnits.inputValue(),'-0.25');
  await hotUnits.fill('0');
  await ddCut.fill('40');
  await rsiCut.fill('50');
  await band.selectOption('平');
  await card.getByRole('button',{name:'取消'}).click();
  assert.equal(await ddCut.inputValue(),'35');
  assert.equal(await rsiCut.inputValue(),'36');
  assert.equal(await band.inputValue(),'凉');
  assert.equal(await sell.locator('fieldset').count(),1);
  await sell.getByRole('button',{name:'添加卖出规则'}).click();
  await sell.getByRole('button',{name:'移除这条卖出规则'}).last().click();
  assert.equal(await hotUnits.inputValue(),'0');
  await investment.getByRole('button',{name:'取消',exact:true}).click(); await waitForSave();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:920});
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    const fixed = investment.getByRole('table',{name:'定投指标'});
    assert.deepEqual(await fixed.locator('tbody th').allTextContents(), ['冷区','凉区','平区','温区','热区']);
    assert.deepEqual(await fixed.locator('input').evaluateAll(inputs=>inputs.map(input=>input.value)), ['3','2','1','0.5','-0.25']);
    assert.equal(await maPeriod.inputValue(),'200');
    assert.ok(await maPeriod.isVisible());
    const a = await indicators.boundingBox(), b = await fixed.boundingBox();
    assert.ok(a.y + a.height <= b.y);
    assert.ok(await investment.evaluate(el => el.parentElement.querySelector(':scope > summary')?.textContent === '613策略' && el.scrollWidth <= el.clientWidth));
  }
  await save.click();
  const legacyBuy = await page.evaluate(() => JSON.parse(localStorage.getItem('a-share-market-dashboard:qqq-strategy-details:v1')).buy);
  assert.deepEqual(legacyBuy,[{condition:'旧买入条件',threshold:5,unit:'%',units:2}]);
  await page.evaluate(() => {
    const key = 'a-share-market-dashboard:qqq-strategy-details:v1';
    const plan = JSON.parse(localStorage.getItem(key));
    delete plan.buyThresholds.maPeriod;
    delete plan.buyThresholds.rsiCrossBelow;
    plan.buyThresholds.retracementCold = 75;
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await card.getByRole('button',{name:'取消'}).click();
  assert.equal(await rsiCut.inputValue(),'39');
  assert.equal(await ddCut.inputValue(),'35');
  await save.click();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('a-share-market-dashboard:qqq-strategy-details:v1')).buyThresholds),
    {rsiCrossBelow:39,drawdownCold:35,maPeriod:250,temperatureBand:'凉',vxnMin:30.5});
  const list = investment.getByRole('list',{name:'日定投策略列表'});
  const active = list.locator('li').filter({hasText:'当前使用'});
  const warning = investment.locator('#qqq-limit-热');
  assert.equal(await list.getByRole('listitem').count(),1);
  assert.match(await active.innerText(),/当前日定投[\s\S]*热 -0.25/);
  const profileName = '高温 <减仓>';
  for (const value of ['5','-5','6','-6','4.9']) {
    await hotUnits.fill(value);
    const expected = Math.abs(Number(value)) === 5 ? /达到满仓/ : Math.abs(Number(value)) > 5 ? /超过满仓/ : /^$/;
    assert.match(await warning.textContent(),expected);
    assert.equal(await hotUnits.getAttribute('aria-invalid'),null);
  }
  await hotUnits.fill('-6');
  await investment.getByLabel('回测方案名称').fill(profileName);
  await investment.getByLabel('回测方案名称').press('Enter'); await waitForSave();
  assert.equal(await list.getByRole('listitem').count(),2);
  assert.match(await active.innerText(),/热 -0.25/);
  await investment.getByRole('button',{name:'取消',exact:true}).click(); await waitForSave();
  assert.equal(await hotUnits.inputValue(),'-0.25');
  await list.getByRole('button',{name:'载入编辑：'+profileName}).click();
  assert.equal(await hotUnits.inputValue(),'-6');
  assert.match(await warning.textContent(),/减仓 6 份，超过满仓/);
  assert.match(await active.innerText(),/当前日定投/);
  const nameInput = investment.getByLabel('回测方案名称');
  assert.equal(await nameInput.inputValue(),profileName);
  assert.equal(await saveUnits.innerText(),'修改保存');
  async function renameOnly(from,to) {
    const before = await configServer.read();
    await nameInput.fill(to);
    assert.equal(await saveUnits.innerText(),'修改保存');
    await nameInput.press('Enter'); await waitForSave();
    const after = await configServer.read();
    assert.deepEqual(after.profiles,before.profiles.map(p=>p.name === from ? {...p,name:to} : p));
    assert.deepEqual(after.active,before.active?.name === from ? {...before.active,name:to} : before.active);
    assert.deepEqual(after.rebalanceNames,before.rebalanceNames.map(n=>n === from ? to : n));
    assert.equal(await list.getByRole('button',{name:'删除：'+from,exact:true}).count(),0);
  }
  await renameOnly(profileName,'测试非当前改名');
  await renameOnly('测试非当前改名',profileName);
  await hotUnits.fill('-5.5');
  await nameInput.press('Enter'); await waitForSave();
  assert.match(await active.innerText(),/热 -0.25/);
  assert.match(await list.getByRole('listitem').last().innerText(),/热 -5.5/);
  assert.equal(await list.getByRole('listitem').count(),2);
  await active.getByRole('button',{name:'编辑当前策略'}).click();
  assert.equal(await saveUnits.innerText(),'修改保存');
  assert.equal(await hotUnits.inputValue(),'-0.25');
  assert.ok(await investment.getByLabel('冷区每日定投份额').evaluate(el=>el===document.activeElement));
  const activate = list.getByRole('button',{name:'设为当前：'+profileName});
  await hotUnits.fill('4');
  await activate.press('Enter'); await waitForSave();
  assert.match(await active.innerText(),/高温 <减仓>/);
  assert.match(await active.innerText(),/热 -5.5/);
  assert.equal(await hotUnits.inputValue(),'4');
  assert.equal(await activate.count(),0);
  assert.equal(await page.locator('[data-qqq-daily-scale] dd').last().textContent(),'-5.5 份');
  await reloadAndOpenStrategy();
  assert.match(await active.innerText(),/高温 <减仓>/);
  assert.equal(await active.locator('strong').innerText(),profileName);
  assert.equal(await hotUnits.inputValue(),'-5.5');
  const disableProfile = list.getByRole('button',{name:'取消使用：'+profileName,exact:true});
  await disableProfile.press('Enter'); await waitForSave();
  async function checkBaselineSignal() {
    assert.equal(await active.count(),0);
    assert.ok(await activate.isVisible());
    for (const verdict of await page.locator('[data-qqq-daily-verdict]').all()) {
      assert.match(await verdict.textContent(),/(?:定投 |参考份额 |历史试算 · )1 份$/);
    }
    for (const basis of await page.locator('[data-qqq-daily-basis]').all()) {
      assert.match(await basis.textContent(),/基线策略/);
    }
    assert.deepEqual(await page.locator('[data-qqq-daily-scale] dd').allTextContents(),Array(5).fill('1 份'));
    assert.equal(await hotUnits.inputValue(),'-5.5');
  }
  const rebalanceToggle = investment.getByRole('checkbox',{name:profileName+'：启动再平衡',exact:true});
  await rebalanceToggle.check(); await waitForSave();
  await renameOnly(profileName,'测试当前改名');
  await reloadAndOpenStrategy();
  assert.equal(await nameInput.inputValue(),'测试当前改名');
  assert.ok(await investment.getByRole('checkbox',{name:'测试当前改名：启动再平衡'}).isChecked());
  await renameOnly('测试当前改名',profileName);
  await rebalanceToggle.uncheck(); await waitForSave();
  await checkBaselineSignal();
  await reloadAndOpenStrategy();
  await checkBaselineSignal();
  await activate.click(); await waitForSave();
  assert.equal(await active.locator('strong').innerText(),profileName);
  assert.equal(await page.locator('[data-qqq-daily-scale] dd').last().textContent(),'-5.5 份');
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:920});
    assert.ok(await investment.evaluate(el => el.scrollWidth<=el.clientWidth));
    const listBox = await list.locator('..').boundingBox();
    const editorBox = await hotUnits.locator('xpath=ancestor::section[1]').boundingBox();
    if (width === 1440) {
      assert.equal(listBox.y,editorBox.y);
      assert.ok(listBox.x + listBox.width <= editorBox.x);
    } else {
      assert.ok(listBox.y + listBox.height <= editorBox.y);
    }
    assert.ok(await warning.isVisible());
    assert.ok(await active.isVisible());
  }
  await active.getByRole('button',{name:'编辑当前策略'}).click();
  assert.equal(await saveUnits.innerText(),'修改保存');
  await hotUnits.fill('2');
  await saveUnits.click(); await waitForSave();
  await reloadAndOpenStrategy();
  assert.equal(await active.locator('strong').innerText(),profileName);
  assert.match(await active.innerText(),/热 2/);
  assert.equal(await list.getByRole('listitem').count(),1);
  const otherName = '单独回测';
  await hotUnits.fill('-6');
  await investment.getByLabel('回测方案名称').fill(otherName);
  await investment.getByRole('button',{name:'另存为新方案',exact:true}).click(); await waitForSave();
  const beforeCollision = await configServer.read();
  await nameInput.fill(profileName);
  await saveUnits.click(); await waitForSave();
  assert.match(await investment.locator('#qqq-investment-feedback').innerText(),/同名/);
  assert.deepEqual(await configServer.read(),beforeCollision);
  const remove = list.getByRole('button',{name:'删除：'+otherName});
  page.once('dialog',dialog=>dialog.dismiss());
  await remove.click(); await waitForSave();
  assert.ok(await remove.isVisible());
  await list.getByRole('button',{name:'载入编辑：'+otherName}).click();
  page.once('dialog',dialog=>dialog.accept());
  await remove.click(); await waitForSave();
  assert.equal(await remove.count(),0);
  assert.equal(await hotUnits.inputValue(),'-6');
  assert.match(await active.innerText(),/热 2/);
  assert.equal(await investment.locator('[data-qqq-edit-title]').innerText(),'编辑份额');
  await investment.getByLabel('回测方案名称').fill(otherName);
  await investment.getByRole('button',{name:'保存',exact:true}).click(); await waitForSave();
  await active.getByRole('button',{name:'编辑当前策略'}).click();
  await list.getByRole('button',{name:'设为当前：'+otherName}).click(); await waitForSave();
  assert.equal(await nameInput.inputValue(),otherName);
  assert.equal(await hotUnits.inputValue(),'-6');
  assert.equal(await active.locator('strong').innerText(),otherName);
  page.once('dialog',dialog=>dialog.accept());
  await remove.click(); await waitForSave();
  await reloadAndOpenStrategy();
  assert.equal(await list.getByRole('listitem').count(),2);
  assert.match(await active.innerText(),/当前日定投[\s\S]*热 -6/);
  const deleteCurrent = list.getByRole('button',{name:'删除：当前日定投',exact:true});
  page.once('dialog',dialog=>dialog.dismiss());
  await deleteCurrent.click(); await waitForSave();
  assert.ok(await deleteCurrent.isVisible());
  page.once('dialog',dialog=>dialog.accept());
  await deleteCurrent.click(); await waitForSave();
  assert.equal(await active.count(),0);
  await reloadAndOpenStrategy();
  assert.ok(await list.getByText('未设置当前策略').isVisible());
  assert.equal(await deleteCurrent.count(),0);
  await list.getByRole('button',{name:'设为当前：'+profileName}).click(); await waitForSave();
  assert.equal(await active.locator('strong').innerText(),profileName);
  const enhanceList = card.getByRole('list',{name:'增强策略列表'});
  const rowFor = name => enhanceList.getByRole('listitem').filter({has:page.getByText(name,{exact:true})});
  const editor = card.getByRole('form',{name:'增强策略详情'});
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:920});
    const listPanel = await enhanceList.locator('..').boundingBox();
    const detailPanel = await editor.boundingBox();
    if (width === 1440) {
      assert.ok(listPanel.x + listPanel.width <= detailPanel.x);
      assert.ok(Math.abs(listPanel.y - detailPanel.y) < 2);
    } else {
      assert.ok(listPanel.y + listPanel.height <= detailPanel.y);
    }
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const enhancedName = card.getByLabel('增强方案名称');
  assert.equal(await card.getByRole('heading',{name:'仓位编辑'}).count(),0);
  assert.equal(await card.getByLabel('每次增强买入份额').count(),0);
  const trigger = sell.getByLabel('卖出触发方式');
  const submitEnhanced = card.locator('button[type=submit]');
  await card.getByRole('button',{name:'新建策略'}).click();
  assert.equal(await trigger.inputValue(),'');
  const monthlyRules = card.getByRole('table',{name:'月线布林带买入规则'});
  assert.deepEqual(await monthlyRules.locator('tbody td').allTextContents(),Array(4).fill('1 笔'));
  assert.ok(await indicators.isHidden());
  const custom = '增强 <测试>';
  await enhancedName.fill(custom);
  await trigger.selectOption('gain');
  await submitEnhanced.click();
  assert.equal(await sell.getByLabel('数值',{exact:true}).getAttribute('aria-invalid'),'true');
  await sell.getByLabel('数值',{exact:true}).fill('25');
  await sell.getByLabel('卖出份数').fill('2');
  await submitEnhanced.click();
  assert.equal(await rowFor(custom).count(),1);
  assert.match(await enhanceList.getByRole('listitem').filter({hasText:'当前使用'}).innerText(),/旧增强策略/);
  await rowFor(custom).getByRole('button',{name:'载入编辑'}).click();
  assert.equal(await rowFor(custom).getAttribute('aria-current'),'true');
  assert.equal(await enhancedName.inputValue(),custom);
  await sell.getByLabel('数值',{exact:true}).fill('30');
  await card.getByRole('button',{name:'修改保存'}).click();
  await rowFor(custom).getByRole('button',{name:'设为当前'}).click();
  await reloadAndOpenStrategy();
  assert.match(await rowFor(custom).innerText(),/当前使用/);
  assert.equal(await trigger.inputValue(),'gain');
  assert.equal(await sell.getByLabel('数值',{exact:true}).inputValue(),'30');
  await enhancedName.fill('增强备选');
  await card.getByRole('button',{name:'另存方案'}).click();
  await enhancedName.fill(custom);
  await submitEnhanced.click();
  assert.match(await card.getByRole('status').innerText(),/同名/);
  await card.getByRole('button',{name:'取消'}).click();
  page.once('dialog',dialog=>dialog.accept());
  await rowFor(custom).getByRole('button',{name:'删除'}).click();
  assert.equal(await rowFor(custom).count(),0);
  await rowFor('旧增强策略').getByRole('button',{name:'设为当前'}).click();
  assert.equal(await trigger.inputValue(),'');
  assert.equal(await active.locator('strong').innerText(),profileName);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('a-share-market-dashboard:qqq-strategy-details:v1')).buyUnits),2.5);
  assert.deepEqual(errors,[]);
  console.log('PASS QQQ buy indicators, preserved legacy buy rules, sell edits, validation, save/reload, cancel/remove and responsive layout');
} finally { await Promise.all([browser.close(),configServer.close()]); }
