import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nasdaqOverviewStatus, renderQqqWeeklyIndicator, renderNasdaqSourceDetails } from '../src/app.mjs';

test('Nasdaq signals omit valuation even when quote metrics are available', () => {
  const envelope = { status: 'latest', data: {
    currentPoint: 110, highPoint: 120, drawdownPercent: -8.33,
    dayChangePercent: 0, weekChangePercent: -2, monthChangePercent: 3,
    ma200: 100, ma200DeviationPercent: 10, yearDrawdownPercent: -5,
    marketDate: '2026-09-10', updatedText: '2026-09-11 04:00',
  } };
  assert.equal(nasdaqOverviewStatus(envelope), '');
  const html = renderQqqWeeklyIndicator(envelope, {closeHistory:[]});
  assert.doesNotMatch(html,/估值与位置|PE-TTM|近10年分位|200日均线|年内当前回撤/);
  assert.match(html,/暂无有效收盘价/);
});

test('overview retains quote availability status', () => {
  assert.match(nasdaqOverviewStatus({ status: 'loading' }), /正在读取/);
  assert.equal(nasdaqOverviewStatus({ status: 'error', error: '行情读取失败' }), '行情读取失败');
  assert.match(nasdaqOverviewStatus(null), /启动本地代理/);
});

test('detail sources retain calculation and availability notes', () => {
  const envelope = { status: 'latest', data: {
    currentPoint: 110, valuationNote: '未配置理杏仁 LIXINGER_TOKEN，估值尚未取数。',
    dailyMetricsNote: '报价可能延迟；涨跌幅及MA200含当前参考报价。',
  } };
  const sources = renderNasdaqSourceDetails(envelope);
  for (const note of ['周/月自上周末/上月末收盘计算', envelope.data.valuationNote, envelope.data.dailyMetricsNote]) {
    assert.ok(sources.includes(note));
  }
  assert.match(renderNasdaqSourceDetails(null), /指数估值数据待验证/);
  assert.ok(!renderNasdaqSourceDetails({ data: { dailyMetricsNote: '<script>' } }).includes('<script>'));
});

test('source disclosure follows drawdowns at the end of Nasdaq history', () => {
  const template = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.match(template, /id="nasdaq-drawdown-detail"><\/div>\s*<details[^>]*>\s*<summary>数据来源<\/summary>\s*<div[^>]*id="nasdaq-source-content"[^>]*><\/div>\s*<\/details>\s*<\/div>\s*<div[^>]*id="nasdaq-strategy-panel"/);
});
