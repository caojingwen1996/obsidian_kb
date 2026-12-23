import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The YAML list is a union across chapters. Only the per-entry log preserves their boundaries.
export async function readFeaturedTagLog(directory) {
  const byFile = new Map();
  let raw;
  try {
    raw = await readFile(join(directory, '_task', 'task.log'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return byFile;
    throw error;
  }
  for (const line of raw.split('\n')) {
    if (!line.includes('"article_tags"')) continue;
    const event = JSON.parse(line);
    if (event.event !== 'article_tags' || event.taxonomy_version !== 'investment-reading-v1'
        || !event.units?.length || !event.file_path) continue;
    const key = event.file_path.replace(/\/(\d{4})\.(\d{2})\.(\d{2})(?=直播)/u, '/$1-$2-$3');
    if (!byFile.has(key)) byFile.set(key, new Map());
    byFile.get(key).set(event.entry_id || 'article', event);
  }
  return byFile;
}

function cleanTagTitle(title) {
  return title.replace(/^(?:发布时间未注明\s*|\d{4}[-.]\d\d[-.]\d\d\s*)?(?:\d\d:\d\d\s*)?/u, '').trim();
}

export function taggedEntries(post, events) {
  if (!events) return [];
  const text = post.body;
  const rows = [];
  for (const event of events.values()) {
    const short = Boolean(event.entry_id);
    const chapter = event.units[0].unit_id?.startsWith('chapter:') || event.units.length > 1;
    const title = cleanTagTitle(event.display_title || post.title);
    const n = chapter ? title.replace(/^老木匠[· ]?(?:20\d\d年\d{1,2}月\d{1,2}日)?(?:直播稿?)?[：｜ ]*/u, '')
      .replace(/^(?:20\d\d[.-]\d\d[.-]\d\d)?(?:直播稿?)?$/u, '') || '老木匠直播稿' : title || post.title;
    let cursor = 0;
    const units = event.units.map(unit => {
      const heading = short ? event.entry_heading || event.display_title : unit.heading;
      let start = 0, end = text.length;
      if (short || chapter) {
        const at = heading ? text.indexOf(heading, cursor) : -1;
        if (at < 0) return null;
        cursor = start = at + heading.length;
        const line = text.lastIndexOf('\n', at - 1) + 1;
        const boundary = /^[#*\s]*$/.test(text.slice(line, at)) ? line : at;
        if (short) {
          const next = text.indexOf('\n## ', start);
          if (next >= 0) end = next;
        }
        return {start, end, boundary};
      }
      return {start, end};
    });
    const located = units.every(Boolean);
    const u = event.units.map((unit,i) => {
      // If an edited heading cannot be located, offer the source instead of a different chapter.
      const start = located ? units[i].start : 0;
      const end = located ? (units[i+1]?.boundary ?? units[i].end) : text.length;
      return {
        h: unit.heading, m: [unit.main_module,unit.related_module].filter(v=>/^L0[1-5]$/.test(v)),
        t: [unit.main_type,unit.secondary_type].filter(v=>/^T0[1-6]$/.test(v)),
        k: unit.topics.filter(t=>typeof t==='string' && t),
        r: !located ? '定位已变化，打开归档全文' : unit.status==='needs_review' ? unit.reason || '待复核' : '',
        start, end, b: Boolean(text.slice(start,end).trim()), full: !located,
      };
    });
    rows.push({d:post.date || '', n, a:chapter?'直播':short?'短帖':'文章', u});
  }
  return rows;
}
