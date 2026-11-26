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

test('reads capture-only dynamic metadata and articles without a date in the filename', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'laomujiang-capture-'));
  try {
    await writeFile(join(dir, '铜和铝.md'), '# 铜和铝\n\n## 来源信息\n\n- 实际发布者：买股票的老木匠（3546781568731724）\n- 动态发布时间：2026-11-22T18:53:53+08:00\n- 动态链接：https://www.bilibili.com/opus/copper\n- 来源性质：账号本人发布的文字动态\n\n## 原文内容\n\n铜和铝的完整正文。', 'utf8');
    await writeFile(join(dir, '2026-11-22 老木匠直播.md'), '# 扮演一个赢家\n\n- 实际发布者：牛牛牛233333（22450804）\n- 动态发布时间：2026-11-22T22:29:38+08:00\n- 动态链接：https://www.bilibili.com/opus/winner\n- 文章链接：https://www.bilibili.com/read/cv54034198\n- 来源性质：第三方转录／整理\n\n## 原文内容\n\n直播整理全文。', 'utf8');
    await writeFile(join(dir, '未注明日期.md'), '# 不应进入列表\n\n## 原文内容\n无日期正文。', 'utf8');
    const posts = await readLaomujiangDigest(dir);
    assert.equal(posts.length, 2);
    assert.deepEqual(posts.map(p => [p.title, p.date, p.time]), [
      ['扮演一个赢家', '2026-11-22', '22:29'],
      ['铜和铝', '2026-11-22', '18:53'],
    ]);
    assert.equal(posts[0].publisher, '牛牛牛233333（22450804）');
    assert.equal(posts[0].sourceUrl, 'https://www.bilibili.com/opus/winner');
    assert.equal(posts[0].provenance, '第三方转录／整理');
    assert.equal(posts[1].publisher, '买股票的老木匠（3546781568731724）');
    assert.equal(posts[1].body, '铜和铝的完整正文。');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
