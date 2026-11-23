import { cnMissingSessions } from './cn-trading-calendar.mjs';
import { indexYearPoints } from './monthly-index-chart.mjs';

const comparisonEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const comparisonPercent = value => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const comparisonColors = ['#126a53', '#795bb5', '#2464bf', '#18232c'];
const comparisonHidden = new Map();

export function comparisonLabelPositions(items, top, bottom, gap = 38) {
  const sorted = items.map(item => ({...item})).sort((a,b) => a.y-b.y);
  sorted.forEach((item,i) => { item.labelY = Math.max(item.y, i ? sorted[i-1].labelY+gap : top); });
  if (sorted.length) {
    sorted.at(-1).labelY = Math.min(sorted.at(-1).labelY,bottom);
    for(let i=sorted.length-2;i>=0;i--) sorted[i].labelY=Math.min(sorted[i].labelY,sorted[i+1].labelY-gap);
  }
  return sorted;
}

export function dividendYearComparisonSeries(rows) {
  const latest = Math.max(...rows.map(row => Number(row.year)));
  if (!Number.isFinite(latest)) return [];
  return Array.from({length:4}, (_, i) => {
    const year = latest - 3 + i, row = rows.find(row => Number(row.year) === year);
    const points = row ? indexYearPoints(row.chartPoints ?? row.daily, row) : [];
    // A partial first year is not comparable to a January baseline.
    if (points.length < 2 || points[0].date.slice(5,7) !== '01') return {year, points:[], color:comparisonColors[i]};
    const first = points[0], weeks = new Map();
    const available = new Set(points.map(p=>p.date)), boundaries = new Map(), missingDates = [], unknownDates = [];
    let segment = 0;
    const segmented = points.map((point,i)=>{
      if(i) {
        const gap = cnMissingSessions(points[i-1].date,point.date,available);
        if(gap.missing.length || gap.unknown.length) {
          boundaries.set(points[i-1].date,{...points[i-1],segment});
          segment++;
          boundaries.set(point.date,{...point,segment});
          missingDates.push(...gap.missing);unknownDates.push(...gap.unknown);
        }
      }
      return {...point,segment};
    });
    const at = point => 1 + (Date.parse(point.date) - Date.UTC(year,0,1)) / (7 * 86400000);
    for (const point of segmented) weeks.set(Math.floor(at(point)), point);
    const sampled = [...new Map([segmented[0], ...weeks.values(), ...boundaries.values()].map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
    return {year, color:comparisonColors[i], isCurrent:year === latest, isIntraday:Boolean(row.isIntraday), missingDates, unknownDates,
      points:sampled.map(point => ({date:point.date, segment:point.segment, week:Math.floor(at(point)), x:at(point), value:(point.close / first.close - 1) * 100}))};
  });
}

export function renderDividendYearComparison(rows, namespace = 'dividend') {
  const series = dividendYearComparisonSeries(rows), latest = series.at(-1), last = latest?.points.at(-1);
  const name = namespace === 'spdividend' ? '红利低波ETF' : '中证红利';
  return `<section class="dividend-year-comparison" data-year-comparison="${comparisonEscape(JSON.stringify({namespace,series}))}" aria-label="${name}年内累计涨幅对比">
    <h3>${name} · 年内累计涨幅对比</h3>
    <p class="year-comparison-summary">${last ? `${latest.year}年截至 ${last.date}，累计涨跌幅 <strong>${comparisonPercent(last.value)}</strong>${latest.isIntraday ? ' · 盘中暂估' : ''}` : '最新年度日线不足，暂不能计算累计涨幅。'}</p>
    <div class="year-comparison-legend" role="group" aria-label="显示对比年份">${series.map(s => `<button type="button" data-comparison-year="${s.year}" aria-pressed="true" style="--series-color:${s.color}"${s.points.length ? '' : ' disabled'}><span aria-hidden="true"></span>${s.year}年${s.isCurrent ? '（最新）' : ''}${s.points.length ? '' : ' · 数据不足'}</button>`).join('')}</div>
    ${series.some(s=>s.missingDates?.length || s.unknownDates?.length) ? `<details class="year-comparison-note"><summary>数据完整性提示</summary>${series.map(s=>s.missingDates?.length ? `<p>${s.year}年缺少交易日数据（已断线）：${s.missingDates.join('、')}</p>` : s.unknownDates?.length ? `<p>${s.year}年交易日历未覆盖，间隔暂不连线，待核验。</p>` : '').join('')}</details>` : ''}
    <svg class="year-comparison-svg" tabindex="0" role="img" aria-label="按年内周序对比累计涨跌幅；左右方向键查看各周"></svg>
    <div class="year-comparison-readout" aria-live="polite"></div>
    <p class="year-comparison-note">以每年首个交易日收盘价为0%，每7个自然日分一周，取该周最后一个有效收盘价；最后一周可能未结束。历史年份展示全年，最新一年截至已有数据，不延伸未来走势。正常休市前后连线，缺失交易日断线；休市期间不补造价格。${namespace === 'spdividend' ? '使用ETF前复权价格。' : '价格涨跌不含分红再投资。'}点击图例显示或隐藏年份，悬停或使用左右键查看各周实际日期。</p>
  </section>`;
}

export function initDividendYearComparisons(root = document) {
  const registered = new Set(), states = new WeakMap();
  const draw = el => {
    if (!el.isConnected || !el.clientWidth) return;
    const state = states.get(el), {series,namespace} = state.data;
    const hidden = comparisonHidden.get(namespace) ?? new Set();
    const shown = series.filter(s => s.points.length && !hidden.has(s.year));
    el.querySelectorAll('[data-comparison-year]').forEach(b => b.setAttribute('aria-pressed', !hidden.has(Number(b.dataset.comparisonYear))));
    const svg = el.querySelector('svg'), width = el.clientWidth, height = width < 500 ? 300 : 370;
    const left = 52, right = 18, top = 20, bottom = 36;
    const values = [0,...shown.flatMap(s => s.points.map(p => p.value))];
    const min = Math.min(...values), max = Math.max(...values), pad = Math.max(2,(max-min)*.12);
    const low = min-pad, high = max+pad;
    const x = week => left+(week-1)/53*(width-left-right);
    const y = value => top+(high-value)/(high-low)*(height-top-bottom);
    let content = '<title>历年同期年内累计涨跌幅</title>';
    for (let i=0;i<5;i++) {
      const value=low+(high-low)*i/4;
      content+=`<line x1="${left}" x2="${width-right}" y1="${y(value)}" y2="${y(value)}" stroke="#dfe5e9"/><text x="${left-8}" y="${y(value)+4}" text-anchor="end">${value>0?'+':''}${value.toFixed(0)}%</text>`;
    }
    content+=`<line x1="${left}" x2="${width-right}" y1="${y(0)}" y2="${y(0)}" stroke="#53616c"/>`;
    for (const week of [1,13,26,39,53]) content+=`<text x="${x(week)}" y="${height-10}" text-anchor="${week===1?'start':week===53?'end':'middle'}">${week}周</text>`;
    for(const s of shown) {
      const path=s.points.map((p,i)=>`${!i || p.segment!==s.points[i-1].segment?'M':'L'}${x(p.x).toFixed(2)},${y(p.value).toFixed(2)}`).join(' ');
      const last=s.points.at(-1);
      content+=`<path data-comparison-line="${s.year}" d="${path}" fill="none" stroke="${s.color}" stroke-width="${s.isCurrent?3:1.8}"/><circle cx="${x(last.x)}" cy="${y(last.value)}" r="${s.isCurrent?4:3}" fill="${s.color}"/>`;
      if(s.isCurrent && state.showReadings && state.week===null)content+=`<path d="M${x(last.x)},${top}V${height-bottom} M${left},${y(last.value)}H${x(last.x)}" fill="none" stroke="${s.color}" stroke-dasharray="3 4" opacity=".6"/>`;
    }
    if(state.showReadings && state.week !== null) content+=`<line x1="${x(state.week)}" x2="${x(state.week)}" y1="${top}" y2="${height-bottom}" stroke="#53616c" stroke-dasharray="3 4"/>`;
    const readings = (state.showReadings ? shown : []).map(s => ({...s, point:state.week===null?s.points.at(-1):s.points.filter(p=>p.week===state.week).at(-1)}));
    const labels = comparisonLabelPositions(readings.filter(s=>s.point).map(s=>({...s,x:x(s.point.x),y:y(s.point.value)})),top+8,height-bottom-22);
    const anchorX = labels.length ? Math.max(...labels.map(s=>s.x)) : left;
    const labelWidth = width<500?126:146;
    const placeLeft = anchorX+labelWidth+16>width-right;
    const labelX = Math.max(left+6,Math.min(width-right-labelWidth,placeLeft?anchorX-labelWidth-14:anchorX+14));
    for(const s of labels) {
      const edgeX=placeLeft?labelX+labelWidth:labelX;
      content+=`<g class="year-comparison-label" data-comparison-label="${s.year}" style="--series-color:${s.color}">
        <path d="M${s.x},${s.y}L${edgeX},${s.labelY}" fill="none" stroke="${s.color}" stroke-width="1" opacity=".65"/>
        <circle data-comparison-marker="${s.year}" cx="${s.x}" cy="${s.y}" r="${s.isCurrent?5:4}" fill="${s.color}" stroke="white" stroke-width="1.5"/>
        <rect x="${labelX-3}" y="${s.labelY-15}" width="${labelWidth+6}" height="35" fill="white" fill-opacity=".94"/>
        <text x="${labelX}" y="${s.labelY}" class="year-comparison-label-value">${s.year}年 ${comparisonPercent(s.point.value)}</text>
        <text x="${labelX}" y="${s.labelY+15}" class="year-comparison-label-date">${s.point.date}</text>
      </g>`;
    }
    if(state.showReadings && state.week!==null)content+=`<text x="${left}" y="14">第${state.week}周${labels.length?'':' · 无数据'}</text>`;
    if(!shown.length)content+=`<text x="${width/2}" y="${height/2}" text-anchor="middle">${series.some(s=>s.points.length)?'请选择至少一个年份':'日线不足，等待完整年度数据'}</text>`;
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.height=`${height}px`;svg.innerHTML=content;
    state.width=width;
    el.querySelector('.year-comparison-readout').innerHTML=state.showReadings ? `<span>${state.week===null?'各年末次读数':`第${state.week}周`}</span>${readings.map(s=>{
      const p=s.point;
      return `<span style="color:${s.color}"><b>${s.year}年 ${p?comparisonPercent(p.value):'—'}</b><small>${p?p.date:'该周无数据'}</small></span>`;
    }).join('')}` : '';
  };
  const resize = new ResizeObserver(entries=>entries.forEach(({target})=>draw(target)));
  const scan = () => {
    for(const el of registered)if(!el.isConnected){resize.unobserve(el);registered.delete(el);}
    root.querySelectorAll('[data-year-comparison]').forEach(el=>{
      if(registered.has(el))return;
      states.set(el,{data:JSON.parse(el.dataset.yearComparison),week:null,showReadings:true});registered.add(el);resize.observe(el);draw(el);
    });
  };
  new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches?.('[data-year-comparison]')||n.querySelector?.('[data-year-comparison]')))))scan();}).observe(root,{childList:true,subtree:true});scan();
  (root.ownerDocument ?? root).addEventListener('click',event=>{
    for(const el of registered) {
      const state=states.get(el);
      if(state.showReadings && !el.querySelector('.year-comparison-svg').contains(event.target)) {
        state.showReadings=false;state.week=null;draw(el);
      }
    }
  });
  root.addEventListener('click',event=>{
    const b=event.target.closest('[data-comparison-year]');if(!b||b.disabled)return;
    const el=b.closest('[data-year-comparison]'), key=states.get(el).data.namespace;
    const hidden=comparisonHidden.get(key)??new Set(), year=Number(b.dataset.comparisonYear);
    if(hidden.has(year))hidden.delete(year);else hidden.add(year);
    comparisonHidden.set(key,hidden);draw(el);
  });
  root.addEventListener('pointermove',event=>{
    const svg=event.target.closest('.year-comparison-svg');if(!svg)return;
    const el=svg.closest('[data-year-comparison]'), state=states.get(el);
    const week=Math.max(1,Math.min(53,Math.round(1+(event.clientX-svg.getBoundingClientRect().left-52)/(state.width-70)*53)));
    if(state.week!==week || !state.showReadings){state.week=week;state.showReadings=true;draw(el);}
  });
  root.addEventListener('keydown',event=>{
    const svg=event.target.closest('.year-comparison-svg');if(!svg||!['ArrowLeft','ArrowRight','Escape'].includes(event.key))return;
    event.preventDefault();const el=svg.closest('[data-year-comparison]'), state=states.get(el);
    state.showReadings=true;
    state.week=event.key==='Escape'?null:Math.max(1,Math.min(53,(state.week??1)+(event.key==='ArrowRight'?1:-1)));draw(el);
  });
  root.addEventListener('pointerout',event=>{
    const svg=event.target.closest?.('.year-comparison-svg');if(!svg||svg.contains(event.relatedTarget))return;
    const el=svg.closest('[data-year-comparison]');states.get(el).week=null;draw(el);
  });
}
