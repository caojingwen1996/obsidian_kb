import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';

export async function readLaomujiangDigest(baseDir, { includeUndated = false } = {}) {
  const files = [];
  async function visit(dir) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_') || entry.name === 'processing') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) files.push(path);
    }
  }
  await visit(baseDir);
  const mdStems = new Set(files.filter(path => /\.md$/i.test(path)).map(path => path.slice(0, -3)));
  const seen = new Set();
  const posts = [];
  for (const path of files.sort()) {
    if (/\.txt$/i.test(path) && mdStems.has(path.slice(0, -4))) continue;
    const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
    const field = label => text.match(new RegExp(`^(?:-\\s*)?${label}：(.+)$`, 'mu'))?.[1].trim() || '';
    const published = field('发布时间') || field('动态发布时间') || field('文本发布时间') || field('文章发布时间');
    const date = basename(path).match(/^\d{4}-\d{2}-\d{2}/)?.[0] || published.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (!date && !includeUndated) continue;
    const sourceUrl = field('原始链接') || field('原始文章链接') || field('动态链接') || field('文章链接');
    const url = /^https?:\/\/\S+$/.test(sourceUrl) ? sourceUrl : '';
    if (url && seen.has(url)) continue;
    if (url) seen.add(url);
    const title = field('标题') || text.match(/^#\s+(.+)$/mu)?.[1] || basename(path).replace(/\.(md|txt)$/i, '');
    const bodyStart = text.match(/^正文：\s*$/mu) || text.match(/^## 原文内容\s*$/mu);
    const body = bodyStart ? text.slice(bodyStart.index + bodyStart[0].length) : text;
    posts.push({
      path,
      date: date || '',
      time: published.match(/\d{2}:\d{2}/)?.[0] || '时间未注明',
      title,
      body: body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '').trim(),
      sourceUrl: url,
      publisher: field('作者名称') || field('实际发布者') || field('文本署名／整理者'),
      provenance: field('来源性质') || field('资料类型') || '本地归档；来源性质以正文为准',
      tags: field('标签'),
    });
  }
  return posts.sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || a.title.localeCompare(b.title, 'zh-CN'));
}
