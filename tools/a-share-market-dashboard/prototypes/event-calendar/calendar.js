'use strict';
const $=id=>document.getElementById(id);
const today='2026-11-11', weekdays=['周日','周一','周二','周三','周四','周五','周六'];
const rows=[
 ['a','2026-11-11','09:30','中国','货币供应量 M2 同比','10月','—','8.6%','8.4%','待公布','CNY'],
 ['b','2026-11-11','10:00','中国','新增人民币贷款','10月','—','5,000亿','12,900亿','待公布','CNY'],
 ['c','2026-11-11','15:00','欧元区','德国消费者物价指数同比','10月 · 终值','2.2%','2.2%','2.2%','已公布','EUR'],
 ['d','2026-11-11','21:30','美国','消费者物价指数 CPI 同比','10月','—','2.6%','2.4%','待公布','USD'],
 ['e','2026-11-11','21:30','美国','核心 CPI 同比','10月','—','3.3%','3.3%','待公布','USD'],
 ['f','2026-11-11','待定','美国','联储官员公开讲话','货币政策','—','—','—','时间待定','USD'],
 ['g','2026-11-10','21:14','美国','ADP 就业人数周度变动','就业','19.50K','—','16.80K','已公布','USD'],
 ['h','2026-11-12','21:30','美国','首次申请失业金人数','就业','—','—','—','待公布','USD'],
 ['i','2026-11-13','18:00','欧元区','工业产出环比','9月','—','—','—','今值未提供','EUR'],
 ['j','2026-11-09','09:30','中国','居民消费价格指数同比','10月','0.3%','0.4%','0.2%','已公布','CNY']
].map(([id,date,time,country,title,period,actual,forecast,previous,status,currency])=>({id,date,time,country,title,period,actual,forecast,previous,status,currency,source:'economic'}));
rows.push({id:'l',date:today,time:'18:00',country:'中国',title:'复核本周宏观数据与持仓假设',period:'研究复核',actual:'—',forecast:'—',previous:'—',status:'计划事项',currency:'—',source:'local'});

// Illustrative schedules only; no network requests are made by this prototype.
const extras = [
 [3,'美国','ISM制造业PMI','data'],[4,'美国','ADP就业人数','data'],[5,'英国','央行利率决议','speech'],[6,'美国','非农就业报告','data'],
 [9,'美国','美联储官员讲话','speech'],[9,'美国','批发销售月率','data'],[9,'欧元区','欧洲央行官员讲话','speech'],
 [10,'日本','贸易帐','data'],[10,'英国','央行行长讲话','speech'],[10,'美国','美联储官员讲话','speech'],
 [11,'加拿大','加拿大央行会议纪要','speech'],[11,'美国','EIA月度能源展望','speech'],
 [12,'英国','国内生产总值 GDP','data'],[12,'英国','工业产出月率','data'],[12,'美国','美联储官员讲话','speech'],
 [13,'中国','社会融资规模','data'],[13,'美国','消费者信心指数','data'],
 [16,'中国','70城房价','data'],[16,'中国','工业增加值','data'],[16,'中国','国民经济运行发布会','speech'],[16,'欧元区','工业产出','data'],
 [17,'美国','零售销售','data'],[17,'澳大利亚','澳洲联储会议纪要','speech'],[17,'美国','美联储官员讲话','speech'],[17,'英国','失业率 ILO','data'],
 [18,'美国','EIA原油周报','data'],[18,'美国','美联储官员讲话','speech'],[18,'英国','CPI同比','data'],[18,'欧元区','CPI终值','data'],[18,'美国','新屋开工','data'],
 [19,'美国','初请失业金人数','data'],[19,'日本','全国CPI同比','data'],[20,'中国','贷款市场报价利率 LPR','data'],[20,'英国','零售销售','data'],
 [23,'美国','服务业PMI初值','data'],[23,'日本','劳动感谢节休市','holiday'],[24,'德国','IFO商业景气指数','data'],[24,'美国','房价指数 FHFA','data'],
 [25,'美国','初请失业金人数','data'],[25,'美国','EIA原油周报','data'],[25,'加拿大','央行行长讲话','speech'],[26,'美国','感恩节休市','holiday'],[27,'美国','提前收市','holiday']
];
extras.forEach(([day,country,title,kind],i)=>rows.push({id:'x'+i,date:`2026-11-${String(day).padStart(2,'0')}`,time:kind==='holiday'?'全天':'待定',country,title,kind,period:'示例安排',actual:'—',forecast:'—',previous:'—',source:'economic'}));
rows.forEach(r=>r.kind=r.kind||(r.source==='local'?'local':r.title.includes('讲话')?'speech':'data'));
const flags={'中国':'🇨🇳','美国':'🇺🇸','英国':'🇬🇧','日本':'🇯🇵','加拿大':'🇨🇦','澳大利亚':'🇦🇺','德国':'🇩🇪','欧元区':'🇪🇺'};
const kinds={data:'经济数据',speech:'讲话 / 会议',holiday:'假期 / 休市',local:'本地事项'};
const watched=new Set(['d','x20','x24','x36']);
const expanded=new Set();
let anchor='2026-11-01',weekAnchor=today,view='monthly',active=null,selectedDate=today;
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
 const mode=$('preview').value;
 const list=mode==='empty'?[]:filtered();
 renderDay(list,mode);
 const visible=list.filter(r=>view==='monthly'?r.date.slice(0,7)===anchor.slice(0,7):r.date>=start&&r.date<=add(start,6));
 $('count').textContent=(view==='monthly'?'本月':`${start.slice(5)} 至 ${add(start,6).slice(5)}`)+' · '+visible.length+' 项示例事件';
 $('notice').innerHTML=mode==='partial'?'<p class="notice">部分日期返回已达100条，事件可能不完整。请缩小国家或事件范围后查询。</p>':'';
 $('state').hidden=true;
 $('grid').setAttribute('aria-busy',String(mode==='loading'));
 document.querySelector('.grid-scroll').hidden=mode==='error'||mode==='loading';
 if(mode==='error'||mode==='loading'){
  $('state').hidden=false;
  $('count').textContent=mode==='loading'?'读取中':'读取失败';
  $('state').innerHTML=mode==='loading'?'<h2>正在读取日历…</h2><p>正在整理本月的事件安排。</p>':'<h2>暂时无法读取日历</h2><p>本次请求失败，请稍后重试。</p><button id="retry">重新读取</button>';
  if($('retry'))$('retry').onclick=()=>{$('preview').value='normal';render()};return;
 }
 if(!visible.length){$('state').hidden=false;$('state').innerHTML='<h2>当前范围暂无事件</h2><p>可切换月份或清除筛选，空白日期不代表确认没有安排。</p><button id="clear">清除筛选</button>';$('clear').onclick=()=>{$('search').value='';$('country').value='all';$('kind').value='all';render()};}
 $('grid').innerHTML=Array.from({length:days},(_,i)=>{
  const date=add(start,i),outside=view==='monthly'&&date.slice(0,7)!==anchor.slice(0,7);
  const all=outside?[]:list.filter(r=>r.date===date).sort((a,b)=>a.time.localeCompare(b.time));
  const show=expanded.has(date)?all:all.slice(0,4);
  return `<section class="day-cell ${outside?'outside':''} ${date===today?'is-today':''} ${date===selectedDate?'is-selected':''}" data-day="${date}" aria-label="${date}，${all.length}项事件"><button class="day-top" data-select-date="${date}" aria-label="查看${date}事件明细" aria-pressed="${date===selectedDate}" aria-controls="day-detail"><time class="day-number" datetime="${date}">${date.slice(-2)}</time>${date===today?'<span class="today-mark">今天</span>':''}</button>${show.map(r=>`<button class="event ${r.kind} ${watched.has(r.id)?'watched':''}" data-event="${r.id}" aria-label="${r.country}，${r.title}，${kinds[r.kind]}${watched.has(r.id)?'，已关注':''}" aria-expanded="${active===r.id}" aria-controls="day-detail"><span class="flag" aria-hidden="true">${flags[r.country]||''}</span><span class="event-label">${r.title}</span></button>`).join('')}${all.length>4?`<button class="more" data-more="${date}" aria-expanded="${expanded.has(date)}">${expanded.has(date)?'收起':`更多 ${all.length-4} 项`} ›</button>`:''}</section>`;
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
 if(!dayRows.length){$('day-events').innerHTML='<div class="day-empty"><strong>当天暂无匹配事件</strong><p>可选择其他日期，或清除搜索与筛选。<br>空白不代表确认没有发布安排。</p><button id="day-clear">清除筛选</button></div>';return;}
 $('day-events').innerHTML=(mode==='partial'?'<p class="day-warning">部分日期数据可能不完整，请结合来源核验。</p>':'')+dayRows.map(r=>`<article class="agenda-event ${active===r.id?'is-open':''}" data-row="${r.id}"><div class="agenda-row"><div class="agenda-identity"><time>${r.time}</time><div><button class="agenda-title" data-expand="${r.id}" aria-expanded="${active===r.id}" aria-controls="row-detail-${r.id}">${r.title}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${active===r.id?'m6 15 6-6 6 6':'m6 9 6 6 6-6'}"/></svg></button><p>${r.country} · ${r.period}<span>${r.status||kinds[r.kind]}</span></p></div></div><div class="agenda-value actual"><small>今值</small>${r.actual}</div><div class="agenda-value"><small>预期</small>${r.forecast}</div><div class="agenda-value"><small>前值</small>${r.previous}</div><button class="agenda-star" data-follow="${r.id}" aria-pressed="${watched.has(r.id)}" aria-label="${watched.has(r.id)?'取消关注':'关注'}${r.title}">${star}</button></div><div id="row-detail-${r.id}" class="row-detail" ${active===r.id?'':'hidden'}><dl><dt>来源</dt><dd>${r.source==='local'?'个人维护':'Tushare财经日历'} · 示例</dd><dt>类型</dt><dd>${kinds[r.kind]}</dd><dt>时间</dt><dd>${r.date} ${r.time}，时区待核验</dd></dl><p>原始单位与空值保留；缺失不按零计算，不自动判定利好或利空。</p></div></article>`).join('');
}
function selectDate(date,id=null){
 selectedDate=date;active=id;
 if(view==='monthly'&&date.slice(0,7)!==anchor.slice(0,7))anchor=date.slice(0,7)+'-01';
 render();
 if(id)document.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});
 else document.querySelector(`[data-select-date="${date}"]`)?.focus({preventScroll:true});
 if(matchMedia('(max-width:1100px)').matches){$('day-title').focus({preventScroll:true});$('day-detail').scrollIntoView({block:'start'});}
}
$('grid').onclick=e=>{
 const b=e.target.closest('button');
 if(b?.dataset.more){const date=b.dataset.more;expanded.has(date)?expanded.delete(date):expanded.add(date);render();document.querySelector(`[data-more="${date}"]`)?.focus({preventScroll:true});return;}
 if(b?.dataset.event){const r=rows.find(r=>r.id===b.dataset.event);selectDate(r.date,r.id);return;}
 const cell=e.target.closest('[data-day]');if(cell)selectDate(cell.dataset.day);
};
$('day-events').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='day-clear'){$('search').value='';$('country').value='all';$('kind').value='all';active=null;render();$('day-title').focus({preventScroll:true});return;}
 if(b.dataset.expand){const id=b.dataset.expand;active=active===id?null:id;render();document.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});}
 if(b.dataset.follow){const id=b.dataset.follow;watched.has(id)?watched.delete(id):watched.add(id);render();const target=document.querySelector(`[data-follow="${id}"]`)||$('day-title');target.focus({preventScroll:true});}
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active){const id=active;active=null;render();document.querySelector(`[data-expand="${id}"]`)?.focus({preventScroll:true});}});
function resetDetail(){active=null}
for(const id of ['search','country','kind','preview'])$(id).addEventListener(id==='search'?'input':'change',()=>{resetDetail();render()});
function shift(n){resetDetail();if(view==='weekly'){weekAnchor=add(weekAnchor,7*n);anchor=weekAnchor.slice(0,7)+'-01'}else{const d=new Date(anchor+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);anchor=d.toISOString().slice(0,10);weekAnchor=anchor}render();document.querySelector('.grid-scroll').scrollTop=0}
$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1);
for(const id of ['monthly','weekly'])$(id).onclick=()=>{view=id;resetDetail();render()};
$('month').onchange=()=>{if(!$('month').value||!$('month').validity.valid)return;anchor=$('month').value+'-01';weekAnchor=anchor;resetDetail();render()};
function locateToday(){
 const sc=document.querySelector('.grid-scroll'),cell=document.querySelector('[data-day="'+today+'"]');
 if(!cell)return;
 sc.scrollTop+=cell.getBoundingClientRect().top-sc.getBoundingClientRect().top-document.querySelector('.weekday-head').offsetHeight;
 sc.scrollLeft=Math.max(0,cell.offsetLeft-sc.offsetLeft-2*cell.offsetWidth);
}
$('today').onclick=()=>{anchor=today.slice(0,7)+'-01';weekAnchor=today;selectedDate=today;resetDetail();render();locateToday()};
render();
requestAnimationFrame(locateToday);
