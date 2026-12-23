const readoutEscape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function chartReadoutAttributes(points, top = 0, bottom = 100) {
  const valid = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && typeof p.label === 'string');
  return valid.length ? `data-chart-readout="${readoutEscape(JSON.stringify(valid))}" data-readout-top="${top}" data-readout-bottom="${bottom}" tabindex="0"` : '';
}

export function nearestReadoutIndex(points, x) {
  let best = 0;
  for (let i=1;i<points.length;i++) if (Math.abs(points[i].x-x)<Math.abs(points[best].x-x)) best=i;
  return best;
}

export function initChartReadouts(document) {
  if (document.documentElement.dataset.chartReadoutsBound) return;
  document.documentElement.dataset.chartReadoutsBound = 'true';
  const win = document.defaultView, ns='http://www.w3.org/2000/svg';
  const tooltip=document.createElement('div');
  tooltip.className='chart-readout-tooltip';tooltip.hidden=true;
  tooltip.setAttribute('role','status');document.body.append(tooltip);
  const cache=new WeakMap();
  let active=null,index=0,overlay=null;
  const pointsFor=svg=>{
    const raw=svg.dataset.chartReadout;
    if(cache.get(svg)?.raw!==raw){
      try {cache.set(svg,{raw,points:JSON.parse(raw)});} catch {cache.set(svg,{raw,points:[]});}
    }
    return cache.get(svg).points;
  };
  const hide=()=>{tooltip.hidden=true;overlay?.remove();overlay=null;active=null;};
  const show=(svg,next)=>{
    const points=pointsFor(svg);if(!points.length)return;
    overlay?.remove();active=svg;index=Math.max(0,Math.min(points.length-1,next));
    const point=points[index];
    overlay=document.createElementNS(ns,'g');overlay.setAttribute('class','chart-readout-overlay');overlay.setAttribute('aria-hidden','true');
    overlay.setAttribute('data-readout-index',String(index));
    const line=document.createElementNS(ns,'line');
    for(const [k,v] of Object.entries({x1:point.x,x2:point.x,y1:svg.dataset.readoutTop,y2:svg.dataset.readoutBottom}))line.setAttribute(k,v);
    const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',point.x);dot.setAttribute('cy',point.y);dot.setAttribute('r','3');
    overlay.append(line,dot);svg.append(overlay);
    tooltip.dataset.theme=svg.dataset.readoutTheme ?? '';
    tooltip.textContent=point.label;
    if (svg.dataset.readoutSeries) {
      const entry=cache.get(svg);
      entry.colors ??= svg.dataset.readoutSeries.split(' ').map(key =>
        win.getComputedStyle(svg.querySelector('path.return-line.' + key)).stroke);
      const [date,...rows]=point.label.split('\n');
      tooltip.textContent=date;
      rows.forEach((text,i)=>{
        const row=document.createElement('span');
        row.style.color=entry.colors[point.seriesOrder?.[i] ?? i];
        row.textContent=text;
        tooltip.append('\n',row);
      });
    }
    tooltip.hidden=false;
    const ctm=svg.getScreenCTM();if(!ctm){hide();return;}
    const anchor=new win.DOMPoint(point.x,point.y).matrixTransform(ctm);
    const bounds=tooltip.getBoundingClientRect();
    tooltip.style.left=`${Math.max(8,Math.min(win.innerWidth-bounds.width-8,anchor.x+14))}px`;
    tooltip.style.top=`${Math.max(8,Math.min(win.innerHeight-bounds.height-8,anchor.y-bounds.height-14))}px`;
  };
  const svgFor=target=>target?.closest?.('svg[data-chart-readout]');
  const move=event=>{
    const svg=svgFor(event.target);if(!svg){hide();return;}
    const ctm=svg.getScreenCTM();if(!ctm)return;
    const location=new win.DOMPoint(event.clientX,event.clientY).matrixTransform(ctm.inverse());
    const marker=event.target.closest?.('[data-chart-readout-index]');
    const markerIndex=marker ? Number(marker.dataset.chartReadoutIndex) : NaN;
    show(svg,Number.isInteger(markerIndex) && markerIndex>=0 && markerIndex<pointsFor(svg).length
      ? markerIndex : nearestReadoutIndex(pointsFor(svg),location.x));
  };
  document.addEventListener('pointermove',move);
  document.addEventListener('pointerdown',move);
  document.addEventListener('pointerout',event=>{if(event.pointerType!=='touch' && svgFor(event.target) && svgFor(event.relatedTarget)!==svgFor(event.target))hide();});
  document.addEventListener('focusin',event=>{
    const svg=svgFor(event.target);
    if(!svg){hide();return;}
    const requested=Number(svg.dataset.readoutFocusIndex);
    show(svg,active===svg?index:Number.isInteger(requested)?requested:pointsFor(svg).length-1);
  });
  document.addEventListener('focusout',event=>{if(svgFor(event.target))hide();});
  document.addEventListener('keydown',event=>{
    const svg=svgFor(event.target);if(!svg)return;
    if(event.key==='Escape'){hide();return;}
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const current=active===svg?index:pointsFor(svg).length-1;
    show(svg,event.key==='Home'?0:event.key==='End'?pointsFor(svg).length-1:current+(event.key==='ArrowLeft'?-1:1));
  });
  document.addEventListener('scroll',hide,true);win.addEventListener('resize',hide);
  document.addEventListener('click',event=>{if(!svgFor(event.target))hide();});
  new win.MutationObserver(()=>{
    if(active && (!active.isConnected || !overlay?.isConnected || active.closest('[hidden]')))hide();
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
}
