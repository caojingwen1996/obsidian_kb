import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { nasdaqTradingDay } from '../src/nasdaq-trading-calendar.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const html = await readFile(new URL('../a-share-market-dashboard.html', import.meta.url), 'utf8');
const vxn = JSON.parse(await readFile(new URL('../data/市场总览/vxn-daily.json',import.meta.url),'utf8'));
const anchors = [
  {date:'2026-03-30', close:100}, {date:'2026-10-06', close:200},
  {date:'2026-11-20', close:90}, {date:'2026-11-27', close:150}
];
const daily = [];
for (let stamp = Date.UTC(2025,11,1); stamp <= Date.UTC(2026,10,27); stamp += 86400000) {
  const date = new Date(stamp).toISOString().slice(0,10);
  if (nasdaqTradingDay(date)) daily.push(anchors.find(row => row.date === date) ?? {date, close:120 + daily.length / 100});
}
const browser = await chromium.launch({ headless:true, executablePath });
try {
  const page = await browser.newPage({ viewport:{width:1440,height:1000}, reducedMotion:'reduce' });
  const errors = [];
  await page.addInitScript(() => {
    const key = 'a-share-market-dashboard:ndx-temperature:thresholds:v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      rsi:[25,40,60,70], retracement:[23.6,38.2,61.8,80], deviation:[-15,-5,5,15],
    }));
  });
  let indexFailed = false;
  const signalDate = daily.at(-1).date;
  let availableVxn = {...vxn, daily:vxn.daily.filter(([date]) => date < signalDate)};
  let vxnRequests = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType:'text/html', body:html });
    if (path === '/api/vxn-history') {
      vxnRequests++;
      return route.fulfill({json:availableVxn});
    }
    if (path === '/api/nasdaq100') return indexFailed ? route.fulfill({status:503, body:'unavailable'})
      : route.fulfill({ json:{data:{symbol:'^NDX',returnHistory:{rows:[{daily}]}}} });
    return route.fulfill({ status:503, json:{error:'unrelated source'} });
  });

  const up = page.locator('#qqq-retracement [data-fib-direction="up"]'), down = page.locator('#qqq-retracement [data-fib-direction="down"]');
  const upPrice = up.locator('[data-fib-price="0.618"]'), downPrice = down.locator('[data-fib-resistance="0.618"]');
  const editor = page.locator('#qqq-fib-editor');
  const thermometer = page.locator('#nasdaq-signals-panel > #ndx-temperature:first-child');
  const checkTodayLayout = async () => {
    assert.ok(await thermometer.getByRole('heading',{name:'今日温度',exact:true}).isVisible());
    assert.ok(await thermometer.getByRole('table',{name:'技术面温度计评分',exact:true}).isVisible());
    const signal = thermometer.getByRole('region',{name:'日定投信号'});
    assert.ok(await signal.isVisible());
    assert.ok(await signal.locator('[data-ndx-date]').isVisible());
    const summary = signal.locator('summary');
    const scale = signal.locator('dl');
    assert.ok(await scale.isHidden());
    await summary.press('Enter');
    await scale.waitFor({state:'visible'});
    assert.deepEqual(await signal.locator('dt').allTextContents(), ['冷区','凉区','平区','温区','热区']);
    assert.ok(await signal.evaluate(el => el.scrollWidth <= el.clientWidth));
    await summary.press('Space');
    await scale.waitFor({state:'hidden'});
    assert.ok(await summary.evaluate(el => el === document.activeElement));
    const cards = thermometer.locator('.qqq-gauge-card');
    assert.deepEqual(await cards.locator('h4').allTextContents(), ['日定投信号','技术面温度计','基本面温度计']);
    assert.equal(await signal.locator('.qqq-gauge-arcs path').count(),5);
    const boxes = await cards.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().toJSON()));
    for (let i=1;i<boxes.length;i++) {
      const previous = boxes[i-1], next = boxes[i];
      if (page.viewportSize().width === 1440) {
        assert.equal(previous.top,next.top);
        assert.ok(previous.right < next.left);
      } else {
        assert.equal(previous.left,next.left);
        assert.ok(previous.bottom < next.top);
      }
    }
  };
  const checkStrategyLayout = async () => {
    const panel = page.locator('#nasdaq-strategy-panel');
    assert.ok(await panel.isVisible());
    assert.equal(await panel.locator('summary').filter({hasText:/^加仓计划$/}).count(), 0);
    assert.equal(await panel.getByRole('region',{name:'仓位信号'}).count(), 0);
    const allocation = panel.getByRole('region',{name:'仓位管理',exact:true});
    const placeholder = panel.getByRole('region',{name:'回测仓位管理',exact:true});
    assert.ok(await placeholder.isVisible());
    assert.ok(await placeholder.evaluate(el=>el.previousElementSibling?.id === 'ndx-returns-card' && el.getBoundingClientRect().right <= innerWidth));
    assert.equal(await placeholder.locator('button,input,select,output').count(),0);
    const details = panel.getByRole('region',{name:'增强仓位交易策略',exact:true});
    const rebalance = panel.locator('#qqq-daily-investment + #qqq-annual-rebalance');
    assert.ok(await rebalance.isVisible());
    assert.equal(await rebalance.innerText(), '年再平衡策略');
    const groups = panel.locator(':scope > details');
    assert.deepEqual(await groups.locator(':scope > summary').allTextContents(), ['613策略','技术面温度计','基本面温度计']);
    assert.ok(await details.isVisible());
    assert.equal(await groups.nth(1).evaluate(el=>el.open),false);
    await groups.first().locator('summary').first().press('Space');
    await details.waitFor({state:'hidden'});
    assert.ok(await rebalance.isHidden());
    assert.ok(await allocation.isVisible());
    assert.ok(await panel.locator('#qqq-daily-investment').isHidden());
    await groups.nth(1).locator(':scope > summary').press('Enter');
    await groups.nth(1).locator('#ndx-temperature-parameters').waitFor({state:'visible'});
    assert.equal(await groups.first().evaluate(el=>el.open),false);
    await groups.first().locator(':scope > summary').click();
    await details.waitFor({state:'visible'});
    assert.equal(await panel.locator('[data-fib-direction]').count(), 0);
    assert.ok(await panel.locator('#ndx-temperature-parameters form :is(input,select,button)').evaluateAll(fields =>
      fields.every(field => field.offsetWidth > 0 && field.getBoundingClientRect().right <= innerWidth)));
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    const nav = await page.locator('#nasdaq-grid-view nav').boundingBox();
    const daily = await panel.locator('#qqq-daily-investment').boundingBox();
    const annual = await rebalance.boundingBox();
    assert.ok(daily.y + daily.height < annual.y);
    const heading = await groups.first().locator(':scope > summary').boundingBox();
    const allocationBox = await allocation.boundingBox();
    assert.ok(allocationBox.y + allocationBox.height <= heading.y);
    const bar = allocation.locator('.qqq-allocation-bar');
    assert.deepEqual(await bar.locator('span').allTextContents(),['60%','10%','30%']);
    const widths = await bar.locator('span').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width));
    const total = widths.reduce((a,b)=>a+b,0);
    assert.ok(widths.every((w,i)=>Math.abs(w-total*[.6,.1,.3][i])<1));
    assert.deepEqual(await allocation.locator('dt').allTextContents(),['核心仓位 6/10','增强仓位 1/10','安全储备 3/10']);
    const gap = allocationBox.y - nav.y - nav.height;
    assert.ok(gap >= 0 && gap <= 32, `Unexpected gap above the strategy title: ${gap}px`);
  };
  const high = editor.locator('[name="high"]'), low = editor.locator('[name="low"]');
  const save = editor.getByRole('button',{name:'保存并重算'});
  await page.clock.install({time:new Date('2026-12-04T03:00:00Z')});
  await page.goto('http://127.0.0.1:49888/');
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-open-nasdaq-grid]').click();
  await checkTodayLayout();
  const vxnReading = thermometer.locator('[data-ndx-metric="vxnPercentile"] td').first();
  assert.equal(await vxnReading.innerText(), '样本不足');
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').innerText(),'暂无法判定');
  assert.match(await thermometer.locator('[data-qqq-daily-basis]').innerText(),/VXN/);
  assert.equal(await thermometer.locator('[data-qqq-daily-dial] .qqq-gauge-needle line').count(),0);
  availableVxn = vxn;
  const initialRequests = vxnRequests;
  await page.clock.fastForward(6 * 60_000);
  const aligned = vxn.daily.filter(([date]) => date <= signalDate);
  const latestClose = aligned.at(-1)[1];
  const expected = (100 * aligned.filter(([,close]) => close <= latestClose).length / aligned.length).toFixed(2) + '%';
  await page.waitForFunction(value => document.querySelector('[data-ndx-metric="vxnPercentile"] td')?.textContent === value, expected);
  assert.equal(await thermometer.locator('[data-qqq-daily-dial] .qqq-gauge-needle line').count(),1);
  const activeUnits = await thermometer.locator('[data-qqq-daily-scale] [aria-current] dd').textContent();
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').innerText(),'历史试算 · ' + activeUnits);
  assert.equal(vxnRequests, initialRequests + 1);
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await page.clock.fastForward(6 * 60_000);
  assert.equal(vxnRequests, initialRequests + 1);
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/vxn-history'),
    page.locator('[data-nasdaq-tab="signals"]').click(),
  ]);
  assert.equal(vxnRequests, initialRequests + 2);
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await checkStrategyLayout();
  const activeBand = await thermometer.locator('[data-qqq-daily-scale] [aria-current] dt').textContent();
  const activeField = page.getByRole('spinbutton',{name:activeBand+'每日定投份额'});
  const previousUnits = await activeField.inputValue();
  const saveAllocation = page.locator('#qqq-daily-investment button[type=submit]');
  await activeField.fill('-0.5');
  await saveAllocation.click();
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').textContent(),'历史试算 · 减仓 0.5 份');
  await activeField.fill(previousUnits);
  await saveAllocation.click();
  const strategy = page.getByRole('region', {name:'增强仓位交易策略',exact:true});
  const buyRules = strategy.getByRole('region', {name:'交易规则'});
  assert.equal(await thermometer.locator('[data-ndx-reference]').count(), 0);
  const buyIndicators = buyRules.getByRole('table', {name:'交易指标'});
  const buyRsi = buyIndicators.getByRole('spinbutton', {name:'动态月线 RSI(6) 下穿门槛'});
  const drawdownCut = buyIndicators.getByRole('spinbutton', {name:'距波段高点跌幅门槛（%）'});
  const rsiScore = thermometer.locator('[data-ndx-metric="rsi"] td').nth(1);
  const settings = page.getByRole('region', {name:'技术面温度计参数', exact:true});
  assert.equal(await buyRsi.inputValue(), '39');
  assert.deepEqual(await buyIndicators.locator('thead th').allTextContents(), ['指标', '门槛']);
  assert.equal(await thermometer.locator('[data-qqq-technical-gauge] .qqq-gauge-needle line').count(),1);
  const firstCut = settings.locator('[name="rsi0"]');
  assert.ok(await firstCut.isVisible());
  assert.deepEqual(await settings.locator('thead th').allTextContents(), ['指标','冷/凉界','凉/平界','平/温界','温/热界']);
  assert.equal(await settings.locator('[name="drawdownCold"]').count(), 0);
  assert.equal(await thermometer.locator('[data-ndx-metric]').count(), 5);
  assert.deepEqual(await thermometer.locator('[data-ndx-metric] td:nth-child(4)').allTextContents(), ['50%', '50%', '0%', '0%', '0%']);
  assert.equal(await settings.locator('.ndx-thresholds tbody tr').count(), 5);
  assert.equal(await thermometer.locator('[data-ndx-metric="threeYearDrawdown"] td').first().innerText(), '样本不足');
  assert.equal(await thermometer.locator('[data-ndx-metric="peakDrawdown"] td').first().innerText(), '-25.00%');
  assert.equal(await settings.locator('[name="ma200Percentile0"]').inputValue(), '5');
  assert.equal(await thermometer.locator('[data-ndx-metric="ma200Percentile"] td').first().innerText(), '样本不足');
  const replayCard = page.getByRole('region',{name:'策略回测',exact:true});
  const replay = replayCard.getByRole('button', {name:'温度计回测',exact:true});
  const result = replayCard.getByRole('region', {name:'温度回测结果'});
  const temperatureViewport = result.locator('div.dividend-price-rsi').first();
  const technicalToggle = page.locator('#nasdaq-strategy-panel > details > summary').filter({hasText:/^技术面温度计$/});
  await technicalToggle.press('Enter');
  await settings.waitFor({state:'hidden'});
  await result.waitFor({state:'visible'});
  assert.ok(await settings.isHidden());
  assert.ok(await result.isVisible());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /完成回测/);
  await technicalToggle.press('Enter');
  assert.match(await result.innerText(), /起始行情不完整/);
  const profileEditor = page.locator('#qqq-daily-investment');
  const nameField = profileEditor.getByLabel('回测方案名称');
  const saveProfile = profileEditor.getByRole('button',{name:'保存',exact:true});
  const returnsCard = replayCard.getByRole('region',{name:'日定投收益率',exact:true});
  const returnsReplay = returnsCard.getByRole('button',{name:'收益率回测',exact:true});
  const returnsBody = returnsCard.locator('[data-ndx-returns-body]');
  const selector = returnsCard.locator('[data-ndx-profile]');
  assert.equal(await replayCard.getByRole('region',{name:'温度计回测',exact:true}).locator('select[data-ndx-profile]').count(),0);
  const tempPlot = temperatureViewport.locator('[data-dividend-price-rsi]');
  await temperatureViewport.locator('[data-price-rsi-range="3"]').click();
  await tempPlot.locator('.price-rsi-svg').click({position:{x:140,y:70}});
  const pinned = await temperatureViewport.locator('[data-price-rsi-anchor]').innerText();
  const tempWindow = await temperatureViewport.locator('[data-price-rsi-window]').innerText();
  assert.match(pinned,/已固定/);
  const tempNode = await tempPlot.elementHandle();
  const comparison = returnsCard.getByRole('table',{name:/日定投方案收益对比/});
  const overlayLabels = returnsCard.locator('.qqq-return-chart.dividend-price-rsi .return-legend span');
  const savedLive = () => page.evaluate(() => localStorage.getItem('a-share-market-dashboard:qqq-daily-investment:v1'));
  const originalLiveUnits = await savedLive();
  for (const field of await profileEditor.getByRole('spinbutton').all()) await field.fill('1');
  const namedPlan = '等额 <1>';
  await nameField.fill(namedPlan); await saveProfile.click();
  assert.ok((await overlayLabels.allTextContents()).includes(namedPlan));
  const firstProfileRow = comparison.getByRole('row').filter({has:page.getByRole('button',{name:namedPlan,exact:true})});
  assert.ok(await profileEditor.getByRole('button',{name:'修改保存',exact:true}).isVisible());
  await profileEditor.getByRole('button',{name:'取消',exact:true}).click();
  const zeroPlan = '暂停投入';
  for (const field of await profileEditor.getByRole('spinbutton').all()) await field.fill('-0.5');
  await nameField.fill(namedPlan); await saveProfile.click();
  assert.match(await profileEditor.locator('#qqq-investment-feedback').textContent(),/同名/);
  await nameField.fill(zeroPlan); await saveProfile.click();
  assert.equal(await selector.inputValue(),zeroPlan);
  const allLabels = await overlayLabels.allTextContents();
  assert.deepEqual(allLabels,['当前日定投',namedPlan,zeroPlan+'（无投入）','每日 1 份']);
  const overlayNode = await returnsCard.locator('.qqq-return-chart.dividend-price-rsi .price-rsi-plot').elementHandle();
  const zeroRow = comparison.getByRole('row').filter({has:page.getByRole('button',{name:zeroPlan})});
  assert.deepEqual(await zeroRow.locator('td').allTextContents(),['—','—','0','0']);
  const metrics = await firstProfileRow.locator('td').allTextContents();
  await firstProfileRow.getByRole('button').press('Enter');
  assert.equal(await selector.inputValue(),namedPlan);
  assert.ok((await returnsCard.locator('.qqq-account-returns caption').textContent()).includes(namedPlan+' / 每日 1 份'));
  assert.deepEqual(await firstProfileRow.locator('td').allTextContents(),metrics);
  assert.deepEqual(await returnsCard.locator('.qqq-account-returns tbody tr:first-child td').allTextContents().then(cells=>cells.slice(-2).map(cell=>cell.split(' / ')[0])),metrics.slice(0,2));
  assert.ok(await firstProfileRow.getByRole('button').evaluate(el=>el===document.activeElement));
  assert.equal(await savedLive(),originalLiveUnits);
  await selector.selectOption('');
  assert.ok(await comparison.isVisible());
  assert.deepEqual(await overlayLabels.allTextContents(),allLabels);
  assert.ok(await overlayNode.evaluate(el => el.isConnected));
  assert.ok(await tempNode.evaluate(el => el.isConnected));
  assert.equal(await temperatureViewport.locator('[data-price-rsi-anchor]').innerText(),pinned);
  assert.equal(await temperatureViewport.locator('[data-price-rsi-window]').innerText(),tempWindow);
  await temperatureViewport.locator('[data-price-rsi-zoom="reset"]').click();
  await temperatureViewport.locator('[data-price-rsi-unpin]').click();
  assert.match(await replayCard.locator('[data-profile-amounts]').innerText(),/冷 .* · 热 /);
  await profileEditor.getByRole('button',{name:'取消',exact:true}).click();
  const signalPlot = page.locator('#qqq-weekly-rsi [data-dividend-price-rsi]');
  const dailyTemperatures = plot => plot.evaluate(el=>JSON.parse(el.dataset.dividendPriceRsi).data.points.map(p=>[p.date,p.close,p.band,p.score,p.componentValues,p.componentScores]));
  const initialSignalLine = await dailyTemperatures(signalPlot);
  assert.deepEqual(initialSignalLine,await dailyTemperatures(temperatureViewport.locator('[data-dividend-price-rsi]')));
  for (const path of await temperatureViewport.locator('.price-rsi-svg > path:not(.dt-segment-missing)').all()) {
    const color = await path.getAttribute('class');
    assert.equal(await path.evaluate(el=>getComputedStyle(el).stroke),
      await settings.locator('.dt-parameter-scale .' + color).evaluate(el=>getComputedStyle(el).backgroundColor));
  }
  const vxnCut = settings.locator('[name="vxnPercentile0"]');
  assert.equal(await settings.locator('[name="maPeriod"]').count(),0);
  const rsiFrame = settings.getByLabel('RSI单位');
  assert.equal(await vxnCut.inputValue(), '95');
  assert.equal(await rsiFrame.inputValue(), 'month');
  assert.equal(await firstCut.inputValue(), '25');
  assert.equal(await drawdownCut.inputValue(), '20');
  await drawdownCut.fill('39');
  assert.ok(await result.isHidden());
  await returnsReplay.press('Enter');
  assert.ok(await returnsBody.isVisible());
  assert.ok(await result.isHidden());
  await drawdownCut.fill('20');
  await result.waitFor({state:'visible'});
  await drawdownCut.fill('39');
  await strategy.getByRole('button',{name:'保存参数'}).click();
  assert.equal(await drawdownCut.inputValue(), '39');
  assert.ok(await result.isHidden());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /参数已修改/);
  await firstCut.fill('49');
  assert.equal(await result.isVisible(),false);
  await technicalToggle.press('Enter');
  await replay.click();
  assert.ok(await settings.isVisible());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /递增/);
  assert.match(await settings.locator('#ndx-parameter-status').innerText(), /递增/);
  await returnsReplay.click();
  assert.ok(await returnsBody.isHidden());
  assert.match(await returnsCard.getByRole('status').innerText(), /递增/);
  await settings.getByText('保存并重算').click();
  assert.match(await settings.locator('form [role="status"]').innerText(), /递增/);
  for (const [i, val] of [1,2,3,4].entries()) await settings.locator('[name="rsi'+i+'"]').fill(String(val));
  await settings.getByText('保存并重算').click();
  assert.equal(await rsiScore.innerText(), '5');
  assert.notDeepEqual(await dailyTemperatures(signalPlot),initialSignalLine);
  await returnsReplay.click();
  assert.ok(await returnsBody.isVisible());
  assert.ok(await result.isHidden());
  const independentOverview = await returnsBody.locator('[data-dividend-price-rsi]').first().elementHandle();
  await replay.click();
  assert.ok(await independentOverview.evaluate(el => el.isConnected));
  assert.deepEqual(await dailyTemperatures(signalPlot),await dailyTemperatures(temperatureViewport.locator('[data-dividend-price-rsi]')));
  assert.equal(await buyIndicators.getByRole('combobox',{name:'市场温度门槛'}).inputValue(), '冷');
  const base = thermometer.locator('tfoot td');
  const beforeWaveEdit = await base.innerText();
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.equal(await upPrice.innerText(), '138.20 点');
  assert.equal(await up.locator('[data-fib-price="0.618"] + .qqq-fib-decline').innerText(), '距高点跌幅 30.90%');
  assert.equal(await downPrice.innerText(), '157.98 点');

  assert.match(await up.locator('.qqq-fib-reading').innerText(), /150.00 点[\s\S]+回撤 50.00%/);
  assert.match(await down.locator('.qqq-fib-reading').innerText(), /反弹 54.55%[\s\S]+50%–61.8%/);
  assert.deepEqual(await up.locator('.qqq-fib-level .qqq-fib-decline').allTextContents(),
    ['0.00','11.80','19.10','25.00','30.90','39.30','50.00'].map(value => '距高点跌幅 ' + value + '%'));
  assert.equal(await down.locator('.qqq-fib-decline').count(), 0);
  for (const card of [up, down]) {
    assert.equal(await card.locator('.qqq-fib-level').count(), 7);
    assert.equal(await card.locator('polyline').count(), 2);
    assert.equal(await card.locator('.qqq-fib-now b').innerText(), '当前');
  }

  await up.locator('button').click();
  assert.equal(await high.inputValue(), '200.00');
  await high.fill('80');
  await save.click();
  assert.match(await editor.locator('[role="alert"]').innerText(), /高点高于低点/);
  await high.fill('300');
  await low.fill('200');
  await save.click();
  assert.equal(await upPrice.innerText(), '238.20 点');
  assert.equal(await up.locator('[data-fib-price="0.618"] + .qqq-fib-decline').innerText(), '距高点跌幅 20.60%');
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  assert.equal(await buyRsi.inputValue(), '39');
  assert.equal(await drawdownCut.inputValue(), '39');
  assert.equal(await base.innerText(), beforeWaveEdit);
  await page.locator('[data-nasdaq-tab="signals"]').click();

  assert.equal(await downPrice.innerText(), '157.98 点');
  assert.match(await up.innerText(), /手动波段/);
  assert.match(await up.locator('.qqq-fib-reading').innerText(), /回撤 150.00%[\s\S]+已低于波段低点/);
  assert.equal(await up.locator('.qqq-fib-now b').innerText(), '↓ 图外');
  assert.equal(await up.locator('.qqq-fib-date').count(), 0);
  await down.locator('button').click();
  await high.fill('450'); await low.fill('350'); await save.click();
  assert.equal(await downPrice.innerText(), '411.80 点');
  assert.equal(await upPrice.innerText(), '238.20 点');

  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await vxnCut.fill('93');
  await rsiFrame.selectOption('day');
  await settings.getByText('保存并重算').click();
  const observed = vxn.daily.filter(([date])=>date<=daily.at(-1).date);
  assert.equal(observed.at(-1)[0],daily.at(-1).date);
  const rank = observed.filter(([,close])=>close<=observed.at(-1)[1]).length/observed.length*100;
  assert.equal(await thermometer.locator('[data-ndx-metric="vxnPercentile"] td').first().innerText(),rank.toFixed(2)+'%');
  assert.match(await thermometer.locator('[data-ndx-metric="rsi"] th').innerText(), /日线 RSI\(6\)/);
  const rsiWeight = settings.getByLabel('RSI权重（%）'), vxnWeight = settings.getByLabel('VXN 历史分位权重（%）');
  const coldBoundary = settings.getByRole('slider',{name:'冷区上限'});
  await rsiWeight.fill('70');
  await settings.getByText('保存并重算').click();
  assert.match(await settings.locator('#ndx-parameter-status').innerText(), /权重合计/);
  await vxnWeight.fill('20');
  await settings.getByLabel('历史高点回撤权重（%）').fill('10');
  const scale = settings.locator('[data-ndx-bands]');
  const cuts = scale.getByRole('slider');
  assert.equal(await cuts.count(),4);
  async function setCut(i, value) {
    const input = cuts.nth(i);
    const steps = Math.round((value - Number(await input.inputValue())) * 10);
    for (let n = 0; n < Math.abs(steps); n++) await input.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft');
    assert.equal(Number(await input.inputValue()),value);
  }
  const tick = i => scale.locator('.ndx-band-ticks').nth(i);
  await scale.scrollIntoViewIfNeeded();
  const start = await tick(0).boundingBox();
  const plotWidth = (await scale.boundingBox()).width;
  await page.mouse.move(start.x + start.width, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width - plotWidth * 0.075, start.y, {steps:6});
  await page.mouse.up();
  assert.equal(await cuts.first().inputValue(),'1.5');
  assert.equal(await scale.locator('[data-band-value="0"]').textContent(),'1.5');
  for (const [i,value] of [1.5,2.5,3.5,4.5].entries()) await setCut(i,value);
  assert.deepEqual(await scale.locator('.ndx-band-score').allTextContents(),['1分','2分','3分','4分','5分']);
  assert.deepEqual(await scale.locator('.ndx-band-block').allTextContents(),['冷','凉','平','温','热']);
  const widths = await scale.locator('.ndx-band-column').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
  const room = Math.max(0,29 - plotWidth * 0.025);
  assert.ok(Math.abs(widths[1] - 2*widths[0] + room)<1 && Math.abs(widths[4]-widths[0])<1);
  for (const [i,value] of [1.8,2.6,3.4,4.0].entries()) await setCut(i,value);
  await coldBoundary.press('End');
  await coldBoundary.press('ArrowRight');
  assert.equal(await coldBoundary.inputValue(),'2.5');
  assert.equal(await cuts.nth(1).inputValue(),'2.6');
  assert.match(await scale.locator('.ndx-band-block').nth(1).getAttribute('title'), /2.5 ≤ 分数/);
  assert.equal(await coldBoundary.inputValue(),'2.5');
  await settings.getByText('保存并重算').click();
  assert.deepEqual(await thermometer.locator('[data-ndx-metric] td:nth-child(4)').allTextContents(), ['70%', '20%', '10%', '0%', '0%']);
  assert.match(await settings.locator('[data-ndx-formula]').innerText(), /RSI评分 × 70%.*VXN 历史分位评分 × 20%.*历史高点回撤评分 × 10%/);
  await page.reload();
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.equal(await upPrice.innerText(), '238.20 点');
  assert.equal(await downPrice.innerText(), '411.80 点');
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  assert.ok(await result.isHidden());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /参数已修改/);
  await replay.click();
  await result.waitFor({state:'visible'});
  assert.ok(await returnsBody.isHidden());
  assert.match(await returnsCard.getByRole('status').innerText(),/收益率回测/);
  const independentTemperature = await tempPlot.elementHandle();
  await returnsReplay.click();
  assert.ok(await independentTemperature.evaluate(el => el.isConnected));
  assert.deepEqual(await selector.locator('option').allTextContents(),['当前日定投',...['暂停投入',namedPlan].sort((a,b)=>a.localeCompare(b,'zh-CN'))]);
  await page.reload();
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await result.waitFor({state:'visible'});
  assert.match(await result.innerText(), /2006–2026 年温度回测/);
  await page.locator('#nasdaq-strategy-panel > details > summary').filter({hasText:/^技术面温度计$/}).click();
  const savedReplay = await page.evaluate(() => localStorage.getItem('a-share-market-dashboard:ndx-backtest-parameters:v1'));
  await firstCut.fill('0');
  assert.ok(await result.isHidden());
  await replay.click();
  assert.ok(await result.isVisible());
  assert.equal(await page.evaluate(() => localStorage.getItem('a-share-market-dashboard:ndx-backtest-parameters:v1')),savedReplay);
  await firstCut.fill('1');
  await result.waitFor({state:'visible'});
  await technicalToggle.click();
  await page.setViewportSize({width:390,height:900});
  await page.locator('[data-nasdaq-tab="signals"]').click();
  await checkTodayLayout();
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await checkStrategyLayout();
  assert.equal(await firstCut.inputValue(), '1');
  assert.equal(await rsiWeight.inputValue(),'70');
  assert.equal(await settings.getByLabel('历史高点回撤权重（%）').inputValue(),'10');
  const boxes = await scale.locator('[data-band-value]').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
  assert.ok(boxes.every((box,i)=>box.left>=0 && box.right<=390 && (!i || box.left>=boxes[i-1].right-0.1)));
  assert.equal(await coldBoundary.inputValue(),'2.5');
  assert.equal(await vxnCut.inputValue(), '93');
  assert.equal(await rsiFrame.inputValue(), 'day');
  assert.ok(await settings.locator('label span').filter({hasText:'冷/凉界'}).first().isVisible());
  assert.equal(await drawdownCut.inputValue(), '39');
  await settings.getByText('恢复默认').click();
  assert.equal(await rsiWeight.inputValue(),'50');
  assert.equal(await coldBoundary.inputValue(),'1.8');
  assert.equal(await firstCut.inputValue(), '30');
  assert.equal(await vxnCut.inputValue(), '95');
  assert.equal(await rsiFrame.inputValue(), 'month');
  assert.equal(await drawdownCut.inputValue(), '39');
  await page.setViewportSize({width:320,height:900});
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.ok(await thermometer.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  assert.ok(await settings.evaluate(el => el.scrollWidth <= el.clientWidth));
  await scale.scrollIntoViewIfNeeded();
  const touchStart = await tick(0).boundingBox();
  const x = touchStart.x + touchStart.width, y = touchStart.y;
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+16,y}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.ok(Number(await coldBoundary.inputValue())>1.8);
  await touch.detach();
  for (const cut of await cuts.all()) await cut.press('Home');
  assert.deepEqual(await cuts.evaluateAll(nodes=>nodes.map(node=>node.value)),['1.1','1.2','1.3','1.4']);
  const crowded = await scale.locator('.ndx-band-start,.ndx-band-end').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
  assert.ok(crowded.every((box,i)=>box.x>=0 && box.right<=320 && (!i || box.x>=crowded[i-1].right)));
  await settings.getByText('恢复默认').click();
  await page.locator('[data-nasdaq-tab="signals"]').click();
  for (const width of [320,390,980,1440]) {
    await page.setViewportSize({width,height:900});
    for (const card of [up, down]) {
      const chart = await card.boundingBox();
      const tableSection = card.locator('..').locator(':scope > section:first-child');
      const direction = await card.getAttribute('data-fib-direction');
      assert.equal(await tableSection.locator('th').first().innerText(), direction === 'up' ? '回撤比例' : '反弹比例');
      const table = await tableSection.boundingBox();
      const sideBySide = chart.x >= table.x + table.width;
      const stacked = chart.y >= table.y + table.height;
      assert.ok(width === 1440 ? sideBySide : width <= 390 ? stacked : stacked || sideBySide);
      assert.ok(chart.x + chart.width <= width);
    }
    const annotations = up.locator('.qqq-fib-annotation');
    assert.deepEqual(await annotations.locator('b').allTextContents(),
      ['轻度回撤','常见回撤位','心理支撑位','黄金分割位','深度回撤']);
    assert.equal(await down.locator('.qqq-fib-annotation').count(), 0);
    assert.ok(await annotations.evaluateAll(notes => notes.every(note => {
      const box = note.getBoundingClientRect();
      const next = note.parentElement.nextElementSibling.getBoundingClientRect();
      const trace = note.closest('figure').querySelector('.qqq-fib-trace').getBoundingClientRect();
      return box.width > 0 && box.left >= trace.right && box.bottom + 2 <= next.top && box.right <= innerWidth;
    })), `annotation layout at ${width}px`);

  }
  await page.setViewportSize({width:320,height:900});
  await up.locator('button').click();
  assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await high.fill('500');
  await page.keyboard.press('Escape');
  assert.equal(await upPrice.innerText(), '238.20 点');
  await up.locator('button').click();
  await editor.getByRole('button',{name:'恢复自动'}).click();
  assert.equal(await upPrice.innerText(), '138.20 点');
  assert.equal(await up.locator('[data-fib-price="0.618"] + .qqq-fib-decline').innerText(), '距高点跌幅 30.90%');
  assert.equal(await downPrice.innerText(), '411.80 点');
  await down.locator('button').click();
  await editor.getByRole('button',{name:'恢复自动'}).click();
  assert.equal(await downPrice.innerText(), '157.98 点');
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  assert.equal(await buyRsi.inputValue(), '39');
  indexFailed = true;
  await page.locator('[data-nasdaq-tab="signals"]').click();
  await thermometer.getByRole('button', {name:'刷新数据'}).click();
  await page.waitForFunction(() => document.querySelector('[data-ndx-status]').textContent.includes('503'));
  assert.match(await thermometer.locator('[data-qqq-technical-note]').innerText(), /参考基础温度/);
  const activeScore = await rsiScore.innerText();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'a-share-market-dashboard:ndx-temperature:thresholds:v1') throw new DOMException('存储已满','QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  assert.equal(await buyRsi.inputValue(), '39');
  assert.equal(await drawdownCut.inputValue(), '39');
  await vxnCut.fill('90');
  await settings.getByText('保存并重算').click();
  assert.match(await settings.locator('#ndx-parameter-status').innerText(), /未能保存参数/);
  assert.match(await thermometer.locator('[data-ndx-metric="vxnPercentile"] th').innerText(), /VXN 历史分位/);
  assert.equal(await vxnCut.inputValue(), '90');
  assert.equal(await rsiScore.innerText(), activeScore);
  indexFailed = false;
  const snapshot = JSON.parse(await readFile(new URL('../data/市场总览/nasdaq100-daily-cache.json',import.meta.url),'utf8'));
  daily.splice(0,daily.length,...snapshot.daily);
  await page.locator('[data-nasdaq-tab="signals"]').click();
  await thermometer.getByRole('button',{name:'刷新数据'}).click();
  await page.waitForFunction(date => document.querySelector('[data-ndx-date]').textContent.includes(date),snapshot.daily.at(-1).date);
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await replay.click();
  await result.waitFor({state:'visible'});
  const investment = page.getByRole('region',{name:'日定投策略',exact:true});
  await investment.getByRole('spinbutton',{name:'热区每日定投份额'}).fill('0');
  await investment.getByRole('spinbutton',{name:'冷区每日定投份额'}).fill('4.25');
  const dailyScale = thermometer.locator('[data-qqq-daily-scale] dd');
  const triggered = thermometer.locator('[data-qqq-year-triggered]');
  const annualSignalObservations = await dailyTemperatures(signalPlot);
  const through = annualSignalObservations.at(-1)[0], firstDate = through.slice(0,4) + '-01-01';
  const scoredDays = annualSignalObservations.filter(([date,,band]) => date >= firstDate && band !== null);
  let sessions = 0;
  for (let stamp=Date.parse(firstDate);stamp<=Date.parse(through);stamp+=86400000) {
    if (nasdaqTradingDay(new Date(stamp).toISOString().slice(0,10))) sessions++;
  }
  const yearLabel = units => {
    const sum = scoredDays.reduce((total,[,,band]) => total + units[band],0);
    const missing = sessions - scoredDays.length;
    return '本年累计已触发 ' + (scoredDays.length ? sum + ' 份' : '—') +
      (missing ? ' · ' + missing + ' 个交易日未计入' : '');
  };
  assert.equal(await triggered.textContent(),yearLabel([3,2,1,.5,9]));
  assert.equal(await dailyScale.first().textContent(),'3 份');
  assert.ok(await result.isVisible());
  const beforeSavingUnits = await temperatureViewport.locator('.price-rsi-plot').elementHandle();
  await investment.locator('button[type=submit]').click();
  assert.equal(await dailyScale.first().textContent(),'4.25 份');
  assert.equal(await dailyScale.last().textContent(),'0 份');
  assert.equal(await triggered.textContent(),yearLabel([4.25,2,1,.5,0]));
  assert.ok(await beforeSavingUnits.evaluate(el=>el.isConnected));
  assert.ok(await result.isVisible());
  await drawdownCut.fill('15');
  await buyIndicators.getByRole('spinbutton',{name:'收盘价均线周期（交易日）'}).fill('200');
  await strategy.getByRole('button',{name:'保存参数'}).click();
  for (const label of ['RSI','VXN 历史分位','历史高点回撤','日线 MA200 偏离率历史分位']) {
    await settings.getByLabel(label+'权重（%）',{exact:true}).fill('25');
  }
  await replay.click();
  await returnsReplay.click();
  const chart = temperatureViewport.locator('.price-rsi-svg');
  const readouts = await chart.evaluate(el=>JSON.parse(el.dataset.chartReadout));
  assert.equal(readouts.length,snapshot.daily.filter(row=>row.date>='2006-01-01' && row.date<='2026-12-31' && nasdaqTradingDay(row.date)).length);
  assert.match(readouts[0].label,/^2006-01-03.*\n温度样本不足/s);
  assert.equal(await chart.locator(':scope > path:not(.dt-segment-missing)').count(),5);
  assert.match(readouts[0].label,/历史高点回撤　-\d+\.\d{2}% · [1-5] 分/);
  assert.match(readouts[0].label,/日线 MA200 偏离率历史分位　样本不足/);
  const rings = chart.locator('[data-trade-date]');
  const marked = readouts.filter(point => point.label.includes('交易规则触发 · 月线 RSI(6)'));
  assert.ok(marked.length > 0);
  assert.ok(marked.every(p => p.label.includes('· MA200 ')));
  assert.deepEqual(await rings.evaluateAll(items => items.map(el => [el.dataset.tradeDate, +el.getAttribute('cx'), +el.getAttribute('cy')])),
    marked.map(point => [point.label.slice(0,10),point.x,point.y]));
  const strip = chart.locator('.temperature-band-strip');
  assert.deepEqual(await strip.locator('rect').evaluateAll(rects=>[...new Set(rects.map(r=>r.getAttribute('class')))].sort()),
    await chart.locator(':scope > path:not(.dt-segment-missing)').evaluateAll(paths=>paths.map(p=>p.getAttribute('class')).sort()));
  await chart.focus();
  await chart.press('Home');
  assert.ok(await page.locator('.chart-readout-tooltip').innerText() === readouts[0].label);
  await chart.press('End');
  assert.equal(await page.locator('.chart-readout-tooltip').innerText(),readouts.at(-1).label);
  const plot = temperatureViewport.locator('[data-dividend-price-rsi]');
  for (const width of [320,1440]) {
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(()=>{
      const plot=document.querySelector('#ndx-backtest-result [data-dividend-price-rsi]');
      return Number(plot.querySelector('svg').getAttribute('width'))===Math.max(240,Math.round(plot.getBoundingClientRect().width));
    });
    assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth));
    for (const action of [replay,returnsReplay]) {
      const b = await action.boundingBox();
      assert.ok(b && b.x >= 0 && b.x + b.width <= width);
    }
    assert.ok(await comparison.locator('..').evaluate(el => el.getBoundingClientRect().right <= innerWidth &&
      (innerWidth > 320 || el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'auto')));
    await plot.scrollIntoViewIfNeeded();
    await chart.press('End');
    const box=await page.locator('.chart-readout-tooltip').boundingBox();
    assert.ok(box && box.x>=0 && box.x+box.width<=width && box.y>=0 && box.y+box.height<=900);
  }
  const windowLabel = temperatureViewport.locator('[data-price-rsi-window]');
  assert.equal(await returnsCard.getByRole('table',{name:'年度定投份额',includeHidden:true}).count(),0);
  const returnsTable = returnsCard.getByRole('table',{name:'定投收益对照（年化、累计与当年收益率）'});
  assert.equal(await returnsTable.count(),0);
  const returnsViewport = returnsCard.locator('.qqq-return-chart.dividend-price-rsi');
  assert.equal(await returnsViewport.locator('[data-qqq-return-metric]').count(),0);
  const returnChart = returnsViewport.getByRole('img',{name:/账户累计收益率/});
  assert.equal(await returnChart.locator('text').first().textContent(),'账户累计收益率');
  const strokes = await returnsViewport.locator('path.return-line').evaluateAll(paths =>
    paths.map(path => [getComputedStyle(path).stroke,getComputedStyle(path).strokeDasharray]));
  assert.equal(strokes.length,8);
  assert.deepEqual(strokes.slice(0,4),strokes.slice(4));
  assert.equal(new Set(strokes.slice(0,4).map(([color])=>color)).size,4);
  assert.equal(await returnsViewport.locator('.return-legend .fixed').evaluate(el => getComputedStyle(el,'::before').borderTopStyle),'solid');
  const allPoints = await plot.evaluate(el => JSON.parse(el.dataset.dividendPriceRsi).data.points);
  const plotted = await returnChart.evaluate(svg => JSON.parse(svg.dataset.chartReadout));
  assert.deepEqual(plotted.map(p => p.label.slice(0,10)),allPoints.map(p => p.date));
  const closes = new Map(plotted.map(p => [p.label.slice(0,4),p.label.split('\n').slice(1)]));
  const originalWindow = await windowLabel.innerText();
  async function checkTradeWindow() {
    const dates = (await returnChart.evaluate(svg => JSON.parse(svg.dataset.chartReadout))).map(p=>p.label.slice(0,10));
    const selected = new Set(dates);
    const expected = {temperature:0,plan1:0,fixed:0};
    for (const [i,p] of allPoints.entries()) {
      if (!i || !selected.has(p.date)) continue;
      expected.fixed++;
      const band = allPoints[i-1].band;
      if (p.gap || band == null) continue;
      expected.temperature += [4.25,2,1,.5,0][band];
      expected.plan1++;
    }
    for (const [key,units] of Object.entries(expected)) {
      const row = comparison.locator(`[data-investment-series="${key}"]`);
      assert.equal(await row.locator('[data-units-bought]').textContent(),units.toLocaleString('zh-CN'));
      assert.equal(await row.locator('[data-units-sold]').textContent(),'0');
    }
    assert.equal(await comparison.locator('[data-investment-window]').textContent(),await returnsViewport.locator('[data-price-rsi-window]').textContent());
  }
  await checkTradeWindow();
  await returnsViewport.locator('[data-price-rsi-year]').selectOption('2013');
  await checkTradeWindow();
  await returnChart.press('End');
  assert.match(await page.locator('.chart-readout-tooltip').innerText(),/^2013-12-31/);
  const accountsTable = returnsCard.getByRole('table',{name:/年度资金与账户收益/});
  const accountRows = await accountsTable.locator('tbody tr').evaluateAll(rows => rows.map(row => Array.from(row.cells,c=>c.textContent)));
  assert.equal(accountRows.length,closes.size);
  for (const [date,,,,,cumulative] of accountRows) {
    const [strategy,baseline] = cumulative.split(' / ');
    assert.ok(closes.get(date.slice(0,4)).includes('当前日定投 '+strategy));
    assert.ok(closes.get(date.slice(0,4)).includes('每日 1 份 '+baseline));
  }
  assert.equal(await page.locator('.chart-readout-tooltip').innerText(),
    ['2013-12-31',...closes.get('2013')].join('\n'));
  await returnChart.press('ArrowLeft');
  assert.match(await page.locator('.chart-readout-tooltip').innerText(),/^2013-12-30/);
  await returnsViewport.locator('[data-price-rsi-zoom="in"]').click();
  const returnWindow = returnsViewport.locator('[data-price-rsi-window]');
  assert.doesNotMatch(await returnWindow.innerText(),/^2013-01-01 — 2013-12-31$/);
  const beforePan = await returnWindow.innerText();
  await returnsViewport.locator('[data-price-rsi-brush="move"]').press('ArrowLeft');
  assert.notEqual(await returnWindow.innerText(),beforePan);
  await checkTradeWindow();
  await returnChart.dblclick();
  assert.equal(await returnWindow.innerText(),originalWindow);
  await checkTradeWindow();
  await returnsViewport.locator('[data-price-rsi-range="3"]').click();
  await checkTradeWindow();
  await returnChart.click({position:{x:150,y:110}});
  assert.match(await returnsViewport.locator('[data-price-rsi-anchor]').innerText(),/已固定 2026-/);
  assert.equal(await windowLabel.innerText(),originalWindow);
  const barChart = returnsCard.getByRole('img',{name:'各策略年度收益率和净买入份额，虚线为每日一份基准'});
  const periods = [...accountRows].reverse().map(([date,,,,period]) => {
    const [strategy,baseline] = period.split(' / ');
    return [date,'当前日定投 '+strategy,'每日 1 份 '+baseline].join('\n');
  });
  const buys = new Map();
  for (const [i,day] of allPoints.entries()) {
    const year = day.date.slice(0,4);
    const amounts = buys.get(year) ?? [0,0];
    const band = i && !day.gap ? allPoints[i-1].band : null;
    if (band != null) amounts[0] += [4.25,2,1,.5,0][band];
    if (i) amounts[1]++;
    buys.set(year,amounts);
  }
  for (const [date,deposits,bought,sold] of accountRows) {
    const [a,b] = buys.get(date.slice(0,4));
    assert.equal(bought,a.toLocaleString('zh-CN')+' / '+b);
    assert.equal(deposits,bought);
    assert.equal(sold,'0 / 0');
  }
  const yearLabelsForBars = await barChart.evaluate(svg => JSON.parse(svg.dataset.chartReadout).map(p => p.label));
  const chartLabels = await returnsCard.locator('.qqq-annual-bars .return-legend span').allTextContents();
  assert.deepEqual(chartLabels.slice(0,-1),['当前日定投',namedPlan,zeroPlan,'基准 · 每日 1 份']);
  assert.equal(await barChart.locator('.units-bar').count(),periods.length*3);
  assert.equal(await barChart.locator('.fixed rect').count(),0);
  assert.equal(await barChart.locator('.annual-benchmark path').count(),2);
  assert.equal(await barChart.locator('.annual-benchmark circle').count(),periods.length*2);
  assert.equal(await barChart.locator('.annual-benchmark path').first().evaluate(el=>getComputedStyle(el).strokeDasharray),'5px, 4px');
  for (const [i,label] of periods.entries()) {
    const [date,temp,fixed] = label.split('\n');
    const [a,b] = buys.get(date.slice(0,4));
    const lines = yearLabelsForBars[i].split('\n');
    assert.deepEqual([lines[0],lines[1],lines.at(-1)],[date,temp+' · 净买入 '+a.toLocaleString('zh-CN')+' 份','基准 · '+fixed+' · 净买入 '+b+' 份']);
    assert.ok(lines.some(line => line.startsWith(namedPlan+' ')));
    assert.ok(lines.includes(zeroPlan+' — · 净买入 0 份'));
  }
  const baseline = Number(await barChart.locator('.zero').getAttribute('y1'));
  const bars = await barChart.locator('.return-bar').evaluateAll(rects => rects.map(r => [+r.getAttribute('y'),+r.getAttribute('height')]));
  assert.ok(bars.some(([y,h]) => y === baseline && h > 1));
  assert.ok(bars.some(([y,h]) => y < baseline && Math.abs(y+h-baseline)<1e-8));
  const ratios = returnsCard.locator('.investment-ratios');
  const ratioYear = ratios.getByRole('combobox',{name:'收益率与资金占用对比年份'});
  assert.equal(await ratioYear.inputValue(),accountRows[0][0].slice(0,4));
  const currentRatios = ratios.locator('.ratio-groups section').first();
  for (const pick of ['2013','2022']) {
    await ratioYear.selectOption(pick);
    const [date,funding,,,period] = accountRows.find(row=>row[0].startsWith(pick));
    const [units,baseUnits] = funding.replaceAll(',','').split(' / ').map(Number);
    const [rate,baseRate] = period.split(' / ');
    assert.ok((await ratios.locator('.ratio-basis').innerText()).includes(date));
    assert.deepEqual(await currentRatios.locator('.ratio-reading small').allTextContents(),[units.toLocaleString('zh-CN')+' 份',rate]);
    assert.equal(await currentRatios.locator('.ratio-reading strong').first().textContent(),(units/baseUnits).toLocaleString('zh-CN',{maximumFractionDigits:2})+'×');
    assert.equal(await ratios.locator('.ratio-note').count(),Number(parseFloat(baseRate)<0));
  }
  assert.equal(await ratios.locator('.ratio-groups section').count(),3);
  await barChart.scrollIntoViewIfNeeded();
  await barChart.press('End');
  assert.equal(await page.locator('.chart-readout-tooltip').innerText(),yearLabelsForBars.at(-1));
  const annualCounts = new Map();
  for (const {date,band} of allPoints) {
    const year = date.slice(0,4);
    const stat = annualCounts.get(year) ?? {investmentUnits:0, scored:0};
    if (band !== null) stat.scored++;
    if (band != null) stat.investmentUnits += [4.25,2,1,0.5,0][band];
    annualCounts.set(year,stat);
  }
  const fullRange = await windowLabel.innerText();
  assert.equal(annualCounts.size,21);
  const yearsWithScores = [...annualCounts.values()].filter(year => year.scored > 0);
  const mean = yearsWithScores.reduce((total, year) => total + year.investmentUnits, 0) / yearsWithScores.length;
  assert.equal(await returnsCard.locator('.ndx-investment-average').innerText(),
    `年均定投份额 ${mean.toLocaleString('zh-CN',{maximumFractionDigits:2})} 份 · ${yearsWithScores.length} 个有评分年份`);
  await temperatureViewport.locator('[data-price-rsi-year]').selectOption('2006');
  assert.equal(await windowLabel.innerText(),'2006-01-03 — 2006-12-31');
  assert.ok(await returnsCard.locator('.ndx-investment-average + details > summary').isVisible());
  assert.equal(await chart.locator('.dt-segment-missing').count(),1);
  const firstYearPoints = allPoints.filter(p => p.date.startsWith('2006-'));
  assert.equal(await strip.locator('rect').count() > 0, firstYearPoints.some(p => p.band !== null));
  assert.equal(await rings.count(),firstYearPoints.filter(p => p.tradeSignal).length);
  const labels = new Set(readouts.map(point => point.label));
  for (const months of [3,6,12,36,60,120]) {
    const preset = temperatureViewport.locator(`[data-price-rsi-range="${months}"]`);
    await preset.click();
    assert.equal(await preset.getAttribute('aria-pressed'),'true');
    assert.ok(await chart.evaluate(el=>JSON.parse(el.dataset.chartReadout).length) < readouts.length);
  }
  assert.ok(await strip.locator('rect').count()>0);
  await temperatureViewport.locator('[data-price-rsi-year]').selectOption('2022');
  assert.equal(await windowLabel.innerText(), '2022-01-01 — 2022-12-31');
  const zoomedLabels = await chart.evaluate(el=>JSON.parse(el.dataset.chartReadout).map(p=>p.label));
  assert.ok(zoomedLabels.length > 240 && zoomedLabels.every(label=>labels.has(label)));
  await chart.scrollIntoViewIfNeeded();
  await chart.click({position:{x:160,y:125}});
  assert.match(await temperatureViewport.locator('[data-price-rsi-anchor]').innerText(), /已固定 2022-/);
  const pinnedDate = (await temperatureViewport.locator('[data-price-rsi-anchor]').innerText()).slice(-10);
  const tooltip = page.locator('.chart-readout-tooltip');
  assert.equal(await tooltip.innerText(),zoomedLabels.find(label=>label.startsWith(pinnedDate)));
  const metricLines = (await tooltip.innerText()).split('\n').slice(2);
  assert.equal(metricLines.length,5);
  assert.match(metricLines[0],/RSI.*　\d+\.\d{2} · [1-5] 分$/);
  for (const line of metricLines.slice(1)) assert.match(line,/　-?\d+\.\d{2}% · [1-5] 分$/);
  await temperatureViewport.locator('[data-price-rsi-zoom="in"]').click();
  await temperatureViewport.locator('[data-price-rsi-unpin]').click();
  const beforeWheel = await plot.getAttribute('data-view-start');
  await chart.hover();
  await page.mouse.wheel(0,-100);
  await page.waitForFunction(start => document.querySelector('#ndx-backtest-result .price-rsi-plot').dataset.viewStart !== start,beforeWheel);
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  const dragFrom = await plot.getAttribute('data-view-start');
  await page.mouse.move(box.x+box.width/2,box.y+100);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+40,box.y+100,{steps:4});
  await page.mouse.up();
  assert.notEqual(await plot.getAttribute('data-view-start'),dragFrom);
  await chart.dblclick();
  assert.equal(await windowLabel.innerText(),fullRange);
  const handle = temperatureViewport.locator('[data-price-rsi-brush="start"]');
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  await page.mouse.move(handleBox.x+handleBox.width-3,handleBox.y+30);
  await page.mouse.down();
  await page.mouse.move(handleBox.x+handleBox.width+80,handleBox.y+30,{steps:4});
  await page.mouse.up();
  assert.notEqual(await windowLabel.innerText(),fullRange);
  const endHandle = temperatureViewport.locator('[data-price-rsi-brush="end"]');
  await endHandle.press('PageDown');
  const beforeMove = await windowLabel.innerText();
  await temperatureViewport.locator('[data-price-rsi-brush="move"]').press('ArrowRight');
  assert.notEqual(await windowLabel.innerText(),beforeMove);
  await endHandle.press('Escape');
  assert.equal(await windowLabel.innerText(),fullRange);
  await page.setViewportSize({width:320,height:900});
  await temperatureViewport.locator('[data-price-rsi-range="3"]').click();
  assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await replay.click();
  assert.equal(await windowLabel.innerText(),fullRange);
  const allStrategiesChart = await barChart.elementHandle();
  await selector.selectOption(namedPlan);
  assert.ok(await allStrategiesChart.evaluate(el=>el.isConnected));
  const scroll = returnsCard.locator('.annual-bars-scroll');
  assert.ok(await scroll.evaluate(el=>el.scrollWidth > el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  page.once('dialog',dialog=>dialog.accept());
  await investment.getByRole('button',{name:'删除：'+namedPlan,exact:true}).click();
  assert.equal(await selector.inputValue(),'');
  assert.equal(await ratioYear.inputValue(),'2022');
  assert.equal(await ratios.locator('.ratio-groups section').count(),2);
  assert.ok(await ratios.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth));
  assert.ok(!(await overlayLabels.allTextContents()).includes(namedPlan));
  assert.equal(await comparison.getByRole('button',{name:namedPlan,exact:true}).count(),0);
  assert.ok(!(await returnsCard.locator('.qqq-annual-bars .return-legend span').allTextContents()).includes(namedPlan));
  assert.deepEqual(errors, []);
  console.log('PASS NDX wave editing and temperature backtest ranges, zoom, panning, overview handles, keyboard and responsive layout');
} finally { await browser.close(); }
