import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderNasdaqOverviewChanges, renderQqqWeeklyIndicator, renderNasdaqSourceDetails } from '../src/app.mjs';

test('Nasdaq overview shows returns and the signal panel shows valuation with missing values explicit', () => {
  const envelope = { status: 'latest', data: {
    currentPoint: 110, highPoint: 120, drawdownPercent: -8.33,
    dayChangePercent: 0, weekChangePercent: -2, monthChangePercent: 3,
    ma200: 100, ma200DeviationPercent: 10, yearDrawdownPercent: -5,
    marketDate: '2026-09-10', updatedText: '2026-09-11 04:00',
  } };
  const overview = renderNasdaqOverviewChanges(envelope);
  assert.doesNotMatch(overview, /估值与位置|PE-TTM|2026-09-11 04:00|行情数据/);
  const html = renderQqqWeeklyIndicator(envelope, {closeHistory:[]});
  for (const value of ['当日涨跌', '0.00%', '-2.00%', '+3.00%']) assert.ok(overview.includes(value));
  for (const expected of ['PE-TTM：待验证',
    '近10年分位：待验证', '200日均线：100点', '2026年内当前回撤：<b class="nasdaq-loss">-5.00%</b>']) {
    assert.ok(html.includes(expected), expected);
  }
});

test('overview keeps core metrics while detail sources retain calculation and availability notes', () => {
  const envelope = { status: 'latest', data: {
    currentPoint: 110, valuationNote: '未配置理杏仁 LIXINGER_TOKEN，估值尚未取数。',
    dailyMetricsNote: '报价可能延迟；涨跌幅及MA200含当前参考报价。',
  } };
  const card = renderNasdaqOverviewChanges(envelope);
  const sources = renderNasdaqSourceDetails(envelope);
  for (const note of ['周/月自上周末/上月末收盘计算', envelope.data.valuationNote, envelope.data.dailyMetricsNote]) {
    assert.ok(!card.includes(note));
    assert.ok(sources.includes(note));
  }
  assert.doesNotMatch(card, /当前点位/);
  assert.doesNotMatch(card, /PE-TTM/);
  assert.match(renderNasdaqSourceDetails(null), /指数估值数据待验证/);
  assert.ok(!renderNasdaqSourceDetails({ data: { dailyMetricsNote: '<script>' } }).includes('<script>'));
});

test('source disclosure follows drawdowns at the end of Nasdaq history', () => {
  const template = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.match(template, /id="nasdaq-drawdown-detail"><\/div>\s*<details[^>]*>\s*<summary>数据来源<\/summary>\s*<div[^>]*id="nasdaq-source-content"[^>]*><\/div>\s*<\/details>\s*<\/div>\s*<div[^>]*id="nasdaq-strategy-panel"/);
});
