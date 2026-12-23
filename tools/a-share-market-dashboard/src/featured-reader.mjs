import { createReaderQuoteStore } from './reader-quote-store.mjs';

const readerEscape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

// Convert archived HTML to reader text; never insert source HTML into the DOM.
export function normalizeReaderSource(value, { links = true } = {}) {
  const decode = text => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, name) => {
    if (name[0] !== '#') return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[name.toLowerCase()];
    const point = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
  });
  const attribute = (tag, name) => {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    return decode(match ? match[1] ?? match[2] ?? match[3] : '');
  };
  const clean = text => decode(text
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_, attributes, label) => {
      const title = label.replace(/<[^>]*>/g, '');
      const href = attribute(' ' + attributes, 'href');
      if (!links || !/^https?:\/\//i.test(href) && !/^\/\//.test(href)) return title;
      const url = (href.startsWith('//') ? 'https:' + href : href).replace(/[\s<>"()]/g, char => encodeURIComponent(char));
      return `[${title.replace(/[\[\]]/g, '')}](${url})`;
    })
    .replace(/<img\b[^>]*>/gi, tag => attribute(tag, 'alt') || attribute(tag, 'title'))
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:p|div|blockquote|ul|ol|li|h[1-6])\b[^>]*>/gi, '\n\n')
    .replace(/<\/?[a-z][\w:-]*\b[^>]*>/gi, ''));
  // Code examples are literal, including an unfinished fenced block.
  return String(value ?? '').split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g)
    .map((part, index) => index % 2 ? part : clean(part)).join('');
}

export function renderReaderText(text) {
  const inline = value => {
    const pattern = /!?\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
    let result = '', last = 0;
    for (const match of value.matchAll(pattern)) {
      result += readerEscape(value.slice(last, match.index));
      const label = match[1] || (match[0].startsWith('!') ? '原图' : match[2]);
      result += match[2] ? `<a href="${readerEscape(match[2])}" target="_blank" rel="noopener noreferrer">${readerEscape(label)}</a>`
        : match[3] ? `<strong>${readerEscape(match[3])}</strong>` : `<code>${readerEscape(match[4])}</code>`;
      last = match.index + match[0].length;
    }
    return result + readerEscape(value.slice(last));
  };
  const output = [], paragraph = [];
  let list = null, fence = false, code = [];
  const flush = () => { if (paragraph.length) { output.push(`<p>${paragraph.map(inline).join('<br>')}</p>`); paragraph.length = 0; } };
  const closeList = () => { if (list) { output.push(`</${list}>`); list = null; } };
  for (const line of normalizeReaderSource(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (/^```/.test(line.trim())) {
      flush(); closeList();
      if (fence) { output.push(`<pre><code>${readerEscape(code.join('\n'))}</code></pre>`); code = []; }
      fence = !fence; continue;
    }
    if (fence) { code.push(line); continue; }
    if (!line.trim()) { flush(); closeList(); continue; }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const chineseHeading = !heading && line.length <= 60 && /^[一二三四五六七八九十百]+、\s*\S/.test(line);
    const item = line.match(/^\s*(?:([-*])|([0-9]+)[.)])\s+(.+)$/);
    if (heading || chineseHeading) { flush(); closeList(); output.push(`<h4>${inline(heading ? heading[1] : line)}</h4>`); }
    else if (item) {
      flush(); const type = item[1] ? 'ul' : 'ol';
      if (list !== type) { closeList(); output.push(type === 'ol' ? `<ol start="${Number(item[2])}">` : '<ul>'); list = type; }
      output.push(`<li>${inline(item[3])}</li>`);
    } else { closeList(); paragraph.push(line); }
  }
  flush(); closeList();
  if (fence) output.push(`<pre><code>${readerEscape(code.join('\n'))}</code></pre>`);
  return output.join('');
}

export function initFeaturedReader(root) {
  const reader=root?.querySelector('.featured-reader');
  if(!reader)return {sync(){}};
  const heading=reader.querySelector('h3');
  const body=reader.querySelector('.featured-reader-body');
  let selected=null, readingTag=false;
  const split=root.querySelector('.featured-split');
  const focus=reader.querySelector('[data-reader-focus]');
  let listScroll = {x:0,y:0}, returnTarget = null;
  function setFocused(active){
    if(active && !split.classList.contains('is-focused')) {
      listScroll = {x:window.scrollX,y:window.scrollY};
      returnTarget = root.ownerDocument.activeElement;
    }
    split.classList.toggle('is-focused',active);
    focus.setAttribute('aria-pressed',String(active));focus.textContent=active?'返回列表':'专注阅读';
    if(active)reader.scrollIntoView({block:'start',behavior:'instant'});
    else {
      if(readingTag){
        readingTag=false;
        root.dispatchEvent(new CustomEvent('featured-tag-return'));
      }
      returnTarget?.focus({preventScroll:true});
      window.scrollTo({left:listScroll.x,top:listScroll.y,behavior:'instant'});
    }
  }
  focus.addEventListener('click',()=>setFocused(!split.classList.contains('is-focused')));

  const doc=root.ownerDocument, win=doc.defaultView;
  const board=doc.createElement('aside');
  board.className='reader-quotes';board.setAttribute('aria-label','金句板块');
  board.innerHTML = `
    <header class="reader-quotes-heading">
      <h3>本文金句 <span data-quote-count>0 条</span></h3>
      <button type="button" data-quote-export>导出</button>
    </header>
    <div class="reader-quote-compose">
      <p class="reader-selection-preview">选中原文中的一句话</p>
      <button type="button" data-quote-add disabled>加入金句</button>
    </div>
    <p class="reader-quotes-status" role="status" aria-live="polite"></p>
    <div class="reader-quotes-list"></div>
    <footer class="reader-quotes-storage"></footer>`;
  split.append(board);
  const quoteList=board.querySelector('.reader-quotes-list'), status=board.querySelector('[role="status"]');
  const add=board.querySelector('[data-quote-add]');
  const preview=board.querySelector('.reader-selection-preview');
  const dateFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  const menu=doc.createElement('div');menu.className='reader-quote-menu';menu.hidden=true;menu.setAttribute('role','menu');
  menu.innerHTML='<button type="button" role="menuitem">加入金句</button>';doc.body.append(menu);
  const store = createReaderQuoteStore(win, root.dataset.featuredAuthorPanel);
  board.querySelector('.reader-quotes-storage').textContent = store.offline
    ? '离线模式：金句保存在当前浏览器，可导出备份。'
    : '金句保存在本机数据库，可导出当前文章的摘录。';
  let quotes = [], selectionText = '';
  const currentQuotes=()=>quotes.filter(q=>q.articleId===selected?.dataset.featuredId);
  async function transact(method, payload, message = '') {
    const article = selected?.dataset.featuredId;
    try {
      const saved = await store.transact(article, method, payload);
      if (selected?.dataset.featuredId !== article) return true;
      quotes = saved;
      renderQuotes();
      status.textContent = [message, store.warning].filter(Boolean).join(' ');
      return true;
    } catch (error) {
      if (selected?.dataset.featuredId !== article) return false;
      status.textContent = '金句' + (method === 'GET' ? '读取' : '保存') + '失败：' + error.message;
      return false;
    }
  }
  function renderQuotes(){
    const items=currentQuotes();quoteList.replaceChildren();
    board.querySelector('[data-quote-count]').textContent=items.length+' 条';
    board.querySelector('[data-quote-export]').disabled=!items.length;
    if(!items.length){const empty=doc.createElement('p');empty.className='reader-quotes-empty';empty.textContent='本文暂无摘录';quoteList.append(empty);}
    items.forEach(q=>{
      const item=doc.createElement('article');item.className='reader-quote';
      const text=doc.createElement('blockquote');text.textContent=q.text;
      const meta=doc.createElement('div');meta.className='reader-quote-meta';
      const time=doc.createElement('time');
      const created=new Date(q.createdAt);
      if(Number.isFinite(created.getTime())){
        time.dateTime=created.toISOString();
        time.textContent=dateFormat.format(created);
        time.title='摘录时间（北京时间）';
      }
      const actions=doc.createElement('div');actions.className='reader-quote-actions';
      const copy=doc.createElement('button');copy.type='button';copy.textContent='复制';
      copy.addEventListener('click',async()=>{try{await win.navigator.clipboard.writeText(q.text);status.textContent='已复制金句。';}catch{status.textContent='复制失败，请选中金句文字复制，或导出。';}});
      const remove=doc.createElement('button');remove.type='button';remove.textContent='移除';remove.setAttribute('aria-label','移除此条金句');
      remove.addEventListener('click',()=>void transact('DELETE', q.id, '已移除金句。'));
      actions.append(copy,remove);meta.append(time,actions);item.append(meta,text);quoteList.append(item);
    });
  }
  function readSelection(){
    const selection=win.getSelection();
    if(!selection||selection.isCollapsed||!selection.rangeCount||!body.contains(selection.anchorNode)||!body.contains(selection.focusNode))return '';
    return selection.toString().trim();
  }
  function closeMenu(){menu.hidden=true;}
  function showSelection(value){
    selectionText=value;
    add.disabled=!value||!selected;
    preview.textContent=value.length>180 ? value.slice(0,180)+'…' : value||'选中原文中的一句话';
  }
  function updateSelection(){
    if(!menu.hidden)return;
    showSelection(readSelection());
  }
  doc.addEventListener('selectionchange',updateSelection);
  body.addEventListener('contextmenu',event=>{
    selectionText=readSelection();
    if(!selectionText||!selected)return;
    event.preventDefault();menu.hidden=false;
    const rect=win.getSelection().getRangeAt(0).getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(event.clientX||rect.left,win.innerWidth-menu.offsetWidth-8))+'px';
    menu.style.top=Math.max(8,Math.min(event.clientY||rect.bottom,win.innerHeight-menu.offsetHeight-8))+'px';
    menu.querySelector('button').focus({preventScroll:true});
  });
  async function addQuote(){
    const text=selectionText;
    closeMenu();
    if(!text||!selected)return;
    if(store.offline && currentQuotes().some(q=>q.text===text)){status.textContent='这句话已加入金句。';return;}
    const q={id:win.crypto.randomUUID(),articleId:selected.dataset.featuredId,title:heading.textContent,text,
      publisher:selected.querySelector('.featured-meta span')?.textContent||'',
      sourceUrl:selected.querySelector('.featured-source')?.href||'',createdAt:new Date().toISOString()};
    await transact('POST', q, '已加入金句。');
  }
  // Keep the selected text while mouse focus moves to the action button.
  add.addEventListener('pointerdown',event=>event.preventDefault());
  add.addEventListener('click',addQuote);menu.querySelector('button').addEventListener('click',addQuote);
  doc.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))closeMenu();});
  doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&!menu.hidden){closeMenu();body.focus({preventScroll:true});}});
  doc.addEventListener('scroll',closeMenu,true);win.addEventListener('resize',closeMenu);
  board.querySelector('[data-quote-export]').addEventListener('click',()=>{
    const items=currentQuotes();if(!items.length)return;
    const content='# '+heading.textContent+' · 金句\n\n'+items.map(q=>q.text.split('\n').map(line=>'> '+line).join('\n')+'\n\n来源：'+q.title+'\n发布者：'+q.publisher+'\n链接：'+q.sourceUrl+'\n摘录时间：'+q.createdAt).join('\n\n---\n\n');
    const url=win.URL.createObjectURL(new win.Blob([content],{type:'text/markdown;charset=utf-8'}));
    const link=doc.createElement('a');link.href=url;link.download=heading.textContent.replace(/[\\/:*?"<>|]/g,'_')+' 金句.md';link.click();win.setTimeout(()=>win.URL.revokeObjectURL(url),1000);
  });

  let fontSize=17;
  reader.querySelectorAll('[data-reader-size]').forEach(button=>button.addEventListener('click',()=>{
    fontSize=Math.max(16,Math.min(21,parseFloat(root.ownerDocument.defaultView.getComputedStyle(body).fontSize)+Number(button.dataset.readerSize)));
    reader.style.setProperty('--reader-size',`${fontSize}px`);
    reader.querySelector('[data-reader-size="-1"]').disabled=fontSize===16;
    reader.querySelector('[data-reader-size="1"]').disabled=fontSize===21;
  }));
  let originalCards=[...root.querySelectorAll('.featured-card')].filter(card=>card.querySelector('[data-featured-original]'));
  const cards=()=>originalCards.filter(card=>card.isConnected&&!card.hidden&&!card.closest('[data-featured-undated]'));
  function select(card,interactive=false,tag=null){
    readingTag=!!tag;
    const previous=selected;
    selected=card||null;
    closeMenu();showSelection('');status.textContent='';renderQuotes();
    [...new Set([previous,card].filter(Boolean))].forEach(item=>{
      const active=!!card&&item.dataset.featuredId===card.dataset.featuredId;
      item.classList.toggle('is-reading',active);
      const title=item.querySelector('h3 a')||item.querySelector('a');
      if(title){if(active)title.setAttribute('aria-current','true');else title.removeAttribute('aria-current');}
      const button=item.querySelector('.featured-original-toggle');
      if(button){button.removeAttribute('aria-pressed');button.textContent='阅读原文';}
    });
    body.scrollTop=0;
    if(!card){heading.textContent='原文阅读';body.textContent='该月暂无可阅读的原帖。';return;}
    heading.textContent=card.querySelector('h3')?.textContent.trim()||'原文';
    const day=card.closest('.featured-day');
    if(day&&!tag)day.open=true;
    // Filtering the list must not parse and lay out an article nobody is reading.
    if(!interactive&&!split.classList.contains('is-focused')){body.replaceChildren();return;}
    try{
      const encoded=card.querySelector('[data-featured-original]').dataset.featuredOriginal;
      let text=new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
      if(tag){
        heading.textContent=tag.title;
        text=text.slice(tag.unit.start,tag.unit.end).trim() || '归档仅有标题，无单独正文。';
      }
      body.innerHTML=`<article class="reader-prose">${renderReaderText(text)}</article>`;
      if(tag)body.prepend(tag.controls);
    }catch{body.textContent='原文读取失败，请通过原帖链接查看。';}
    if(interactive){setFocused(true);heading.focus({preventScroll:true});void transact('GET');}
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
  const sync=()=>{if(readingTag)return;const visible=cards();if(!selected||!visible.includes(selected))select(visible[0]);};
  const reindex=()=>{
    const previous=selected;
    originalCards=[...root.querySelectorAll('.featured-card')].filter(card=>card.querySelector('[data-featured-original]'));
    // An open chapter keeps its source snapshot until the reader returns to the list.
    if(readingTag)return;
    const replacement=originalCards.find(card=>card.dataset.featuredId===previous?.dataset.featuredId);
    if(!replacement){
      if(split.classList.contains('is-focused'))setFocused(false);
      selected=null;
      return;
    }
    const sameBody=replacement.querySelector('[data-featured-original]').dataset.featuredOriginal===previous.querySelector('[data-featured-original]').dataset.featuredOriginal;
    const sameTitle=replacement.querySelector('h3')?.textContent===previous.querySelector('h3')?.textContent;
    // Keep the reader and quote board mounted: a list refresh must not lose selection or scroll.
    if(sameBody&&sameTitle){
      selected=replacement;
      replacement.classList.add('is-reading');
      replacement.querySelector('h3 a')?.setAttribute('aria-current','true');
    } else select(replacement);
    returnTarget=replacement.querySelector(returnTarget?.matches('.featured-original-toggle')?'.featured-original-toggle':'h3 a');
  };
  sync();
  async function allQuotes(){
    return {rows:await store.transact(null, 'GET'), warning:store.warning};
  }
  return {sync,reindex,allQuotes,
    readTag(card,tag){select(card,true,tag);},
    exitTag(){if(readingTag)setFocused(false);},
    get readingTag(){return readingTag;},
  };
}

export function initQuoteCollection(container, readers) {
  const button = container.querySelector('#open-quote-collection');
  const collection = container.querySelector('#quote-collection');
  const search = collection.querySelector('input');
  const status = collection.querySelector('[data-collection-status]');
  const count = collection.querySelector('[data-collection-count]');
  const list = collection.querySelector('[data-collection-items]');
  let rows = [], version = 0, ready = false, warning = '';

  function render() {
    if (!ready) return;
    const term = search.value.trim().toLocaleLowerCase();
    const matches = rows.filter(q => (q.text+' '+q.title).toLocaleLowerCase().includes(term));
    count.textContent = term ? matches.length+' / '+rows.length+' 条' : rows.length+' 条';
    status.textContent = [warning, matches.length ? '' : term ? '没有匹配的金句。' : '这位作者还没有金句。阅读文章时，选中文字即可加入。'].filter(Boolean).join(' ');
    const fragment = document.createDocumentFragment();
    for (const q of matches) {
      const article = document.createElement('article');
      article.className = 'reader-quote';
      const text = document.createElement('blockquote');
      text.textContent = q.text;
      const source = document.createElement('p');
      source.className = 'quote-collection-source';
      source.textContent = q.title;
      article.append(text);
      if (q.text.length > 220 || q.text.split('\n').length > 4) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'quote-expand';
        toggle.setAttribute('aria-expanded','false');
        toggle.textContent = '展开全文';
        toggle.addEventListener('click', () => {
          const open = toggle.getAttribute('aria-expanded') === 'false';
          toggle.setAttribute('aria-expanded',String(open));
          toggle.textContent = open ? '收起全文' : '展开全文';
        });
        article.append(toggle);
      }
      article.append(source);
      fragment.append(article);
    }
    list.replaceChildren(fragment);
  }

  async function refresh() {
    const request = ++version;
    if (collection.hidden) return;
    const active = readers.find(({panel}) => !panel.hidden);
    ready = false;
    list.replaceChildren();
    count.textContent = '';
    status.textContent = '正在读取金句…';
    try {
      const result = await active.reader.allQuotes();
      if (request !== version) return;
      rows = result.rows.slice().sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      warning = result.warning;
      ready = true;
      render();
    } catch {
      if (request === version) status.textContent = '金句读取失败，请重新打开金句摘录重试。';
    }
  }
  button.addEventListener('click', () => {
    collection.hidden = !collection.hidden;
    container.classList.toggle('show-quote-collection', !collection.hidden);
    button.setAttribute('aria-expanded', String(!collection.hidden));
    button.textContent = collection.hidden ? '金句摘录' : '返回文章';
    search.value = '';
    void refresh();
    if (!collection.hidden) search.focus({preventScroll:true});
  });
  search.addEventListener('input', render);
  return refresh;
}
