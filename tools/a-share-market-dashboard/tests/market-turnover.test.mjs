import test from 'node:test';
import assert from 'node:assert/strict';
import { marketTurnoverRanking, marketTurnoverRequestError, parseMarketTurnover, renderMarketTurnoverCard } from '../src/app.mjs';

const payload = {
  scope: '沪深股票', unit: '亿元', startDate: '2025-09-04', today: '2026-09-04',
  points: [{ date: '2026-09-03', amount: 17606.91 }, { date: '2025-09-04', amount: 22000 }],
};

test('turnover displays the actionable API error and escapes it in the card', () => {
  const error = marketTurnoverRequestError({ source: 'tushare-token', error: '请设置 TUSHARE_TOKEN <提示>' }, 503);
  assert.equal(error, '请设置 TUSHARE_TOKEN <提示>');
  assert.match(renderMarketTurnoverCard({ status: 'missing', error }), /TUSHARE_TOKEN &lt;提示&gt;/);
  for (const missing of [null, {}, { error: '' }, { error: '  ' }, { error: 1 }]) {
    assert.equal(marketTurnoverRequestError(missing, 502), '成交额加载失败：HTTP 502');
  }
});

test('turnover validates units, scope, dates and positive values before sorting', () => {
  const data = parseMarketTurnover({ ...payload, points: [...payload.points,
    { date: '2025-09-03', amount: 90000 }, { date: '2026-09-05', amount: 90000 },
    { date: '2026-02-30', amount: 90000 }, { date: '2026-09-02', amount: null },
    { date: '2026-09-02', amount: 0 }, { date: '2026-09-02', amount: Infinity },
  ] });
  assert.deepEqual(data.points.map(p => p.date), ['2025-09-04', '2026-09-03']);
  assert.throws(() => parseMarketTurnover({ ...payload, unit: '千元' }));
  assert.throws(() => parseMarketTurnover({ ...payload, scope: '中证全指' }));
  assert.throws(() => parseMarketTurnover({ ...payload, points: [] }));
});

test('turnover displays the latest completed trading day with its curve and extrema', () => {
  const html = renderMarketTurnoverCard({ status: 'latest', data: parseMarketTurnover(payload) });
  assert.match(html, /最近交易日成交额 · 2026-09-03<\/small><strong>17,606.91/);
  assert.match(html, /截至前一天 · 已发布日度统计/);
  assert.doesNotMatch(html, /今日成交额|待更新|日度数据尚未发布/);
  assert.match(html, /近一年最高<\/small><strong>22,000/);
  assert.match(html, /近一年最低<\/small><strong>17,606.91/);
  assert.match(html, /<svg/);
  assert.match(html, /type="range" min="0" max="1"/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test('turnover excludes even published current-day values from the headline, curve, slider and extrema', () => {
  const data = parseMarketTurnover({ ...payload, points: [...payload.points, { date: payload.today, amount: 99999 }] });
  assert.equal(data.points.length, 2);
  const html = renderMarketTurnoverCard({ status: 'latest', data });
  assert.match(html, /最近交易日成交额 · 2026-09-03<\/small><strong>17,606.91/);
  assert.match(html, /近一年最高<\/small><strong>22,000/);
  assert.match(html, /type="range" min="0" max="1" value="1"/);
  assert.doesNotMatch(html, /2026-09-04|99,999/);
  assert.throws(() => parseMarketTurnover({ ...payload, points: [{ date: payload.today, amount: 99999 }] }), /截至前一天暂无有效/);
});

test('turnover falls back to Friday on a weekend and handles a one-point chart', () => {
  const data = parseMarketTurnover({ ...payload, today: '2026-09-06', points: [{ date: '2026-09-04', amount: 12345.67 }] });
  const html = renderMarketTurnoverCard({ status: 'latest', data });
  assert.match(html, /最近交易日成交额 · 2026-09-04<\/small><strong>12,345.67/);
  assert.match(html, /已发布日度统计/);
  assert.match(html, /type="range" min="0" max="0" value="0"/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test('turnover loading, missing and failed-refresh states disclose gaps', () => {
  assert.match(renderMarketTurnoverCard(), /正在加载/);
  assert.match(renderMarketTurnoverCard({ status: 'missing', error: '<timeout>' }), /&lt;timeout&gt;/);
  const html = renderMarketTurnoverCard({ status: 'missing', error: 'HTTP 502', data: { ...parseMarketTurnover(payload), incompleteDays: 2 } });
  assert.match(html, /2 日缺少单边数据，已排除/);
  assert.match(html, /刷新失败，保留上次结果：HTTP 502/);
});

test('turnover card lives only in the liquidity daily report', async () => {
  const {readFile}=await import('node:fs/promises');
  const html=await readFile(new URL('../src/index.html',import.meta.url),'utf8');
  assert.equal((html.match(/id="market-turnover-card"/g)||[]).length,1);
  const section=html.slice(html.indexOf('<section class="view liquidity-page"'),html.indexOf('</section>',html.indexOf('<section class="view liquidity-page"')));
  assert.match(section,/id="market-turnover-card"/);
  assert.ok(section.indexOf('market-turnover-card')<section.indexOf('liquidity-content'));
});


test('ranking uses a shared date window, competition ranks and newest-first tie order', () => {
 const data={points:[{date:'2025-11-30',amount:5},{date:'2026-08-30',amount:10},{date:'2026-08-31',amount:20},{date:'2026-10-01',amount:20},{date:'2026-11-30',amount:40}]};
 const asc=marketTurnoverRanking(data,{months:3});
 assert.deepEqual(asc.points.map(p=>p.date),['2026-08-31','2026-10-01','2026-11-30']);
 assert.deepEqual(asc.ranked.map(p=>[p.date,p.rank]),[['2026-10-01',1],['2026-08-31',1],['2026-11-30',3]]);
 assert.deepEqual(marketTurnoverRanking(data,{months:3,order:'desc'}).ranked.map(p=>p.rank),[1,2,2]);
 assert.equal(data.points[0].date,'2025-11-30');
 assert.equal(marketTurnoverRanking({points:[{date:'2026-02-28',amount:1},{date:'2026-05-31',amount:2}]},{months:3}).points.length,1);
});

test('ranking limits initial rows, expands all and renders selected range consistently',()=>{
 const data=parseMarketTurnover({...payload,points:Array.from({length:20},(_,i)=>({date:`2026-08-${String(i+1).padStart(2,'0')}`,amount:10000+i}))});
 const first=renderMarketTurnoverCard({status:'latest',data},{order:'desc',months:3});
 assert.equal((first.match(/data-turnover-row=/g)||[]).length,10);
 assert.match(first,/aria-sort="descending"/);assert.match(first,/近三个月最高/);
 assert.equal((renderMarketTurnoverCard({status:'latest',data},{expanded:true}).match(/data-turnover-row=/g)||[]).length,20);
 assert.match(renderMarketTurnoverCard({status:'missing',data,error:'offline'}),/role="status">刷新失败/);
});
