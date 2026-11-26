import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readFeaturedSnapshot} from '../scripts/featured-digest.mjs';

test('live archive scan includes additions, corrections and summaries without building',async()=>{
  const root=await mkdtemp(join(tmpdir(),'featured-sync-'));
  const bbxm=join(root,'sources/automations/BBXM每日汇总/2026/11');
  const laomu=join(root,'sources/automations/老木匠每日汇总');
  try {
    await mkdir(bbxm,{recursive:true});await mkdir(laomu,{recursive:true});
    const initial=await readFeaturedSnapshot(root);
    assert.deepEqual(initial.authors.map(a=>a.count),[0,0]);
    assert.ok(initial.authors.every(a=>a.html.includes('featured-list')&&a.html.includes('featured-reader')));
    await writeFile(join(bbxm,'2026-11-26_100000_新增.md'),'标题：新增文章\n发布时间：2026-11-26 10:00\n正文：\n第一版正文','utf8');
    await writeFile(join(bbxm,'2026-11-26_summary.md'),'# 2026-11-26 短文原文合集\n\n## 11:00 短文\n\n完整正文' + '甲'.repeat(130) + '\n\n## 23:26 指数+-7%\n\n最后一句 ![](https://example.org/post.jpg)','utf8');
    await writeFile(join(laomu,'2026-11-26_1100_直播.md'),'# 老木匠直播\n\n发布时间：2026-11-26 11:00\n作者名称：第三方整理者\n正文：\n直播原文','utf8');
    const added=await readFeaturedSnapshot(root);
    assert.deepEqual(added.authors.map(a=>a.count),[2,1]);
    assert.match(added.authors[0].html,/2026-11-26 短文原文合集/);
    assert.match(added.authors[0].html, /<h4>23:26 指数\+-7%<\/h4><p>最后一句 <a [^>]*>原图<\/a>/);
    assert.ok(added.authors[0].html.includes('完整正文' + '甲'.repeat(130)));
    assert.match(added.authors[1].html,/第三方整理者/);
    assert.notEqual(initial.authors[0].revision,added.authors[0].revision);
    assert.deepEqual((await readFeaturedSnapshot(root)).authors,added.authors);
    await writeFile(join(bbxm,'2026-11-26_100000_新增.md'),'标题：新增文章\n正文：\n修订后正文','utf8');
    const revised=await readFeaturedSnapshot(root);
    assert.notEqual(revised.authors[0].revision,added.authors[0].revision);
    assert.equal(revised.authors[1].revision,added.authors[1].revision);
    await rm(join(bbxm,'2026-11-26_100000_新增.md'));
    assert.equal((await readFeaturedSnapshot(root)).authors[0].count,1);
  } finally {await rm(root,{recursive:true,force:true});}
});
