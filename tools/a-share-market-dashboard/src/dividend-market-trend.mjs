import { dividendExpectedClose } from './dividend-current-summary.mjs';
import { bindMarketTrend } from './market-trend.mjs';

export function dividendTrendPoints(daily = [], bonds = [], history = [], signal) {
  // A record's bond date can differ from both its run date and the equity close.
  const rates = new Map();
  function add(date,value) {
    if (date && Number.isFinite(value)) rates.set(date,value);
  }
  for (const row of bonds) add(row.date,row.value);
  for (const row of history) add(row.bondDate,row.bondYield);
  add(signal?.bondDate,signal?.bond10yYield);
  return daily.map(({date,close}) => ({
    date, day:Date.parse(date)/86400000, close, rate:rates.get(date) ?? null,
  }));
}

function dividendTrendScale(values, top, bottom, count, log = false) {
  const low = Math.min(...values), high = Math.max(...values);
  const target = Math.max(.001,(high-low)/count);
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = [1,2,2.5,5,10].find(n => n*unit >= target)*unit;
  const pad = Math.max(step*.5,(high-low)*.13);
  const min = log ? Math.max(low-pad,low*.8) : low-pad;
  const max = high+pad;
  const first = Math.ceil((min+pad*.2)/step), last = Math.floor((max-pad*.2)/step);
  const scale = log ? Math.log : v => v;
  const y = v => bottom-(bottom-top)*(scale(v)-scale(min))/(scale(max)-scale(min));
  const ticks = Array.from({length:last-first+1},(_,i)=>(first+i)*step);
  if (!ticks.length) ticks.push(low);
  return {ticks,y};
}

export function dividendTrendChart(rows,width,growth=false) {
  const compact = width < 550;
  const left = compact ? 53 : 66, right = width-(compact ? 8 : 20);
  const top = 26, base = compact ? 220 : 295;
  const rateTop = base+40, bottom = rateTop+(growth ? (compact ? 190 : 226) : (compact ? 136 : 174));
  const first = rows[0], last = rows.at(-1);
  const x = day => left+(day-first.day)/(last.day-first.day)*(right-left);
  const prices = dividendTrendScale(rows.map(r=>r.close),top,base,compact ? 5 : 7,true);
  const rates = (growth ? rows.flatMap(r=>[r.profit,r.dividend]) : rows.map(r=>r.rate)).filter(Number.isFinite);
  const yields = rates.length ? dividendTrendScale(growth ? [0,...rates] : rates,rateTop,bottom,growth ? 5 : 4) : null;
  const parts = [];
  const text = (px,py,str,cls='',anchor='start') =>
    parts.push(`<text x="${px}" y="${py}" text-anchor="${anchor}" class="${cls}">${str}</text>`);
  const grid = path => parts.push(`<path class="mc-grid" d="${path}"/>`);
  const span = last.day-first.day;
  const slots = Math.max(1,Math.floor((right-left)/(span>900 ? 54 : 86)));
  const format = row => span>900 ? row.date.slice(0,4) : span>100 ? row.date.slice(0,7) : row.date.slice(5);
  let previous = -Infinity;
  for (const [i,row] of rows.entries()) {
    if (i && format(row) === format(rows[i-1])) continue;
    const px = x(row.day);
    if (px-previous < (right-left)/slots*.88 || px>right-24) continue;
    grid(`M${px} ${top}V${bottom}`);
    text(px,bottom+23,format(row),'','middle');
    previous = px;
  }
  parts.push(`<path d="M${left} ${top}H${right}V${bottom}H${left}Z" fill="currentColor" opacity=".045"/>`);
  function axis(scale,suffix) {
    for (const tick of scale.ticks) {
      const py = scale.y(tick);
      grid(`M${left} ${py}H${right}`);
      text(left-8,py+4,Number(tick.toFixed(4))+suffix,'','end');
    }
  }
  text(0,15,'515450 · 前复权收盘价（元，对数）','mc-label');
  axis(prices,'');
  const line = rows.map(r=>`${x(r.day).toFixed(2)} ${prices.y(r.close).toFixed(2)}`).join('L');
  parts.push(`<path d="M${line}V${base}H${left}Z" fill="var(--mc-ink)" opacity=".07"/>
    <path d="M${line}" class="mc-index-line"/>
    <path d="M0 ${base+6}H${width}" stroke="var(--mc-divider)"/>`);
  if (growth) {
    text(0,base+27,'成分股加权同比（%）','mc-label');
    if (yields) {
      axis(yields,'%');
      parts.push(`<path class="growth-zero" d="M${left} ${yields.y(0)}H${right}"/>`);
      for(const [key,color] of [['profit','teal'],['dividend','gold']]) {
        let path='', active=false, value;
        for(const row of rows) {
          const px=x(row.day).toFixed(2);
          if(!Number.isFinite(row[key])) {
            if(active) path+='H'+px;
            active=false;
            continue;
          }
          const py=yields.y(row[key]).toFixed(2);
          if(!active) path+='M'+px+' '+py;
          else if(value!==row[key]) path+='H'+px+'V'+py;
          if(row.date===row.asOf && (row===last || (compact ? span<440 : span<1100)))
            parts.push(`<circle cx="${px}" cy="${py}" r="2.5" fill="var(--mc-${color})"/>`);
          active=true;
          value=row[key];
        }
        if(active) path+='H'+right;
        parts.push(`<path class="growth-series" data-series="${key}" stroke="var(--mc-${color})" d="${path}"/>`);
      }
    } else text((left+right)/2,(rateTop+bottom)/2,'区间内暂无有效增长数据','','middle');
  } else {
    text(0,base+27,'中国10年期国债收益率','mc-gold');
  }
  if (!growth && yields) {
    axis(yields,'%');
    const path = rows.map((r,i) => {
      if (r.rate === null) return '';
      const point = x(r.day).toFixed(2)+' '+yields.y(r.rate).toFixed(2);
      const start = rows[i-1]?.rate == null;
      if (start && rows[i+1]?.rate == null) {
        parts.push(`<circle cx="${x(r.day)}" cy="${yields.y(r.rate)}" r="2" fill="var(--mc-gold)"/>`);
      }
      return (start ? 'M' : 'L')+point;
    }).join('');
    parts.push(`<path class="mc-rate-line" d="${path}"/>`);
  } else if(!growth) text((left+right)/2,(rateTop+bottom)/2,'区间内暂无同期国债数据','','middle');

  if (!compact && rows.length > 10) {
    for (const high of [true,false]) {
      const row = rows.reduce((a,b)=>(high ? b.close>a.close : b.close<a.close) ? b : a);
      const px = x(row.day), py = prices.y(row.close);
      const end = px > (left+right)/2;
      parts.push(`<circle cx="${px}" cy="${py}" r="3" stroke="var(--mc-ink)" fill="var(--mc-bg)"/>`);
      text(px+(end ? -7 : 7),py+(high ? -9 : 16),row.date+'  '+row.close.toFixed(4)+' 元','mc-label',end ? 'end' : 'start');
    }
  }
  parts.push(`<g data-cursor><path d="M0 ${top}V${bottom}" stroke="currentColor" stroke-dasharray="4 3"/>
    <circle r="4" fill="var(--mc-ink)"/><circle r="4" fill="var(--mc-gold)"/>${growth ? '<circle r="4" fill="var(--mc-teal)"/>' : ''}</g>
    <rect data-selection y="${top}" height="${bottom-top}" fill="currentColor" opacity=".2" width="0"/>`);
  return {svg:`<svg width="100%" viewBox="0 0 ${width} ${bottom+32}" aria-hidden="true">${parts.join('')}</svg>`,x,y:prices.y,ry:yields?.y};
}

export function initDividendMarketTrend(root,bonds) {
  const plot = root.querySelector('.mc-plot');
  const time = root.querySelector('time');
  const price = root.querySelector('[data-mc-close]');
  const rate = root.querySelector('[data-mc-rate]');
  const lock = root.querySelector('.mc-values strong');
  const status = root.querySelector('.mc-status');
  let data, previous = [];
  const draw = bindMarketTrend(root,()=>data,dividendTrendChart,({row,chart,cursor,pinned})=>{
    const dot = cursor.children[2];
    dot.setAttribute('visibility',row.rate === null ? 'hidden' : 'visible');
    if (row.rate !== null) dot.setAttribute('cy',chart.ry(row.rate));
    time.dateTime = time.textContent = row.date;
    price.textContent = row.close.toFixed(4)+' 元';
    rate.textContent = row.rate === null ? '暂无数据' : row.rate.toFixed(4)+'%';
    lock.textContent = pinned ? '已锁定' : '';
    plot.setAttribute('aria-valuetext',`${row.date} 515450 收盘 ${price.textContent} 10年国债收益率 ${rate.textContent} ${lock.textContent}`);
  });
  return (daily,history,signal,{loading,error,signalError}) => {
    const expected = dividendExpectedClose();
    const inputs = [daily,history,signal?.bondDate,signal?.bond10yYield,loading,error,signalError,expected];
    if (inputs.every((v,i)=>previous[i]===v)) return;
    previous = inputs;
    const points = dividendTrendPoints(daily,bonds,history,signal);
    data = points.length >= 2 ? {points} : null;
    root.querySelector('.mc-content').hidden = !data;
    root.querySelector('.mc-ranges').hidden = !data;
    const warnings = [];
    if (loading) warnings.push('正在更新 515450 日线…');
    if (error) warnings.push(error);
    if (signalError) warnings.push('红利数据更新失败，国债收益率使用已有记录');
    if (!data && !loading) warnings.push('515450 日线不足两个交易日，请刷新数据。');
    if (data) {
      if (!loading && expected && points.at(-1).date < expected) warnings.push('515450 尚未取得 '+expected+' 收盘价');
      const latest = points.findLast(r=>r.rate !== null);
      if (!latest) warnings.push('暂无与 515450 同日的国债收益率');
      else if (latest.date < points.at(-1).date) warnings.push('国债收益率仅覆盖至 '+latest.date);
      draw();
    }
    status.textContent = warnings.join(' · ');
  };
}

// Carry only an already observed value, never a later month's membership or report.
export function dividendGrowthPoints(daily, history) {
  const observed = new Map(history.map(row=>[row.date,row]));
  let current;
  return daily.map(({date,close})=>{
    const day=Date.parse(date)/86400000;
    if(observed.has(date)) current=observed.get(date);
    const stale=!current || day-Date.parse(current.date)/86400000>35;
    const point={date,day,close,asOf:current?.date,observation:current,profit:null,dividend:null};
    if(stale || current.error) {
      point.reason=stale ? (current ? '观测已超过35天' : '尚无观测') : current.error;
      return point;
    }
    for(const key of ['profit','dividend']) {
      const metric=current[key];
      if(Number.isFinite(metric?.value) && metric.coverage>=90 && metric.coverage<=100) point[key]=metric.value;
    }
    return point;
  });
}

export function initDividendGrowthTrend(root, initial) {
  const plot=root.querySelector('.mc-plot');
  const time=root.querySelector('time');
  const price=root.querySelector('[data-mc-close]');
  const profit=root.querySelector('[data-growth-profit]');
  const dividend=root.querySelector('[data-growth-dividend]');
  const info=root.querySelector('.growth-asof');
  const lock=root.querySelector('.mc-values strong');
  const status=root.querySelector('.mc-status');
  let history=initial, data, lastDaily, error='';
  const draw=bindMarketTrend(root,()=>data,(rows,width)=>dividendTrendChart(rows,width,true),({row,chart,cursor,pinned})=>{
    time.dateTime=time.textContent=row.date;
    price.textContent=row.close.toFixed(4)+' 元';
    lock.textContent=pinned ? '已锁定' : '';
    const source=row.observation;
    const labels=[];
    if(row.asOf) labels.push('权重估算日 '+row.asOf);
    if(row.reason) labels.push(row.reason);
    else {
      const q=source.quarter;
      labels.push('盈利 '+q.slice(0,4)+({'03':'年一季度','06':'年上半年','09':'年前三季度'})[q.slice(5,7)]);
      labels.push('分红 '+source.year+'年度');
      labels.push(source.positive+'/'+source.listed+' 只非零权重');
    }
    for(const [key,label,target,i] of [['profit','盈利',profit,3],['dividend','分红',dividend,2]]) {
      const value=row[key], valid=Number.isFinite(value);
      const dot=cursor.children[i];
      dot.setAttribute('visibility',valid?'visible':'hidden');
      if(valid) dot.setAttribute('cy',chart.ry(value));
      target.textContent=valid ? (value>0?'+':'')+value.toFixed(2)+'%' : '—';
      if(!row.reason && source[key]?.coverage<100)
        labels.push(label+'覆盖 '+source[key].coverage.toFixed(1)+'%'+(valid?'':'，不足90%'));
    }
    info.textContent=labels.join(' · ');
    plot.setAttribute('aria-valuetext',row.date+' 收盘 '+price.textContent+' 盈利同比 '+profit.textContent+
      ' 分红同比 '+dividend.textContent+' '+info.textContent+' '+lock.textContent);
  });
  return (daily,snapshot,updateError)=>{
    if(updateError!==undefined) error=updateError;
    if(snapshot?.date && !error) {
      const rows=Array.isArray(snapshot.history) ? snapshot.history : history;
      const {history:_,...latest}=snapshot;
      history=[...rows.filter(r=>r.date!==latest.date),latest];
    } else if(lastDaily===daily && updateError===undefined) return;
    lastDaily=daily;
    const points=dividendGrowthPoints(daily || [],history);
    data=points.length>=2 ? {points} : null;
    root.querySelector('.mc-content').hidden=!data;
    root.querySelector('.mc-ranges').hidden=!data;
    const warnings=[];
    if(error) warnings.push(error);
    if(!data) warnings.push('缺少 ETF 日线');
    else {
      const expected=dividendExpectedClose(), latest=points.at(-1);
      if(expected && latest.date<expected) warnings.push('ETF 收盘待更新至 '+expected);
      if(!latest.asOf) warnings.push('尚无历史增长记录');
      else if(latest.asOf!==latest.date) warnings.push('基本面仅更新至 '+latest.asOf);
      draw();
    }
    status.textContent=warnings.join(' · ');
  };
}
