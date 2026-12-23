import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFeaturedSnapshot, scanLaomujiangDailyDigest } from '../scripts/featured-digest.mjs';
import { taggedEntries } from '../scripts/featured-tags.mjs';
import { matchesFeaturedTags } from '../src/featured-tags.mjs';

function unit(heading,topic,code) {
  return {heading,topics:[topic],main_module:code,main_type:'T02',status:'tagged'};
}
test('chapter boundaries, secondary tags and intersections use a single unit',()=>{
  const post={date:'2026-12-17',title:'直播',body:'## 一、基建\n第一节\n\n## 二、铝价\n第二节'};
  const units=[{...unit('一、基建','六张网','L01'),related_module:'L02',secondary_type:'T03'},unit('二、铝价','电解铝','L04')];
  const events=new Map([['one',{units}]]);
  const [article]=taggedEntries(post,events);
  const [first,second]=article.u;
  assert.equal(post.body.slice(first.start,first.end).trim(),'第一节');
  assert.equal(post.body.slice(second.start,second.end).trim(),'第二节');
  assert.ok(matchesFeaturedTags(first,{m:'L02',t:'T03',k:'六张网'}));
  assert.ok(!article.u.some(u=>matchesFeaturedTags(u,{m:'L04',k:'六张网'})));
  assert.ok(taggedEntries({...post,body:'改名后的全文'},events)[0].u.every(u=>u.full&&u.r));
});
test('a short entry never includes its neighbour, including title-only entries',()=>{
  const post={title:'短文合集',body:'## 08:00 甲\n\n## 12:01 乙\n正文乙'};
  const events=new Map(['08:00 甲','12:01 乙'].map(h=>[h,{entry_id:h,entry_heading:h,display_title:h,units:[unit('整篇','市场','L04')]}]));
  const [a,b]=taggedEntries(post,events);
  assert.equal(a.u[0].b,false);
  assert.equal(b.n,'乙');
  assert.equal(post.body.slice(b.u[0].start,b.u[0].end).trim(),'正文乙');
});
test('the latest label revision reaches refresh, without YAML in the reader or duplicate records',async t=>{
  const root=await mkdtemp(join(tmpdir(),'featured-tags-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const base='sources/automations/老木匠每日汇总';
  const dir=join(root,base);
  await mkdir(join(dir,'_task'),{recursive:true});
  await writeFile(join(dir,'无日期.md'),'---\ntags:\n  - 测试\n---\n# 文章\n内容','utf8');
  const log=join(dir,'_task','task.log');
  const event=topic=>JSON.stringify({event:'article_tags',taxonomy_version:'investment-reading-v1',
    file_path:base+'/无日期.md',display_title:'文章',units:[unit('整篇',topic,'L01')]})+'\n';
  await writeFile(log,event('旧主题'));
  const first=(await readFeaturedSnapshot(root)).authors[1];
  await writeFile(log,event('旧主题')+event('<新主题>'));
  const latest=(await readFeaturedSnapshot(root)).authors[1];
  assert.notEqual(first.revision,latest.revision);
  assert.match(latest.html,/data-featured-undated/);
  assert.doesNotMatch(latest.html,/旧主题|<新主题>/);
  assert.match(latest.html,/&lt;新主题&gt;/);
  const post=(await scanLaomujiangDailyDigest(root))[0].entries[0];
  assert.equal(post.records.length,1);
  assert.equal(Buffer.from(post.originalTextEncoded,'base64').toString(),'# 文章\n内容');
});
