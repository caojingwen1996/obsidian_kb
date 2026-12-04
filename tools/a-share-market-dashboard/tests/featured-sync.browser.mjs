import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
assert.ok(executablePath&&!executablePath.includes('/Google Chrome.app/'));
const temporary=await mkdtemp(join(tmpdir(),'featured-browser-'));
const artifact=join(temporary,'tools/dashboard/dashboard.html');
const bbxm=join(temporary,'sources/automations/BBXM每日汇总/2026/11');
const laomu=join(temporary,'sources/automations/老木匠每日汇总');
await Promise.all([mkdir(join(temporary,'tools/dashboard'),{recursive:true}),mkdir(bbxm,{recursive:true}),mkdir(laomu,{recursive:true})]);
await copyFile(new URL('../a-share-market-dashboard.html',import.meta.url),artifact);
const hash=()=>readFile(artifact).then(content=>createHash('sha256').update(content).digest('hex'));
const before=await hash();
const post=(title,body='用于同步测试的归档正文。',tag='产业')=>`标题：${title}\n发布时间：2026-11-26 10:00\n标签：${tag}\n正文：\n${body}`;
await writeFile(join(bbxm,'2026-11-26_100000_旧文章.md'),post('同步测试旧文章',Array.from({length:60},(_,i)=>`正文段落${i}：保留阅读位置和金句。`).join('\n\n')),'utf8');
await writeFile(join(laomu,'2026-11-26_100000_旧文章.md'),post('老木匠已有文章'),'utf8');
const server=spawn(process.env.PYTHON||'python3',['-u','-c',
  'import sys; from scripts.local_proxy import create_server; s=create_server(port=0,dashboard_path=sys.argv[1]); print("PORT="+str(s.server_address[1]),flush=True); s.serve_forever()',artifact],
  {cwd:new URL('../',import.meta.url),stdio:['ignore','pipe','pipe']});
let browser;
try {
  const port=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('Test service did not start')),10000);
    server.stdout.on('data',chunk=>{const match=String(chunk).match(/PORT=(\d+)/);if(match){clearTimeout(timeout);resolve(Number(match[1]));}});
    server.once('exit',code=>{clearTimeout(timeout);reject(new Error(`Service exited ${code}`));});
  });
  browser=await chromium.launch({headless:true,executablePath});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='127.0.0.1'&&(!url.pathname.startsWith('/api/')||url.pathname==='/api/featured-posts'||url.pathname==='/api/featured-post'||url.pathname.startsWith('/api/reader-quotes')))return route.continue();
    return route.fulfill({status:503,json:{error:'test blocked'}});
  });
  await page.goto(`http://127.0.0.1:${port}`);
  await page.locator('#startup-enter').click({timeout:45000});
  const enter=()=>page.locator('[data-view="featured-digest"]').click();
  const waitSync=()=>page.waitForFunction(()=>document.getElementById('featured-sync-status').textContent.startsWith('已同步'));
  await enter();await waitSync();
  const root=page.locator('#featured-author-bbxm'),calendar=page.locator('[data-featured-calendar]');
  assert.equal(await root.locator('.featured-card').count(),1);
  await page.locator('[data-featured-filter="industry"]').click();
  await calendar.locator('[data-featured-month="2026-10"]').click();
  await writeFile(join(bbxm,'2026-11-26_110000_新增.md'),post('无需构建的新文章'),'utf8');
  await writeFile(join(bbxm,'2026-11-26_summary.md'),'# 2026-11-26 短文原文合集\n\n## 12:00 新短文\n\n合集完整内容','utf8');
  await page.locator('#refresh-featured-posts').click();await waitSync();
  assert.equal(await root.locator('.featured-card').count(),3);
  assert.equal(await root.getAttribute('data-featured-month'),'2026-10');
  assert.equal(await page.locator('[data-featured-filter="industry"]').getAttribute('aria-pressed'),'true');
  assert.equal(await root.locator('.featured-empty-results').isVisible(),true);
  await calendar.locator('[data-featured-month="2026-11"]').click();
  assert.equal(await calendar.locator('[data-featured-month="2026-11"] span').innerText(),'3篇');
  const old=root.getByRole('link',{name:'同步测试旧文章',exact:true});
  const articleId=await old.locator('xpath=ancestor::article').getAttribute('data-featured-id');
  const legacy={id:'1c72321a-50b2-48e8-ab69-da623c1a593d',articleId,title:'同步测试旧文章',text:'旧浏览器的摘录',createdAt:'2026-11-20T03:00:00.000Z'};
  await page.evaluate(q=>localStorage.setItem('daily-reader-quotes-v1:bbxm',JSON.stringify([q])),legacy);
  await old.click();
  const reader=root.locator('.featured-reader'),board=root.locator('.reader-quotes');
  await board.getByText(legacy.text,{exact:true}).waitFor();
  await board.getByRole('button',{name:'移除此条金句'}).click();
  await board.locator('blockquote').waitFor({state:'detached'});
  await reader.locator('.reader-prose p').first().evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));
  });
  await board.locator('[data-quote-add]').click();
  await board.locator('blockquote').waitFor();
  const second=await browser.newContext();
  try {
    const shared=await second.request.get('http://127.0.0.1:'+port+'/api/reader-quotes?author=bbxm&article='+encodeURIComponent(articleId));
    assert.equal(shared.status(),200);
    const {quotes}=await shared.json();
    assert.equal(quotes.length,1);
    assert.equal(quotes[0].text,await board.locator('blockquote').innerText());
  } finally {await second.close();}
  assert.equal(await board.locator('blockquote').count(),1);
  await page.evaluate(()=>scrollTo(0,650));
  const scroll=await page.evaluate(()=>scrollY);
  await reader.evaluate(el=>{window.keptFeaturedReader=el;window.keptFeaturedBody=el.querySelector('.reader-prose');});
  await writeFile(join(bbxm,'2026-11-26_130000_再新增.md'),post('进入时新归档'),'utf8');
  await page.locator('[data-view="market-summary"]').click();await enter();await waitSync();
  assert.equal(await root.locator('.featured-card').count(),4);
  assert.equal(await reader.evaluate(el=>el===window.keptFeaturedReader&&el.querySelector('.reader-prose')===window.keptFeaturedBody),true);
  assert.equal(await board.locator('blockquote').count(),1);
  assert.equal(await reader.isVisible(),true);
  // Refresh preserves the current article; returning maps focus to its newly scanned list node.
  assert.ok(Math.abs((await page.evaluate(()=>scrollY))-scroll)<3);
  await reader.locator('[data-reader-focus]').click();
  assert.equal(await old.evaluate(el=>document.activeElement===el),true);
  assert.equal(await root.locator('.reader-quotes').count(),1);
  const library=page.locator('#quote-collection'), toggle=page.locator('#open-quote-collection');
  const search=library.getByRole('searchbox');
  await toggle.click();
  await library.locator('blockquote').waitFor();
  assert.equal(await library.locator('blockquote').innerText(),await board.locator('blockquote').textContent());
  await library.getByRole('button',{name:'展开全文'}).click();
  await library.getByRole('button',{name:'收起全文'}).click();
  await search.fill('没有这个摘录');
  await library.getByText('没有匹配的金句。').waitFor();
  await search.fill('同步测试旧文章');
  assert.equal(await library.locator('blockquote').count(),1);
  await page.locator('#featured-tab-laomujiang').click();
  await search.fill('');
  await library.getByText(/这位作者还没有金句/).waitFor();
  await page.locator('#featured-tab-bbxm').click();
  await library.locator('blockquote').waitFor();
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    await library.screenshot({path:new URL('../.impeccable/review/featured-reader/library-'+width+'.png',import.meta.url).pathname});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  await page.setViewportSize({width:1440,height:1000});
  await toggle.click();
  assert.equal(await library.isVisible(),false);
  assert.equal(await page.locator('[data-featured-filter="industry"]').getAttribute('aria-pressed'),'true');

  await page.locator('#featured-tab-laomujiang').click();
  await writeFile(join(laomu,'2026-11-26_120000_新文章.md'),post('老木匠新归档'),'utf8');
  await page.locator('#refresh-featured-posts').click();await waitSync();
  assert.equal(await page.locator('#featured-tab-laomujiang').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#featured-author-laomujiang .featured-card').count(),2);
  assert.equal(await calendar.locator('[data-featured-month="2026-11"] span').innerText(),'2篇');
  await page.locator('#featured-tab-bbxm').click();
  await page.locator('[data-featured-filter="all"]').click();
  await root.locator('.featured-summary-card h3 a').click();
  assert.match(await reader.innerText(),/合集完整内容/);
  await reader.locator('[data-reader-focus]').click();
  // Newly inserted cards retain the existing delete action (only temporary fixture files are deleted).
  const newest=root.locator('.featured-card').filter({has:page.getByRole('link',{name:'进入时新归档',exact:true})});
  page.once('dialog',dialog=>dialog.accept());
  await newest.locator('.featured-delete').click();
  await newest.waitFor({state:'hidden'});
  const out=new URL('../.impeccable/review/featured-sync/',import.meta.url);await mkdir(out,{recursive:true});
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:1000});
    await page.locator('.featured-overview').scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:new URL(`list-${width}.png`,out).pathname});
  }
  const fail=route=>route.fulfill({status:503,json:{error:'test unavailable'}});
  await page.route('**/api/featured-posts',fail);
  await page.locator('#refresh-featured-posts').click();
  await page.waitForFunction(()=>document.getElementById('featured-sync-status').textContent.includes('同步失败'));
  assert.equal(await root.locator('.featured-card').count(),4);
  assert.equal(await page.locator('#refresh-featured-posts').isEnabled(),true);
  await page.unroute('**/api/featured-posts',fail);
  await page.locator('#refresh-featured-posts').click();await waitSync();
  assert.equal(await root.locator('.featured-card').count(),3);
  assert.equal(await hash(),before,'article synchronization never writes or rebuilds the HTML');
  assert.deepEqual(errors,[]);
  console.log('Live disk additions + entry/refresh, both authors, month/filter, reader/quotes/focus, summary/delete, failure/retry, unchanged HTML and desktop/mobile passed.');
} finally {
  if(browser)await browser.close();
  server.kill('SIGTERM');
  if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>server.once('exit',resolve));
  await rm(temporary,{recursive:true,force:true});
}
