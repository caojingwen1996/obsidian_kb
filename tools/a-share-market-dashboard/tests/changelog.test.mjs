import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { syncChangelog } from '../scripts/changelog.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('only explicit public updates are published, with the correct date, weekday and order', () => {
  const log = [
    '\uFEFF## 2026-12-20', '- 看板更新｜新增｜功能甲｜第一天。',
    '## 2026-12-21 · 维护', '### 说明', '- 内部说明', '> - 看板更新｜类型｜标题｜摘录',
    '```text', '## 2025-01-01', '- 看板更新｜类型｜标题｜示例', '```',
    '- 看板更新｜修复｜功能甲｜第二天。', '- 看板更新｜优化｜功能乙｜同日稍后。',
  ].join('\r\n');
  const rows = syncChangelog([], log);
  assert.deepEqual(rows.map(r => [r.weekday, r.summary]), [
    ['星期一','同日稍后。'], ['星期一','第二天。'], ['星期日','第一天。'],
  ]);
  assert.deepEqual(syncChangelog(rows, log), rows);
});

test('a same-day correction retains existing details and unrelated records', () => {
  const entry = {date:'2026-11-20',weekday:'星期五',time:'10:00',type:'新增',title:'分档',summary:'旧说明',details:['明细']};
  const log = '## 2026-11-20\n- 看板更新｜调整｜分档｜新说明';
  const result = syncChangelog([entry], log);
  assert.deepEqual(result, [{...entry,type:'调整',summary:'新说明'}]);
  assert.deepEqual(syncChangelog(result, ''), result);
  assert.equal(entry.summary, '旧说明');
});

test('invalid public records cannot silently fall back to another date', () => {
  for (const header of ['', '## 2026-02-30', '## 2026-01-01\n## 无日期']) {
    assert.throws(() => syncChangelog([], header + '\n- 看板更新｜新增｜标题｜摘要'), /看板更新/);
  }
  assert.throws(() => syncChangelog([], '## 2026-12-21\n- 看板更新｜修复｜标题｜'), /看板更新/);
});

test('public log, dashboard JSON and built timeline agree without duplicate entries', () => {
  const entries = JSON.parse(read('../src/changelog.json'));
  const expected = syncChangelog(entries, read('../../../log.md'));
  assert.equal(new Set(entries.map(e => e.date + '/' + e.title)).size, entries.length);
  assert.equal(entries.length, expected.length, '请先构建并同步看板日志');
  const html = read('../a-share-market-dashboard.html');
  const rows = [...html.matchAll(/<div class="changelog-copy"><h4>(.*?)<\/h4><p>(.*?)<\/p>/gs)];
  assert.equal(rows.length, entries.length);
  const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  for (const [i, entry] of entries.entries()) {
    assert.deepEqual(entry, expected[i]);
    assert.equal(entry.weekday, '星期' + '日一二三四五六'[new Date(entry.date).getUTCDay()]);
    assert.deepEqual(rows[i].slice(1), [escape(entry.title), escape(entry.summary)]);
  }
});
