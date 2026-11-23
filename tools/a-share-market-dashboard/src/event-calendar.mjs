export function calendarCacheMonth(now = Date.now()) {
 return new Date(Number(now) + 8 * 3600000).toISOString().slice(0,7);
}
export function readCalendarMonthCache(storage, query, now = Date.now()) {
 const month=calendarCacheMonth(now);
 try {
  for(const key of ['event-calendar-monthly-v1:', 'event-calendar-daily-v1:']) {
   const cached=JSON.parse(storage?.getItem(key+query)||'null');
   const stamp=cached?.refreshedMonth ?? cached?.day?.slice(0,7);
   if(stamp===month&&cached?.data?.dataset==='eco_cal'&&Array.isArray(cached.data.rows))return cached.data;
  }
 } catch { /* Invalid cache is a miss, so the user can retry. */ }
 return null;
}

export function calendarEscape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function normalizeCalendarRows(input,source='economic'){
 const identities=new Map();
 return (Array.isArray(input)?input:[]).filter(r=>r&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)).map(r=>{
  const title=String(source==='local'?r.title||'本地事项':r.event||'未命名事件');
  const kind=source==='local'?'local':/休市|假期|假日/.test(title)?'holiday':/讲话|会议|纪要|决议|发布会|听证/.test(title)?'speech':/CPI|PPI|PMI|GDP|就业|失业|产出|销售|库存|贸易|物价|信心|贷款|货币供应|收益率/.test(title)?'data':'unknown';
  const row={date:r.date,time:String(r.time||'待定'),country:String(r.country||r.scope||'未注明'),title,kind,source,period:source==='local'?String(r.type||'本地事项'):'',actual:r.value==null||r.value===''?'—':String(r.value),forecast:r.fore_value==null||r.fore_value===''?'—':String(r.fore_value),previous:r.pre_value==null||r.pre_value===''?'—':String(r.pre_value),status:source==='local'?'计划事项':r.value==null||r.value===''?'今值未提供':'已提供今值'};
  row.note=source==='local'?String(r.note||''):'';
  const identity=JSON.stringify([source,row.date,row.time,row.country,title]);
  const occurrence=identities.get(identity)||0;identities.set(identity,occurrence+1);
  row.id=encodeURIComponent(JSON.stringify([identity,occurrence])).replace(/'/g,'%27');return row;
 });
}
export function initEventCalendar({document,localEvents=[],fetcher=globalThis.fetch,storage,now=new Date()}={}){
 const root=document.getElementById('event-calendar-widget');if(!root)return null;
 if(root.calendarController)return root.calendarController;
 try{storage=storage||globalThis.localStorage;}catch{}
 const $=id=>root.querySelector('#ec-'+id);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const weekdays=['周日','周一','周二','周三','周四','周五','周六'];
const flags={'中国':'🇨🇳','美国':'🇺🇸','英国':'🇬🇧','日本':'🇯🇵','加拿大':'🇨🇦','澳大利亚':'🇦🇺','德国':'🇩🇪','欧元区':'🇪🇺'};
const kinds={data:'经济数据',speech:'讲话 / 会议',holiday:'假期 / 休市',local:'本地事项',unknown:'未分类'};
let saved=[];try{saved=JSON.parse(storage?.getItem('event-calendar-watched-v1')||'[]');}catch{}
const watched=new Set(Array.isArray(saved)?saved.filter(x=>typeof x==='string'):[]);
const expanded=new Set();
let anchor=today.slice(0,7)+'-01',weekAnchor=today,view='monthly',active=null,selectedDate=today;
let mode='loading', requestVersion=0, aborter=null, started=false, results=[], refreshNotice='';
const monthMemory=new Map();let activeRequestKey='';
const localRows=normalizeCalendarRows(localEvents,'local');let rows=[...localRows];
const add=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const monday=s=>add(s,-((new Date(s+'T12:00:00Z').getUTCDay()+6)%7));
function filtered(){
 const q=$('search').value.trim().toLowerCase(),c=$('country').value,k=$('kind').value;
 return rows.filter(r=>(c==='all'||r.country===c)&&(k==='all'||(k==='watched'?watched.has(r.id):r.kind===k))&&`${r.country} ${r.title}`.toLowerCase().includes(q));
}
function render(){
 $('monthly').setAttribute('aria-pressed',String(view==='monthly'));
 $('weekly').setAttribute('aria-pressed',String(view==='weekly'));
 $('prev').setAttribute('aria-label',view==='monthly'?'上个月':'上一周');
 $('next').setAttribute('aria-label',view==='monthly'?'下个月':'下一周');
 const m=Number(anchor.slice(5,7));
 $('month').value=anchor.slice(0,7);
 $('prev-label').textContent=view==='monthly'?`${m===1?12:m-1}月`:'上一周';
 $('next-label').textContent=view==='monthly'?`${m===12?1:m+1}月`:'下一周';
 const start=view==='monthly'?monday(anchor):monday(weekAnchor);
 const endMonth=new Date(Date.UTC(Number(anchor.slice(0,4)),m,0)).getUTCDate();
 const offset=(new Date(anchor+'T12:00:00Z').getUTCDay()+6)%7;
 const days=view==='monthly'?Math.ceil((offset+endMonth)/7)*7:7;
 if(selectedDate<start||selectedDate>add(start,days-1)||(view==='monthly'&&selectedDate.slice(0,7)!==anchor.slice(0,7))){selectedDate=view==='monthly'?anchor:start;active=null;}

 const list=mode==='empty'?[]:filtered().map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?calendarEscape(v):v])));
 renderDay(list,mode==='error'?'local-error':mode);
 const visible=list.filter(r=>view==='monthly'?r.date.slice(0,7)===anchor.slice(0,7):r.date>=start&&r.date<=add(start,6));
 $('count').textContent=(view==='monthly'?'本月':`${start.slice(5)} 至 ${add(start,6).slice(5)}`)+' · '+visible.length+' 项事件';
 $('notice').innerHTML=mode==='partial'?'<p class="notice">部分日期返回已达100条，事件可能不完整。请按国家缩小查询范围。缺口日期：'+results.flatMap(r=>r.capped_dates||[]).map(calendarEscape).join('、')+'</p>':results.length?'<p class="calendar-read-time">读取时间 '+calendarEscape(new Date(results[0].served_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+'（北京时间） · '+(results.some(r=>r.cache_hit)?'含缓存读取':'本次读取')+'</p>':'';
 if(refreshNotice){const message=document.createElement('p');message.className='calendar-read-time';message.setAttribute('role','status');message.textContent=refreshNotice;$('notice').prepend(message);}
 $('state').hidden=true;
 $('grid').setAttribute('aria-busy',String(mode==='loading'));
 root.querySelector('.grid-scroll').hidden=mode==='loading';
 if(mode==='error'||mode==='loading'){
  $('state').hidden=false;
  $('count').textContent=mode==='loading'?'读取中':'读取失败';
  $('state').innerHTML=mode==='loading'?'<h2>正在读取日历…</h2><p>首次读取整月可能需要约 1–2 分钟，正在按接口频次逐日读取。</p>':'<h2>暂时无法读取日历</h2><p>本次请求失败，请稍后重试。</p><button id="ec-retry">重新读取</button>';
  if($('retry'))$('retry').onclick=()=>{void load()};if(mode==='loading')return;
 }
 if(!visible.length&&mode!=='error'){$('state').hidden=false;$('state').innerHTML='<h2>当前范围暂无事件</h2><p>可切换月份或清除筛选，空白日期不代表确认没有安排。</p><button id="ec-clear">清除筛选</button>';$('clear').onclick=()=>{$('search').value='';$('country').value='all';$('kind').value='all';void load()};}
 $('grid').innerHTML=Array.from({length:days},(_,i)=>{
  const date=add(start,i),outside=view==='monthly'&&date.slice(0,7)!==anchor.slice(0,7);
  const all=outside?[]:list.filter(r=>r.date===date).sort((a,b)=>a.time.localeCompare(b.time));
  const show=expanded.has(date)?all:all.slice(0,4);
  return `<section class="day-cell ${outside?'outside':''} ${date===today?'is-today':''} ${date===selectedDate?'is-selected':''}" data-day="${date}" aria-label="${date}，${all.length}项事件"><button class="day-top" data-select-date="${date}" aria-label="查看${date}事件明细" aria-pressed="${date===selectedDate}" aria-controls="ec-day-detail"><time class="day-number" datetime="${date}">${date.slice(-2)}</time>${date===today?'<span class="today-mark">今天</span>':''}</button>${show.map(r=>`<button class="event ${r.kind} ${watched.has(r.id)?'watched':''}" data-event="${r.id}" title="${r.title}" aria-label="${r.country}，${r.title}，${kinds[r.kind]}${watched.has(r.id)?'，已关注':''}" aria-expanded="${active===r.id}" aria-controls="ec-day-detail"><span class="flag" aria-hidden="true">${flags[r.country]||''}</span><span class="event-label">${r.title}</span></button>`).join('')}${all.length>4?`<button class="more" data-more="${date}" aria-expanded="${expanded.has(date)}">${expanded.has(date)?'收起':`更多 ${all.length-4} 项`} ›</button>`:''}</section>`;
 }).join('');
}
const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/></svg>';
function renderDay(list,mode){
 const date=new Date(selectedDate+'T12:00:00Z');
 $('day-title').textContent=`${date.getUTCMonth()+1}月${date.getUTCDate()}日 · ${weekdays[date.getUTCDay()]}`;
 const dayRows=list.filter(r=>r.date===selectedDate).sort((a,b)=>a.time.localeCompare(b.time));
 $('day-count').textContent=mode==='loading'?'读取中':mode==='error'?'读取失败':`${dayRows.length} 项`;
 $('day-events').setAttribute('aria-busy',String(mode==='loading'));
 if(mode==='loading'||mode==='error'){
  $('day-events').innerHTML=`<div class="day-empty"><strong>${mode==='loading'?'正在读取当天事件…':'暂时无法读取当天事件'}</strong><p>${mode==='loading'?'读取完成后将在这里展示。':'请使用日历中的重新读取按钮重试。'}</p></div>`;return;
 }
 if(!dayRows.length){$('day-events').innerHTML='<div class="day-empty"><strong>当天暂无匹配事件</strong><p>可选择其他日期，或清除搜索与筛选。<br>空白不代表确认没有发布安排。</p><button id="ec-day-clear">清除筛选</button></div>';return;}
 $('day-events').innerHTML=(mode==='local-error'?'<p class="day-warning">财经数据读取失败，以下仅为已有本地事项。</p>':mode==='partial'?'<p class="day-warning">部分日期数据可能不完整，请结合来源核验。</p>':'')+dayRows.map(r=>`<article class="agenda-event ${active===r.id?'is-open':''}" data-row="${r.id}"><div class="agenda-row"><div class="agenda-identity"><time>${r.time}</time><div><button class="agenda-title" data-expand="${r.id}" aria-expanded="${active===r.id}" aria-controls="row-detail-${r.id}">${r.title}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${active===r.id?'m6 15 6-6 6 6':'m6 9 6 6 6-6'}"/></svg></button><p>${r.country}${r.period?' · '+r.period:''}<span>${r.status||kinds[r.kind]}</span></p></div></div><div class="agenda-value actual"><small>今值</small>${r.actual}</div><div class="agenda-value"><small>预期</small>${r.forecast}</div><div class="agenda-value"><small>前值</small>${r.previous}</div><button class="agenda-star" data-follow="${r.id}" aria-pressed="${watched.has(r.id)}" aria-label="${watched.has(r.id)?'取消关注':'关注'}${r.title}">${star}</button></div><div id="row-detail-${r.id}" class="row-detail" ${active===r.id?'':'hidden'}><dl><dt>来源</dt><dd>${r.source==='local'?'个人维护':'Tushare财经日历'} </dd><dt>类型</dt><dd>${kinds[r.kind]}</dd><dt>时间</dt><dd>${r.date} ${r.time}，时区待核验</dd></dl>${r.note?`<p>${r.note}</p>`:''}<p>原始单位与空值保留；缺失不按零计算，不自动判定利好或利空。</p></div></article>`).join('');
}
function selectDate(date,id=null){
 selectedDate=date;active=id;
 if(view==='monthly'&&date.slice(0,7)!==anchor.slice(0,7)){anchor=date.slice(0,7)+'-01';void load();return;}
 render();
 if(id)root.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});
 else root.querySelector(`[data-select-date="${date}"]`)?.focus({preventScroll:true});
 if(matchMedia('(max-width:1300px)').matches){$('day-title').focus({preventScroll:true});$('day-detail').scrollIntoView({block:'start'});}
}
$('grid').onclick=e=>{
 const b=e.target.closest('button');
 if(b?.dataset.more){const date=b.dataset.more;expanded.has(date)?expanded.delete(date):expanded.add(date);render();root.querySelector(`[data-more="${date}"]`)?.focus({preventScroll:true});return;}
 if(b?.dataset.event){const r=rows.find(r=>r.id===b.dataset.event);selectDate(r.date,r.id);return;}
 const cell=e.target.closest('[data-day]');if(cell)selectDate(cell.dataset.day);
};
$('day-events').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='ec-day-clear'){$('search').value='';$('country').value='all';$('kind').value='all';active=null;void load();$('day-title').focus({preventScroll:true});return;}
 if(b.dataset.expand){const id=b.dataset.expand;active=active===id?null:id;render();root.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});}
 if(b.dataset.follow){const id=b.dataset.follow;watched.has(id)?watched.delete(id):watched.add(id);try{storage?.setItem('event-calendar-watched-v1',JSON.stringify([...watched]));}catch{}render();const target=root.querySelector(`[data-follow="${id}"]`)||$('day-title');target.focus({preventScroll:true});}
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active&&root.contains(document.activeElement)){const id=active;active=null;render();root.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});}});
function resetDetail(){active=null}
for(const id of ['search','kind'])$(id).addEventListener(id==='search'?'input':'change',()=>{resetDetail();render()});
$('country').onchange=()=>{resetDetail();void load()};
function shift(n){resetDetail();if(view==='weekly'){weekAnchor=add(weekAnchor,7*n);anchor=weekAnchor.slice(0,7)+'-01'}else{const d=new Date(anchor+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);anchor=d.toISOString().slice(0,10);weekAnchor=anchor}void load();root.querySelector('.grid-scroll').scrollTop=0}
$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1);
for(const id of ['monthly','weekly'])$(id).onclick=()=>{view=id;if(id==='weekly')weekAnchor=selectedDate;resetDetail();void load()};
$('month').onchange=()=>{if(!$('month').value||!$('month').validity.valid)return;anchor=$('month').value+'-01';weekAnchor=anchor;resetDetail();void load()};
function locateToday(){
 const sc=root.querySelector('.grid-scroll'),cell=root.querySelector('[data-day="'+today+'"]');
 if(!cell)return;
 sc.scrollTop+=cell.getBoundingClientRect().top-sc.getBoundingClientRect().top-root.querySelector('.weekday-head').offsetHeight;
 sc.scrollLeft=Math.max(0,cell.offsetLeft-sc.offsetLeft-2*cell.offsetWidth);
}
$('today').onclick=()=>{anchor=today.slice(0,7)+'-01';weekAnchor=today;selectedDate=today;resetDetail();void load().then(locateToday)};
async function load(notify=false){
 const start=view==='monthly'?anchor:monday(weekAnchor),end=view==='monthly'?anchor:add(start,6);
 const months=[...new Set([start.slice(0,7),end.slice(0,7)])];const country=$('country').value;
 const refreshedMonth=calendarCacheMonth(),requestKey=JSON.stringify([refreshedMonth,months,country]);
 if(mode==='loading'&&activeRequestKey===requestKey){refreshNotice='正在读取，请勿重复刷新。';render();return;}
 activeRequestKey=requestKey;
 started=true;const version=++requestVersion;aborter?.abort();aborter=new AbortController();
 const controller=aborter;const timeout=setTimeout(()=>controller.abort(),180000);
 mode='loading';results=[];rows=[...localRows];refreshNotice='';render();
 let cacheHits=0;
 try{
  const payloads=await Promise.all(months.map(async month=>{
   const query=new URLSearchParams({month});if(country!=='all')query.set('country',country);
   const cacheKey='event-calendar-monthly-v1:'+query;
   const memoryKey=refreshedMonth+':'+query;
   const cached=monthMemory.get(memoryKey)||readCalendarMonthCache(storage,query);
   if(cached){cacheHits++;monthMemory.set(memoryKey,cached);return cached;}
   const response=await fetcher('/api/economic-calendar?'+query,{signal:controller.signal});
   if(!response.ok)throw new Error('calendar request failed');const data=await response.json();
   if(data.dataset!=='eco_cal'||!Array.isArray(data.rows))throw new Error('calendar format');
   monthMemory.set(memoryKey,data);
   try{storage?.setItem(cacheKey,JSON.stringify({refreshedMonth,data}));}catch{}
   return data;
  }));
  if(version!==requestVersion)return;results=payloads;
  refreshNotice=cacheHits===months.length?'本月已刷新，已使用当前查询范围的缓存。':notify?'本月刷新完成，数据已缓存。':'';
  rows=[...localRows,...normalizeCalendarRows(payloads.flatMap(p=>p.rows))];
  mode=payloads.some(p=>p.possible_upstream_truncation)?'partial':'normal';
  const current=$('country').value;const names=[...new Set([...Array.from($('country').options).map(o=>o.value).filter(x=>x!=='all'),...rows.map(r=>r.country)])].filter(Boolean).sort();
  $('country').innerHTML='<option value="all">全部国家 / 地区</option>'+names.map(c=>'<option value="'+calendarEscape(c)+'">'+calendarEscape(c)+'</option>').join('');$('country').value=current;
 }catch{if(version!==requestVersion)return;mode='error';rows=[...localRows];}
 finally{clearTimeout(timeout);if(version===requestVersion){render();}}
}
$('refresh').onclick=()=>void load(true);
$('back-to-grid').onclick=()=>{root.querySelector('.grid-scroll').scrollIntoView({block:'start'});root.querySelector(`[data-select-date="${selectedDate}"]`)?.focus({preventScroll:true});};
render();requestAnimationFrame(locateToday);
if(typeof IntersectionObserver==='function'){
 const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)&&!started){observer.disconnect();void load().then(locateToday)}},{rootMargin:'200px'});observer.observe(root);
}else void load();
root.calendarController={load};
return root.calendarController;

}
