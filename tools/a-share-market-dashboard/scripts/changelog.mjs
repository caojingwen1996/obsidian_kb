// Only explicitly published lines belong in the dashboard. Other maintenance notes stay private.
export function syncChangelog(entries, log) {
  const existing = entries.map(entry => ({...entry}));
  const byKey = new Map(existing.map(entry => [entry.date + '\n' + entry.title, entry]));
  const additions = [];
  let date, fence;
  for (const line of log.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (opening) {
      fence = new RegExp(`^ {0,3}${opening[0]}{${opening.length},}\\s*$`);
      continue;
    }
    if (/^#{1,2} /.test(line)) date = line.match(/^## (\d{4}-\d{2}-\d{2})(?!\d)/)?.[1];
    if (!line.startsWith('- 看板更新｜')) continue;
    const fields = line.split('｜').slice(1).map(value => value.trim());
    const day = new Date(date + 'T00:00:00Z');
    if (fields.length !== 3 || fields.some(value => !value) || !Number.isFinite(day.getTime())
        || day.toISOString().slice(0,10) !== date) {
      throw new Error('log.md 看板更新缺少有效日期、类型、标题或摘要');
    }
    const [type, title, summary] = fields;
    const key = date + '\n' + title;
    const match = byKey.get(key);
    if (match) {
      Object.assign(match, {type, summary});
    } else {
      const entry = {date, weekday:'星期' + '日一二三四五六'[day.getUTCDay()], time:'', type, title, summary};
      byKey.set(key, entry);
      additions.push(entry);
    }
  }
  return [...additions.reverse(), ...existing].sort((a,b) => b.date.localeCompare(a.date));
}
