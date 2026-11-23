export const FIVE_YEAR_PLANS = [
  {name:'十二五',start:2011,end:2015,color:'#2464bf',url:'https://dangshi.people.com.cn/n/2015/1009/c85037-27677940.html'},
  {name:'十三五',start:2016,end:2020,color:'#795bb5',url:'https://www.moe.gov.cn/jyb_xxgk/moe_1777/moe_1778/201603/t20160318_234148.html'},
  {name:'十四五',start:2021,end:2025,color:'#126a53',url:'https://app.www.gov.cn/govdata/gov/202103/12/469291/article.html'},
  {name:'十五五',start:2026,end:2030,color:'#a85c0a',url:'https://www.moe.gov.cn/jyb_xwfb/xw_zt/moe_357/2026/2026_zt03/yw/202603/t20260314_1430877.html'},
];
const PLAN_POLICY_EVENTS = (
  // PLAN_POLICY_EVENTS
  []
);
const planEscape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function mapPlanPolicyEvents(plans,events) {
  const groups=new Map();
  for(const event of events){
    const plan=plans.find(p=>p.available&&p.name===event.plan);
    if(!plan||event.date<`${plan.start}-01-01`||event.date>plan.last.date)continue;
    const point=plan.points.find(p=>p.date>=event.date);
    if(!point)continue;
    const key=`${plan.start}-${point.date}`;
    if(!groups.has(key))groups.set(key,{key,planStart:plan.start,color:plan.color,point,events:[]});
    groups.get(key).events.push(event);
  }
  return [...groups.values()];
}
const PLAN_POLICY_LABELS = {
  1:['新华社','公布十三五纲要'],2:['证监会','规范上市公司再融资'],
  3:['国务院','发布人工智能规划'],4:['央行等四部门','发布资管新规'],
  5:['证监会','支持专项债纾困民企'],6:['央行','宣布全面降准'],
  7:['工信部','发放5G商用牌照'],8:['深改委／证监会','启动注册制改革'],
  9:['证监会','发布注册制规则'],10:['国务院办公厅','发布新能源车规划'],
  11:['新华社','公布十四五纲要'],12:['央行','宣布降准'],
  13:['国务院','发布碳达峰行动方案'],14:['央行','下调MLF等利率'],
  15:['国务院','推出稳经济政策'],16:['财政部／税务总局','印花税减半'],
  17:['证监会','阶段性收紧IPO'],18:['国务院','发布资本市场新国九条'],
  19:['央行等三部门','宣布金融支持组合'],20:['六部门','推动中长期资金入市'],
  21:['国务院','部署人工智能＋行动'],22:['央行等三部门','公布稳市场金融政策'],
  23:['新华社','公布十五五纲要'],24:['央行','发布季度货币政策报告'],
};
export function planPolicyLabelLines(events){
  return events.flatMap(e=>PLAN_POLICY_LABELS[e.id]||[e.issuer,e.label]);
}
export function placePlanPolicyLabels(items,obstacles=[]){
  const grid=Array.from({length:86},()=>new Float64Array(127));
  for(const point of obstacles){const col=Math.max(1,Math.min(126,Math.floor(point.x/8)+1)),row=Math.max(1,Math.min(85,Math.floor(point.y/8)+1));grid[row][col]=1;}
  for(let r=1;r<86;r++)for(let c=1;c<127;c++)grid[r][c]+=grid[r-1][c]+grid[r][c-1]-grid[r-1][c-1];
  const hits=(left,top,width,height)=>{const l=Math.max(0,Math.floor((left-6)/8)),r=Math.min(126,Math.ceil((left+width+6)/8)+1),t=Math.max(0,Math.floor((top-6)/8)),b=Math.min(85,Math.ceil((top+height+6)/8)+1);return grid[b][r]-grid[t][r]-grid[b][l]+grid[t][l];};
  const placed=[];
  for(const item of [...items].sort((a,b)=>Math.min(a.px-64,976-a.px)-Math.min(b.px-64,976-b.px))){
    let best=null;
    for(let top=46;top+item.height<=616;top+=8){
      for(let left=64;left+item.width<=976;left+=8){
        if(Math.abs(left+item.width/2-item.px)>150||hits(left,top,item.width,item.height))continue;
        if(placed.some(b=>left<b.left+b.width+6&&left+item.width+6>b.left&&top<b.top+b.height+6&&top+item.height+6>b.top))continue;
        const dx=left+item.width/2-item.px,dy=top+item.height/2-item.py;
        const score=dx*dx*6+dy*dy*.7;
        if(!best||score<best.score)best={...item,left,top,score};
      }
    }
    if(best)placed.push(best);
  }
  return placed;
}
const planOutsideClickCleanup = new WeakMap();
const planPct = v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const planTime = d => Date.parse(`${d}T00:00:00Z`);
export function fiveYearPlanStats(input) {
  const daily=[...new Map(input.filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&Number.isFinite(p.close)&&p.close>0).map(p=>[p.date,p])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  return FIVE_YEAR_PLANS.map(plan=>{
    const start=`${plan.start}-01-01`,end=`${plan.end}-12-31`,points=daily.filter(p=>p.date>=start&&p.date<=end);
    const base=daily.filter(p=>p.date<start).at(-1);
    if(!points.length||!base||!base.date.startsWith(`${plan.start-1}-12`))return {...plan,points:[],available:false};
    let peak=base.close,drawdown=0;
    for(const p of points){peak=Math.max(peak,p.close);drawdown=Math.min(drawdown,(p.close/peak-1)*100);}
    const last=points.at(-1),complete=last.date>=`${plan.end}-12-28`;
    return {...plan,points,base,last,available:true,complete,change:(last.close/base.close-1)*100,drawdown};
  });
}
export function initFiveYearPlan(root,input,events=PLAN_POLICY_EVENTS) {
  if(!root)return;
  planOutsideClickCleanup.get(root)?.();
  planOutsideClickCleanup.delete(root);
  const stats=fiveYearPlanStats(input),available=stats.filter(p=>p.available);
  root.innerHTML=`<nav class="dividend-page-nav" aria-label="双指数轮动策略页面"><button type="button" data-rotation-view="indicator-signals-view">指标与信号</button><button type="button" data-rotation-view="dual-index-rotation-strategy" aria-current="page">查看</button></nav><article class="plan-study"><h2>五年规划与创业板走势</h2>${!available.length?'<p role="status">创业板历史数据不足，请更新日线后重新构建面板。</p></article>':`<div class="plan-toolbar"><div class="plan-controls" role="group" aria-label="图表模式"><button type="button" data-plan-mode="history" aria-pressed="true">规划分期走势</button><button type="button" data-plan-mode="compare" aria-pressed="false">同阶段累计涨幅</button></div><div class="plan-filters"><details class="plan-picker"><summary><span class="plan-picker-label">规划期</span><span data-plan-selection></span><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></summary><div class="plan-picker-menu"><div class="plan-picker-actions"><button type="button" data-plan-select="all">全选</button><button type="button" data-plan-select="none">清空</button></div><fieldset><legend>选择要展示的规划期（可多选）</legend>${available.map(p=>`<label><input type="checkbox" value="${p.start}" checked><i style="--plan-color:${p.color}"></i><span>${p.name} · ${p.start}—${p.end}${p.complete?'':'（未完成）'}</span></label>`).join('')}</fieldset></div></details><label class="plan-policy-toggle"><input type="checkbox" data-policy-show checked> 显示政策事件</label></div></div><p class="plan-empty" role="status" hidden>尚未选择规划期，请在下拉列表中勾选要比较的周期。</p><div class="plan-policy-controls"><label class="plan-policy-select-label">定位事件<select data-policy-select aria-label="选择政策事件"><option value="">点击图中文字或在此选择事件</option></select></label></div><div class="plan-zoom-controls" role="group" aria-label="图表缩放"><button type="button" data-plan-zoom="out" aria-label="缩小图表">缩小 −</button><output data-plan-zoom-value aria-live="polite">100%</output><button type="button" data-plan-zoom="in" aria-label="放大图表">放大 ＋</button><button type="button" data-plan-zoom="width">适应宽度</button><button type="button" data-plan-zoom="fit">一屏全览</button><button type="button" data-plan-zoom="reset">恢复默认</button></div><div class="plan-plot"><svg viewBox="0 0 1000 680" tabindex="0" role="group" aria-label="五年规划与创业板走势，左右方向键读取数据"></svg></div><p class="plan-readout" aria-live="polite">悬停或聚焦图表后使用左右方向键查看读数。</p><section class="plan-policy-detail" aria-live="polite" hidden></section><div class="plan-table-wrap"><table><caption>各规划期表现 · 前一年末收盘价为基准</caption><thead><tr><th>规划期</th><th>基准日期 / 点位</th><th>截止日期 / 点位</th><th>累计涨跌</th><th>最大回撤</th><th>样本状态</th></tr></thead><tbody>${stats.map(p=>p.available?`<tr data-plan-row="${p.start}"><th>${p.name}<small>${p.start}—${p.end}</small></th><td>${p.base.date}<small>${p.base.close.toFixed(2)}</small></td><td>${p.last.date}<small>${p.last.close.toFixed(2)}</small></td><td>${planPct(p.change)}</td><td>${planPct(p.drawdown)}</td><td>${p.complete?'完整周期':'截至已有数据'}</td></tr>`:`<tr><th>${p.name}</th><td colspan="5">数据不足，无法计算</td></tr>`).join('')}</tbody></table></div><section class="plan-reading"><h3>如何理解这组历史</h3><p>${available.filter(p=>p.complete).map(p=>`${p.name}累计${planPct(p.change)}、最大回撤${planPct(p.drawdown)}`).join('；')}。期末收益和持有过程中的风险需要一起看。</p><p>只有 ${available.filter(p=>p.complete).length} 个完整周期，无法据此确认稳定的“五年规律”。规划年份只是观察分组；估值、盈利、流动性、行业权重和市场制度也在变化。图中同步发生不代表政策造成涨跌，不能直接形成轮动买卖信号。</p><p>下一步可分别检验规划建议公布、纲要通过前后的收益，再与中证500的相对收益及估值对照；先固定观察窗口，再做样本外验证，避免按历史高低点挑选区间。</p></section><details class="plan-method"><summary>数据口径与政策来源</summary><p class="plan-meta">创业板指 · 399006 · Tushare 日收盘价 · 数据截至 ${available.at(-1).last.date}</p><p data-plan-description></p><p class="plan-policy-note">事件来自用户整理表，简要显示发布主体与行动；同日事件合并标记。非交易日映射至下一条交易日收盘记录，详情保留原日期。标注不代表政策导致涨跌。</p><p class="plan-zoom-note">一屏全览可同时看到所有曲线和标签；放大后在图内横向或纵向滚动。聚焦图表后可用 + / − 缩放，0 恢复默认。</p><p class="plan-scroll-hint">窄屏可左右滑动图表与统计表，查看完整五年走势和全部指标。</p><p>按自然年划分规划期，不把1月1日当作政策发布日。累计涨幅＝当日收盘价／规划开始前最后一个交易日收盘价−1；最大回撤以该基准及期内日收盘价的运行高点计算，不含盘中极值、分红再投资、费用或交易执行。</p><p>同阶段图以规划开始时为0%，横轴为自然日经过比例（第1至第5年），各期只画到真实数据截止日，不延伸未来。日线来自本地已保存快照，构建时读取；非实时刷新。完整周期指覆盖到结束年末，不等于已逐日审计无缺失。</p><p>创业板指数2010年6月1日发布，2010年5月31日为基日。十一五缺少完整指数历史，不纳入周期比较。</p><ul>${FIVE_YEAR_PLANS.map(p=>`<li><a href="${p.url}" target="_blank" rel="noopener noreferrer">${p.name}规划来源</a></li>`).join('')}<li><a href="https://www.szse.cn/disclosure/notice/general/t20100531_500454.html" target="_blank" rel="noopener noreferrer">深交所：创业板指数发布公告</a></li><li><a href="https://tushare.pro/document/2?doc_id=95" target="_blank" rel="noopener noreferrer">Tushare 指数日线口径</a></li></ul></details></article>`}`;
  if(!available.length)return;
  const svg=root.querySelector('.plan-plot svg'),readout=root.querySelector('.plan-readout');let mode='history',cursor=0,series=[],policyGroups=[];
  const plotViewport=root.querySelector('.plan-plot');
  let zoomMode='default',zoomWidth=1000;
  function applyZoom(preserveCenter=false){
    const containerWidth=plotViewport.clientWidth;
    if(!containerWidth)return;
    const oldWidth=svg.getBoundingClientRect().width||1000;
    const centerX=(plotViewport.scrollLeft+containerWidth/2)/oldWidth;
    const centerY=(plotViewport.scrollTop+plotViewport.clientHeight/2)/(oldWidth*.68);
    const minimum=svg.classList.contains('has-policy-labels')?1000:640;
    if(zoomMode==='default')zoomWidth=Math.max(containerWidth,minimum);
    if(zoomMode==='width')zoomWidth=containerWidth;
    if(zoomMode==='fit')zoomWidth=Math.min(containerWidth,root.ownerDocument.defaultView.innerHeight*.65/.68);
    svg.style.width=`${zoomWidth}px`;
    svg.style.height=`${zoomWidth*.68}px`;
    svg.style.minWidth='0';
    root.querySelector('[data-plan-zoom-value]').textContent=`${Math.round(zoomWidth/10)}%`;
    root.querySelector('[data-plan-zoom="out"]').disabled=zoomWidth<=250;
    root.querySelector('[data-plan-zoom="in"]').disabled=zoomWidth>=3000;
    if(preserveCenter){plotViewport.scrollLeft=centerX*zoomWidth-containerWidth/2;plotViewport.scrollTop=centerY*zoomWidth*.68-plotViewport.clientHeight/2;}
    else {plotViewport.scrollLeft=0;plotViewport.scrollTop=0;}
  }
  function changeZoom(action){
    if(action==='in'||action==='out'){
      zoomWidth=Math.max(250,Math.min(3000,svg.getBoundingClientRect().width*(action==='in'?1.25:.8)));
      zoomMode='manual';applyZoom(true);
    }else{zoomMode=action==='reset'?'default':action;applyZoom();}
  }
  root.querySelectorAll('[data-plan-zoom]').forEach(button=>button.addEventListener('click',()=>changeZoom(button.dataset.planZoom)));
  const zoomObserver=new ResizeObserver(()=>{if(zoomMode!=='manual')applyZoom();});
  zoomObserver.observe(plotViewport);
  const picker=root.querySelector('.plan-picker'),summary=picker.querySelector('summary');
  const selected=new Set(available.map(p=>String(p.start)));
  const policySelect=root.querySelector('[data-policy-select]'),policyShow=root.querySelector('[data-policy-show]'),policyDetail=root.querySelector('.plan-policy-detail');
  function showPolicy(key){
    const group=policyGroups.find(g=>g.key===key);
    if(!group)return;
    policySelect.value=key;policyDetail.hidden=false;
    svg.querySelectorAll('[data-policy-key]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.policyKey===key)));
    policyDetail.innerHTML=`<div class="plan-policy-detail-head"><h3 style="color:${group.color}">政策事件 · ${group.events.map(e=>e.id).join(' / ')}</h3><button type="button" data-policy-close>收起详情</button></div>${group.events.map(e=>`<article><h4>${planEscape(e.label)}</h4><p class="plan-policy-date" style="color:${group.color}">${planEscape(e.plan)} · 首次公开 ${e.date} · 图上交易日 ${group.point.date} · 收盘 ${group.point.close.toFixed(2)}点${e.date===group.point.date?'':'（顺延映射）'}</p><dl>${[['正式名称',e.title],['发布主体 / 类别',`${e.issuer} / ${e.category}`],['政策要点（原表）',e.summary],['可能影响路径（假设）',e.hypothesis],['作用机制（原表）',e.mechanism],['日期口径及订正',e.dateNote],['研究注意',e.caution]].map(([label,value])=>`<dt>${label}</dt><dd>${planEscape(value)}</dd>`).join('')}</dl><p>来源：用户整理表「政策事件时间表」第 ${e.sourceRow} 行${/^https?:\/\//.test(e.url)?` · <a href="${planEscape(e.url)}" target="_blank" rel="noopener noreferrer">原表来源链接</a>`:''}；本次未独立核实政策内容。</p></article>`).join('')}`;
    policyDetail.querySelector('[data-policy-close]').addEventListener('click',()=>{policyDetail.hidden=true;policySelect.value='';svg.querySelectorAll('[data-policy-key]').forEach(el=>el.setAttribute('aria-pressed','false'));policySelect.focus();});
  }
  function draw(){
    policyDetail.hidden=true;
    const visible=available.filter(p=>selected.has(String(p.start)));
    root.querySelector('[data-plan-selection]').innerHTML=visible.length?visible.map(p=>`<span style="color:${p.color}">${p.name}</span>`).join('、'):'未选择';
    root.querySelectorAll('[data-plan-row]').forEach(row=>row.hidden=!selected.has(row.dataset.planRow));
    root.querySelector('.plan-plot').hidden=!visible.length;
    root.querySelector('.plan-zoom-controls').hidden=!visible.length;
    root.querySelector('.plan-zoom-note').hidden=!visible.length;
    root.querySelector('.plan-table-wrap').hidden=!visible.length;
    root.querySelector('.plan-empty').hidden=!!visible.length;
    root.querySelector('.plan-readout').hidden=!visible.length;
    root.querySelectorAll('[data-plan-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.planMode===mode)));
    policyGroups=policyShow.checked?mapPlanPolicyEvents(visible,events):[];
    policySelect.innerHTML='<option value="">'+(policyGroups.length?`选择政策事件（${policyGroups.reduce((n,g)=>n+g.events.length,0)}条）`:'当前选择无可标注事件')+'</option>'+policyGroups.map(g=>`<option value="${g.key}">${g.events.map(e=>`${e.id}. ${e.date} ${planEscape(e.label)}`).join(' / ')}</option>`).join('');
    policySelect.disabled=!policyGroups.length;
    if(!visible.length){series=[];svg.innerHTML='';return;}
    const compare=mode==='compare',first=planTime(`${available[0].start}-01-01`),last=planTime(available.at(-1).last.date);
    series=visible.map(p=>({...p,plot:[...(compare?[{date:p.base.date,close:p.base.close,isBase:true}]:[]),...p.points].map(q=>({date:q.date,close:q.close,x:q.isBase?0:compare?(planTime(q.date)-planTime(`${p.start}-01-01`))/(planTime(`${p.end+1}-01-01`)-planTime(`${p.start}-01-01`))*5:(planTime(q.date)-first)/(last-first),y:compare?(q.close/p.base.close-1)*100:q.close}))}));
    const ys=series.flatMap(p=>p.plot.map(q=>q.y)),low=compare?Math.min(0,...ys):0,high=Math.max(...ys)*1.08,span=high-low||1;
    const x=v=>64+v/(compare?5:1)*912,y=v=>626-(v-low)/span*572;
    let markup='';
    if(!compare)for(const p of visible){const a=Math.max(first,planTime(`${p.start}-01-01`)),b=Math.min(last,planTime(`${p.end+1}-01-01`));markup+=`<rect x="${x((a-first)/(last-first))}" y="42" width="${(b-a)/(last-first)*912}" height="584" fill="${p.color}" opacity=".055"/><text x="${x(((a+b)/2-first)/(last-first))}" y="27" text-anchor="middle">${p.name}</text>`;}
    for(let i=0;i<=4;i++){const v=low+span*i/4;markup+=`<line x1="64" x2="976" y1="${y(v)}" y2="${y(v)}" stroke="#dfe5e9"/><text x="54" y="${y(v)+4}" text-anchor="end">${v.toFixed(0)}${compare?'%':''}</text>`;}
    if(compare&&low<0)markup+=`<line x1="64" x2="976" y1="${y(0)}" y2="${y(0)}" stroke="#83909b" stroke-dasharray="4 4"/>`;
    const ticks=compare?[0,1,2,3,4,5]:[2011,2014,2017,2020,2023,2026];
    for(const t of ticks){const xx=compare?x(t):x((planTime(`${t}-01-01`)-first)/(last-first));markup+=`<text x="${xx}" y="655" text-anchor="${compare&&t===5?'end':'middle'}">${compare?(t===0?'起点':`第${t}年末`):t}</text>`;}
    for(const p of series)markup+=`<path data-plan-series="${p.start}" d="${p.plot.map((q,i)=>`${i?'L':'M'}${x(q.x).toFixed(2)},${y(q.y).toFixed(2)}`).join(' ')}" fill="none" stroke="${p.color}" stroke-width="2"/>`;
    svg.classList.toggle('has-policy-labels',policyGroups.length>0);
    const obstacles=[];
    for(const p of series)for(let i=1;i<p.plot.length;i++){
      const a=p.plot[i-1],b=p.plot[i],ax=x(a.x),ay=y(a.y),bx=x(b.x),by=y(b.y),steps=Math.max(1,Math.ceil(Math.hypot(bx-ax,by-ay)/4));
      for(let j=0;j<=steps;j++)obstacles.push({x:ax+(bx-ax)*j/steps,y:ay+(by-ay)*j/steps});
    }
    const labels=placePlanPolicyLabels(policyGroups.map(group=>{
      const p=series.find(p=>p.start===group.planStart),q=p.plot.find(q=>q.date===group.point.date);
      const lines=planPolicyLabelLines(group.events);
      return {group,px:x(q.x),py:y(q.y),lines,width:Math.max(100,...lines.map(t=>Array.from(t).length*12+14)),height:lines.length*16+10};
    }),obstacles);
    for(const {group,px,py,lines,width,height,left,top} of labels){
      const cx=left+width/2,cy=top+height/2;
      markup+=`<g class="plan-policy-marker" data-policy-key="${group.key}" tabindex="0" role="button" aria-pressed="false" aria-label="${planEscape(group.events.map(e=>`${e.date} ${e.label}`).join('；'))}"><title>${planEscape(group.events.map(e=>`${e.date} · ${e.label}`).join('；'))}</title><line x1="${px}" y1="${py}" x2="${cx}" y2="${cy}" stroke="${group.color}" stroke-opacity=".65"/><circle cx="${px}" cy="${py}" r="3" fill="${group.color}"/><rect x="${left}" y="${top}" width="${width}" height="${height}" rx="2" fill="white" stroke="${group.color}"/><text text-anchor="middle" style="fill:${group.color}">${lines.map((line,i)=>`<tspan x="${cx}" y="${top+17+i*16}">${planEscape(line)}</tspan>`).join('')}</text></g>`;
    }
    svg.innerHTML=markup+'<line data-plan-cursor y1="42" y2="626" stroke="#53616c" stroke-dasharray="3 3" visibility="hidden"/>';
    root.querySelector('[data-plan-description]').textContent=compare?'各规划期从同一基准归零，比较五年内的涨跌路径。十五五只显示已发生部分。':'日收盘点位与规划分期。底色表示自然年规划范围，线条保留实际价格路径。';
    root.querySelectorAll('[data-plan-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.planMode===mode)));
    readout.textContent='悬停或聚焦图表后使用左右方向键查看读数。';cursor=0;
    applyZoom();
  }
  function inspect(ratio){
    if(!series.length)return;
    cursor=Math.max(0,Math.min(1,ratio));const target=cursor*(mode==='compare'?5:1);
    const rows=series.filter(p=>target>=p.plot[0].x&&target<=p.plot.at(-1).x).map(p=>{const q=p.plot.reduce((a,b)=>Math.abs(a.x-target)<Math.abs(b.x-target)?a:b);const item=root.ownerDocument.createElement('span');item.dataset.planReadout=String(p.start);item.style.color=p.color;item.textContent=`${p.name} · ${q.date} · ${q.close.toFixed(2)}点 · ${planPct((q.close/p.base.close-1)*100)}`;return item;});
    readout.replaceChildren(...(rows.length?rows.flatMap((item,i)=>i?['　 |　 ',item]:[item]):['此阶段暂无数据。']));const line=svg.querySelector('[data-plan-cursor]');line.setAttribute('x1',64+cursor*912);line.setAttribute('x2',64+cursor*912);line.setAttribute('visibility','visible');
  }
  root.querySelectorAll('[data-plan-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.planMode;draw();}));
  picker.addEventListener('change',e=>{
    if(e.target.matches('input[type="checkbox"]')){
      if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);
      draw();
    }
  });
  picker.querySelectorAll('[data-plan-select]').forEach(button=>button.addEventListener('click',()=>{
    selected.clear();
    picker.querySelectorAll('input').forEach(input=>{input.checked=button.dataset.planSelect==='all';if(input.checked)selected.add(input.value);});
    draw();
  }));
  picker.addEventListener('keydown',e=>{if(e.key==='Escape'){picker.open=false;summary.focus();}});
  const dismiss=e=>{
    if(!picker.contains(e.target))picker.open=false;
    if(!svg.contains(e.target))svg.querySelector('[data-plan-cursor]')?.setAttribute('visibility','hidden');
  };
  root.ownerDocument.addEventListener('pointerdown',dismiss);
  planOutsideClickCleanup.set(root,()=>{root.ownerDocument.removeEventListener('pointerdown',dismiss);zoomObserver.disconnect();});
  picker.addEventListener('focusout',e=>{if(e.relatedTarget&&!picker.contains(e.relatedTarget))picker.open=false;});
  policyShow.addEventListener('change',draw);
  policySelect.addEventListener('change',()=>{if(policySelect.value)showPolicy(policySelect.value);else policyDetail.hidden=true;});
  svg.addEventListener('click',e=>{const marker=e.target.closest('[data-policy-key]');if(marker)showPolicy(marker.dataset.policyKey);});
  svg.addEventListener('keydown',e=>{const marker=e.target.closest('[data-policy-key]');if(marker&&['Enter',' '].includes(e.key)){e.preventDefault();showPolicy(marker.dataset.policyKey);}});
  svg.addEventListener('keydown',e=>{if(['+','=','-','0'].includes(e.key)){e.preventDefault();changeZoom(e.key==='0'?'reset':e.key==='-'?'out':'in');}});
  svg.addEventListener('pointermove',e=>{const r=svg.getBoundingClientRect();inspect(((e.clientX-r.left)/r.width*1000-64)/912);});
  svg.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();inspect(e.key==='Home'?0:e.key==='End'?1:cursor+(e.key==='ArrowLeft'?-1:1)/250);}});
  draw();
}
