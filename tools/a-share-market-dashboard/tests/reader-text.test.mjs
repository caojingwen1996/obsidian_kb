import test from 'node:test';
import assert from 'node:assert/strict';
import {renderReaderText, normalizeReaderSource} from '../src/featured-reader.mjs';
test('renders source headings, paragraphs, links and ordered lists',()=>{
 const html=renderReaderText('来源：[原视频](https://example.com/video)\n\n## 一、章节\n\n第一段。\n第二行。\n\n二、纯文本章节\n\n3. 第三项\n4. 第四项');
 assert.match(html,/<h4>一、章节<\/h4>/);assert.match(html,/<h4>二、纯文本章节<\/h4>/);
 assert.match(html,/<p>第一段。<br>第二行。<\/p>/);assert.match(html,/<ol start="3"><li>第三项<\/li><li>第四项<\/li><\/ol>/);
 assert.match(html,/rel="noopener noreferrer"/);
});
test('untrusted source cannot inject HTML or executable links',()=>{
 const html=renderReaderText('<img src=x onerror=alert(1)>\n\n[点击](javascript:alert(1))\n\n[链接](https://example.com/"onclick="bad)');
 assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));
 assert.ok(!html.includes('onerror'));assert.match(html,/&quot;/);
});
test('code and text are escaped, unmatched code fence preserves content',()=>{
 assert.match(renderReaderText('**强调** `a < b`'),/<strong>强调<\/strong> <code>a &lt; b<\/code>/);
 assert.equal(renderReaderText('```\n<raw>'),'<pre><code>&lt;raw&gt;</code></pre>');
});

test('Xueqiu HTML displays line breaks, stock links and emoji labels without raw tags', () => {
 const source = '第一行<br/>第二行<br />投机。<img src="//assets.imedao.com/face.png" title="[摊手]" alt="[摊手]" height="24" / /><br>关注<a href="https://xueqiu.com/S/SH600715?x=1&amp;y=2" class="xq_stock">文投控股</a>。';
 const html = renderReaderText(source);
 assert.match(html, /第一行<br>第二行<br>投机。\[摊手\]<br>关注<a href="https:\/\/xueqiu.com\/S\/SH600715\?x=1&amp;y=2"/);
 assert.match(html, />文投控股<\/a>/);
 assert.doesNotMatch(html, /&lt;(?:br|img|a)|assets.imedao|height=/);
 assert.equal(normalizeReaderSource(source, {links:false}), '第一行\n第二行\n投机。[摊手]\n关注文投控股。');
});
test('HTML normalization removes active content and handles paragraphs and entities', () => {
 const html = renderReaderText('<p>一&nbsp;&amp;&#20013;</p><div>二</div><script>alert(1)</script><a href="javascript:alert(1)">文字</a><img alt="[笑]" onerror="alert(1)">');
 assert.match(html, /<p>一 &amp;中<\/p><p>二<\/p>/);
 assert.doesNotMatch(html, /script|javascript|onerror|alert\(1\)/);
 assert.match(html, /文字\[笑\]/);
 assert.equal(renderReaderText('```\n<br/>\n```'), '<pre><code>&lt;br/&gt;</code></pre>');
 assert.equal(renderReaderText('`<img>`'), '<p><code>&lt;img&gt;</code></p>');
 assert.doesNotThrow(()=>renderReaderText('&#999999999;'));
});
