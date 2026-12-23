import { bindMarketTrend } from './market-trend.mjs';

const mcDate = /^\d{4}-\d{2}-\d{2}$/;
const mcDay = 86400000;
const mcNumber = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
const mcPercent = value => (value > 0 ? '+' : '') + (value * 100).toFixed(1) + '%';
const mcNames = {cut:'降息', hike:'加息', hold:'维持'};
const mcTime = date => Date.parse(date) / mcDay;
const mcAssetsSnapshot = /* FED_TOTAL_ASSETS_SNAPSHOT */ null;
const mcAssetPhases = [
  {start:'2008-01-01', type:'steady', label:'前期'},
  {start:'2008-09-15', type:'expansion', label:'分阶段扩表'},
  {start:'2014-10-29', type:'steady', label:'规模维持'},
  {start:'2017-10-02', type:'runoff', label:'首轮缩表'},
  {start:'2019-08-01', type:'steady', label:'过渡'},
  {start:'2020-03-15', type:'expansion', label:'疫情期扩表'},
  {start:'2022-03-12', type:'steady', label:'过渡'},
  {start:'2022-06-01', type:'runoff', label:'第二轮缩表'},
  {start:'2025-12-01', type:'steady', label:'过渡'},
  {start:'2025-12-12', type:'reserves', label:'储备管理'},
];
const mcAssetLegend = [
  ['expansion','扩表'], ['runoff','缩表'], ['steady','维持／过渡'], ['reserves','储备管理'],
];
const mcAssetLandmarks = [
  ['2008-12-17','above'], ['2014-10-29','above'], ['2019-07-31','below'],
  ['2022-04-13','above'], ['2025-12-03','below'],
];

export function monetaryAssetPhaseAt(date) {
  return mcAssetPhases.findLast(phase=>phase.start<=date) ?? null;
}

export function monetaryAssets(seed, localObservations, through) {
  const recent = localObservations?.rows?.find(row =>
    row.id === 'L01-02' && row.source === 'FRED · WALCL' && row.unit === '十亿美元');
  const values = new Map();
  for (const row of [...(seed?.points ?? []), ...(recent?.points ?? [])]) {
    if (mcDate.test(row.date) && row.date <= through && Number.isFinite(row.value) && row.value > 0) {
      // Retain the full FRED snapshot for dates already covered by it.
      if (!values.has(row.date)) values.set(row.date, {date:row.date,day:mcTime(row.date),trillions:row.value/1000});
    }
  }
  return [...values.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function monetaryAssetAt(assets, date) {
  return assets.findLast(row=>row.date<=date) ?? null;
}

export function monetaryCycleData(daily, saved, feed, today) {
  // The live feed covers only recent years. Keep the historical effective dates.
  const live = ['latest','snapshot','expired'].includes(feed?.status) && feed.data?.asOf <= today
    && feed.data.rows?.length ? feed.data : null;
  const savedThrough = saved?.asOf > today ? today : saved?.asOf;
  const useLive = live && (!savedThrough || live.asOf >= savedThrough);
  const asOf = useLive ? live.asOf : savedThrough;
  const byDay = new Map();
  for (const row of [...(saved?.rows ?? []), ...(useLive ? live.rows : [])]) {
    if (mcDate.test(row.date) && row.date <= asOf && Number.isFinite(row.upper)) byDay.set(row.date,row);
  }
  const rates = [...byDay.values()].sort((a,b) => a.date.localeCompare(b.date));
  const rows = daily.filter(r => r.date >= '2008-01-01' && r.date >= rates[0]?.date && r.date <= asOf
    && mcDate.test(r.date) && Number.isFinite(r.close) && r.close > 0);
  if (rows.length < 2) return null;
  const end = rows.at(-1).date;
  const changes = [];
  for (let i = 1; i < rates.length && rates[i].date <= end; i++) {
    const diff = rates[i].upper - rates[i-1].upper;
    if (!diff) continue;
    const type = diff > 0 ? 'hike' : 'cut';
    if (changes.at(-1)?.type === type) changes.at(-1).end = rates[i].date;
    else changes.push({type,start:rates[i].date,end:rates[i].date});
  }
  const cycles = [];
  // Only the final phase extends to the last common close.
  for (const [i,change] of changes.entries()) {
    const open = i === changes.length - 1;
    const until = open ? end : change.end;
    if (change.type !== 'hike' || change.start < rows[0].date) continue;
    const period = rows.filter(r => r.date >= change.start && r.date <= until);
    if (period.length < 2) continue;
    let peak = 0, drawdown = 0;
    for (const {close} of period) {
      peak = Math.max(peak,close);
      drawdown = Math.min(drawdown,close/peak-1);
    }
    const gain = period.at(-1).close / period[0].close - 1;
    cycles.push({start:change.start,open,period,gain,drawdown});
  }
  let rate = 0, phase = -1;
  const points = rows.map(({date,close}) => {
    while (rates[rate+1]?.date <= date) rate++;
    while (changes[phase+1]?.start <= date) phase++;
    const active = changes[phase];
    const type = active && (phase === changes.length-1 || date <= active.end) ? active.type : 'hold';
    return {date,day:mcTime(date),close,upper:rates[rate].upper,type};
  });
  return {points,cycles,rates,asOf,cached:!useLive || feed.status !== 'latest'};
}

function mcPath(rows,x,y) {
  return rows.map((r,i) => (i ? 'L' : 'M') + x(r,i).toFixed(1) + ',' + y(r).toFixed(1)).join('');
}

function mcCycleButton({period,gain,drawdown,start,open}) {
  const values = period.map(p => p.close);
  const low = Math.min(...values), span = Math.max(...values)-low || 1;
  const y = r => 51 - 46 * (r.close-low)/span;
  const path = mcPath(period,(_,i)=>4+152*i/(period.length-1),y);
  const label = {'2015':'渐进加息','2022':'快速加息','2026':'再加息'}[start.slice(0,4)] ?? start.slice(0,4)+' 年加息';
  return `<button type="button" data-cycle="${start}" aria-pressed="false">
    <strong>${label}${open ? ' · 进行中' : ''}</strong><small>${period[0].date} 至 ${period.at(-1).date}</small>
    <span class="mc-result ${gain < 0 ? 'mc-hike' : 'mc-cut'}"><b>${mcPercent(gain)}</b>
    <small>最大回撤 ${mcPercent(drawdown)}</small></span>
    <svg viewBox="0 0 160 56" aria-hidden="true"><path class="mc-grid" d="M4 ${y(period[0])}H156"/>
    <path d="${path}" fill="none" stroke="var(--mc-ink)" stroke-width="1.6"/>
    <circle cx="156" cy="${y(period.at(-1))}" r="3" class="${gain < 0 ? 'mc-hike' : 'mc-cut'}" fill="currentColor"/></svg></button>`;
}

function mcBuffettHistory(history) {
  if (!Array.isArray(history)) return [];
  const rows = new Map();
  for (const row of history) {
    if (row && mcDate.test(row.date) && Number.isFinite(row.value) && row.value > 0) {
      rows.set(row.date,{date:row.date,day:mcTime(row.date),value:row.value});
    }
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

function mcBuffettAxis(quarters, top, bottom) {
  if (!quarters.length) return null;
  const values = quarters.map(row=>row.value);
  const low = Math.min(...values), high = Math.max(...values);
  const span = Math.max(high-low,12);
  const targetStep = span/5;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = [1,2,2.5,5,10].find(n=>n*magnitude >= targetStep)*magnitude;
  const min = Math.max(0,Math.floor((low-span*.08)/step)*step);
  const max = Math.ceil((high+span*.08)/step)*step;
  return {min,max,step,y:value=>bottom-(value-min)/(max-min)*(bottom-top)};
}

function mcChart(rows,rates,assets,buffett,width) {
  const small = width < 550;
  const left = small ? 44 : 64, right = width - (buffett.length ? (small ? 42 : 55) : (small ? 10 : 24));
  const top = 36, base = small ? 234 : 294;
  const rateTop = base + 35, rateBase = base + (small ? 138 : 170);
  const assetSeparator = rateBase + 9;
  const compactAssets = width < 620;
  const bandTop = assetSeparator + (compactAssets ? 50 : 32);
  const assetTop = bandTop + 46, bottom = assetTop + (small ? 114 : 162);
  const first = rows[0], last = rows.at(-1);
  const x = day => left + (day-first.day)/(last.day-first.day)*(right-left);
  const prices = rows.map(r => r.close);
  const min = Math.min(...prices), max = Math.max(...prices);
  const pad = Math.max(.015,Math.log(max/min)*.08);
  const y = price => base - (base-top)*(Math.log(price/min)+pad)/(Math.log(max/min)+2*pad);
  const events = rates.filter(r => r.date > first.date && r.date <= last.date);
  const rateMax = Math.max(1,Math.ceil(Math.max(first.upper,...events.map(r=>r.upper))*1.07));
  const ry = upper => rateBase - (rateBase-rateTop)*upper/rateMax;
  const visibleAssets = assets.filter(row=>row.date >= first.date && row.date <= last.date);
  const assetMax = Math.max(2,Math.ceil(Math.max(0,...visibleAssets.map(row=>row.trillions))*1.1/2)*2);
  const assetY = trillions => bottom - (bottom-assetTop)*trillions/assetMax;
  const visibleBuffett = buffett.filter(row=>row.date>=first.date && row.date<=last.date);
  const buffettAxis = mcBuffettAxis(visibleBuffett,top,base);
  const parts = [];
  const text = (px,py,str,anchor='middle',cls='') =>
    parts.push(`<text x="${px}" y="${py}" text-anchor="${anchor}" class="${cls}">${str}</text>`);
  const grid = (path) => parts.push(`<path class="mc-grid" d="${path}"/>`);
  mcAssetPhases.forEach((phase,i) => {
    const from = mcTime(phase.start), to = mcAssetPhases[i+1] ? mcTime(mcAssetPhases[i+1].start) : last.day;
    const a = x(Math.max(first.day,from)), b = x(Math.min(last.day,to));
    if (b <= a) return;
    parts.push(`<g data-mc-asset-band="${phase.start}" class="mc-asset-${phase.type}" fill="currentColor">
      <rect x="${a}" y="${bandTop}" width="${b-a}" height="${bottom-bandTop}" opacity=".09"/>
      <rect x="${a}" y="${bandTop}" width="${b-a}" height="22" opacity=".18"/>
      <rect x="${a}" y="${bandTop}" width="${b-a}" height="3"/></g>`);
    if (i && from >= first.day) {
      parts.push(`<path d="M${a} ${bandTop}V${bottom}" stroke="var(--mc-muted)" stroke-dasharray="3 4" opacity=".65"/>`);
      if (b-a >= 48) text(a+3,bandTop+37,phase.start.slice(0,7),'start','mc-label');
    }
    if (b-a >= phase.label.length*12+4) text((a+b)/2,bandTop+17,phase.label,'middle','mc-asset-'+phase.type);
  });
  let start = 0;
  for (let i = 1; i <= rows.length; i++) {
    if (rows[i]?.type === rows[start].type) continue;
    const {type,upper} = rows[start];
    const a = x(rows[start].day), b = x((rows[i] ?? last).day);
    const label = type === 'hold' && upper <= .25 ? '近零利率' : mcNames[type];
    parts.push(`<g class="mc-${type}" fill="currentColor"><rect x="${a}" width="${b-a}" height="${assetSeparator}" opacity=".085"/>
      <rect x="${a}" width="${b-a}" height="25" opacity=".12"/><rect x="${a}" width="${b-a}" height="3"/></g>`);
    if (b-a > label.length*13+6) text((a+b)/2,18,label,'middle','mc-'+type);
    start = i;
  }
  const tick = (py,label) => {
    grid(`M${left} ${py}H${right}`);
    text(left-7,py+4,label,'end');
  };
  if (max/min > 4) {
    for (let value = 1000; value <= max*Math.exp(pad); value *= 2)
      if (value >= min*Math.exp(-pad)) tick(y(value),mcNumber.format(value));
  } else {
    const target = Math.max(max-min,min*.03)/5;
    const unit = 10 ** Math.floor(Math.log10(target));
    const step = [1,2,2.5,5,10].find(v => v*unit >= target)*unit;
    for (let v=Math.ceil(min*Math.exp(-pad)/step)*step; v <= max*Math.exp(pad); v+=step)
      tick(y(v),mcNumber.format(v));
  }
  for (let v=0; v<=rateMax; v+=Math.ceil(rateMax/4)) tick(ry(v),v+'%');
  for (let v=0; v<=assetMax; v+=Math.max(2,Math.ceil(assetMax/5))) tick(assetY(v),v);
  parts.push(`<path d="M${left} ${assetSeparator}H${right}" fill="none" stroke="var(--mc-divider)"/>`);
  const months = (last.day-first.day)/30.44;
  const count = Math.max(2,Math.floor((right-left)/64));
  const stride = [1,2,3,6,12,24,36,48,60,120].find(n => n >= months/count) ?? 120;
  const date = new Date(first.date);
  date.setUTCDate(1);
  date.setUTCMonth(Math.ceil(date.getUTCMonth()/stride)*stride);
  if (months < 2) {
    text(left,bottom+21,first.date,'start');
    text(right,bottom+21,last.date,'end');
  } else {
    while (date.getTime()/mcDay <= last.day) {
      const px = x(date.getTime()/mcDay);
      if (px >= left-2 && px <= width-23) {
        grid(`M${px} 25V${assetSeparator}M${px} ${assetTop}V${bottom}`);
        text(px,bottom+21,date.toISOString().slice(0,stride>=12 ? 4 : 7));
      }
      date.setUTCMonth(date.getUTCMonth()+stride);
    }
  }
  const line = mcPath(rows,r=>x(r.day),r=>y(r.close));
  parts.push(`<path d="${line}V${base}H${left}Z" fill="var(--mc-ink)" opacity=".055"/>
    <path d="${line}" class="mc-index-line"/>`);
  if (buffettAxis) {
    parts.push(`<path d="M${right} ${top}V${base}" fill="none" stroke="var(--mc-buffett)" opacity=".55"/>`);
    for (let tick=buffettAxis.min; tick<=buffettAxis.max; tick+=buffettAxis.step) {
      const py = buffettAxis.y(tick);
      parts.push(`<path d="M${right} ${py}h4" stroke="var(--mc-buffett)"/>`);
      text(right+7,py+4,mcNumber.format(tick)+'%','start','mc-buffett-axis');
    }
    if (visibleBuffett.length > 1) {
      const buffettPath = mcPath(visibleBuffett,row=>x(row.day),row=>buffettAxis.y(row.value));
      parts.push(`<path class="mc-buffett-line" d="${buffettPath}"/>`);
    }
    const latest = visibleBuffett.at(-1);
    parts.push(`<circle data-mc-buffett-point="${latest.date}" cx="${x(latest.day)}" cy="${buffettAxis.y(latest.value)}" r="3" fill="var(--mc-buffett)"/>`);
  } else if (buffett.length) {
    text(right,top+14,'区间内无季度观测','end','mc-buffett-axis');
  }
  let step = `M${left} ${ry(first.upper)}`;
  let prevX = left, prevRate = first.upper;
  for (const event of [...events,{date:last.date,upper:last.upper}]) {
    const px = x(mcTime(event.date));
    step += `H${px}V${ry(event.upper)}`;
    if (px-prevX > 48) text((prevX+px)/2,ry(prevRate)-8,prevRate.toFixed(2)+'%','middle','mc-gold');
    prevX = px;
    prevRate = event.upper;
  }
  parts.push(`<path d="${step}" class="mc-rate-line"/>`);
  text(left,base+19,'政策利率','start','mc-gold');
  const titleY = assetSeparator+17;
  text(left,titleY,'美联储总资产','start','mc-blue mc-asset-heading');
  text(left+90,titleY,'万亿美元 · 每周三','start');
  const legendY = compactAssets ? titleY+19 : titleY;
  let legendX = compactAssets ? (small ? 5 : left) : right-277;
  for (const [type,label] of mcAssetLegend) {
    parts.push(`<rect class="mc-asset-${type}" x="${legendX}" y="${legendY-9}" width="8" height="8" fill="currentColor"/>`);
    text(legendX+12,legendY,label,'start');
    legendX += label.length*(small ? 11 : 12)+19;
  }
  if (visibleAssets.length > 0) {
    const assetPath = mcPath(visibleAssets,row=>x(row.day),row=>assetY(row.trillions));
    const firstAsset = visibleAssets[0], lastAsset = visibleAssets.at(-1);
    if (visibleAssets.length > 1) {
      parts.push(`<path d="${assetPath}V${bottom}H${x(firstAsset.day)}Z" fill="var(--mc-blue)" opacity=".19"/>
        <path class="mc-assets-line" d="${assetPath}"/>`);
    }
    const annotateAsset = (row,position='above',endpoint=false) => {
      const px = x(row.day), py = assetY(row.trillions);
      const anchor = px > right-30 ? 'end' : px < left+25 ? 'start' : 'middle';
      const labelX = px + (anchor === 'end' ? -6 : anchor === 'start' ? 6 : 0);
      const labelY = position === 'below' && py < bottom-22 ? py+18 : py-8;
      parts.push(`<g data-mc-asset-point="${row.date}" class="mc-blue mc-asset-point${endpoint ? ' mc-asset-end' : ''}">
        <circle cx="${px}" cy="${py}" r="${endpoint ? 3.5 : 3}" fill="var(--mc-bg)" stroke="currentColor" stroke-width="1.5"/>
        <text x="${labelX}" y="${labelY}" text-anchor="${anchor}">${row.trillions.toFixed(2)}</text></g>`);
    };
    if (width > 760 && months > 150) {
      annotateAsset(firstAsset);
      for (const [date,position] of mcAssetLandmarks) {
        const row = visibleAssets.find(point=>point.date===date);
        if (row && x(row.day)-x(firstAsset.day)>35 && x(lastAsset.day)-x(row.day)>35) annotateAsset(row,position);
      }
    }
    annotateAsset(lastAsset,'above',true);
  } else {
    text((left+right)/2,(assetTop+bottom)/2,assets.length ? '区间内没有周度观测' : '暂无总资产数据');
  }
  if (width > 760 && months > 150) {
    for (const [month,label,highPoint] of [['2008-11','金融危机'],['2015-12-17','启动加息'],['2020-03','疫情冲击'],['2022-12','年末回撤'],[last.date.slice(0,4),'年内高点',true]]) {
      const sample = rows.filter(r=>r.date.startsWith(month));
      if (!sample.length) continue;
      const p = sample.reduce((a,b) => (highPoint ? a.close>b.close : a.close<b.close) ? a : b);
      const px = x(p.day), py = y(p.close);
      const above = py > top+100, anchor = px < left+155 ? 'start' : 'end';
      const tx = px+(anchor === 'start' ? 10 : -10), ty = py+(above ? -72 : 72);
      parts.push(`<path d="M${px} ${py}V${ty}H${tx}" stroke="currentColor" fill="none"/>
        <circle cx="${px}" cy="${py}" r="3" stroke="var(--mc-ink)" fill="var(--mc-bg)"/>`);
      text(tx,ty-6,p.date.slice(0,7)+' '+label,anchor,'mc-label');
      text(tx,ty+12,mcNumber.format(p.close)+' 点',anchor);
    }
  }
  parts.push(`<g data-cursor><path d="M0 25V${bottom}" stroke="currentColor" stroke-dasharray="4 3"/>
    <circle r="4" fill="var(--mc-ink)"/><circle r="4" fill="var(--mc-gold)"/>
    <circle r="4" fill="var(--mc-blue)" visibility="hidden"/>
    <circle r="4" fill="var(--mc-buffett)" visibility="hidden"/></g>
    <rect data-selection y="25" height="${bottom-25}" fill="currentColor" opacity=".2" width="0"/>`);
  return {svg:`<svg width="100%" viewBox="0 0 ${width} ${bottom+30}" aria-hidden="true">${parts.join('')}</svg>`,x,y,ry,assetY,buffettAxis};
}

export function initQqqMonetaryCycle(root,saved,initialBuffett) {
  const plot = root.querySelector('.mc-plot');
  const content = root.querySelector('.mc-content');
  const status = root.querySelector('.mc-status');
  const summaries = root.querySelector('.mc-cycles');
  const values = root.querySelector('.mc-values');
  const price = values.querySelector('[data-mc-close]');
  const rate = values.querySelector('[data-mc-rate]');
  const time = values.querySelector('time'), phase = values.querySelector('strong');
  const assetValue = values.querySelector('[data-mc-assets]');
  const assetDate = values.querySelector('[data-mc-assets-date]');
  const assetPhase = values.querySelector('[data-mc-asset-phase]');
  const buffettValue = values.querySelector('[data-mc-buffett]');
  const buffettDate = values.querySelector('[data-mc-buffett-date]');
  let buffett = mcBuffettHistory(initialBuffett);
  const view = root.ownerDocument.defaultView;
  const assetToday = () => new Date().toLocaleDateString('sv-SE',{timeZone:'America/New_York'});
  let assets = monetaryAssets(mcAssetsSnapshot,null,assetToday());
  let loadingAssets = false, checkedLocalAssets = false;
  let data;
  let previous = [];
  const draw = bindMarketTrend(root, () => data, (rows,width) => mcChart(rows,data.rates,assets,buffett,width), inspect);

  function inspect({row,rows,chart,cursor,pinned}) {
    cursor.children[2].setAttribute('cy',chart.ry(row.upper));
    time.dateTime = time.textContent = row.date;
    price.textContent = mcNumber.format(row.close)+' 点';
    rate.textContent = row.upper.toFixed(2)+'%';
    const asset = monetaryAssetAt(assets,row.date);
    assetValue.textContent = asset ? asset.trillions.toFixed(2)+' 万亿美元' : '—';
    assetDate.hidden = !asset;
    const assetDot = cursor.children[3];
    const showDot = asset && asset.date >= rows[0].date;
    assetDot.setAttribute('visibility',showDot ? 'visible' : 'hidden');
    if (asset) {
      assetDate.dateTime = assetDate.textContent = asset.date;
      if (showDot) {
        assetDot.setAttribute('cx',chart.x(asset.day)-chart.x(row.day));
        assetDot.setAttribute('cy',chart.assetY(asset.trillions));
      }
    }
    const quarter = buffett.findLast(point=>point.date<=row.date);
    buffettValue.textContent = quarter ? quarter.value.toFixed(2)+'%' : '—';
    buffettDate.hidden = !quarter;
    const buffettDot = cursor.children[4];
    const showBuffettDot = quarter && quarter.date >= rows[0].date && chart.buffettAxis;
    buffettDot.setAttribute('visibility',showBuffettDot ? 'visible' : 'hidden');
    if (quarter) {
      buffettDate.dateTime = quarter.date;
      buffettDate.textContent = quarter.date.slice(0,4)+'Q'+Math.ceil(Number(quarter.date.slice(5,7))/3);
      if (showBuffettDot) {
        buffettDot.setAttribute('cx',chart.x(quarter.day)-chart.x(row.day));
        buffettDot.setAttribute('cy',chart.buffettAxis.y(quarter.value));
      }
    }
    const balanceSheetPhase = monetaryAssetPhaseAt(row.date);
    assetPhase.textContent = balanceSheetPhase?.label ?? '';
    assetPhase.className = balanceSheetPhase ? 'mc-asset-'+balanceSheetPhase.type : '';
    phase.textContent = mcNames[row.type] + (pinned ? ' · 已锁定' : '');
    phase.className = 'mc-'+row.type;
    plot.setAttribute('aria-valuetext',`${row.date} 纳指100 ${price.textContent} 目标利率上限 ${rate.textContent} ${phase.textContent} 美联储总资产 ${assetValue.textContent}${asset ? '，观测日 '+asset.date : ''}${balanceSheetPhase ? '，资产负债表阶段 '+balanceSheetPhase.label : ''} 巴菲特指数 ${buffettValue.textContent}${quarter ? '，'+buffettDate.textContent : ''}`);
  }
  async function loadLocalAssets() {
    if (loadingAssets || !['127.0.0.1','localhost'].includes(view.location.hostname)) return;
    loadingAssets = true;
    try {
      const response = await view.fetch('/data/宏观流动性/observations.json',{
        cache:'no-store', signal:AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const next = monetaryAssets(mcAssetsSnapshot,await response.json(),assetToday());
      checkedLocalAssets = true;
      if ((next.at(-1)?.date ?? '') > (assets.at(-1)?.date ?? '')) {
        assets = next;
        draw();
      }
    } catch {
      // The embedded WALCL history remains available when the local file is unavailable.
    } finally {
      loadingAssets = false;
    }
  }
  const disclosure = root.closest('details');
  disclosure.addEventListener('toggle',() => {
    if (disclosure.open && !checkedLocalAssets) void loadLocalAssets();
  });
  root.ownerDocument.querySelector('[data-ndx-refresh]')?.addEventListener('click', () => {
    if (disclosure.open) void loadLocalAssets();
  });

  function update(daily,nasdaq,feed) {
    const today = new Date().toLocaleDateString('sv-SE',{timeZone:'America/New_York'});
    const inputs = [daily,nasdaq.status,nasdaq.error,feed.status,feed.data,today];
    if (inputs.every((v,i)=>v === previous[i])) return;
    previous = inputs;
    data = monetaryCycleData(daily,saved,feed,today);
    content.hidden = !data;
    root.querySelector('.mc-ranges').hidden = !data;
    if (!data) {
      status.textContent = nasdaq.status === 'loading' ? '正在读取纳指100收盘数据…' : '纳指100与政策利率缺少共同交易日，请刷新数据。';
      return;
    }
    const warnings = [];
    if (nasdaq.error) warnings.push('纳指刷新失败，保留已有收盘');
    else if (!nasdaq.data?.returnHistory?.rows?.length && nasdaq.status !== 'loading') warnings.push('使用纳指收盘快照');
    else if (nasdaq.status === 'loading') warnings.push('纳指更新中');
    if (data.cached) warnings.push((feed.status === 'missing' ? '利率刷新失败，' : '')+'利率快照截至 '+data.asOf);
    if (daily.at(-1).date > data.asOf) warnings.push('利率尚未覆盖最新收盘');
    if (mcTime(today)-mcTime(daily.at(-1).date) > 4) warnings.push('收盘数据滞后');
    if (data.points[0].date > '2008-01-07') warnings.push('早期日线缺失，仅展示可用区间');
    status.textContent = warnings.join(' · ');
    const current = summaries.querySelector(':focus')?.dataset.cycle;
    summaries.innerHTML = data.cycles.map(mcCycleButton).join('') || '暂无完整加息区间';
    if (current) summaries.querySelector(`[data-cycle="${current}"]`)?.focus({preventScroll:true});
    draw();
  }
  function updateBuffett(history) {
    const next = mcBuffettHistory(history);
    if (!next.length || next.at(-1).date < (buffett.at(-1)?.date ?? '')) return;
    if (next.length === buffett.length && next.every((row,i)=>row.date===buffett[i].date && row.value===buffett[i].value)) return;
    buffett = next;
    draw();
  }
  return {update,updateBuffett};
}
