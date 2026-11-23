import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderNasdaq100Card, renderNasdaqSourceDetails } from '../src/app.mjs';

test('Nasdaq card shows calendar returns and valuation gaps without fabricated zeros', () => {
  const html = renderNasdaq100Card({ status: 'latest', data: {
    currentPoint: 110, highPoint: 120, drawdownPercent: -8.33,
    dayChangePercent: 0, weekChangePercent: -2, monthChangePercent: 3,
    ma200: 100, ma200DeviationPercent: 10, yearDrawdownPercent: -5,
    marketDate: '2026-09-10', updatedText: '2026-09-11 04:00',
  } });
  for (const expected of ['当日涨跌', '0.00%', '-2.00%', '+3.00%', 'PE-TTM：待验证',
    '近10年分位：待验证', '200日均线：100点', '2026年内当前回撤：-5.00%', 'data-open-nasdaq-grid']) {
    assert.ok(html.includes(expected), expected);
  }
});

test('overview keeps core metrics while detail sources retain calculation and availability notes', () => {
  const envelope = { status: 'latest', data: {
    currentPoint: 110, valuationNote: '未配置理杏仁 LIXINGER_TOKEN，估值尚未取数。',
    dailyMetricsNote: '报价可能延迟；涨跌幅及MA200含当前参考报价。',
  } };
  const card = renderNasdaq100Card(envelope);
  const sources = renderNasdaqSourceDetails(envelope);
  for (const note of ['周/月自上周末/上月末收盘计算', envelope.data.valuationNote, envelope.data.dailyMetricsNote]) {
    assert.ok(!card.includes(note));
    assert.ok(sources.includes(note));
  }
  assert.match(card, /当前点位/);
  assert.match(card, /PE-TTM：待验证/);
  assert.match(renderNasdaqSourceDetails(null), /指数估值数据待验证/);
  assert.ok(!renderNasdaqSourceDetails({ data: { dailyMetricsNote: '<script>' } }).includes('<script>'));
});

test('source disclosure is the final section of the Nasdaq detail page', () => {
  const template = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  const detail = template.split('id="nasdaq-grid-view"')[1].split('id="position-view"')[0];
  assert.match(detail, /<summary>数据来源<\/summary>/);
  assert.ok(detail.indexOf('nasdaq-source-content') > detail.indexOf('nasdaq-grid-table-body'));
  assert.match(detail.split('id="nasdaq-source-content"')[1], /^><\/div>\s*<\/details>\s*<\/div>\s*<\/section>/);
});
