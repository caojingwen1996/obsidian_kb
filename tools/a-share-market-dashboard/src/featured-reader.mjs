export function initFeaturedReader(root) {
  const reader=root?.querySelector('.featured-reader');
  if(!reader)return {sync(){}};
  const heading=reader.querySelector('h3'),meta=reader.querySelector('.featured-reader-meta');
  const body=reader.querySelector('.featured-reader-body'),links=reader.querySelector('.featured-reader-links');
  let selected=null;
  const cards=()=>[...root.querySelectorAll('.featured-card')].filter(card=>!card.hidden&&card.querySelector('[data-featured-original]'));
  function select(card,interactive=false){
    selected=card||null;
    root.querySelectorAll('.featured-card,.featured-hot-item').forEach(item=>{
      const active=!!card&&item.dataset.featuredId===card.dataset.featuredId;
      item.classList.toggle('is-reading',active);
      const title=item.querySelector('h3 a')||item.querySelector('a');
      if(title){if(active)title.setAttribute('aria-current','true');else title.removeAttribute('aria-current');}
      const button=item.querySelector('.featured-original-toggle');
      if(button){button.setAttribute('aria-pressed',String(active));button.textContent=active?'正在阅读':'阅读原文';}
    });
    body.scrollTop=0;links.replaceChildren();
    if(!card){heading.textContent='原文阅读';meta.textContent='';body.textContent='当前分类暂无可阅读的原帖。';return;}
    heading.textContent=card.querySelector('h3')?.textContent.trim()||'原文';
    const day=card.closest('.featured-day');
    if(day)day.open=true;
    meta.textContent=[card.querySelector('.featured-meta span')?.textContent,day?.querySelector('summary strong')?.textContent,card.querySelector('.featured-time')?.textContent,card.dataset.featuredProvenance].filter(Boolean).join(' · ');
    try{
      const encoded=card.querySelector('[data-featured-original]').dataset.featuredOriginal;
      body.textContent=new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
    }catch{body.textContent='原文读取失败，请通过原帖链接查看。';}
    card.querySelectorAll('.featured-source').forEach(link=>links.append(link.cloneNode(true)));
    if(interactive&&root.ownerDocument.defaultView.innerWidth<=900){heading.focus({preventScroll:true});reader.scrollIntoView({block:'start',behavior:'auto'});}
  }
  root.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
    const target=event.target.closest('.featured-original-toggle,.featured-card h3 a,.featured-hot-item a');
    if(!target)return;
    const item=target.closest('[data-featured-id]');
    const card=cards().find(card=>card.dataset.featuredId===item?.dataset.featuredId);
    if(!card)return;
    event.preventDefault();select(card,true);
  });
  const sync=()=>{const visible=cards();if(!selected||!visible.includes(selected))select(visible[0]);};
  sync();
  return {sync};
}
