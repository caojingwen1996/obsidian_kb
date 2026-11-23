import test from 'node:test';
import assert from 'node:assert/strict';
import {renderReaderText} from '../src/featured-reader.mjs';
test('renders source headings, paragraphs, links and ordered lists',()=>{
 const html=renderReaderText('来源：[原视频](https://example.com/video)\n\n## 一、章节\n\n第一段。\n第二行。\n\n二、纯文本章节\n\n3. 第三项\n4. 第四项');
 assert.match(html,/<h4>一、章节<\/h4>/);assert.match(html,/<h4>二、纯文本章节<\/h4>/);
 assert.match(html,/<p>第一段。<br>第二行。<\/p>/);assert.match(html,/<ol start="3"><li>第三项<\/li><li>第四项<\/li><\/ol>/);
 assert.match(html,/rel="noopener noreferrer"/);
});
test('untrusted source cannot inject HTML or executable links',()=>{
 const html=renderReaderText('<img src=x onerror=alert(1)>\n\n[点击](javascript:alert(1))\n\n[链接](https://example.com/"onclick="bad)');
 assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));
 assert.match(html,/&lt;img/);assert.match(html,/&quot;/);
});
test('code and text are escaped, unmatched code fence preserves content',()=>{
 assert.match(renderReaderText('**强调** `a < b`'),/<strong>强调<\/strong> <code>a &lt; b<\/code>/);
 assert.equal(renderReaderText('```\n<raw>'),'<pre><code>&lt;raw&gt;</code></pre>');
});
