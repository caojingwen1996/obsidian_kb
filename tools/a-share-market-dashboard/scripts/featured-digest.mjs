import { normalizeReaderSource, renderReaderText } from '../src/featured-reader.mjs';
import { readFeaturedTagLog, taggedEntries } from './featured-tags.mjs';
import { readLaomujiangDigest } from './laomujiang-digest-files.mjs';
import { findBbxmDigestGroups } from './bbxm-digest-files.mjs';
import { readFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const obsidianOpenPathHref = path => `obsidian://open?path=${encodeURIComponent(path)}`;

export function displayDigestDate(date) {
  const match = String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${Number(match[2])}月${Number(match[3])}日` : date;
}

export function weekdayFromDate(date) {
  const timestamp = Date.parse(`${date}T12:00:00+08:00`);
  if (!Number.isFinite(timestamp)) return '';
  return new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(timestamp);
}

export function truncateText(value, maxLength = 118) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function stripFrontmatter(markdown) {
  return String(markdown ?? '').replace(/^---\s*[\s\S]*?\n---\s*/u, '');
}

export function markdownTitle(markdown, fallback) {
  return markdown.match(/^title:\s*"?([^"\n]+)"?\s*$/mu)?.[1]?.trim()
    ?? markdown.match(/^#\s+(.+)$/mu)?.[1]?.trim()
    ?? fallback;
}

export function markdownSummary(markdown) {
  const frontmatterSummary = markdown.match(/^summary:\s*"?([^"\n]+)"?\s*$/mu)?.[1]?.trim();
  if (frontmatterSummary) return truncateText(frontmatterSummary, 118);
  const body = stripFrontmatter(markdown)
    .replace(/^#\s+.+$/mu, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateText(body || '主题页暂无可提取摘要。', 118);
}

export function markdownSection(markdown, heading) {
  const escapedHeading = String(heading).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(markdown ?? '').match(new RegExp(`^##\\s+${escapedHeading}\\s+([\\s\\S]*?)(?:\\n##\\s+|\\n$)`, 'mu'))?.[1]?.trim() ?? '';
}

function normalizeDigestText(value) {
  return String(value ?? '')
    .replace(/[]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function frontmatterValue(markdown, label) {
  return markdown.match(new RegExp(`^${label}：(.+)$`, 'mu'))?.[1].trim() ?? '';
}

function metadataValue(markdown, label) {
  return markdown.match(new RegExp(`^(?:-\\s*)?${label}：(.+)$`, 'mu'))?.[1].trim() ?? '';
}

function digestTitleFromFilename(filename) {
  return filename
    .replace(/\.md$/i, '')
    .replace(/^\d{6}_/, '')
    .replace(/^(?:\d{3}_)?\d{4}-\d{2}-\d{2}[_ ]?/, '')
    .replace(/_\d{6,}$/, '')
    .replace(/_/g, ' ');
}

function digestBody(markdown) {
  return markdown.split(/^正文：$/mu).at(1)
    ?? markdown.split(/^## 原文内容\s*$/mu).at(1)
    ?? markdown;
}

function digestExcerpt(markdown, fallbackTitle) {
  const body = digestBody(markdown);
  const cleaned = normalizeDigestText(normalizeReaderSource(body, { links: false }))
    .replace(/^首页 下载App 发帖.*?冰冰小美\s*/u, '')
    .replace(/风险提示：用户发表的所有文章[\s\S]*$/u, '')
    .replace(fallbackTitle, '')
    .trim();
  return truncateText(cleaned || fallbackTitle, 132);
}

function digestOriginalText(markdown, fallbackTitle) {
  const cleanedLines = digestBody(markdown)
    .replace(/[]/g, '')
    .replace(/风险提示：用户发表的所有文章[\s\S]*$/u, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const cleaned = cleanedLines.join('\n').replace(fallbackTitle, '').trim();
  return cleaned || fallbackTitle;
}

const digestFilterLabels = {
  macro: '宏观',
  market: '市场',
  industry: '产业',
  trade: '交易',
  unclassified: '未分类',
};

const digestFilterAliases = new Map([
  ['宏观', 'macro'],
  ['市场', 'market'],
  ['行业', 'industry'],
  ['产业', 'industry'],
  ['交易', 'trade'],
]);

function digestFiltersFromPost(markdown) {
  const rawTags = metadataValue(markdown, '标签');
  const filters = new Set(
    rawTags
      .replace(/[。；;]/g, ' ')
      .split(/[,\s，、]+/u)
      .map(tag => digestFilterAliases.get(tag.trim()))
      .filter(Boolean)
  );
  if (!filters.size) filters.add('market');
  return [...filters];
}

export async function scanBbxmDailyDigest(repoRoot) {
  const bbxmDailyDigestDir = join(repoRoot, "sources", "automations", "BBXM每日汇总");
  const dateEntries = await findBbxmDigestGroups(bbxmDailyDigestDir);
  const dayGroups = [];
  for (const dateEntry of dateEntries) {
    const entries = [];
    for (const file of dateEntry.files) {
      const markdown = await readFile(file.path, 'utf8');
      const title = frontmatterValue(markdown, '标题') || digestTitleFromFilename(file.name);
      const timeMatch = file.name.match(/^(\d{2})(\d{2})\d{2}_/);
      const filenameTime = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : '';
      const publishedAt = frontmatterValue(markdown, '发布时间') || `${dateEntry.date} ${filenameTime}`;
      const sourceUrl = frontmatterValue(markdown, '原始链接');
      entries.push({
        date: dateEntry.date,
        time: publishedAt.match(/\d{2}:\d{2}/)?.[0] ?? '时间未注明',
        title: truncateText(title, 78),
        excerpt: digestExcerpt(markdown, title),
        originalTextEncoded: Buffer.from(digestOriginalText(markdown, title), 'utf8').toString('base64'),
        sourceUrl,
        href: `../../${relative(repoRoot, file.path).split(sep).join('/')}`,
        filters: digestFiltersFromPost(markdown),
      });
    }
    const summaryPath = dateEntry.summaryPath;
    const summary = summaryPath ? (await readFile(summaryPath, 'utf8')).replace(/<!--[\s\S]*?-->/g, '').trim() : '';
    const summaryHeadline = markdownSection(summary, '总观点');
    const summaryAnalysis = markdownSection(summary, '解析今天文章的观点');
    const collectionTitle = /^# [^\n]*短文原文合集[ \t]*\r?$/mu.exec(summary);
    const collectionBody = collectionTitle ? summary.slice(collectionTitle.index + collectionTitle[0].length).trim() : '';
    dayGroups.push({
      date: dateEntry.date,
      weekday: weekdayFromDate(dateEntry.date),
      entries: entries.sort((left, right) => right.time.localeCompare(left.time)),
      summary: truncateText(summaryHeadline, 138),
      summaryDetail: truncateText(summaryHeadline, 360),
      summaryAnalysis: truncateText(summaryAnalysis, 360),
      summaryHref: summary ? obsidianOpenPathHref(summaryPath) : '',
      summaryTitle: markdownTitle(summary, `${displayDigestDate(dateEntry.date)} 当日汇总`),
      summaryFilename: summaryPath ? basename(summaryPath) : '',
      collectionBody,
      summaryExcerpt: summary && !collectionBody ? markdownSummary(summary) : '',
      summaryOriginalTextEncoded: Buffer.from(summary, 'utf8').toString('base64'),
      summaryFilters: digestFiltersFromPost(summary),
    });
  }
  return dayGroups
    .sort((left, right) => right.date.localeCompare(left.date))
    .filter(group => group.entries.length || group.summaryHref);
}

export async function scanLaomujiangDailyDigest(repoRoot){
  const automationsDir = join(repoRoot, "sources", "automations");
  const directory=join(automationsDir,'老木匠每日汇总');
  const [posts, tags]=await Promise.all([readLaomujiangDigest(directory,{includeUndated:true}),readFeaturedTagLog(directory)]);
  const groups=new Map();
  for(const post of posts){
    const records=taggedEntries(post,tags.get(relative(repoRoot,post.path).split(sep).join('/')));
    if(!post.date && !records.length)continue;
    if(!groups.has(post.date))groups.set(post.date,{date:post.date,weekday:weekdayFromDate(post.date),entries:[],summary:''});
    const filters=[...new Set(post.tags.split(/[,\s，、]+/u).map(t=>digestFilterAliases.get(t)).filter(Boolean))];
    groups.get(post.date).entries.push({records,date:post.date,time:post.time,title:truncateText(post.title,78),
      excerpt:truncateText(normalizeDigestText(post.body),132),originalTextEncoded:Buffer.from(post.body,'utf8').toString('base64'),
      sourceUrl:post.sourceUrl,href:`../../${relative(repoRoot,post.path).split(sep).join('/')}`,filters:filters.length?filters:['unclassified'],
      meta:post.publisher?`老木匠相关整理 · 发布者：${post.publisher}`:'老木匠 · 本地归档',provenance:post.provenance});
  }
  return [...groups.values()];
}

export function renderFeaturedDigest(groups, author = {id:'bbxm',name:'冰冰小美',directory:'BBXM每日汇总'}) {
  const dayBlocks = groups.map(group => {
    const summaryCard = group.summaryHref
      ? `                <article class="featured-card featured-summary-card" data-featured-id="${escapeHtml(group.summaryHref)}" data-featured-filters="${escapeHtml((group.summaryFilters || []).join(','))}">
                  <span class="featured-time">汇总</span><span class="featured-dot"></span>
                  <div class="featured-card-inner">
                    <div class="featured-meta"><span>${escapeHtml(group.summaryFilename)}</span><b>汇总</b></div>
                    <h3><a href="${escapeHtml(group.summaryHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(group.summaryTitle)}</a></h3>
                    ${group.summaryDetail ? `<p><strong>总观点：</strong>${escapeHtml(group.summaryDetail)}</p>` : ''}
                    ${group.summaryAnalysis ? `<p><strong>解析：</strong>${escapeHtml(group.summaryAnalysis)}</p>` : ''}
                    ${!group.summaryDetail && !group.summaryAnalysis && !group.collectionBody ? `<p>${escapeHtml(group.summaryExcerpt)}</p>` : ''}
                    ${group.collectionBody ? `<div class="featured-collection">${renderReaderText(group.collectionBody)}</div>` : ''}
                    <div class="featured-tags">${(group.summaryFilters || []).map(filter => `#${escapeHtml(digestFilterLabels[filter] ?? filter)}`).join(' ')}</div>
                    <div class="featured-actions">
                      <button class="featured-original-toggle" type="button" aria-pressed="false" aria-controls="featured-reader-${author.id}">阅读原文</button>
                      <a class="featured-source" href="${escapeHtml(group.summaryHref)}" target="_blank" rel="noopener noreferrer">在 Obsidian 打开</a>
                    </div>
                    <div class="featured-original" data-featured-original="${escapeHtml(group.summaryOriginalTextEncoded)}" hidden><pre></pre></div>
                  </div>
                </article>`
      : '';
    const cards = group.entries.map(entry =>
      `                <article class="featured-card" ${entry.records?.length ? 'data-featured-units="'+escapeHtml(JSON.stringify(entry.records))+'" ' : ''}data-featured-provenance="${escapeHtml(entry.provenance || "")}" data-featured-id="${escapeHtml(entry.href)}" data-featured-filters="${escapeHtml(entry.filters.join(','))}">
                  <span class="featured-time">${escapeHtml(entry.time)}</span><span class="featured-dot"></span>
                  <div class="featured-card-inner">
                    <div class="featured-meta"><span>${escapeHtml(entry.meta || "冰冰小美 · 雪球")}</span><b>精选</b></div>
                    <h3><a href="${escapeHtml(entry.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.title)}</a></h3>
                    <p>${escapeHtml(entry.excerpt)}</p>
                    <div class="featured-tags">${entry.filters.map(filter => `#${escapeHtml(digestFilterLabels[filter] ?? filter)}`).join(' ')}</div>
                    <div class="featured-actions">
                      ${entry.sourceUrl ? `<a class="featured-source" href="${escapeHtml(entry.sourceUrl)}" target="_blank" rel="noopener noreferrer">${author.id==='bbxm'?'打开雪球原帖':'打开来源链接'}</a>` : ''}
                      <button class="featured-original-toggle" type="button" aria-pressed="false" aria-controls="featured-reader-${author.id}">阅读原文</button>
                      ${author.id==='bbxm'?'<button class="featured-delete" type="button">删除</button>':`<a class="featured-source" href="${escapeHtml(entry.href)}" target="_blank" rel="noopener noreferrer">打开归档</a>`}
                    </div>
                    <div class="featured-original" data-featured-original="${escapeHtml(entry.originalTextEncoded)}" hidden>
                      <pre></pre>
                    </div>
                  </div>
                </article>`
    ).join('\n');
    if(!group.date) return `<div data-featured-undated hidden>${cards}</div>`;
    const summary = group.summary && !group.entries.length && !summaryCard
      ? `              <article class="featured-card is-summary" data-featured-filters="market">
                <span class="featured-time">—</span><span class="featured-dot"></span>
                <div class="featured-card-inner">
                  <div class="featured-meta"><span>自动化摘要</span><b>汇总</b></div>
                  <h3><a href="${escapeHtml(group.summaryHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayDigestDate(group.date))} 无目标日期原帖</a></h3>
                  <p>${escapeHtml(group.summary)}</p>
                  <div class="featured-tags">#市场 #自动化边界</div>
                </div>
              </article>`
      : '';
    return `            <details class="featured-day" data-featured-date="${escapeHtml(group.date)}">
              <summary class="featured-date-row"><strong>${escapeHtml(displayDigestDate(group.date))}</strong><small class="featured-day-preview"></small><span>${escapeHtml(group.weekday)} · ${group.entries.length} 条${summaryCard ? ' · 1 份汇总' : ''}</span></summary>
              <div class="featured-timeline">
                <div class="featured-feed">
${summaryCard}
${cards || summary}
                </div>
              </div>
            </details>`;
  }).join('\n');
  return `<div class="featured-split"><div class="featured-list" data-motion-content aria-label="文章列表">
${dayBlocks}
            <p class="featured-empty-results" hidden>没有匹配的精选条目。</p></div>
            <section class="featured-reader" id="featured-reader-${author.id}" aria-label="原文阅读区"><header><h3 tabindex="-1">原文阅读</h3><div class="featured-reader-toolbar"><div class="featured-reader-controls" aria-label="阅读设置"><button type="button" data-reader-size="-1" aria-label="缩小正文字号">小</button><button type="button" data-reader-size="1" aria-label="放大正文字号">大</button><button type="button" data-reader-focus aria-pressed="false">专注阅读</button></div></div></header><div class="featured-reader-body" tabindex="0" aria-label="原文正文">选择左侧文章阅读原文。</div></section></div>`;
}

export async function readFeaturedSnapshot(repoRoot) {
  const groups = await Promise.all([scanBbxmDailyDigest(repoRoot), scanLaomujiangDailyDigest(repoRoot)]);
  const authors = [{id:'bbxm',name:'冰冰小美',directory:'BBXM每日汇总'},
    {id:'laomujiang',name:'老木匠',directory:'老木匠每日汇总'}].map((author, index) => {
      const html = renderFeaturedDigest(groups[index], author);
      return {id:author.id, html, revision:createHash('sha256').update(html).digest('hex'),
        count:groups[index].reduce((count, group)=>count+group.entries.length+(group.summaryHref?1:0),0)};
    });
  return {schemaVersion:1, authors, checkedAt:new Date().toISOString()};
}
