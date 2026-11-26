// Refresh local archives without rebuilding the page or remounting the reader.
export function initFeaturedSync({root, readers, calendar, applyFilter, indexDays, fetcher=globalThis.fetch}) {
  const button=root.querySelector('#refresh-featured-posts');
  const status=root.querySelector('#featured-sync-status');
  const revisions=new Map();
  let pending=null;
  async function load() {
    if(pending)return pending;
    if(root.ownerDocument.defaultView.location.protocol==='file:'){
      status.textContent='当前为离线文章快照；通过“启动面板”打开可同步最新归档。';
      return;
    }
    button.disabled=true;
    button.textContent='同步中…';
    status.textContent='正在读取本地文章…';
    root.setAttribute('aria-busy','true');
    pending=(async()=>{
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),25000);
      try {
        const response=await fetcher('/api/featured-posts',{cache:'no-store',signal:controller.signal});
        if(!response.ok)throw new Error(response.status===404?'请重启本地面板服务后重试':'本地文章暂时无法读取');
        const payload=await response.json();
        if(payload.schemaVersion!==1||!Array.isArray(payload.authors)||payload.authors.length!==readers.length)throw new Error('文章数据格式不完整');
        const seen=new Set();
        const updates=payload.authors.map(author=>{
          const target=readers.find(item=>item.panel.dataset.featuredAuthorPanel===author.id);
          if(!target||seen.has(author.id)||typeof author.html!=='string'||typeof author.revision!=='string')throw new Error('文章数据格式不完整');
          seen.add(author.id);
          if(revisions.get(author.id)===author.revision)return null;
          const template=root.ownerDocument.createElement('template');
          template.innerHTML=author.html;
          const list=template.content.querySelector('.featured-list');
          if(!list||!list.querySelector('.featured-empty-results')||!target.panel.querySelector('.featured-list'))throw new Error('文章列表不完整');
          return {author,target,list};
        }).filter(Boolean);
        // Validate both authors before touching either visible list; failures retain the last snapshot.
        const win=root.ownerDocument.defaultView, scroll={x:win.scrollX,y:win.scrollY};
        for(const {author,target,list} of updates){
          const opened=new Set([...target.panel.querySelectorAll('.featured-day[open]')].map(day=>day.dataset.featuredDate));
          target.panel.querySelector('.featured-list').replaceChildren(...list.childNodes);
          target.panel.querySelectorAll('.featured-day').forEach(day=>{day.open=opened.has(day.dataset.featuredDate);});
          target.days=indexDays(target.panel);
          target.reader.reindex();
          revisions.set(author.id,author.revision);
        }
        if(updates.length){calendar?.reload();applyFilter();win.scrollTo({left:scroll.x,top:scroll.y,behavior:'instant'});}
        const time=new Date().toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
        status.textContent=`已同步本地归档 · ${time}`;
      }catch(error){
        status.textContent=`同步失败，保留当前文章。${error.name==='AbortError'?'读取超时，请重试。':error.message}`;
      }finally{
        clearTimeout(timeout);pending=null;button.disabled=false;button.textContent='刷新文章';root.setAttribute('aria-busy','false');
      }
    })();
    return pending;
  }
  button.addEventListener('click',()=>void load());
  return {load};
}
