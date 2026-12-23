import {testInvestmentServer} from './qqq-config-server.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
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
const warmup = [];
for (let t = Date.UTC(2023,11,1); t < Date.UTC(2025,11,1); t += 86400000) {
  const date = new Date(t).toISOString().slice(0,10);
  if (nasdaqTradingDay(date)) warmup.push({date,close:120});
}
daily.unshift(...warmup);
const browser = await chromium.launch({ headless:true, executablePath });
const configServer = await testInvestmentServer();
try {
  const page = await browser.newPage({ viewport:{width:1440,height:1000}, reducedMotion:'reduce' });
  const errors = [];
  await page.addInitScript(() => {
    const legacyKey = 'a-share-market-dashboard:qqq-strategy-details:v1';
    if (!localStorage.getItem(legacyKey)) localStorage.setItem(legacyKey,JSON.stringify({buy:[],sell:[],enhancementName:'旧增强策略'}));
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
    const breakdown = thermometer.getByRole('region',{name:'技术面温度指标明细'});
    const table = breakdown.getByRole('table',{name:'技术面温度计评分',exact:true});
    assert.ok(await table.isVisible());
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['指标','实际值','计算日期','评分','权重','加权分']);
    assert.equal(await table.locator('tfoot th').getAttribute('colspan'), '5');
    assert.ok(await breakdown.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
    const signal = thermometer.getByRole('region',{name:'日定投信号'});
    assert.ok(await signal.isVisible());
    assert.equal(await signal.locator('[data-ndx-date]').count(),0);
    const refresh = thermometer.locator('[data-ndx-date] + [data-ndx-refresh]');
    const dateBox = await thermometer.locator('[data-ndx-date]').boundingBox();
    const refreshBox = await refresh.boundingBox();
    assert.ok(dateBox && refreshBox && dateBox.x + dateBox.width <= refreshBox.x);
    assert.ok(Math.abs(dateBox.y + dateBox.height / 2 - refreshBox.y - refreshBox.height / 2) < 2);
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
  const strategyGroup = page.locator('#nasdaq-strategy-panel > details:has(> #qqq-strategy-details)');
  const strategyToggle = strategyGroup.locator(':scope > summary');
  const checkStrategyLayout = async () => {
    const panel = page.locator('#nasdaq-strategy-panel');
    assert.ok(await panel.isVisible());
    assert.equal(await panel.locator('summary').filter({hasText:/^加仓计划$/}).count(), 0);
    assert.equal(await panel.getByRole('region',{name:'仓位信号'}).count(), 0);
    assert.equal(await panel.getByRole('region',{name:'仓位管理',exact:true}).count(),0);
    assert.equal(await panel.getByText('初始化金额设置',{exact:true}).count(),0);
    const placeholder = panel.getByRole('region',{name:'回测仓位管理',exact:true});
    assert.ok(await placeholder.isVisible());
    assert.ok(await placeholder.evaluate(el=>el.parentElement.id === 'ndx-investment-backtests'
      && el.getBoundingClientRect().right <= innerWidth));
    assert.equal(await placeholder.locator('button,input,select,output').count(),0);
    const details = panel.getByRole('region',{name:'增强仓位交易策略',exact:true});
    const rebalance = panel.locator('#qqq-daily-investment + #qqq-annual-rebalance');
    const returns = strategyGroup.locator(':scope > #ndx-returns-card');
    const rolling = strategyGroup.locator(':scope > #ndx-returns-card + #ndx-rolling-card');
    const technicalGroup = page.locator('#nasdaq-strategy-panel > details:has(> #ndx-temperature-parameters)');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    const nav = await page.getByRole('navigation',{name:'QQQ策略页面'}).boundingBox();
    const heading = await technicalGroup.locator(':scope > summary').boundingBox();
    assert.ok(await technicalGroup.evaluate(el=>el === el.parentElement.firstElementChild));
    const gap = heading.y - nav.y - nav.height;
    assert.ok(gap >= 0 && gap <= 32, `Unexpected gap above the first strategy section: ${gap}px`);
    assert.equal(await strategyGroup.evaluate(el=>el.open),false);
    assert.ok(await returns.isHidden());
    assert.ok(await rolling.isHidden());
    assert.match(await returns.getAttribute('aria-labelledby'),/^ndx-returns-title$/);
    assert.ok(await details.isHidden());
    assert.ok(await rebalance.isHidden());
    await strategyToggle.press('Enter');
    await details.waitFor({state:'visible'});
    assert.ok(await rebalance.isVisible());
    assert.ok(await returns.evaluate(el=>el.previousElementSibling.id === 'qqq-annual-rebalance'
      && el.querySelector('[data-ndx-returns-backtest]').form === null
      && el.querySelector('[data-ndx-returns-status]').getAttribute('role') === 'status'
      && el.getBoundingClientRect().right <= innerWidth));
    assert.deepEqual(await rebalance.locator('dt').allTextContents(), ['再平衡日期','减仓触发规则','减仓金额']);
    assert.match(await rebalance.locator('dd').first().innerText(), /12 月 1 日.*下一交易日/);
    assert.ok(await rebalance.getByRole('heading',{name:'再平衡策略',exact:true}).isVisible());
    assert.equal(await rebalance.getByRole('spinbutton',{name:'提取比例（%）'}).inputValue(),'30');
    assert.ok(await rebalance.evaluate(el=>el.scrollWidth<=el.clientWidth));
    const groups = panel.locator(':scope > details');
    assert.deepEqual(await groups.locator(':scope > summary').allTextContents(), ['技术面温度计','基本面温度计','613策略']);
    assert.equal(await technicalGroup.evaluate(el=>el.open),false);
    const periods = rolling.getByRole('group',{name:'定投年限'});
    assert.equal(await periods.getByRole('button',{pressed:true}).innerText(),'十年');
    const originalOverview = await returns.locator('[data-ndx-returns-overview] [data-dividend-price-rsi]').elementHandle();
    for (const term of ['三年','五年','十年']) {
      const button = periods.getByRole('button',{name:term,exact:true});
      await button.press('Enter');
      assert.equal(await periods.getByRole('button',{pressed:true}).innerText(),term);
      assert.ok(await rolling.getByRole('heading',{name:`不同起投年份的${term}定投收益对比`,exact:true}).isVisible());
      assert.ok((await rolling.locator('[data-ndx-rolling-results]').innerText()).includes(term));
      assert.ok(await originalOverview.evaluate(el=>el.isConnected));
    }
    const previousResult = await returns.locator('[data-ndx-returns-overview] [data-dividend-price-rsi]').elementHandle();
    const previousRolling = await rolling.locator('[data-ndx-rolling-results] > *').first().elementHandle();
    assert.ok(previousResult && previousRolling);
    assert.ok(await rolling.evaluate(el=>el.getBoundingClientRect().right <= innerWidth
      && getComputedStyle(el).borderTopWidth === '1px'
      && el.getBoundingClientRect().top > el.previousElementSibling.getBoundingClientRect().bottom));
    await strategyToggle.press('Space');
    await details.waitFor({state:'hidden'});
    assert.ok(await rebalance.isHidden());
    assert.ok(await returns.isHidden());
    assert.ok(await rolling.isHidden());
    assert.ok(await placeholder.isVisible());
    assert.ok(await panel.locator('#qqq-daily-investment').isHidden());
    await technicalGroup.locator(':scope > summary').press('Enter');
    await technicalGroup.locator('#ndx-temperature-parameters').waitFor({state:'visible'});
    assert.equal(await strategyGroup.evaluate(el=>el.open),false);
    await strategyToggle.click();
    await details.waitFor({state:'visible'});
    assert.ok(await returns.isVisible());
    assert.ok(await rolling.isVisible());
    assert.ok(await previousResult.evaluate(el=>el.isConnected));
    assert.ok(await previousRolling.evaluate(el=>el.isConnected));
    assert.equal(await panel.locator('[data-fib-direction]').count(), 0);
    assert.ok(await panel.locator('#ndx-temperature-parameters form :is(input,select,button)').evaluateAll(fields =>
      fields.every(field => field.offsetWidth > 0 && field.getBoundingClientRect().right <= innerWidth)));
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    const daily = await panel.locator('#qqq-daily-investment').boundingBox();
    const annual = await rebalance.boundingBox();
    assert.ok(daily.y + daily.height < annual.y);
  };
  const high = editor.locator('[name="high"]'), low = editor.locator('[name="low"]');
  const save = editor.getByRole('button',{name:'保存并重算'});
  await page.clock.install({time:new Date('2026-12-04T03:00:00Z')});
  const waitForSave = () => page.waitForFunction(() => !document.getElementById('qqq-daily-investment').hasAttribute('aria-busy'));
  await configServer.attach(page);
  await page.goto('http://127.0.0.1:49888/');
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-open-nasdaq-grid]').click();
  await checkTodayLayout();
  const calculationDate = metric => thermometer.locator(`[data-ndx-metric="${metric}"] td`).nth(1);
  const vxnReading = thermometer.locator('[data-ndx-metric="vxnPercentile"] td').first();
  assert.equal(await vxnReading.innerText(), '缺同日收盘');
  assert.equal(await calculationDate('vxnPercentile').innerText(), '—');
  assert.equal(await calculationDate('rsi').locator('time').getAttribute('datetime'), signalDate);
  assert.equal(await calculationDate('peakDrawdown').innerText(), signalDate);
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').innerText(),'暂无法判定');
  assert.match(await thermometer.locator('[data-qqq-daily-basis]').innerText(),/VXN/);
  assert.equal(await thermometer.locator('[data-qqq-daily-dial] .qqq-gauge-needle line').count(),0);
  const ndxOverview = page.locator('#nasdaq100-card');
  const overviewScore = ndxOverview.locator('[data-overview-temperature-score]');
  const overviewPointer = ndxOverview.locator('.dt-temperature-pointer');
  assert.equal(await overviewScore.textContent(), '—');
  assert.equal(await overviewPointer.count(), 0);
  availableVxn = vxn;
  const initialRequests = vxnRequests;
  await page.clock.fastForward(6 * 60_000);
  const aligned = vxn.daily.filter(([date]) => date <= signalDate);
  const latestClose = aligned.at(-1)[1];
  const expected = (100 * aligned.filter(([,close]) => close <= latestClose).length / aligned.length).toFixed(2) + '%';
  await page.waitForFunction(value => document.querySelector('[data-ndx-metric="vxnPercentile"] td')?.textContent === value, expected);
  assert.equal(await calculationDate('vxnPercentile').innerText(), signalDate);
  assert.equal(await thermometer.locator('[data-qqq-daily-dial] .qqq-gauge-needle line').count(),1);
  assert.equal(await thermometer.locator('[data-ndx-date]').innerText(), '收盘 ' + signalDate);
  assert.ok(await thermometer.locator('[data-qqq-daily-basis]').isHidden());
  const technicalGauge = thermometer.locator('[data-qqq-technical-gauge]');
  const [score, bandName] = (await technicalGauge.locator('.qqq-gauge-value').textContent()).split(' · ');
  assert.match(score, /^[1-5]\.\d{2}$/);
  assert.equal(await overviewScore.textContent(), score);
  assert.equal(await ndxOverview.locator('[data-overview-band]').textContent(), bandName);
  const position = await overviewPointer.evaluate(el => parseFloat(el.style.left) / 100);
  const dialX = Number(await technicalGauge.locator('line').getAttribute('x2'));
  assert.ok(Math.abs(dialX - (112 + 68 * Math.cos(Math.PI * (1 - position)))) < 0.01);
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
  await page.emulateMedia({reducedMotion:'no-preference'});
  await checkStrategyLayout();
  const activeBand = await thermometer.locator('[data-qqq-daily-scale] [aria-current] dt').textContent();
  const activeField = page.getByRole('spinbutton',{name:activeBand+'每日定投份额'});
  const previousUnits = await activeField.inputValue();
  const saveAllocation = page.locator('#qqq-daily-investment button[type=submit]');
  await activeField.fill('-0.5');
  await saveAllocation.click(); await waitForSave();
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').textContent(),'历史试算 · 减仓 0.5 份');
  await activeField.fill(previousUnits);
  await saveAllocation.click(); await waitForSave();
  const strategy = page.getByRole('region', {name:'增强仓位交易策略',exact:true});
  const buyRules = strategy.getByRole('region', {name:'交易规则'});
  assert.equal(await thermometer.locator('[data-ndx-reference]').count(), 0);
  const buyIndicators = buyRules.getByRole('table', {name:'交易指标'});
  const buyRsi = buyIndicators.getByRole('spinbutton', {name:'动态月线 RSI(6) 下穿门槛'});
  const drawdownCut = buyIndicators.getByRole('spinbutton', {name:'距波段高点跌幅门槛（%）'});
  const rsiScore = thermometer.locator('[data-ndx-metric="rsi"] td').nth(2);
  const settings = page.getByRole('region', {name:'技术面温度计参数', exact:true});
  assert.equal(await buyRsi.inputValue(), '39');
  assert.deepEqual(await buyIndicators.locator('thead th').allTextContents(), ['指标', '门槛']);
  assert.equal(await thermometer.locator('[data-qqq-technical-gauge] .qqq-gauge-needle line').count(),1);
  const firstCut = settings.locator('[name="rsi0"]');
  assert.ok(await firstCut.isVisible());
  assert.deepEqual(await settings.locator('thead th').allTextContents(), ['指标','冷/凉界','凉/平界','平/温界','温/热界']);
  assert.equal(await settings.locator('[name="drawdownCold"]').count(), 0);
  assert.equal(await thermometer.locator('[data-ndx-metric]').count(), 5);
  assert.deepEqual(await thermometer.locator('[data-ndx-metric] td:nth-child(5)').allTextContents(), ['50%', '50%', '0%', '0%', '0%']);
  assert.equal(await settings.locator('.ndx-thresholds tbody tr').count(), 5);
  assert.equal(await thermometer.locator('[data-ndx-metric="threeYearDrawdown"] td').first().innerText(), '样本不足');
  assert.equal(await thermometer.locator('[data-ndx-metric="peakDrawdown"] td').first().innerText(), '-25.00%');
  assert.equal(await settings.locator('[name="ma200Percentile0"]').inputValue(), '5');
  assert.equal(await thermometer.locator('[data-ndx-metric="ma200Percentile"] td').first().innerText(), '样本不足');
  const replayCard = page.getByRole('region',{name:'温度计回测',exact:true});
  const returnsCard = page.getByRole('region',{name:'日定投收益率',exact:true});
  const replay = replayCard.getByRole('button', {name:'温度计回测',exact:true});
  const result = replayCard.getByRole('region', {name:'温度回测结果'});
  const temperatureViewport = result.locator('div.dividend-price-rsi').first();
  const technicalToggle = page.locator('#nasdaq-strategy-panel > details > summary').filter({hasText:/^技术面温度计$/});
  await result.waitFor({state:'visible'});
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.ok(await replayCard.evaluate(card => card.previousElementSibling.id === 'ndx-temperature-parameters'
    && card.parentElement.tagName === 'DETAILS' && card.querySelector('button').form === null));
  const [parametersBox, replayBox] = await Promise.all([settings.boundingBox(), replayCard.boundingBox()]);
  assert.ok(replayBox.y > parametersBox.y + parametersBox.height);
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /完成回测/);
  const monthDistribution = result.getByRole('region',{name:'温区月份分布'});
  const monthChart = monthDistribution.getByRole('region',{name:'按温区排列的年月'});
  const allMonths = monthChart.locator('.ndx-month-stack time');
  const checkMonthShares = async () => {
    const months = await allMonths.allTextContents();
    const total = new Set(months).size;
    const counts = (await monthChart.locator('[data-ndx-month-count]').allTextContents()).map(parseFloat);
    const shares = await monthChart.locator('[data-ndx-month-share]').allTextContents();
    assert.equal(counts.reduce((sum,count)=>sum+count,0),months.length);
    assert.equal(shares.length,5);
    shares.forEach((share,i)=>assert.equal(share,`${(counts[i] / total * 100).toFixed(1)}%`));
  };
  assert.ok(await monthChart.isVisible());
  assert.equal(await monthDistribution.locator('[data-ndx-month-count]').count(),5);
  assert.ok(await monthChart.locator('.ndx-month-column').evaluateAll(columns => columns.every(column => {
    const months = [...column.querySelectorAll('time')];
    const count = parseInt(column.querySelector('[data-ndx-month-count]').textContent,10);
    return months.length === count && new Set(months.map(month=>month.dateTime)).size === count
      && months.every(month => month.dateTime === month.textContent);
  })));
  const allMonthLabels = await allMonths.allTextContents();
  assert.ok(allMonthLabels.length > 0);
  assert.match(await monthDistribution.locator('[data-ndx-month-coverage]').innerText(), /冷、热区按日收盘统计月内命中天数/);
  const monthPlot = temperatureViewport.locator('[data-dividend-price-rsi]');
  const monthPoints = await monthPlot.evaluate(el=>JSON.parse(el.dataset.dividendPriceRsi).data.points);
  const checkMonthDays = async () => {
    const [start,end] = await monthPlot.evaluate(el=>[Number(el.dataset.viewStart),Number(el.dataset.viewEnd)]);
    for (const band of [0,4]) {
      const expected = new Map();
      for (const point of monthPoints) {
        const time = Date.parse(point.date);
        if (point.band !== band || time < start || time > end) continue;
        const month = point.date.slice(0,7);
        expected.set(month,(expected.get(month) ?? 0) + 1);
      }
      const rows = monthChart.locator('.ndx-month-column').nth(band).locator('li');
      const actual = await rows.evaluateAll(items=>items.map(item=>[
        item.querySelector('time').dateTime,parseInt(item.querySelector('[data-ndx-month-days]').textContent,10)
      ]));
      assert.deepEqual(actual,[...expected]);
    }
  };
  await checkMonthDays();
  assert.equal(await monthChart.locator('.ndx-month-column').nth(1).locator('[data-ndx-month-days]').count(),0);
  await checkMonthShares();
  const enterMonthFullscreen = monthDistribution.getByRole('button',{name:'全屏',exact:true});
  await enterMonthFullscreen.click();
  const exitMonthFullscreen = page.getByRole('button',{name:'退出全屏',exact:true});
  await exitMonthFullscreen.waitFor();
  assert.ok(await page.locator('.ndx-month-panel').evaluate(panel =>
    document.fullscreenElement === panel || panel.closest('dialog')?.open));
  assert.deepEqual(await allMonths.allTextContents(),allMonthLabels);
  await checkMonthShares();
  await exitMonthFullscreen.click();
  await enterMonthFullscreen.waitFor();
  assert.ok(await enterMonthFullscreen.evaluate(button=>button === document.activeElement));
  const monthRange = result.locator('[data-price-rsi-year]');
  await monthRange.selectOption('2026');
  const selectedMonths = await allMonths.allTextContents();
  assert.deepEqual(selectedMonths,allMonthLabels.filter(month=>month.startsWith('2026-')));
  assert.ok(selectedMonths.length < allMonthLabels.length);
  await checkMonthDays();
  await checkMonthShares();
  const plotBeforeFold = await temperatureViewport.locator('[data-dividend-price-rsi]').elementHandle();
  await technicalToggle.press('Enter');
  await replayCard.waitFor({state:'hidden'});
  assert.ok(await settings.isHidden());
  assert.ok(await returnsCard.isVisible());
  await technicalToggle.press('Enter');
  await result.waitFor({state:'visible'});
  assert.ok(await plotBeforeFold.evaluate(el=>el.isConnected));
  assert.equal(await monthRange.inputValue(), '2026');
  assert.deepEqual(await allMonths.allTextContents(), selectedMonths);
  await result.locator('[data-price-rsi-zoom="reset"]').click();
  assert.deepEqual(await allMonths.allTextContents(),allMonthLabels);
  assert.ok(await monthDistribution.evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.match(await result.innerText(), /起始行情不完整/);
  const profileEditor = page.locator('#qqq-daily-investment');
  const nameField = profileEditor.getByLabel('回测方案名称');
  const saveProfile = profileEditor.getByRole('button',{name:'保存',exact:true});
  const returnsReplay = returnsCard.getByRole('button',{name:'收益率回测',exact:true});
  const waitForReturnReplay = () => returnsCard.locator('[data-ndx-returns-backtest]:enabled').waitFor();
  const returnsBody = page.locator('#ndx-returns-result');
  assert.ok(await returnsCard.getByRole('heading',{name:'年度回测明细',level:4}).isVisible());
  const selector = returnsCard.locator('[data-ndx-profile]');
  assert.equal(await replayCard.locator('select[data-ndx-profile]').count(),0);
  assert.ok(await returnsBody.isVisible());
  await returnsReplay.evaluate(button => {
    button.addEventListener('click',() => requestAnimationFrame(() => {
      const card = button.closest('#ndx-returns-card');
      window.returnReplayFrame = {
        button:button.innerText, disabled:button.disabled,
        message:card.querySelector('[data-ndx-returns-status]').innerText,
        busy:card.querySelector('[data-ndx-returns-body]').getAttribute('aria-busy')
      };
    }),{once:true});
  });
  await returnsReplay.click();
  await waitForReturnReplay();
  const recordStatus = await returnsCard.locator('[data-ndx-returns-status]').innerText();
  const savedRun = recordStatus.match(/已保存 (\d+) 份计算记录至 (data\/日定投回测记录\/\S+)/);
  assert.ok(savedRun,recordStatus);
  const statusAppearance = await replayCard.locator('.qqq-backtest-status').or(returnsCard.locator('.qqq-backtest-status')).evaluateAll(statuses => statuses.map(status => {
    const button = status.previousElementSibling.getBoundingClientRect();
    const message = status.getBoundingClientRect();
    const {color,fontSize,lineHeight,textAlign} = getComputedStyle(status);
    return {color,fontSize,lineHeight,textAlign,
      belowButton:message.height > 0 && message.top >= button.bottom,
      rightAligned:Math.abs(message.right - button.right) < 1};
  }));
  assert.equal(statusAppearance.length,2);
  assert.deepEqual(statusAppearance[0],statusAppearance[1]);
  assert.equal(statusAppearance[0].belowButton,true);
  assert.equal(statusAppearance[0].rightAligned,true);
  const journals = await configServer.journals(savedRun[2]);
  assert.equal(journals.length,Number(savedRun[1]));
  assert.ok(journals.some(records=>records[0].策略标识 === 'fixed'));
  for (const records of journals) {
    const days = records.filter(r=>r.类型 === '逐日计算');
    assert.equal(days[0].日期,records[0].开始日期);
    assert.equal(days.at(-1).日期,records[0].结束日期);
    assert.ok(Math.abs(days.at(-1)['期末账户总值（元）']-records.at(-1)['期末账户总值（元）']) < 0.001);
  }
  assert.deepEqual(await page.evaluate(()=>window.returnReplayFrame),{
    button:'计算中…',disabled:true,message:'正在计算收益率…',busy:'true'
  });
  assert.equal(await returnsBody.getAttribute('aria-busy'),null);
  assert.match(await returnsCard.locator('[data-ndx-returns-status]').innerText(), /收益率回测已完成 · \d{1,2}:\d{2}:\d{2}/);
  assert.ok(await returnsBody.isVisible());
  const fundingMode = returnsCard.getByLabel('回测入金方式');
  assert.equal(await fundingMode.inputValue(),'equal');
  const equalChart = returnsCard.getByRole('figure',{name:'账户累计收益率走势',exact:true});
  assert.ok(await returnsCard.getByRole('button',{name:'近1年',exact:true}).isVisible());
  await returnsCard.getByRole('button',{name:'近1年',exact:true}).click();
  const equalTable = returnsCard.getByRole('table',{name:/日定投方案收益对比/});
  const principal = Number((await equalTable.locator('[data-common-principal]').innerText()).replaceAll(',',''));
  assert.ok(principal>0);
  for (const row of await equalTable.locator('tbody tr').all()) {
    const rowPrincipal = Number((await row.locator('[data-net-principal-yuan]').innerText()).replaceAll(',',''));
    assert.equal(rowPrincipal,principal);
  }
  await equalChart.locator('.price-rsi-svg').dblclick();
  await fundingMode.selectOption('needed'); await waitForSave();
  await waitForReturnReplay();
  const tempPlot = temperatureViewport.locator('[data-dividend-price-rsi]');
  await temperatureViewport.locator('[data-price-rsi-range="3"]').click();
  await tempPlot.locator('.price-rsi-svg').click({position:{x:140,y:70}});
  const pinned = await temperatureViewport.locator('[data-price-rsi-anchor]').innerText();
  const tempWindow = await temperatureViewport.locator('[data-price-rsi-window]').innerText();
  assert.match(pinned,/已固定/);
  const tempNode = await tempPlot.elementHandle();
  const comparison = returnsCard.getByRole('table',{name:/日定投方案收益对比/});
  const returnsViewport = returnsCard.getByRole('figure',{name:'账户累计收益率走势',exact:true});
  const overlayLabels = returnsViewport.locator('.return-legend span');
  const savedLive = async () => JSON.stringify((await configServer.read()).active);
  const originalLiveUnits = await savedLive();
  for (const field of await profileEditor.getByRole('spinbutton').all()) await field.fill('1');
  const namedPlan = '等额 <1>';
  await nameField.fill(namedPlan); await saveProfile.click(); await waitForSave();
  assert.ok((await overlayLabels.allTextContents()).includes(namedPlan));
  const firstProfileRow = comparison.getByRole('row').filter({has:page.getByRole('button',{name:namedPlan,exact:true})});
  assert.ok(await profileEditor.getByRole('button',{name:'修改保存',exact:true}).isVisible());
  await profileEditor.getByRole('button',{name:'取消',exact:true}).click(); await waitForSave();
  const zeroPlan = '暂停投入';
  for (const field of await profileEditor.getByRole('spinbutton').all()) await field.fill('-0.5');
  await nameField.fill(namedPlan); await saveProfile.click(); await waitForSave();
  assert.match(await profileEditor.locator('#qqq-investment-feedback').textContent(),/同名/);
  await nameField.fill(zeroPlan); await saveProfile.click(); await waitForSave();
  assert.equal(await selector.inputValue(),'base:'+zeroPlan);
  const allLabels = await overlayLabels.allTextContents();
  assert.deepEqual(allLabels,['当前日定投',namedPlan,zeroPlan+'（无投入）','每日 1 份','纳斯达克100指数']);
  const overlayNode = await returnsViewport.locator('.price-rsi-plot').elementHandle();
  const zeroRow = comparison.getByRole('row').filter({has:page.getByRole('button',{name:zeroPlan})});
  assert.deepEqual(await zeroRow.locator('td').allTextContents(),['—','0.00','150,000.00','0.00','—','0','0.00']);
  const metrics = await firstProfileRow.locator('td').allTextContents();
  await firstProfileRow.getByRole('button').press('Enter');
  assert.equal(await selector.inputValue(),'base:'+namedPlan);
  assert.equal(await returnsCard.locator('.qqq-account-returns [data-annual-series="temperature"] [scope="row"]').first().textContent(),namedPlan);
  assert.deepEqual(await firstProfileRow.locator('td').allTextContents(),metrics);
  assert.deepEqual(await returnsCard.locator('.qqq-account-returns [data-annual-series="temperature"]').first().locator('td').allTextContents().then(cells=>cells.slice(-2)),
    [await firstProfileRow.locator('[data-holding-return]').textContent(),await firstProfileRow.locator('[data-holding-xirr]').textContent()]);
  assert.ok(await firstProfileRow.getByRole('button').evaluate(el=>el===document.activeElement));
  assert.equal(await savedLive(),originalLiveUnits);
  await selector.selectOption('base:');
  assert.ok(await comparison.isVisible());
  assert.deepEqual(await overlayLabels.allTextContents(),allLabels);
  assert.ok(await overlayNode.evaluate(el => el.isConnected));
  assert.ok(await tempNode.evaluate(el => el.isConnected));
  assert.equal(await temperatureViewport.locator('[data-price-rsi-anchor]').innerText(),pinned);
  assert.equal(await temperatureViewport.locator('[data-price-rsi-window]').innerText(),tempWindow);
  await temperatureViewport.locator('[data-price-rsi-zoom="reset"]').click();
  await temperatureViewport.locator('[data-price-rsi-unpin]').click();
  assert.match(await returnsCard.locator('[data-profile-amounts]').innerText(),/冷 .* · 热 /);
  await profileEditor.getByRole('button',{name:'取消',exact:true}).click(); await waitForSave();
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
  assert.ok(await result.isVisible());
  await returnsReplay.press('Enter');
  await waitForReturnReplay();
  assert.ok(await returnsBody.isVisible());
  assert.ok(await result.isVisible());
  await drawdownCut.fill('20');
  await result.waitFor({state:'visible'});
  await drawdownCut.fill('39');
  await strategy.getByRole('button',{name:'修改保存',exact:true}).click();
  assert.equal(await drawdownCut.inputValue(), '39');
  assert.ok(await result.isVisible());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /完成回测/);
  await firstCut.fill('49');
  assert.equal(await result.isVisible(),false);
  await replay.click();
  assert.ok(await settings.isVisible());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /递增/);
  assert.match(await settings.locator('#ndx-parameter-status').innerText(), /递增/);
  await returnsReplay.click();
  await waitForReturnReplay();
  assert.ok(await returnsBody.isHidden());
  assert.match(await returnsCard.locator('[data-ndx-returns-status]').innerText(), /递增/);
  await settings.getByText('保存并重算').click();
  assert.match(await settings.locator('form [role="status"]').innerText(), /递增/);
  for (const [i, val] of [1,2,3,4].entries()) await settings.locator('[name="rsi'+i+'"]').fill(String(val));
  await settings.getByText('保存并重算').click();
  assert.equal(await rsiScore.innerText(), '5');
  assert.notDeepEqual(await dailyTemperatures(signalPlot),initialSignalLine);
  await returnsReplay.click();
  await waitForReturnReplay();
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
  assert.deepEqual(await thermometer.locator('[data-ndx-metric] td:nth-child(5)').allTextContents(), ['70%', '20%', '10%', '0%', '0%']);
  assert.match(await settings.locator('[data-ndx-formula]').innerText(), /RSI评分 × 70%.*VXN 历史分位评分 × 20%.*历史高点回撤评分 × 10%/);
  await page.reload();
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.equal(await upPrice.innerText(), '238.20 点');
  assert.equal(await downPrice.innerText(), '411.80 点');
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await technicalToggle.click();
  assert.ok(await result.isHidden());
  assert.match(await replayCard.locator('[data-ndx-backtest-status]').innerText(), /参数已修改/);
  await replay.click();
  await result.waitFor({state:'visible'});
  assert.ok(await returnsBody.isHidden());
  await strategyToggle.click();
  assert.ok(await returnsBody.isHidden());
  assert.match(await returnsCard.locator('[data-ndx-returns-status]').innerText(),/收益率回测/);
  const independentTemperature = await tempPlot.elementHandle();
  await returnsReplay.click();
  await waitForReturnReplay();
  assert.ok(await independentTemperature.evaluate(el => el.isConnected));
  assert.deepEqual(await selector.locator('option').allTextContents(),['当前日定投',...['暂停投入',namedPlan].sort((a,b)=>a.localeCompare(b,'zh-CN'))]);
  await page.reload();
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await technicalToggle.click();
  await result.waitFor({state:'visible'});
  assert.match(await result.innerText(), /2006–2026 年温度回测/);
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
  assert.equal(await calculationDate('rsi').innerText(), signalDate);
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
  assert.equal(await calculationDate('rsi').innerText(), snapshot.daily.at(-1).date);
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
  await investment.locator('button[type=submit]').click(); await waitForSave();
  assert.equal(await dailyScale.first().textContent(),'4.25 份');
  assert.equal(await dailyScale.last().textContent(),'0 份');
  assert.equal(await triggered.textContent(),yearLabel([4.25,2,1,.5,0]));
  assert.ok(await beforeSavingUnits.evaluate(el=>el.isConnected));
  assert.ok(await result.isVisible());
  await drawdownCut.fill('15');
  await buyIndicators.getByRole('spinbutton',{name:'收盘价均线周期（交易日）'}).fill('200');
  await strategy.getByRole('button',{name:'修改保存',exact:true}).click();
  for (const label of ['RSI','VXN 历史分位','历史高点回撤','日线 MA200 偏离率历史分位']) {
    await settings.getByLabel(label+'权重（%）',{exact:true}).fill('25');
  }
  await replay.click();
  await returnsReplay.click();
  await waitForReturnReplay();
  const chart = temperatureViewport.locator('.price-rsi-svg');
  const readouts = await chart.evaluate(el=>JSON.parse(el.dataset.chartReadout));
  assert.equal(readouts.length,snapshot.daily.filter(row=>row.date>='2006-01-01' && row.date<='2026-12-31' && nasdaqTradingDay(row.date)).length);
  assert.match(readouts[0].label,/^2006-01-03.*\n温度样本不足/s);
  assert.equal(await chart.locator(':scope > path:not(.dt-segment-missing)').count(),5);
  assert.match(readouts[0].label,/历史高点回撤　-\d+\.\d{2}% · [1-5] 分/);
  assert.match(readouts[0].label,/日线 MA200 偏离率历史分位　样本不足/);
  assert.equal(await chart.locator('[data-trade-date]').count(),0);
  assert.equal(await result.getByRole('checkbox',{name:'交易规则触发'}).count(),0);
  assert.ok(readouts.every(point => !/交易规则触发|增强买入/.test(point.label)));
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
    const indexChart = returnsViewport.locator('.price-rsi-svg');
    await indexChart.press('End');
    const indexTip = page.locator('.chart-readout-tooltip');
    assert.doesNotMatch(await indexTip.innerText(),/指数收盘|较区间高点回撤|较区间低点上涨/);
    const legendEntries = await returnsViewport.locator('.return-legend span').evaluateAll(entries =>
      entries.map(el=>({name:el.textContent.split('（无投入）')[0],key:el.className})));
    const tipRows = indexTip.locator('span');
    assert.equal(await tipRows.count(),legendEntries.length);
    let previousRate = Infinity;
    for (const row of await tipRows.all()) {
      const text = await row.innerText();
      const match = legendEntries.find(({name}) => text.startsWith(name+' ') && /^(?:-?[\d.]+%|—)(?: · |$)/.test(text.slice(name.length+1)));
      assert.ok(match,text);
      const rate = parseFloat(text.slice(match.name.length+1));
      const sortableRate = Number.isFinite(rate) ? rate : -Infinity;
      assert.ok(previousRate >= sortableRate,text);
      previousRate = sortableRate;
      assert.equal(await row.evaluate(el=>getComputedStyle(el).color),
        await indexChart.locator('path.return-line.'+match.key).evaluate(el=>getComputedStyle(el).stroke));
    }
    const indexBox = await indexTip.boundingBox();
    assert.ok(indexBox && indexBox.x>=0 && indexBox.x+indexBox.width<=width);
    assert.ok(await returnsViewport.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await plot.scrollIntoViewIfNeeded();
    await chart.press('End');
    const box=await page.locator('.chart-readout-tooltip').boundingBox();
    assert.ok(box && box.x>=0 && box.x+box.width<=width && box.y>=0 && box.y+box.height<=900);
  }
  const windowLabel = temperatureViewport.locator('[data-price-rsi-window]');
  assert.equal(await returnsCard.getByRole('table',{name:'年度定投份额',includeHidden:true}).count(),0);
  const returnsTable = returnsCard.getByRole('table',{name:'定投收益对照（年化、累计与当年收益率）'});
  assert.equal(await returnsTable.count(),0);
  assert.equal(await returnsCard.getByRole('figure',{name:'每日累计投入份额',includeHidden:true}).count(),0);
  assert.equal(await returnsViewport.locator('[data-qqq-return-metric]').count(),0);
  const returnChart = returnsViewport.getByRole('img',{name:/账户累计收益率/});
  assert.equal(await returnChart.locator('text').first().textContent(),'账户累计收益率 / 指数涨跌幅');
  const strokes = await returnsViewport.locator('path.return-line').evaluateAll(paths =>
    paths.map(path => [getComputedStyle(path).stroke,getComputedStyle(path).strokeDasharray]));
  assert.equal(strokes.length,10);
  assert.deepEqual(strokes.slice(0,5),strokes.slice(5));
  assert.equal(new Set(strokes.slice(0,5).map(([color])=>color)).size,5);
  async function checkReturnLineStyles() {
    const keys = await returnsViewport.locator('.return-legend span').evaluateAll(items=>items.map(el=>el.className));
    for (const key of keys) {
      const reference = key === 'fixed' || key === 'ndxChange';
      const paths = returnsViewport.locator('path.return-line.'+key);
      const dashes = await paths.evaluateAll(items=>items.map(el=>getComputedStyle(el).strokeDasharray));
      const dash = reference ? '6px, 3px' : 'none';
      assert.deepEqual(dashes,[dash,dash],key+' main chart and preview');
      const legendStyle = await returnsViewport.locator('.return-legend .'+key).evaluate(el=>getComputedStyle(el,'::before').borderTopStyle);
      assert.equal(legendStyle,reference ? 'dashed' : 'solid',key+' legend');
    }
  }
  await checkReturnLineStyles();
  const indexStrokes = await returnsViewport.locator('path.return-line.ndxChange').evaluateAll(paths =>
    paths.map(el=>[getComputedStyle(el).stroke,getComputedStyle(el).strokeWidth]));
  assert.deepEqual(indexStrokes,Array(2).fill(['rgb(133, 133, 133)','1px']));
  const allPoints = await plot.evaluate(el => JSON.parse(el.dataset.dividendPriceRsi).data.points);
  const annualPoints = await returnsViewport.locator('[data-dividend-price-rsi]').evaluate(el=>JSON.parse(el.dataset.dividendPriceRsi).data.points);
  function cycleEnd(year) {
    let t = Date.parse(year+'-12-01');
    while (!nasdaqTradingDay(new Date(t).toISOString().slice(0,10))) t += 86400000;
    return new Date(t).toISOString().slice(0,10);
  }
  const cycleYear = date => Number(date.slice(0,4)) + Number(date > cycleEnd(date.slice(0,4)));
  const plotted = await returnChart.evaluate(svg => JSON.parse(svg.dataset.chartReadout));
  assert.deepEqual(plotted.map(p => p.label.slice(0,10)),annualPoints.map(p => p.date));
  async function checkReturnStart() {
    const first = await returnChart.evaluate(svg=>JSON.parse(svg.dataset.chartReadout)[0].label);
    assert.match(first,/每日 1 份 0\.00%/);
    assert.ok(first.split('\n').slice(1).every(line=>line.endsWith(' 0.00%') || line.endsWith(' —')));
  }
  const rangeTools = returnsCard.getByRole('group',{name:'收益率图显示范围'});
  assert.ok(await rangeTools.evaluate(el=>el.closest('[data-ndx-returns-overview]').firstElementChild.firstElementChild.contains(el) && !el.closest('figure')));
  const accountsTable = returnsCard.getByRole('table',{name:/年度资金与持仓收益/});
  const showBaseline = returnsCard.getByRole('checkbox',{name:'显示基线策略',exact:true});
  const visibleBaseline = accountsTable.locator('tr[data-annual-series="fixed"]:visible');
  assert.equal(await showBaseline.isChecked(),false);
  assert.equal(await visibleBaseline.count(),0);
  await showBaseline.focus();
  await showBaseline.press('Space');
  const yearCount = await accountsTable.locator('tbody').count();
  assert.ok(yearCount > 0);
  assert.equal(await visibleBaseline.count(),yearCount);
  assert.equal(await accountsTable.locator('th[scope="rowgroup"]').first().getAttribute('rowspan'),'2');
  await showBaseline.uncheck();
  assert.equal(await visibleBaseline.count(),0);
  assert.equal(await accountsTable.locator('th[scope="rowgroup"]').first().getAttribute('rowspan'),'1');
  await showBaseline.check();
  const allRanges = rangeTools.getByRole('button',{name:'全部区间',exact:true});
  assert.equal(await allRanges.getAttribute('aria-pressed'),'true');
  assert.equal(await rangeTools.locator('[data-price-rsi-range="3"],[data-price-rsi-range="6"]').count(),0);
  await rangeTools.getByRole('button',{name:'近5年',exact:true}).click();
  await checkReturnStart();
  assert.equal(await allRanges.getAttribute('aria-pressed'),'false');
  await allRanges.press('Enter');
  assert.ok(await allRanges.isDisabled());
  const allDates = annualPoints[0].date + ' — ' + annualPoints.at(-1).date;
  assert.equal(await returnsViewport.locator('[data-price-rsi-window]').textContent(),allDates);
  assert.equal(await comparison.locator('[data-investment-window]').textContent(),allDates);
  assert.equal(await returnsCard.locator('[data-annual-window]').textContent(),allDates);
  const originalWindow = await windowLabel.innerText();
  async function checkTradeWindow() {
    const dates = (await returnChart.evaluate(svg => JSON.parse(svg.dataset.chartReadout))).map(p=>p.label.slice(0,10));
    const detailYears = await accountsTable.locator('th[scope="rowgroup"]').allTextContents();
    const years = new Set(dates.slice(1).map(date=>String(cycleYear(date))));
    assert.deepEqual(detailYears,[...years].reverse());
    assert.equal(dates[0],cycleEnd(dates[0].slice(0,4)));
    assert.equal(dates.at(-1),cycleEnd(dates.at(-1).slice(0,4)));
    const selected = new Set(dates);
    const expected = {temperature:0,plan1:0,fixed:0};
    const byYear = new Map();
    for (const [i,p] of annualPoints.entries()) {
      if (!i || !selected.has(p.date) || p.date === dates[0]) continue;
      expected.fixed++;
      const year = cycleYear(p.date);
      if (!byYear.has(year)) byYear.set(year,{temperature:0,plan1:0,fixed:0});
      const period = byYear.get(year);
      period.fixed++;
      const band = annualPoints[i-1].band;
      if (p.gap || band == null) continue;
      expected.temperature += [4.25,2,1,.5,0][band];
      expected.plan1++;
      period.temperature += [4.25,2,1,.5,0][band];
      period.plan1++;
    }
    for (const [key,units] of Object.entries(expected)) {
      const row = comparison.locator(`[data-investment-series="${key}"]`);
      assert.equal(await row.locator('[data-units-bought]').textContent(),units.toLocaleString('zh-CN'));
      assert.equal(await row.locator('[data-outflow-yuan]').textContent(),'0.00');
    }
    const sessions = annualPoints.filter(p=>selected.has(p.date));
    const endClose = sessions.at(-1).close;
    const indexChange = ((endClose/sessions[0].close-1)*100).toFixed(2)+'%';
    let high = sessions[0].close, low = high, drawdown = 0, rise = 0;
    for (const {close} of sessions) {
      drawdown = Math.min(drawdown,close/high-1);
      rise = Math.max(rise,close/low-1);
      high = Math.max(high,close);
      low = Math.min(low,close);
    }
    assert.equal(await rangeTools.locator('[data-index-summary]').innerText(),
      `指数区间涨跌幅 ${indexChange} · 最大回撤 ${(drawdown*100).toFixed(2)}% · 最大上涨 ${(rise*100).toFixed(2)}%`);
    assert.equal(await returnsViewport.locator('[data-period-return="ndxChange"]').textContent(),indexChange);
    const parseMoney = text=>Number(text.replaceAll(',',''));
    const baselineHolding = sessions.slice(1).reduce((sum,p)=>sum + 100*endClose/p.close,0);
    const baseline = comparison.locator('[data-investment-series="fixed"]');
    const displayedHolding = parseMoney(await baseline.locator('[data-ending-holding-value]').textContent());
    const displayedAccount = parseMoney(await baseline.locator('[data-ending-account-value]').textContent());
    assert.ok(Math.abs(displayedHolding-baselineHolding)<0.0051);
    assert.ok(Math.abs(displayedAccount-baselineHolding-100000)<0.0051);
    const displayedPrincipal = await comparison.locator('[data-investment-series="fixed"] [data-net-principal-yuan]').textContent();
    const baselinePrincipal = 100 * (sessions.length-1);
    assert.equal(Number(displayedPrincipal.replaceAll(',','')),baselinePrincipal);
    const last = await returnChart.evaluate(svg=>JSON.parse(svg.dataset.chartReadout).at(-1).label);
    for (const row of await comparison.locator('tbody tr').all()) {
      const label = await row.locator('th').innerText();
      const account = parseMoney(await row.locator('[data-ending-account-value]').innerText());
      const invested = Number((await row.locator('[data-net-principal-yuan]').innerText()).replaceAll(',',''));
      const key = await row.getAttribute('data-investment-series');
      let reserve = 100000;
      for (const period of byYear.values()) reserve = Math.max(0,reserve + 100*(period.fixed - (period[key] ?? 0)));
      const rate = (100 * (account / (invested + reserve) - 1)).toFixed(2) + '%';
      assert.ok(last.split('\n').includes(label+' '+rate),label+' '+rate+' in '+last);
      const reading = returnsViewport.locator(`[data-period-return="${key}"]`);
      if (key === 'fixed') assert.equal(await reading.textContent(),rate);
      else assert.equal(await reading.count(),0);
    }
    const windowText = await returnsViewport.locator('[data-price-rsi-window]').textContent();
    assert.equal(await comparison.locator('[data-investment-window]').textContent(),windowText);
    assert.equal(await returnsCard.locator('[data-annual-window]').textContent(),windowText);
    const firstGroup = accountsTable.locator('tbody').first();
    const strategyRate = await comparison.locator('[data-investment-series="temperature"] td').first().textContent();
    const baselineRate = await comparison.locator('[data-investment-series="fixed"] td').first().textContent();
    for (const [key,rate] of [['temperature',strategyRate],['fixed',baselineRate]]) {
      const firstRow = firstGroup.locator(`[data-annual-series="${key}"]`);
      const value = parseMoney(await firstRow.locator('[data-ending-holding-value]').textContent());
      const principal = parseMoney(await firstRow.locator('[data-net-principal]').textContent());
      const row = comparison.locator(`[data-investment-series="${key}"]`);
      assert.equal(await firstRow.locator('td').nth(-2).textContent(),rate);
      assert.equal(principal,parseMoney(await row.locator('[data-net-principal-yuan]').textContent()));
      assert.equal(value,parseMoney(await row.locator('[data-ending-holding-value]').textContent()));
      assert.equal(await firstRow.locator('[data-ending-account-value]').textContent(),
        await row.locator('[data-ending-account-value]').textContent());
      if (key === 'temperature') {
        const allocation = await firstRow.locator('.annual-allocation').getAttribute('title');
        assert.equal(value,parseMoney(allocation.match(/持仓市值 ([\d,.]+) 元/)[1]));
      }
    }
  }
  assert.equal(await rangeTools.locator('details,summary').count(),0);
  await rangeTools.locator('[data-price-rsi-year]').waitFor({state:'visible'});
  await checkTradeWindow();
  async function dragReturnEdge(edge,target) {
    const navigator = returnsViewport.locator('[data-price-rsi-navigator]');
    const handle = navigator.locator(`[data-price-rsi-brush="${edge}"]`);
    await handle.scrollIntoViewIfNeeded();
    const track = await navigator.boundingBox(), grip = await handle.boundingBox();
    const first = Date.parse(annualPoints[0].date), last = Date.parse(annualPoints.at(-1).date);
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + grip.width / 2,y);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * (Date.parse(target)-first)/(last-first),y,{steps:3});
    await page.mouse.up();
  }
  await dragReturnEdge('start','2022-11-20');
  await dragReturnEdge('end','2024-12-12');
  const cycleWindow = '2022-12-01 — 2024-12-02';
  await returnsReplay.click();
  await waitForReturnReplay();
  const windowStatus = await returnsCard.locator('[data-ndx-returns-status]').innerText();
  const windowFiles = await configServer.journals(windowStatus.split('记录至 ').at(-1));
  assert.ok(windowFiles.length > 1);
  for (const [header] of windowFiles) assert.equal(header.开始日期+' — '+header.结束日期,cycleWindow);
  assert.equal(await returnsViewport.locator('[data-price-rsi-window]').innerText(),cycleWindow);
  assert.equal(await comparison.locator('[data-investment-window]').innerText(),cycleWindow);
  assert.equal(await returnsCard.locator('[data-annual-window]').innerText(),cycleWindow);
  assert.deepEqual(await accountsTable.locator('[scope="rowgroup"]').allTextContents(),['2024','2023']);
  let firstCycleDay = '2022-12-01';
  for (const end of ['2023-12-01','2024-12-02']) {
    let sessions = 0;
    for (let t = Date.parse(firstCycleDay)+86400000; t <= Date.parse(end); t += 86400000) {
      if (nasdaqTradingDay(new Date(t).toISOString().slice(0,10))) sessions++;
    }
    const group = accountsTable.locator('tbody').filter({has:page.locator('th[scope="rowgroup"]').filter({hasText:end.slice(0,4)})});
    const amount = await group.locator('[data-annual-series="fixed"] td').first().innerText();
    assert.equal(Number(amount.replaceAll(',','')),sessions * 100);
    firstCycleDay = end;
  }
  await returnChart.hover();
  await page.mouse.wheel(0,-80);
  await page.waitForFunction(previous => document.querySelector('[data-annual-window]').textContent !== previous,cycleWindow);
  await checkTradeWindow();
  await returnsViewport.locator('[data-price-rsi-brush="end"]').press('End');
  await checkTradeWindow();
  await allRanges.click();
  await rangeTools.locator('[data-price-rsi-year]').selectOption('2013');
  await checkReturnStart();
  assert.equal(await returnChart.locator('.price-rsi-grid.zero + text').textContent(),'0%');
  await checkTradeWindow();
  await returnChart.press('End');
  assert.match(await page.locator('.chart-readout-tooltip').innerText(),/^2013-12-02/);
  assert.deepEqual(await accountsTable.locator('thead th').allTextContents(),[
    '年份','方案','投入金额（元）','本年再平衡出金（元）','期末现金储备（元）','累计净投入（元）','期末持仓市值（元）','期末账户总值（元）','仓位比持仓市值 / 现金储备','当年收益率','累计收益率','截至当年年化（XIRR）'
  ]);
  assert.equal(await page.locator('.chart-readout-tooltip').innerText(),
    await returnChart.evaluate(svg=>JSON.parse(svg.dataset.chartReadout).at(-1).label));
  await returnChart.press('ArrowLeft');
  assert.match(await page.locator('.chart-readout-tooltip').innerText(),/^2013-11-29/);
  assert.ok(await rangeTools.locator('[data-price-rsi-zoom="in"]').isDisabled());
  await rangeTools.locator('[data-price-rsi-zoom="out"]').click();
  const returnWindow = returnsViewport.locator('[data-price-rsi-window]');
  assert.doesNotMatch(await returnWindow.innerText(),/^2013-01-01 — 2013-12-31$/);
  const beforePan = await returnWindow.innerText();
  await returnsViewport.locator('[data-price-rsi-brush="move"]').press('ArrowLeft');
  assert.notEqual(await returnWindow.innerText(),beforePan);
  await checkReturnStart();
  await checkTradeWindow();
  await returnChart.dblclick();
  assert.equal(await returnWindow.innerText(),allDates);
  await checkTradeWindow();
  await rangeTools.locator('[data-price-rsi-range="12"]').click();
  await checkTradeWindow();
  await returnChart.click({position:{x:150,y:110}});
  assert.match(await rangeTools.locator('[data-price-rsi-anchor]').innerText(),/已固定 20/);
  assert.equal(await windowLabel.innerText(),originalWindow);
  assert.equal(await returnsCard.locator('.qqq-annual-bars,.investment-ratios').count(),0);
  await returnChart.dblclick();
  const accountRows = await accountsTable.locator('tbody').evaluateAll(groups => groups.map(group =>
    [group.querySelector('[scope="rowgroup"]').textContent,...Array.from(group.rows,row => row.querySelector('td').textContent)]));
  const buys = new Map();
  for (const [i,day] of annualPoints.entries()) {
    if (!i) continue;
    const year = String(cycleYear(day.date));
    const amounts = buys.get(year) ?? [0,0];
    const band = i && !day.gap ? annualPoints[i-1].band : null;
    if (band != null) amounts[0] += [4.25,2,1,.5,0][band];
    if (i) amounts[1]++;
    buys.set(year,amounts);
  }
  const annualCurrency = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  for (const [year,bought,baselineBought] of accountRows) {
    const [a,b] = buys.get(year);
    assert.equal(bought,annualCurrency.format(a*100));
    assert.equal(baselineBought,annualCurrency.format(b*100));
  }
  const annualCounts = new Map();
  for (const {date,band} of annualPoints.slice(0,-1)) {
    const year = String(Number(date.slice(0,4)) + Number(date >= cycleEnd(date.slice(0,4))));
    const stat = annualCounts.get(year) ?? {investmentUnits:0, scored:0};
    if (band !== null) stat.scored++;
    if (band != null) stat.investmentUnits += [4.25,2,1,0.5,0][band];
    annualCounts.set(year,stat);
  }
  const fullRange = await windowLabel.innerText();
  assert.equal(annualCounts.size,accountRows.length);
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
  assert.equal(await chart.locator('[data-trade-date]').count(),0);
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
  await selector.selectOption({label:namedPlan});
  page.once('dialog',dialog=>dialog.accept());
  await investment.getByRole('button',{name:'删除：'+namedPlan,exact:true}).click(); await waitForSave();
  assert.equal(await selector.inputValue(),'base:');
  assert.ok(!(await overlayLabels.allTextContents()).includes(namedPlan));
  assert.equal(await comparison.getByRole('button',{name:namedPlan,exact:true}).count(),0);
  page.once('dialog',dialog=>dialog.accept());
  await investment.getByRole('button',{name:'删除：当前日定投',exact:true}).click(); await waitForSave();
  assert.equal(await comparison.getByRole('button',{name:'当前日定投',exact:true}).count(),0);
  assert.ok(await comparison.getByRole('button',{name:zeroPlan,exact:true}).isVisible());
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.equal(await thermometer.locator('[data-qqq-daily-verdict]').innerText(),'未设置当前策略');
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await nameField.fill('冷区5倍');
  for (const field of await profileEditor.getByRole('spinbutton').all()) await field.fill('5');
  await saveProfile.click(); await waitForSave();
  assert.equal(await returnsCard.getByRole('checkbox',{name:'启动再平衡策略'}).count(),0);
  const coldSwitch = investment.getByRole('checkbox',{name:'冷区5倍：启动再平衡'});
  assert.equal(await coldSwitch.isChecked(),false);
  assert.equal(await page.locator('[data-rebalance-result],[data-run-rebalance]').count(),0);
  await coldSwitch.check(); await waitForSave();
  await waitForReturnReplay();
  for (const label of ['冷区5倍','冷区5倍 · 年再平衡']) {
    assert.ok((await overlayLabels.allTextContents()).includes(label));
    assert.equal(await comparison.getByRole('button',{name:label,exact:true}).count(),1);
  }
  await checkReturnLineStyles();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    const allBox = await allRanges.boundingBox();
    assert.ok(allBox && allBox.x >= 0 && allBox.x + allBox.width <= width);
    const body = await rangeTools.locator('.return-tool-body').boundingBox();
    const controls = await returnsCard.locator('.return-tools').boundingBox();
    const mainTitleSize = await returnsCard.locator('#ndx-returns-title').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    const allocation = accountsTable.locator('.annual-allocation').first();
    await allocation.scrollIntoViewIfNeeded();
    assert.ok(await allocation.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const region = el.closest('[role="region"]').getBoundingClientRect();
      return rect.left >= region.left - 1 && rect.right <= region.right + 1 && el.scrollWidth <= el.clientWidth;
    }));
    const annualHead = returnsCard.locator('.qqq-annual-detail-head');
    const [headBox,titleBox,profileBox] = await Promise.all([annualHead.boundingBox(),annualHead.locator('h4').boundingBox(),annualHead.locator('.qqq-annual-controls').boundingBox()]);
    assert.ok(titleBox.x + titleBox.width <= profileBox.x + 1);
    assert.ok(Math.abs(headBox.y - profileBox.y) <= 1 && Math.abs(headBox.x + headBox.width - profileBox.x - profileBox.width) <= 1);
    assert.ok(await annualHead.evaluate(el => el.scrollWidth <= el.clientWidth));
    const innerTitleSizes = await returnsCard.locator('h4,figcaption,caption').evaluateAll(items=>items.map(el=>parseFloat(getComputedStyle(el).fontSize)));
    assert.ok(innerTitleSizes.length > 0 && innerTitleSizes.every(size=>size < mainTitleSize));
    assert.ok(Math.abs(body.width-controls.width) < 2);
    assert.ok(await returnsViewport.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.equal(await returnsViewport.locator('.return-pair,[data-rebalanced-series]').count(),0);
  }
  await rangeTools.getByRole('button',{name:'近1年',exact:true}).click();
  assert.equal(await returnsViewport.locator('.return-pair,[data-rebalanced-series]').count(),0);
  await page.setViewportSize({width:1440,height:900});
  const reserves = accountsTable.locator('[data-ending-cash-reserve]');
  await selector.selectOption({label:'冷区5倍'});
  await checkWindowReserves();
  const shortWindow = await returnWindow.innerText();
  await comparison.getByRole('button',{name:'冷区5倍 · 年再平衡',exact:true}).click();
  assert.equal(await returnsCard.locator('[data-annual-window]').textContent(),shortWindow);
  const shortRows = accountsTable.locator('[data-annual-series="temperature"]');
  const parseYuan = text => Number(text.replaceAll(',',''));
  let shortBought = 0, shortSold = 0;
  for (const row of await shortRows.all()) {
    shortBought += parseYuan(await row.locator('td').first().locator('span').first().textContent());
    shortSold += parseYuan(await row.locator('[data-rebalance-transfer]').textContent());
  }
  const shortHolding = parseYuan(await shortRows.first().locator('[data-ending-holding-value] span').first().textContent());
  const shortRate = (100 * (shortHolding + shortSold - shortBought) / shortBought).toFixed(2) + '%';
  const shortDetail = shortRows.first();
  const selectedComparison = comparison.getByRole('button',{name:'冷区5倍 · 年再平衡',exact:true}).locator('xpath=ancestor::tr');
  assert.equal(await shortDetail.locator('td').nth(-2).locator('span').first().textContent(),shortRate);
  assert.equal(await selectedComparison.locator('td').first().textContent(),shortRate);
  assert.equal(await selectedComparison.locator('[data-holding-xirr]').textContent(),await shortDetail.locator('td').last().locator('span').first().textContent());
  function annualBuyBudget(year) {
    let budget = 0;
    for (let t = Date.parse(cycleEnd(Number(year)-1))+86400000; t <= Date.parse(cycleEnd(year)); t += 86400000) {
      if (nasdaqTradingDay(new Date(t).toISOString().slice(0,10))) budget += 100;
    }
    return budget;
  }
  async function checkWindowReserves() {
    const series = await comparison.locator('[data-show-investment-profile][aria-pressed="true"]').locator('xpath=ancestor::tr').getAttribute('data-investment-series');
    const markers = await returnChart.locator('.rebalance-sale.'+series+' title').allTextContents();
    const saleByYear = new Map(markers.map(title=>[title.slice(0,4),Number(title.match(/再平衡出金 ([\d,.]+) 元/)[1].replaceAll(',',''))]));
    let balance = 100000;
    for (const row of (await accountsTable.locator('[data-annual-series="temperature"]').all()).reverse()) {
      const year = (await row.locator('[scope="rowgroup"]').textContent()).slice(0,4);
      const sale = saleByYear.get(year) ?? 0;
      const bought = Number((await row.locator('td').first().locator('span').first().textContent()).replaceAll(',',''));
      balance += annualBuyBudget(year) - bought + sale;
      const shownSale = Number((await row.locator('[data-rebalance-transfer]').textContent()).replaceAll(',',''));
      const fixedRow = row.locator('..').locator('[data-annual-series="fixed"]');
      assert.equal(await fixedRow.locator('[scope="row"]').textContent(),'每日 1 份（基线）');
      const strategyBalance = await row.locator('[data-ending-cash-reserve]').textContent();
      const baselineBalance = await fixedRow.locator('[data-ending-cash-reserve]').textContent();
      assert.equal(baselineBalance,'100,000.00');
      const baselineMoney = async field => Number((await fixedRow.locator(`[${field}]`).innerText()).replaceAll(',',''));
      assert.ok(Math.abs(await baselineMoney('data-ending-account-value') - await baselineMoney('data-ending-holding-value') - 100000) < .011);
      const shownBalance = Number(strategyBalance.replaceAll(',',''));
      assert.equal(shownSale,sale);
      assert.ok(Math.abs(shownBalance-balance) <= .0051 * (saleByYear.size+1));
    }
    const net = await accountsTable.locator('tbody').first().locator('[data-net-principal]').allTextContents();
    const strategy = comparison.locator('tr').filter({has:page.locator('[data-show-investment-profile][aria-pressed="true"]')});
    const baseline = comparison.locator('[data-investment-series="fixed"]');
    for (const [i,row] of [strategy,baseline].entries()) {
      const comparisonNet = await row.locator('[data-net-principal-yuan]').textContent();
      assert.equal(comparisonNet,net[i]);
    }
  }
  await checkWindowReserves();
  await returnChart.dblclick();
  const sales = returnChart.locator('.rebalance-sale');
  assert.ok(await sales.count()>0);
  await checkWindowReserves();
  let openingCash = 100000;
  const cappedRows = await accountsTable.locator('[data-annual-series="temperature"]').all();
  for (const row of cappedRows.reverse()) {
    const year = (await row.locator('[scope="rowgroup"]').textContent()).slice(0,4);
    const budget = annualBuyBudget(year);
    const bought = Number((await row.locator('td').first().locator('span').first().textContent()).replaceAll(',',''));
    assert.ok(bought <= budget + openingCash + .01);
    openingCash = Number((await row.locator('[data-ending-cash-reserve] span').first().innerText()).replaceAll(',',''));
    const [holdingPct,cashPct] = (await row.locator('[data-annual-allocation]').innerText()).split(' / ').map(parseFloat);
    assert.ok(Math.abs(holdingPct+cashPct-100) < .001);
    assert.ok((await row.locator('.annual-allocation').getAttribute('title')).includes('现金储备 ' + openingCash.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})));
  }
  assert.equal(await accountsTable.locator('.annual-transfer-work:visible').count(),0);
  const calculation = accountsTable.locator('.annual-transfer-detail').filter({has:page.locator('dl')}).first();
  const work = calculation.locator('.annual-transfer-work');
  await calculation.locator('summary').press('Enter');
  await calculation.getByText('执行日账户总值（减仓前）',{exact:true}).waitFor({state:'visible'});
  assert.ok(await work.isVisible());
  assert.match(await work.innerText(),/× 30% =/);
  const inputs = (await calculation.locator('dd').allTextContents()).map(v=>Number(v.replaceAll(',','')));
  const [execution,opening,deposits,profit] = inputs;
  assert.ok(Math.abs(execution-opening-deposits-profit) < .021);
  await calculation.locator('summary').press('Enter');
  await work.waitFor({state:'hidden'});
  assert.ok(openingCash >= 0);
  const persistedPaused = (await configServer.read()).profiles.find(p=>p.name === zeroPlan);
  assert.deepEqual(Object.values(persistedPaused.units),Array(5).fill(-0.5));
  const otherSwitch = investment.getByRole('checkbox',{name:zeroPlan+'：启动再平衡'});
  assert.equal(await coldSwitch.isChecked(),true);
  assert.equal(await otherSwitch.isChecked(),false);
  await otherSwitch.check(); await waitForSave();
  await waitForReturnReplay();
  assert.equal(await coldSwitch.isChecked(),true);
  await coldSwitch.uncheck(); await waitForSave();
  await waitForReturnReplay();
  assert.equal(await otherSwitch.isChecked(),true);
  assert.equal(await selector.inputValue(),'base:冷区5倍');
  assert.equal((await overlayLabels.allTextContents()).includes('冷区5倍 · 年再平衡'),false);
  assert.ok((await overlayLabels.allTextContents()).includes('冷区5倍'));
  assert.deepEqual(await sales.locator('title').allTextContents(),[]);
  await checkWindowReserves();
  await investment.getByRole('button',{name:'设为当前：冷区5倍',exact:true}).click(); await waitForSave();
  await waitForReturnReplay();
  const cappedKeys = await returnsViewport.locator('[data-dividend-price-rsi]').evaluate(el=>JSON.parse(el.dataset.dividendPriceRsi).data.cappedKeys);
  assert.ok(cappedKeys.includes('temperature'));
  await page.locator('[data-nasdaq-tab="signals"]').click();
  assert.match(await thermometer.locator('[data-qqq-daily-verdict]').innerText(),/5 份|年度额度已用完/);
  await page.reload(); await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await strategyToggle.click();
  assert.equal(await otherSwitch.isChecked(),true);
  assert.equal(await coldSwitch.isChecked(),false);
  await otherSwitch.uncheck(); await waitForSave(); await waitForReturnReplay();
  await showBaseline.check();
  assert.equal(await otherSwitch.isChecked(),false);
  assert.deepEqual(await sales.locator('title').allTextContents(),[]);
  await checkWindowReserves();
  const reserveInput = returnsCard.getByLabel('初始现金储备（元）',{exact:true});
  const unitInput = returnsCard.getByLabel('基线每份金额（元）',{exact:true});
  assert.equal(await reserveInput.inputValue(),'100000');
  assert.equal(await unitInput.inputValue(),'100');
  await reserveInput.fill('45678.90');
  await unitInput.fill('0');
  await returnsCard.locator('[data-ndx-returns-backtest]').click();
  assert.equal(await unitInput.evaluate(el=>el.validity.rangeUnderflow),true);
  await unitInput.fill('250.50');
  await unitInput.press('Enter'); await waitForReturnReplay();
  await waitForReturnReplay();
  const baselineRow = comparison.locator('[data-investment-series="fixed"]');
  async function checkCustomAmounts() {
    const numeric = async locator=>Number((await locator.textContent()).replaceAll(',',''));
    assert.equal(await numeric(baselineRow.locator('[data-net-principal-yuan]')), 250.5 * await numeric(baselineRow.locator('[data-units-bought]')));
    const reserve = (await reserves.first().locator('span').first().textContent());
    assert.ok((await accountsTable.locator('.annual-allocation').first().getAttribute('title')).includes('现金储备 ' + reserve + ' 元'));
  }
  await checkCustomAmounts();
  await rangeTools.getByRole('button',{name:'近1年',exact:true}).click();
  await checkCustomAmounts();
  await page.reload();
  await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await strategyToggle.click();
  assert.equal(await reserveInput.inputValue(),'45678.9');
  assert.equal(await unitInput.inputValue(),'250.5');
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    for (const control of [reserveInput,unitInput]) {
      const box = await control.boundingBox();
      assert.ok(box.width >= 64 && box.x >= 0 && box.x + box.width <= width);
    }
  }
  // A direct disk edit must reach the next replay without a page reload or rebuild.
  const editedFile = await configServer.read();
  editedFile.amounts = {reserveYuan:67890,unitYuan:250};
  editedFile.rules.profitShare = 0.15;
  editedFile.rules.triggers.lowCashReserve = false;
  editedFile.rules.triggers.positiveProfit = true;
  const savedHoldings = {coreYuan:6000,livingYuan:3000};
  editedFile.holdings = savedHoldings;
  await writeFile(configServer.file,JSON.stringify(editedFile),'utf8');
  await returnsReplay.click(); await waitForReturnReplay();
  assert.equal(await reserveInput.inputValue(),'67890');
  assert.equal(await unitInput.inputValue(),'250');
  await unitInput.fill('251');
  await unitInput.press('Enter'); await waitForReturnReplay();
  const savedFile = await configServer.read();
  assert.deepEqual(savedFile.amounts,{reserveYuan:67890,unitYuan:251});
  assert.deepEqual(savedFile.holdings,savedHoldings);
  const shareInput = page.getByRole('spinbutton',{name:'提取比例（%）'});
  const saveShare = page.getByRole('button',{name:'保存再平衡设置'});
  assert.equal(await shareInput.inputValue(),'15');
  await shareInput.fill('101');
  await saveShare.click();
  assert.equal(await shareInput.evaluate(input=>input.validity.rangeOverflow),true);
  assert.equal((await configServer.read()).rules.profitShare,0.15);
  const lowReserve = page.getByRole('checkbox',{name:/现金储备仓位占比低于/});
  assert.equal(await lowReserve.isChecked(),false);
  assert.equal(await page.getByRole('checkbox',{name:'本年纯利润大于 0'}).isChecked(),true);
  await lowReserve.check();
  await shareInput.fill('12.5');
  await shareInput.press('Enter'); await waitForSave();
  assert.equal((await configServer.read()).rules.profitShare,0.125);
  await showBaseline.check();
  const fixedReserves = await accountsTable.locator('[data-annual-series="fixed"] [data-ending-cash-reserve]').allTextContents();
  assert.ok(fixedReserves.length > 0 && fixedReserves.every(amount=>amount === '67,890.00'));
  await page.reload(); await page.locator('#startup-enter').click({timeout:75000});
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  await strategyToggle.click();
  assert.equal(await shareInput.inputValue(),'12.5');
  assert.equal(await lowReserve.isChecked(),true);
  assert.equal((await configServer.read()).rules.triggers.lowCashReserve,true);
  await coldSwitch.check(); await waitForSave(); await waitForReturnReplay();
  const archiveStatus = await returnsCard.locator('[data-ndx-returns-status]').innerText();
  const journalsWithShare = await configServer.journals(archiveStatus.split('记录至 ').at(-1));
  const orders = journalsWithShare.filter(records=>records[0].启用再平衡)
    .flatMap(records=>records.filter(row=>row.类型 === '年度结算').map(row=>row.再平衡核算))
    .filter(order=>order?.['实际出金（元）'] > 0);
  assert.ok(orders.length > 0);
  for (const order of orders) assert.ok(order.减仓前现金储备仓位占比 < 0.1 && order.触发条件满足);
  for (const order of orders) assert.ok(Math.abs(order['实际出金（元）'] - order['纯利润（元）']*0.125) < 0.01);
  assert.deepEqual(errors, []);
  console.log('PASS NDX wave editing and temperature backtest ranges, zoom, panning, overview handles, keyboard and responsive layout');
} finally { await Promise.all([browser.close(),configServer.close()]); }
