import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath && !executablePath.includes('/Google Chrome.app/'));
const artifact = await readFile(new URL('../a-share-market-dashboard.html',import.meta.url),'utf8');
const snapshot = JSON.parse(await readFile(new URL('../data/市场总览/qqq-fundamentals.json',import.meta.url),'utf8'));
const browser = await chromium.launch({headless:true,executablePath});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',e=>console.error(e));
  await page.clock.setFixedTime(new Date('2026-12-03T12:00:00+08:00'));
  await page.addInitScript(() => {
    localStorage.setItem('a-share-market-dashboard:qqq-fundamentals:v1',JSON.stringify({
      observations:{peRank:{value:99,date:'2020-01-01',source:'历史手动录入'}},
      thresholds:{spread:[-1,0,1,2.25],weights:{peRank:25,spread:20,buffett:15,growth:15,revision:15,oas:10}}
    }));
  });
  let sourceSnapshot = snapshot;
  await page.route('**/*',route=>{
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path === '/') return route.fulfill({contentType:'text/html',body:artifact});
    if (path === '/api/qqq-fundamentals') return route.fulfill({json:sourceSnapshot});
    return route.fulfill({status:503,json:{error:'fixture'}});
  });
  await page.goto('http://127.0.0.1:49888/');
  const enter = page.locator('#startup-enter');
  await enter.click({timeout:75000});
  await page.locator('[data-open-nasdaq-grid]').first().click();
  await page.locator('[data-nasdaq-tab="strategy"]').click();
  const root = page.locator('#qqq-fundamentals');
  if (!await root.locator('..').evaluate(el=>el.open)) await root.locator('..').locator(':scope > summary').click();
  await page.waitForFunction(()=>document.querySelector('[data-fund-coverage]').innerText.includes('100%'));
  assert.equal(await root.locator('.fund-readings tbody tr').count(),8);
  assert.match(await root.locator('[data-fund-coverage]').innerText(),/100%/);
  assert.ok(await root.getByRole('heading',{name:'基本面温度计',exact:true}).isVisible());
  assert.ok(await root.getByRole('table',{name:'基本面温度计评分',exact:true}).isVisible());
  const readingRows = root.locator('.fund-readings tbody tr');
  assert.deepEqual(await root.locator('.fund-readings thead th').allTextContents(),
    ['研究维度 / 指标','观测值 / 日期','观测频率','权重','评分']);
  assert.ok(await readingRows.evaluateAll(rows => rows.every(row => row.cells.length === 5)));
  assert.deepEqual(await readingRows.locator('th small').allTextContents(),[
    'D01 估值水平 · A01','D01 估值水平 · A02','D01 估值水平 · A03','D02 盈利与成长性 · A01',
    'D02 盈利与成长性 · A02','D02 盈利与成长性 · A03','D03 宏观金融环境 · A01','D03 宏观金融环境 · A02']);
  assert.match(await readingRows.nth(3).innerText(),/季度/);
  assert.match(await readingRows.nth(4).innerText(),/披露快照/);
  const notes = root.locator('.fund-source-notes');
  const summary = notes.locator('summary');
  assert.equal(await notes.evaluate(el=>el.open),false);
  await summary.press('Enter');
  await page.waitForFunction(()=>document.querySelector('[data-fund-methods] li').innerText.includes('Dollar Liquidity'));
  const methods = notes.locator('[data-fund-methods] li');
  assert.equal(await methods.count(),8);
  assert.deepEqual(await methods.locator('h5').allTextContents(),await readingRows.evaluateAll(rows =>
    rows.map(row => {
      const header = row.querySelector('th');
      const group = header.querySelector('small').textContent.split(' · ');
      return group[0].split(' ')[0] + ' · ' + group[1] + '　' + header.lastChild.textContent;
    })));
  for (const [i,pattern] of [/120 个完整月份/,/us_DGS10/,/BOGZ1LM883164115Q/,/统计截止日/,/Bloomberg/,/基准日/,/DFII10/,/BAMLH0A0HYM2/].entries()) {
    assert.match(await methods.nth(i).innerText(),pattern);
    assert.ok(await methods.nth(i).getByRole('link').first().isVisible());
  }
  for (const width of [320,1440]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await notes.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await summary.press('Enter');
  const form = root.locator('form');
  const thresholds = form.getByRole('table',{name:'基本面指标评分分界'});
  const groups = thresholds.locator('tbody');
  assert.deepEqual(await groups.locator('th[scope="rowgroup"]').allTextContents(),
    ['D01 估值水平','D02 盈利与成长性','D03 宏观金融环境']);
  assert.deepEqual(await groups.evaluateAll(nodes => nodes.map(el => el.querySelectorAll('th[scope="row"]').length)),[3,3,2]);
  assert.deepEqual(await thresholds.locator('thead th').allTextContents(),['指标','冷/凉界','凉/平界','平/温界','温/热界']);
  assert.deepEqual(await form.locator('.dt-parameter-scale strong').allTextContents(),['冷','凉','平','温','热']);
  const weightFields = form.locator('[data-fund-weights] input');
  assert.deepEqual(await weightFields.evaluateAll(inputs => inputs.map(input => input.valueAsNumber)),Array(8).fill(12.5));
  const coldBound = form.getByRole('slider',{name:'冷区上限'});
  assert.equal(await form.getByRole('slider').count(),4);
  await coldBound.press('ArrowRight');
  assert.equal(await form.locator('[name="compositeCut0"]').inputValue(),'1.9');
  const spreadCold = form.getByRole('spinbutton',{name:'股债盈利收益率利差 冷/凉界',exact:true});
  assert.equal(await spreadCold.inputValue(),'2.25');
  await spreadCold.fill('0');
  const save = form.getByRole('button',{name:'保存并重算'});
  await save.click();
  assert.match(await form.getByRole('status').innerText(),/递减/);
  await spreadCold.fill('2.5');
  assert.equal(await form.locator('[name=metric],[name=value],[name=date],[name=source]').count(),0);
  assert.deepEqual(await form.locator('h4').allTextContents(),['01.基本面指标评分','02.综合温度分档']);
  await save.click();
  assert.match(await root.locator('[data-fund-coverage]').innerText(),/100%/);
  assert.match(await root.locator('[data-fund-score]').innerText(),/\/ 5/);
  const applied = root.locator('[data-fund-score]');
  const original = await applied.innerText();
  await weightFields.first().fill('100');
  await save.click();
  assert.match(await form.getByRole('status').innerText(),/合计须为 100%/);
  assert.equal(await applied.innerText(),original);
  for (const input of (await weightFields.all()).slice(1)) await input.fill('0');
  await save.click();
  const peScore = Number(await root.locator('.fund-readings tbody tr').first().locator('td').last().innerText());
  assert.ok((await applied.innerText()).includes(peScore.toFixed(2)));
  assert.equal(await root.locator('.fund-readings td[data-label="权重"]').first().innerText(),'100%');
  for (const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await root.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.equal(await thresholds.locator('label span').first().isVisible(),width < 500);
    const fields = await thresholds.locator('tbody tr:has(input)').first().locator('input').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
    assert.ok(fields.every(box=>box.left>=0 && box.right<=width));
    assert.equal(fields[0].top === fields[3].top,width === 1440);
  }
  await form.locator('[data-fund-sliders]').scrollIntoViewIfNeeded();
  const thumb = await form.locator('.ndx-band-ticks').first().boundingBox();
  const x = thumb.x + thumb.width, y = thumb.y;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+40,y,{steps:8});
  await page.mouse.up();
  assert.ok(Number(await coldBound.inputValue()) > 1.9);
  for (const [i,value] of ['1.4','2','3','4'].entries()) await form.locator('[name="compositeCut'+i+'"]').fill(value);
  await form.getByRole('button',{name:'保存并重算'}).click();
  assert.equal(await root.locator('[data-fund-bands]').textContent(),'1.4、2、3、4');
  const gauge = page.locator('[data-qqq-fundamental-gauge]');
  const [band,score] = (await root.locator('[data-fund-score]').textContent()).split(/ · | \/ /);
  assert.equal(await gauge.locator('strong').textContent(),score + ' · ' + band);
  assert.equal(await gauge.locator('line').count(),1);
  await page.reload();
  await enter.click({timeout:75000});
  if (!await root.locator('..').evaluate(el=>el.open)) await root.locator('..').locator(':scope > summary').click();
  await page.waitForFunction(()=>document.querySelector('[data-fund-coverage]').innerText.includes('100%'));
  assert.match(await root.locator('[data-fund-coverage]').innerText(),/100%/);
  assert.equal(await spreadCold.inputValue(),'2.5');
  assert.equal(await weightFields.first().inputValue(),'100');
  assert.equal(await coldBound.inputValue(),'1.4');
  await form.getByRole('button',{name:'恢复默认参数'}).click();
  assert.equal(await weightFields.first().inputValue(),'12.5');
  assert.equal(await spreadCold.inputValue(),'2');
  assert.equal(await root.locator('[data-fund-bands]').textContent(),'1.4、2、3、4');
  await save.click();
  assert.equal(await root.locator('[data-fund-bands]').textContent(),'1.8、2.6、3.4、4.2');
  sourceSnapshot = {...snapshot,peRank:{...snapshot.peRank,date:'2020-01-01'}};
  await root.getByRole('button',{name:'刷新数据'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-fund-score]').textContent === '数据待齐');
  assert.equal(await gauge.locator('strong').textContent(),'数据待齐');
  assert.equal(await gauge.locator('line').count(),0);
  assert.match(await page.locator('[data-qqq-fundamental-note]').textContent(),/过期/);
  sourceSnapshot = snapshot;
  await root.getByRole('button',{name:'刷新数据'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-fund-coverage]').innerText.includes('100%'));
  assert.equal(await root.locator('.fund-readings tbody tr').first().locator('strong').innerText(),snapshot.peRank.value.toFixed(2)+' %');
  console.log('PASS QQQ fundamentals source refresh, legacy settings, save, reload, reset, desktop and mobile layout');
} finally { await browser.close(); }
