import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function findBbxmDigestGroups(baseDir) {
  const groups = new Map();
  async function visit(directory, inheritedDate = '') {
    const files = await readdir(directory, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files) {
      if (file.name.startsWith('.') || file.name.startsWith('_') || file.name === 'processing') continue;
      const path = join(directory, file.name);
      if (file.isDirectory()) {
        await visit(path, /^\d{4}-\d{2}-\d{2}$/.test(file.name) ? file.name : inheritedDate);
        continue;
      }
      if (!file.isFile() || !file.name.endsWith('.md')) continue;
      if (file.name.includes('_解读') || /(?:^|_)(?:processing|操作)(?:[_.]|$)/.test(file.name)) continue;
      const prefix = file.name.match(/^(\d{4}-\d{2}-\d{2})_/);
      const name = prefix ? file.name.slice(prefix[0].length) : file.name;
      const datedName = file.name.match(/^(?:\d{3}_)?(\d{4}-\d{2}-\d{2})(?=[_ 《.])/);
      let date = prefix?.[1] || datedName?.[1] || inheritedDate;
      if (!date) {
        const text = await readFile(path, 'utf8');
        date = text.match(/^(?:-\s*)?(?:发布时间|发布日期)：\s*(\d{4}-\d{2}-\d{2})/m)?.[1];
      }
      if (!date || (!prefix && !datedName && inheritedDate && name !== 'summary.md' && !/^\d{6}_/.test(name))) continue;
      if (!groups.has(date)) groups.set(date, { date, files: [], summaryPath: '' });
      const group = groups.get(date);
      if (name === 'summary.md') group.summaryPath = path;
      else group.files.push({ path, name });
    }
  }
  await visit(baseDir);
  return [...groups.values()];
}
