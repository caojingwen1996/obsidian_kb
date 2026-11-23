import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLaomujiangDigest } from '../scripts/laomujiang-digest-files.mjs';

test('reads both archive formats, preserves source attribution, omits duplicates and task files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'laomujiang-digest-'));
  try {
    await mkdir(join(dir, '_task'));
    const files = {
      '2026-11-10 直播.md': '# 直播整理\n\n## 来源信息\n- 文本署名／整理者：整理者甲\n- 文本发布时间：2026-11-10 10:59（时区未注明）\n- 原始文章链接：附件未提供完整链接。\n- 资料类型：第三方直播整理文本\n\n## 原文内容\n\n第一段。\n第二段。',
      '2026-11-10 直播.txt': '不应重复出现',
      '2026-10-29 直播.md': '标题：市场观察\n发布时间：2026-10-29T22:53:47+08:00\n作者名称：整理者乙\n原始链接：https://example.com/post\n来源性质：第三方整理\n标签：市场\n正文：\n\n正文完整保留。',
      '2026-10-29 重复.md': '原始链接：https://example.com/post\n正文：\n重复内容',
      '2026-10-01 文本.txt': '仅有TXT的正文。',
      '未标日期.md': '# 不混入每日跟踪',
      '_task/2026-11-11 任务.md': '任务日志',
    };
    await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(dir, name), text, 'utf8')));
    const posts = await readLaomujiangDigest(dir);
    assert.equal(posts.length, 3);
    assert.deepEqual(posts.map(p => p.date), ['2026-11-10', '2026-10-29', '2026-10-01']);
    assert.equal(posts[0].body, '第一段。\n第二段。');
    assert.equal(posts[0].sourceUrl, '');
    assert.equal(posts[0].publisher, '整理者甲');
    assert.equal(posts[0].provenance, '第三方直播整理文本');
    assert.equal(posts[0].time, '10:59');
    assert.equal(posts[1].body, '正文完整保留。');
    assert.equal(posts[1].tags, '市场');
    assert.equal(posts[2].time, '时间未注明');
    assert.equal(posts[2].body, '仅有TXT的正文。');
    assert.deepEqual(await readLaomujiangDigest(join(dir, 'missing')), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
