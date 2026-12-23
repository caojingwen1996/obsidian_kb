export function matchesFeaturedTags(unit,filters) {
  return ['m','t','k'].every(key=>!filters[key] || unit[key].includes(filters[key]));
}

export function initFeaturedTags(root, readers) {
  const target=readers.find(item=>item.panel.dataset.featuredAuthorPanel==='laomujiang');
  const modeBar=root.querySelector('.featured-browse-mode');
  const view=root.querySelector('.featured-tag-view');
  if(!target || !modeBar || !view)return {sync(){}};
  const {panel,reader}=target;
  const $=id=>view.querySelector('#ft-'+id);
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

  const names={L01:'基本面分析',L02:'政策与制度分析',L03:'市场资金分析',L04:'市场预期与博弈分析',L05:'估值与交易分析',T01:'市场观察',T02:'逻辑分析',T03:'未来预判',T04:'交易记录',T05:'投资方法',T06:'经验复盘'};
  function icon(d){return '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+d+'"/></svg>'}
  const arrow=icon('M9 5l7 7-7 7'),x=icon('M6 6l12 12M18 6L6 18');
  modeBar.querySelector('[data-tag-mode=tag]').insertAdjacentHTML('afterbegin',icon('M3 3h9l9 9-9 9-9-9zM8 7a1 1 0 1 1 0 2 1 1 0 1 1 0-2'));
  modeBar.querySelector('[data-tag-mode=date]').insertAdjacentHTML('afterbegin',icon('M3 5h18v16H3zM7 3v4M17 3v4M3 10h18'));
  $('q').insertAdjacentHTML('beforebegin',icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'));
  const blank=()=>({m:'',t:'',k:'',year:'',month:''});
  let all=[], topics=[], years=[], state=blank(), limit=30, expanded=new Set();
  let results=[],ranked=[],active=-1,byTag=false,firstRecord;

  function sync(){
    modeBar.hidden=panel.hidden;
    const visible=byTag&&!panel.hidden;
    root.classList.toggle('browsing-tags',visible);
    modeBar.querySelectorAll('button').forEach(button=>{
      button.setAttribute('aria-pressed',String((button.dataset.tagMode==='tag')===byTag));
    });
    view.hidden=!visible;
    if(!visible || reader.readingTag)return;
    // The existing sync swaps list children only for a changed archive revision.
    const first=panel.querySelector('[data-featured-units]');
    if(first===firstRecord)return;
    firstRecord=first;
    const openKeys=new Set([...expanded].map(i=>all[i]?.id));
    all=[];
    for(const card of panel.querySelectorAll('[data-featured-units]')){
      for(const item of JSON.parse(card.dataset.featuredUnits)){
        all.push({...item,card,id:card.dataset.featuredId});
      }
    }
    all.sort((a,b)=>b.d.localeCompare(a.d));
    all.forEach((item,i)=>item.i=i);
    expanded=new Set(all.filter(a=>openKeys.has(a.id)).map(a=>a.i));
    years=[...new Set(all.map(a=>a.d.slice(0,4)).filter(Boolean))];
    if(state.year && !years.includes(state.year)){state.year='';state.month=''}
    topics=[...new Set(all.flatMap(a=>a.u.flatMap(u=>u.k)))];
    $('coverage').textContent=all.length?'仅显示归档日志收录的文章':'暂无标注';
    closeSearch();
    render(true);
  }
  modeBar.addEventListener('click',event=>{
    const button=event.target.closest('button[data-tag-mode]');
    if(button){byTag=button.dataset.tagMode==='tag';sync()}
  });

  const match=(a,s)=>!s.year||a.d.startsWith(s.year+(s.month?'-'+s.month:''));
  const fits=matchesFeaturedTags;
  const pick=(k,v,label,cls='')=>'<button class="'+cls+'" data-key="'+k+'" data-val="'+esc(v)+'" aria-pressed="'+(state[k]===v)+'">'+label+'</button>';
  const opt=(v,l)=>'<option value="'+v+'">'+l+'</option>';
  const months=Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'));
  function render(preserve=false){
   const s=state,prior=document.activeElement;
   const focus=view.contains(prior)&&prior?.dataset?.key&&!prior.closest('#ft-suggest')?[prior.dataset.key,prior.dataset.val]:null;
   $('year').innerHTML=opt('','全部年份')+years.map(v=>opt(v,v+'年')).join('');$('year').value=s.year;
   $('month').innerHTML=opt('','全年')+months.map(v=>opt(v,Number(v)+'月')).join('');$('month').value=s.month;$('month').hidden=!s.year;
   const dated=all.filter(a=>match(a,s));
   function counts(k){
    const partial={...s,k:'',[k]:''}, c=new Map();
    for(const a of dated){
     const units=a.u.filter(u=>fits(u,partial));if(!units.length)continue;
     for(const v of new Set(['',...units.flatMap(u=>u[k])]))c.set(v,(c.get(v)||0)+1)
    }return c
   }
   {
    for(const [k,id,p] of [['m','mods','L'],['t','types','T']]){
     const c=counts(k);
     $(id).innerHTML=['',...Object.keys(names).filter(v=>v[0]===p)].map(v=>pick(k,v,(names[v]||'全部')+'<small>'+(c.get(v)||0)+'</small>')).join('')
    }
    const freq=counts('k');ranked=topics.map(k=>[k,freq.get(k)||0]).filter(([,count])=>count).sort((a,b)=>b[1]-a[1]);
    $('q').placeholder=s.k?'换一个主题':(s.year||s.m||s.t?'在结果中搜索主题':'搜索 '+ranked.length.toLocaleString('en-US')+' 个主题');
    const selected=$('selected-topic');
    selected.hidden=!s.k;
    selected.innerHTML=s.k?pick('k',s.k,esc(s.k)+x,'chosen'):'';
    if(s.k)selected.firstChild.setAttribute('aria-label','移除主题 '+s.k);
   }
   results=dated.map(a=>({...a,hits:a.u.map((u,j)=>fits(u,s)?j:-1).filter(j=>j>=0)})).filter(a=>a.hits.length);
   if($('sort').value==='old')results.sort((a,b)=>(a.d||'9999').localeCompare(b.d||'9999'));
   $('total').innerHTML='<strong>'+(s.k?'找到 ':'')+results.length+' 篇</strong>';
   $('reset').hidden=!(s.m||s.t||s.year);
   if(!preserve){limit=30;expanded.clear()}
   list();
   if(focus&&prior.classList.contains('chosen')&&!s.k){$('q').focus({preventScroll:true});closeSearch()}
   else if(focus){const el=[...view.querySelectorAll('[data-key]')].find(b=>b.dataset.key===focus[0]&&b.dataset.val===focus[1]);if(el)el.focus({preventScroll:true})}
  }
  function list(){
   const s=state,filtered=s.m||s.t||s.k;
   $('columns').hidden=!results.length;
   $('rows').innerHTML=results.slice(0,limit).map(a=>{
    const live=a.u.length>1,group=live&&a.hits.length>1,open=expanded.has(a.i);
    function entry(j,child=false){
     const multi=group&&!child,u=a.u[j],units=multi?a.hits.map(n=>a.u[n]):[u];
     const action=multi?'data-expand="'+a.i+'" aria-expanded="'+open+'"':'data-read="'+a.i+','+j+'"';
     const words=[...new Set([s.k,...units.flatMap(v=>v.k)].filter(Boolean))];
     const pending=units.some(w=>w.r),catalog=!pending&&units.every(w=>!w.m.length&&!w.t.length);
     function kind(k){
      const codes=[...new Set(units.flatMap(w=>w[k]))];
      const code=s[k]||codes[0],label=k==='m'?'研究模块':'内容性质';
      let value='<span class="missing" aria-label="无'+label+'">—</span>';
      if(multi&&codes.length>1&&!s[k])value='<span class="count">'+codes.length+(k==='m'?' 个模块':' 种性质')+'</span>';
      else if(code){
       const secondary=units.every(w=>w[k][0]!==code);
       value=pick(k,code,(secondary?'<span class="role">'+(k==='m'?'关联':'次要')+'</span>':'')+names[code]).replace('<button ','<button aria-label="按'+label+'筛选 '+names[code]+'" ');
      }
      return '<div class="kind"><span class="label">'+label+'</span>'+value+'</div>'
     }
     const heading=live&&!multi?(u.h.replace(/^(?:[一二三四五六七八九十百]+、|[0-9]{1,2}[.、]\s+)\s*/,'')||u.h):a.n;
     const label=u.full&&!multi?'查看原稿':multi?(open?'收起章节':'查看章节'):!u.b?'查看条目':live?'阅读本章':a.a==='短帖'?'阅读短帖':'阅读全文';
     const chevron=multi?icon(open?'M5 15l7-7 7 7':'M5 9l7 7 7-7'):arrow;
     return '<div class="entry'+(child?' child':'')+'">'+
      (child?'<span class="part">第 '+(j+1)+' 章</span>':'<time>'+esc(a.d||'日期不详')+'</time>')+
      '<div class="record"><div class="titleline"><button class="headline'+(child?' chapter':'')+'" '+action+'><span>'+esc(heading)+'</span>'+(multi?'<span class="jump">'+(filtered?'命中 '+a.hits.length+' / ':'')+a.u.length+' 章</span>':'')+'</button>'+
      (catalog?'<span class="catalog" title="已收录，未归入研究分类">仅目录</span>':'')+'</div>'+
      (live&&!multi&&!child?'<div class="sub">'+esc(a.n)+' · 第 '+(j+1)+' 章</div>':'')+
      '<div class="topics">'+words.slice(0,multi?4:3).map(v=>pick('k',v,'#'+esc(v),v===s.k?'hit':'')).join('')+(pending?'<span class="flag">'+(multi?'部分章节待复核':'待复核')+'</span>':'')+'</div></div>'+
      '<div class="kinds">'+kind('m')+kind('t')+'</div>'+
      '<button class="end" aria-label="'+label+' · '+esc(heading)+'" '+action+'>'+label+chevron+'</button></div>'
    }
    return '<article class="row">'+entry(a.hits[0])+(group&&open?'<div class="chapters">'+a.hits.map(n=>entry(n,true)).join('')+'</div>':'')+'</article>'
   }).join('')||'<div class="empty"><strong>没有匹配的文章</strong><p>'+(all.length?'试试减少一个条件，或查看全部年份。':'当前没有已标注文章，请按日期浏览。')+'</p><button class="box" data-reset>查看全部文章</button></div>';
   $('more').hidden=results.length<=limit;$('more').textContent='加载更多 · 还有 '+Math.max(0,results.length-limit)+' 篇'
  }
  function closeSearch(){ $('suggest').hidden=true;$('q').setAttribute('aria-expanded','false');$('q').removeAttribute('aria-activedescendant');active=-1 }
  function suggest(){
   const q=$('q').value.trim().toLowerCase();active=-1;
   if(!q){closeSearch();return}
   const r=ranked.filter(([v])=>v.toLowerCase().includes(q)).sort(([a],[b])=>Number(b.toLowerCase()===q)-Number(a.toLowerCase()===q));
   $('suggest').innerHTML=r.map(([k,n],i)=>'<button role="option" tabindex="-1" id="ft-o'+i+'" data-key="k" data-val="'+esc(k)+'">'+esc(k)+'<small>'+n+' 篇</small></button>').join('')||'<p>当前范围没有匹配的主题</p>';
   $('suggest').hidden=false;$('suggest').scrollTop=0;$('q').setAttribute('aria-expanded','true');$('q').removeAttribute('aria-activedescendant')
  }
  $('q').oninput=suggest;$('q').onfocus=suggest;$('q').onclick=suggest;
  $('q').onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){closeSearch();$('q').value='';return}
   if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
   e.preventDefault();if($('suggest').hidden)suggest();
   if($('suggest').hidden)return;
   const opts=$('suggest').querySelectorAll('button');if(!opts.length)return;
   if(e.key==='Enter'){opts[Math.max(0,active)].click();return}
   opts[active]?.removeAttribute('aria-selected');active=Math.min(opts.length-1,Math.max(0,active+(e.key==='ArrowDown'?1:-1)));opts[active].setAttribute('aria-selected','true');opts[active].scrollIntoView({block:'nearest'});$('q').setAttribute('aria-activedescendant',opts[active].id)
  };

  function filter(key,value){
    state[key]=value;
    $('q').value='';
    closeSearch();
    render();
  }

  function openArticle(article,index){
    const unit=article.u[index];
    const chapter=article.u.length>1;
    const controls=document.createElement('div');
    controls.className='featured-tag-context';
    const info=document.createElement('span');
    info.textContent=[article.d||'日期不详',chapter?'第 '+(index+1)+' / '+article.u.length+' 章':article.a].join(' · ');
    controls.append(info);
    function action(label,callback){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=label;
      button.addEventListener('click',callback);
      controls.append(button);
    }
    if(index>0)action('上一章',()=>openArticle(article,index-1));
    if(index+1<article.u.length)action('下一章',()=>openArticle(article,index+1));
    for(const key of ['m','t','k']){
      unit[key].forEach((value,order)=>{
        const prefix=key==='k'?'#':!order?'':key==='m'?'关联 · ':'次要 · ';
        action(prefix+(key==='k'?value:names[value]),()=>{
          reader.exitTag();
          filter(key,value);
          view.scrollIntoView({block:'start',behavior:'instant'});
        });
      });
    }
    if(unit.r){
      const warning=document.createElement('span');
      warning.className='review';
      warning.textContent='待复核 · '+unit.r;
      controls.append(warning);
    }
    const title=chapter&&!unit.full?unit.h:article.n;
    reader.readTag(article.card,{unit,title,controls});
  }

  panel.addEventListener('featured-tag-return',sync);
  panel.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&reader.readingTag&&!event.defaultPrevented)reader.exitTag();
  });
  function dismiss(event){
    if(!$('suggest').hidden && !view.querySelector('.search').contains(event.target)){
      closeSearch();
      $('q').value='';
    }
  }
  document.addEventListener('focusin',dismiss);
  document.addEventListener('click',dismiss);
  view.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const data=button.dataset;
    if(data.read){
      const [i,j]=data.read.split(',').map(Number);
      openArticle(all[i],j);
    }else if(data.expand){
      const i=Number(data.expand);
      if(expanded.has(i))expanded.delete(i);
      else expanded.add(i);
      list();
      const selector=button.classList.contains('end')?'.end':'.headline';
      view.querySelector(selector+'[data-expand="'+i+'"]').focus({preventScroll:true});
    }else if(data.key){
      const viaSearch=button.closest('#ft-suggest');
      const fromResults=button.closest('#ft-rows');
      filter(data.key,!viaSearch&&state[data.key]===data.val?'':data.val);
      if(viaSearch)$('selected-topic').firstElementChild?.focus({preventScroll:true});
      if(fromResults)root.scrollIntoView({block:'start',behavior:'instant'});
    }else if(button===$('more')){
      const n=limit;
      limit+=30;
      list();
      $('rows').children[n]?.querySelector('button')?.focus({preventScroll:true});
    }else if(button===$('reset')||data.reset!==undefined){
      state=blank();
      closeSearch();
      $('q').value='';
      render();
    }
  });
  $('year').onchange=()=>{state.year=$('year').value;state.month='';render()};
  $('month').onchange=()=>{state.month=$('month').value;render()};
  $('sort').onchange=()=>render();
  return {sync};
}
