import { loadInvestmentFile } from './qqq-investment-config.mjs';
import { qqqReboundPrice } from './dividend-price-rsi.mjs';
import { initNdxTemperature } from './qqq-temperature.mjs';
import { initQqqStrategyDetails } from './qqq-strategy-details.mjs';

const QQQ_FIB_LEVELS = [
  { ratio: .382, title: '反弹观察', condition: '38.2% 回撤位 + MACD 金叉', action: '价格回到回撤位附近，并出现 MACD 金叉后，考虑首批试探加仓。', note: '可能反弹信号', tone: 'rebound' },
  { ratio: .618, title: '支撑加仓', condition: '61.8% 回撤位 + MA200', action: '回撤位与 MA200 重合或接近，观察支撑确认后，再分批加仓。', note: '强支撑候选区域', tone: 'support' },
  { ratio: .786, title: '深回撤低吸', condition: '78.6% 回撤位 + RSI(6) < 40', action: '价格到达深回撤位，且 RSI(6) 严格低于 40 时，考虑预留资金低吸。', note: '低吸观察机会', tone: 'deep' },
];

export function qqqFibonacciPrices(low, high, direction = 'up', levels = QQQ_FIB_LEVELS) {
  if (String(low).trim() === '' || String(high).trim() === '') return null;
  const l = Number(low), h = Number(high);
  if (!Number.isFinite(l) || !Number.isFinite(h) || l <= 0 || h <= l) return null;
  if (direction === 'down') {
    return levels.map(level => ({ ...level, price: qqqReboundPrice(l, h, level.ratio) })).reverse();
  }
  return levels.map(level => ({ ...level, price: h - (h - l) * level.ratio }));
}

function qqqFibPoints(value) {
  return Number.isFinite(value)
    ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' 点'
    : '—';
}

function qqqFibAnchor(label, row, formatPrice) {
  return `<div><dt>${label}</dt><dd>${formatPrice(row?.close)}</dd>${row?.date ? `<dd class="qqq-fib-date">${qqqRetracementEscape(row.date)}</dd>` : ''}</div>`;
}

function qqqFibPosition(close, high, low, down, levels) {
  if (!Number.isFinite(close)) return null;
  const ratio = (down ? close - low : high - close) / (high - low);
  const top = (high - close) / (high - low);
  const percent = value => Number((value * 100).toFixed(1)) + '%';
  if (close > high || close < low) {
    return {ratio, top, zone: close > high ? '已高于波段高点' : '已低于波段低点'};
  }
  const exact = levels.find(level => Math.abs(level.ratio - ratio) < 1e-10);
  if (exact) return {ratio, top, next: exact.ratio, zone: `位于 ${percent(exact.ratio)} 水平线`};
  const ordered = down ? [...levels].reverse() : levels;
  const i = ordered.findIndex(level => level.ratio > ratio);
  const lower = ordered[i - 1].ratio, upper = ordered[i].ratio;
  return {ratio, top, next:upper, lower, upper, zone:`${percent(lower)}–${percent(upper)} 区间`};
}

function renderQqqFibChart({high, low, down, levels, rows, current, manual, formatPrice, showDecline}) {
  const start = down ? high : low, turn = down ? low : high;
  // Manual price anchors have no dates. Keep the actual recent closes on a dated axis.
  const history = manual ? rows.slice(-60) : rows.filter(row => row.date >= start.date);
  const turnIndex = manual ? -1 : history.findIndex(row => row.date === turn.date);
  const x = i => history.length > 1 ? 2 + 94 * i / (history.length - 1) : 96;
  const top = price => (high.close - price) / (high.close - low.close);
  const coordinates = history.map((row, i) => {
    const y = Math.max(-10000, Math.min(10000, top(row.close) * 100));
    return x(i).toFixed(3) + ',' + y.toFixed(3);
  });
  const line = (points, tone) => points.length > 1
    ? `<polyline class="qqq-fib-path is-${tone}" points="${points.join(' ')}" vector-effect="non-scaling-stroke"/>` : '';
  const trace = turnIndex < 0 ? line(coordinates, 'history')
    : line(coordinates.slice(0,turnIndex + 1), down ? 'fall' : 'rise')
      + line(coordinates.slice(turnIndex), down ? 'rise' : 'fall');
  const position = qqqFibPosition(current?.close, high.close, low.close, down, levels);
  const topPct = ratio => Number(((down ? 1 - ratio : ratio) * 100).toFixed(1));
  const attribute = down ? 'data-fib-resistance' : 'data-fib-price';
  const declineLabel = price => {
    if (!showDecline) return '';
    const decline = qqqDeclineFromHigh(high.close, price);
    return decline === null ? '' : `<small class="qqq-fib-decline">距高点跌幅 ${decline.toFixed(2)}%</small>`;
  };
  const lines = levels.map(({ratio, price, title, meaning}) => {
    const label = Number((ratio * 100).toFixed(1)) + '%';
    const annotation = !down && meaning
      ? `<small class="qqq-fib-annotation"><b>${title}</b>，${meaning}。</small>` : '';
    return `<div class="qqq-fib-level${position?.next === ratio ? ' is-next' : ''}" style="--level:${topPct(ratio)}%">
      <span>${label}</span><strong ${attribute}="${ratio}">${formatPrice(price)}</strong>${declineLabel(price)}${annotation}</div>`;
  }).join('');
  const band = position?.lower !== undefined
    ? `<div class="qqq-fib-band" style="top:${Math.min(topPct(position.lower),topPct(position.upper))}%;height:${Math.abs(topPct(position.upper)-topPct(position.lower))}%"></div>` : '';
  const turnMark = turnIndex >= 0 && turnIndex < history.length - 1
    ? `<i class="qqq-fib-pivot" style="left:${x(turnIndex)}%;top:${down ? 100 : 0}%" aria-hidden="true"></i>
      <span class="qqq-fib-pivot-label ${down ? 'at-low' : ''}" style="left:clamp(23px,${x(turnIndex)}%,calc(100% - 23px))">${down ? '波段低点' : '波段高点'}</span>` : '';
  const marker = position ? `<span class="qqq-fib-now ${position.top > .88 ? 'above' : ''}" style="top:${Math.max(0, Math.min(1, position.top)) * 100}%;left:96%" aria-hidden="true"><b>${position.top < 0 ? '↑ 图外' : position.top > 1 ? '↓ 图外' : '当前'}</b></span>` : '';
  const action = down ? '反弹' : '回撤';
  const reading = position
    ? `<div class="qqq-fib-reading"><div><small>${current.date} 收盘</small><strong>${formatPrice(current.close)}</strong></div>
      <div><b>${action} ${(position.ratio * 100).toFixed(2)}%</b><span>${position.zone}</span>${declineLabel(current.close)}</div></div>`
    : '<p role="status" class="qqq-fib-empty">尚无指数收盘，当前位置待更新。</p>';
  return `${reading}<figure class="qqq-fib-figure" aria-label="${action}水平线与收盘走势">
    <div class="qqq-fib-scale">
      <div class="qqq-fib-plot" aria-hidden="true">${band}</div>${lines}
      <div class="qqq-fib-plot qqq-fib-trace" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">${trace}</svg>${turnMark}${marker}</div>
    </div>
    ${history.length ? `<figcaption><span>${history[0].date}</span><span>${history.at(-1).date}</span></figcaption>` : ''}
  </figure>`;
}

function renderQqqFibCard({ direction, high, low, description, empty, wave }, manual, { namespace = 'qqq', formatPrice = qqqFibPoints, editable = true } = {}) {
  if (manual) {
    high = { close: manual.high };
    low = { close: manual.low };
  }
  const levels = qqqFibonacciPrices(low?.close, high?.close, direction, QQQ_RETRACEMENT_LEVELS);
  const down = direction === 'down';
  const title = down ? '下跌趋势 · 斐波那契反弹线' : '上涨趋势 · 斐波那契回撤线';
  const highLabel = '波段高点 H';
  const lowLabel = down ? '后续低点 L' : '起涨低点 L';
  const start = down ? qqqFibAnchor(highLabel, high, formatPrice) : qqqFibAnchor(lowLabel, low, formatPrice);
  const end = down ? qqqFibAnchor(lowLabel, low, formatPrice) : qqqFibAnchor(highLabel, high, formatPrice);
  return `<section class="qqq-fib-card" data-fib-direction="${direction}" aria-labelledby="${namespace}-fib-${direction}-title">
    ${namespace === 'qqq' ? '<small class="qqq-fib-instrument">纳斯达克100指数 · NDX</small>' : ''}
    <div class="qqq-fib-card-head"><h4 id="${namespace}-fib-${direction}-title">${title}</h4>${editable ? `<button class="button-secondary" type="button" aria-haspopup="dialog" data-fib-edit="${direction}" data-high="${high?.close ?? ''}" data-low="${low?.close ?? ''}">调整波段</button>` : ''}</div>
    ${levels ? renderQqqFibChart({high, low, down, levels, rows:wave.rows ?? [], current:wave.current, manual, formatPrice, showDecline:!down && namespace === 'qqq'})
      : `<p class="qqq-fib-empty" role="status">${qqqRetracementEscape(empty)}</p>`}
    <p class="qqq-fib-intro">${manual ? '手动波段 · 已保存在当前浏览器' : description}</p>
    <dl class="qqq-fib-anchors">${start}${end}</dl>
  </section>`;
}

// A lower subsequent close confirms the peak; an ongoing rise cannot replace the last completed swing.
export function qqqPreviousUpswing({ rows = [], current }) {
  if (!current) return {};
  const start = qqqYearStart(current.date);
  let priorLow, low, high;
  for (let i = 0; i < rows.length - 1; i++) {
    const row = rows[i];
    if (row.date < start) continue;
    if (priorLow && priorLow.close < row.close && rows[i + 1].close < row.close
        && (!high || row.close >= high.close)) {
      low = priorLow;
      high = row;
    }
    if (!priorLow || row.close < priorLow.close) priorLow = row;
  }
  return { low, high };
}

function renderFibonacciCards(wave, manual, options = {}) {
  const down = qqqDowntrendFromWave(wave);
  const up = qqqPreviousUpswing(wave);
  return {
    down: renderQqqFibCard({ wave, direction: 'down', high: down.high, low: down.low,
        description: '最近下跌波段',
        empty: down.high ? '等待高点之后出现更低收盘，再计算反弹阻力。' : '等待读取日收盘数据。' }, manual.down, options),
    up: renderQqqFibCard({ wave, direction: 'up', high: up.high, low: up.low,
        description: '上一轮已完成的上涨波段',
        empty: wave.current ? (options.editable === false ? '尚无已完成的上涨波段。' : '尚无完整的上一轮上涨波段，可手动设置高低点。') : '等待读取日收盘数据。' }, manual.up, options)
  };
}

export function renderEtfFibonacciPlan(history, code, asOf, name, status) {
  const wave = calculateQqqRetracement(history, {}, asOf);
  const formatPrice = value => Number.isFinite(value) ? value.toFixed(3) + ' 元' : '—';
  const cards = renderFibonacciCards(wave, {}, { namespace: `etf-${code}`, editable: false, formatPrice });
  return `<section class="etf-fib-plan" aria-labelledby="etf-${code}-fib-title">
    <h3 id="etf-${code}-fib-title">${qqqRetracementEscape(name)} <small>${code}</small></h3>
    ${status ? `<p class="dividend-bollinger-note is-error" role="status">${qqqRetracementEscape(status)}</p>` : ''}
    <div class="qqq-fib-cards">${cards.down}${cards.up}</div>
  </section>`;
}

export function renderQqqFibonacciPlan(wave = {}, sourceStatus = '', manual = {}, envelope = {}, ndx = {}) {
  const cards = renderFibonacciCards(wave, manual);
  return `${renderQqqRetracement(envelope, { ...ndx, error: sourceStatus }, wave, cards)}
    <details class="qqq-fib-notes"><summary>波段口径与加仓确认条件</summary>
      <p>按 NDX 收盘日线回看一年。下跌波段从最高收盘 H 到其后的最低收盘 L，反弹阻力位 = L ＋（H − L）× 反弹比例。</p>
      <p>上涨卡取近一年已出现后续收低的最高收盘作 H，取 H 之前的最低收盘作 L。回撤支撑位 = H −（H − L）× 回撤比例。手动设置时，刻度使用该卡保存的两个点位，走势显示最近 60 个交易日的可用收盘。图中位置按波段价差计算。</p>
      <ol class="qqq-fib-rules">${QQQ_FIB_LEVELS.map(level => `<li><div class="qqq-fib-rule-head"><h4>${level.title}</h4></div><p class="qqq-fib-condition">${level.condition}</p><p>${level.action}</p><small>计划状态：待人工确认 · 金额待设定</small></li>`).join('')}</ol>
    </details>`;
}

export const QQQ_RETRACEMENT_LEVELS = [
  { ratio: 0, title: '高点' },
  { ratio: .236, title: '轻度回撤', meaning: '表明市场较为强势' },
  { ratio: .382, title: '常见回撤位', meaning: '趋势可能继续', detail: '回撤至此并出现 MACD 金叉时，作为可能反弹信号。' },
  { ratio: .5, title: '心理支撑位', meaning: '非严格斐波那契数值，但市场普遍认可' },
  { ratio: .618, title: '黄金分割位', meaning: '强支撑或阻力区', detail: '回撤位与 MA200 均线重合或接近时，作为强支撑区域观察。' },
  { ratio: .786, title: '深度回撤', meaning: '若失守则可能趋势反转', detail: '回撤至此且 RSI 超卖时，作为低吸机会观察。' },
  { ratio: 1, title: '上涨起点' },
];
const qqqRetracementEscape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function qqqYearStart(date) {
  const start = new Date(`${date}T00:00:00Z`);
  start.setUTCFullYear(start.getUTCFullYear() - 1);
  return start.toISOString().slice(0, 10);
}

export function calculateQqqRetracement(history, selection = {}, now = new Date()) {
  const clock = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(now);
  const today=clock.slice(0,10), hour=Number(clock.slice(-2));
  const rows=[...new Map((history ?? []).filter(row=>/^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.close) && row.close>0 && (row.date<today || row.date===today && hour>=15)).map(row=>[row.date,row])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const current=rows.at(-1);
  if(!current) return {error:'暂无有效收盘行情。',rows};
  const start = qqqYearStart(current.date);
  const recent=rows.filter(row=>row.date>=start);
  const high=recent.reduce((best,row)=>!best || row.close>=best.close?row:best,null);
  const low=recent.filter(row=>row.date<high.date).reduce((best,row)=>!best || row.close<best.close?row:best,null);
  if(!low || !high || low.close>=high.close) return {error:'近一年最高点之前没有有效上涨起点，暂不能计算回撤价位。',rows,current,low,high};
  const levels=QQQ_RETRACEMENT_LEVELS.map(({ratio,title,meaning,detail = ''})=>{
    const note = meaning ? `${title}，${meaning}。${detail}` : title;
    const price=high.close-(high.close-low.close)*ratio;
    return {ratio,note,price,status:Math.abs(current.close-price)<1e-9?'位于该价位':current.close<price?'低于该价位':'高于该价位'};
  });
  return {rows,current,low,high,levels};
}
export function calculateQqqDowntrend(history, now = new Date()) {
  return qqqDowntrendFromWave(calculateQqqRetracement(history, {}, now));
}

function qqqDowntrendFromWave({rows = [], high, current}) {
  const low=high ? rows.filter(row=>row.date>high.date).reduce((best,row)=>!best || row.close<best.close?row:best,null) : null;
  if(!high || !low || low.close>=high.close) return {error:'最高点之后尚无有效下跌波段，暂不能计算反弹阻力位。',high,low,current};
  const notes={0:'波段最低点，反弹测算起点。',0.236:'轻度反弹，观察弱势是否延续。',0.382:'常见反弹阻力位，观察能否突破。',0.5:'跌幅收复一半，心理阻力参考，非严格斐波那契数值。',0.618:'黄金分割位，较强阻力观察区。',0.786:'深度反弹，突破后关注下跌趋势反转的可能。',1:'波段最高点，已收复本段全部跌幅。'};
  return {high,low,current,levels:[1,.786,.618,.5,.382,.236,0].map(ratio=>({ratio,price:qqqReboundPrice(low.close,high.close,ratio),note:notes[ratio]}))};
}
export function qqqDeclineFromHigh(high, price) {
  return Number.isFinite(high) && high > 0 && Number.isFinite(price) && price > 0 && price <= high ? (high - price) / high * 100 : null;
}
function qqqPriceWithDecline(model,ratio,currency,digits) {
  const value=model?.levels?.find(row=>row.ratio===ratio)?.price;
  if(!Number.isFinite(value)) return '—';
  const decline=qqqDeclineFromHigh(model?.high?.close,value);
  const rounded=decline===null ? null : Number(decline.toFixed(2));
  const change=rounded===null ? '—' : (rounded>0?'-':'')+rounded.toFixed(2)+'%';
  return currency+value.toFixed(digits)+'（'+change+'）';
}
function renderQqqDowntrend(model, indexModel) {
  const esc=qqqRetracementEscape;
  return `<section class="qqq-downtrend" aria-label="下跌趋势反弹阻力位"><h4>下跌趋势 · 反弹阻力位</h4>
  ${model.error?`<p role="status">${esc(model.error)}</p>`:`<div class="qqq-retracement-table"><table><thead><tr><th scope="col">反弹比例</th><th scope="col">159941（元）</th><th scope="col">纳斯达克100指数（点）</th><th scope="col">下跌趋势</th></tr></thead><tbody>${model.levels.map(row=>`<tr style="--fib-ratio:${row.ratio}"><th scope="row">${Number((row.ratio*100).toFixed(1))}%${row.ratio===1?'（最高点）':row.ratio===0?'（最低点）':''}</th><td>${qqqPriceWithDecline(model,row.ratio,"¥",3)}</td><td>${qqqPriceWithDecline(indexModel,row.ratio,"",2)}</td><td>${row.note}</td></tr>`).join('')}</tbody></table></div>
  <p class="qqq-retracement-note">波段最高点 ${esc(model.high.date)} → 后续最低点 ${esc(model.low.date)}</p>`}</section>`;
}
export function renderQqqRetracement(envelope = {}, ndx = {}, indexModel = calculateQqqRetracement(ndx.symbol === 'NDX' && ndx.unit === '点' ? ndx.daily : []), cards = {}) {
  const indexDown=qqqDowntrendFromWave(indexModel);
  const model=calculateQqqRetracement(envelope.data?.daily), esc=qqqRetracementEscape;
  const price=value=>Number.isFinite(value)?`¥${value.toFixed(3)}`:'—';
  return `<header class="qqq-retracement-head"><h3>斐波那契回撤</h3><p>广发纳指100 ETF · 159941 · 人民币<br>收盘 ${esc(model.current?.date || '待取得')} · ${price(model.current?.close)}</p></header>
  ${envelope.error?`<p role="status">${esc(envelope.error)}；以下为已保存行情。</p>`:''}
  <div class="qqq-wave-pair"><section><h4 class="qqq-upswing-title">上涨趋势 · 回撤支撑位</h4>
  ${model.error?`<p role="status">${esc(model.error)}</p>`:`<div class="qqq-retracement-table"><table><thead><tr><th scope="col">回撤比例</th><th scope="col">159941（元）</th><th scope="col">纳斯达克100指数（点）</th><th scope="col">上涨趋势</th></tr></thead><tbody>${model.levels.map(row=>`<tr style="--fib-ratio:${row.ratio}"><th scope="row">${Number((row.ratio*100).toFixed(1))}%${row.ratio===0?'（高点）':row.ratio===1?'（起点）':''}</th><td>${qqqPriceWithDecline(model,row.ratio,"¥",3)}</td><td>${qqqPriceWithDecline(indexModel,row.ratio,"",2)}</td><td>${row.note}</td></tr>`).join('')}</tbody></table></div>`}
  ${model.low && model.high ? `<p class="qqq-retracement-note">波段起点 ${esc(model.low.date)} → 高点 ${esc(model.high.date)}</p>` : ''}
  </section>${cards.up ?? ''}</div>
  <div class="qqq-wave-pair">${renderQqqDowntrend(calculateQqqDowntrend(envelope.data?.daily),indexDown)}${cards.down ?? ''}</div>
  <p class="qqq-retracement-note">纳斯达克100指数（NDX）独立波段 · 收盘 ${esc(indexModel.current?.date || '待取得')}</p>
  ${ndx.error || indexModel.error || indexDown.error ? `<p role="status">NDX：${esc(ndx.error || indexModel.error || indexDown.error)}</p>` : ''}
  <details class="qqq-fib-notes"><summary>波段来源与计算口径</summary>
    <p>自动取近一年最高收盘价及该高点之前的最低收盘价。参考价 = 高点 −（高点 − 起点）× 回撤比例。</p>
    <p>反弹阻力参考价 = 最低点＋（最高点－最低点）×反弹比例。自高点下跌幅度 =（波段高点－该档价位）÷ 波段高点 × 100%。括号内为该档相对高点的涨跌幅，下跌显示负号。支撑与阻力均为观察价位。</p>
    <p>NDX 来源：${esc(ndx.source || '数据待取得')}。上涨波段 ${esc(indexModel.low?.date || '—')} → ${esc(indexModel.high?.date || '—')}；下跌波段 ${esc(indexDown.high?.date || '—')} → ${esc(indexDown.low?.date || '—')}。指数采用已收盘日线点位，不含分红再投资；159941采用前复权价格，两标的分别计算。</p></details>`;
}
export function qqqCheckDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function createQqqDailyLoader(key, getStorage = () => globalThis.localStorage) {
  let record, pending, pendingDay;
  const storageKey = `qqq-close-daily-v1:${key}`;
  return async (load, now = new Date()) => {
    const day = qqqCheckDay(now);
    try {
      const saved = JSON.parse(getStorage()?.getItem(storageKey) || 'null');
      if (saved?.day === day) record = saved;
    } catch { /* Storage may be unavailable; retain this page's daily cache. */ }
    if (record?.day === day) {
      if (record.error) throw new Error(record.error);
      return record.value;
    }
    if (pending && pendingDay === day) return pending;
    pendingDay = day;
    pending = (async () => {
      try {
        const value = await load();
        record = { day, value };
        return value;
      } catch (error) {
        record = { day, error: error instanceof Error ? error.message : String(error) };
        throw error;
      } finally {
        try { getStorage()?.setItem(storageKey, JSON.stringify(record)); } catch { /* Memory cache still prevents repeated requests. */ }
      }
    })();
    return pending;
  };
}

const qqqWaveStoragePrefix = 'a-share-market-dashboard:ndx-plan-anchors:v1:';

function initQqqWavePlan(root, dialog) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const form = dialog.querySelector('form');
  const highInput = form.elements.namedItem('high');
  const lowInput = form.elements.namedItem('low');
  const errorText = form.querySelector('[role="alert"]');
  const calculator = doc.getElementById('ndx-temperature');
  let updateTemperature;
  const manual = {};
  let wave, sourceStatus, envelope, ndx, lastHtml, direction;
  const dailyPanel = doc.getElementById('qqq-daily-investment');
  const returnsPanel = doc.getElementById('ndx-returns-card');
  const enhancementPanel = doc.getElementById('qqq-strategy-details');
  dailyPanel.inert = returnsPanel.inert = enhancementPanel.inert = true;
  async function startStrategyPanels(fileError = '') {
    const readRules = await initQqqStrategyDetails(enhancementPanel);
    updateTemperature = calculator && initNdxTemperature(calculator, undefined, readRules, fileError);
    dailyPanel.inert = returnsPanel.inert = false;
    if (fileError) {
      dailyPanel.querySelector('form').inert = true;
      dailyPanel.querySelector('ul').inert = true;
      dailyPanel.querySelector('[data-qqq-list-feedback]').textContent = fileError;
      returnsPanel.querySelector('.qqq-funding-controls').inert = true;
    }
    if (wave) updateTemperature?.(wave,sourceStatus);
  }
  loadInvestmentFile(view).then(() => startStrategyPanels(view.location.protocol === 'file:'
    ? '请通过「启动面板」打开本地服务，读取策略文件后编辑或回测。' : ''),
    error => startStrategyPanels('日定投配置读取失败，请检查本地服务和 JSON 后刷新。' + error.message));


  function readSaved(side) {
    try {
      const pair = JSON.parse(view.localStorage.getItem(qqqWaveStoragePrefix + side));
      manual[side] = Number.isFinite(pair?.high) && Number.isFinite(pair.low)
        && pair.low > 0 && pair.high > pair.low ? pair : null;
    } catch { manual[side] = null; }
  }

  function paint() {
    if (!wave) return;
    updateTemperature?.(wave, sourceStatus);
    const html = renderQqqFibonacciPlan(wave, sourceStatus, manual, envelope, ndx);
    if (html === lastHtml) return;
    const details = [...root.querySelectorAll('details')];
    const openStates = details.map(item => item.open);
    const focused = doc.activeElement;
    const editSide = root.contains(focused) && focused.dataset.fibEdit;
    const methodFocused = details.findIndex(item => item.querySelector('summary') === focused);
    root.innerHTML = html;
    lastHtml = html;
    root.querySelectorAll('details').forEach((item, i) => {
      item.open = Boolean(openStates[i]);
      if (i === methodFocused) item.querySelector('summary').focus({ preventScroll: true });
    });
    if (editSide) root.querySelector(`[data-fib-edit="${editSide}"]`).focus({ preventScroll: true });
  }

  for (const side of ['up', 'down']) readSaved(side);
  view.addEventListener('storage', event => {
    if (event.key !== null && !event.key.startsWith(qqqWaveStoragePrefix)) return;
    for (const side of ['up', 'down']) readSaved(side);
    paint();
  });

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-fib-edit]');
    if (!button) return;
    direction = button.dataset.fibEdit;
    dialog.querySelector('h3').textContent = direction === 'up' ? '调整上涨波段' : '调整下跌波段';
    highInput.value = button.dataset.high;
    lowInput.value = button.dataset.low;
    // Display the same precision as the card. Keep the source precision of untouched endpoints.
    for (const field of [highInput, lowInput]) {
      field.dataset.original = field.value;
      field.defaultValue = field.value ? Number(field.value).toFixed(2) : '';
      field.value = field.defaultValue;
    }
    errorText.textContent = '';
    form.querySelector('[data-fib-auto]').hidden = !manual[direction];
    dialog.showModal();
    highInput.focus();
    highInput.select();
  });

  function commit(pair) {
    try {
      const key = qqqWaveStoragePrefix + direction;
      if (pair) view.localStorage.setItem(key, JSON.stringify(pair));
      else view.localStorage.removeItem(key);
    } catch {
      errorText.textContent = '未能保存到当前浏览器，请检查浏览器存储后重试。';
      return;
    }
    manual[direction] = pair;
    paint();
    dialog.close();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = field => field.value && field.value === field.defaultValue
      ? Number(field.dataset.original) : field.valueAsNumber;
    const high = value(highInput), low = value(lowInput);
    if (!Number.isFinite(high) || high <= 0 || !Number.isFinite(low) || low <= 0 || high <= low) {
      errorText.textContent = '请输入大于零的点位，并确保高点高于低点。';
      (!Number.isFinite(low) || low <= 0 ? lowInput : highInput).focus();
      return;
    }
    commit({ high, low });
  });
  form.querySelector('[data-fib-auto]').addEventListener('click', () => commit(null));
  form.querySelector('[data-fib-cancel]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => root.querySelector(`[data-fib-edit="${direction}"]`)?.focus({ preventScroll: true }));
  return (nextWave, status, nextEnvelope, nextNdx) => {
    envelope = nextEnvelope;
    ndx = nextNdx;
    wave = nextWave;
    sourceStatus = status;
    paint();
  };
}

const qqqRateFields = [
  {key:'riskFree', label:'无风险利率', value:0, max:10, unit:'%'},
  {key:'beta', label:'Beta系数', value:1.30, max:3, unit:''},
  {key:'premium', label:'股权风险溢价', value:0, max:12, unit:'%'},
  {key:'growth', label:'长期增长率', value:3.00, max:10, unit:'%'},
];
export const qqqFedPolicySnapshot = /* FED_POLICY_TARGET_SNAPSHOT */ null;
const qqqFedPolicyUrl = 'https://www.federalreserve.gov/monetarypolicy/openmarket.htm';

function qqqPolicyCycle(policy) {
  if (!policy?.asOf || !Array.isArray(policy.rows)) return null;
  let previous, start, count = 0, total = 0;
  for (const {date, lower, upper} of policy.rows) {
    if (date > policy.asOf) continue;
    if (!date || !Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) return null;
    // Use hundredths of a basis point to compare target midpoints without rounding drift.
    const midpoint = Math.round((lower + upper) * 5000);
    const change = previous === undefined ? 0 : midpoint - previous;
    previous = midpoint;
    if (!change) continue;
    if (Math.sign(change) !== Math.sign(total)) {
      start = date;
      total = count = 0;
    }
    total += change;
    count++;
  }
  return count ? {bp:total / 100, start, count} : null;
}

export function renderQqqRateScenarios(price, {riskFree, beta, premium, growth}, high, policy = null) {
  const rate = riskFree + beta * premium;
  const spread = rate - growth;
  const hasHigh = Number.isFinite(high?.close) && high.close > 0;
  const validPrice = Number.isFinite(price) && price > 0;
  const impliedBp = hasHigh && validPrice && spread > 1e-10
    ? spread * 100 * (high.close / price - 1) : NaN;
  const impliedText = Number.isFinite(impliedBp) ? `${(Math.abs(impliedBp) < 0.005 ? 0 : impliedBp).toFixed(2)} BP` : '—';
  const cycle = qqqPolicyCycle(policy);
  const actualBp = cycle?.bp ?? null;
  const actual = cycle
    ? `本轮${actualBp > 0 ? '加息' : '降息'}累计 <b>${actualBp > 0 ? '+' : ''}${actualBp} BP</b> · ${cycle.count} 次 · ${qqqRetracementEscape(cycle.start)} 起 · 截至 ${qqqRetracementEscape(policy.asOf)}${policy.cached ? ' · 缓存' : ''}`
    : '本轮政策利率累计变动 <b>待核实</b>';
  const policyNote = `<p data-rate-policy>${actual} · <a href="${qqqFedPolicyUrl}" target="_blank" rel="noopener noreferrer">美联储</a></p>`;
  const summary = `<div class="qqq-rate-readings"><div><p class="qqq-rate-result">初始折现率 <strong>${rate.toFixed(2)}%</strong></p>
    <p>${riskFree.toFixed(2)}% ＋ ${beta.toFixed(2)} × ${premium.toFixed(2)}%</p></div>
    <div><p class="qqq-rate-result">隐含折现率升幅 <strong data-rate-implied>${impliedText}</strong></p>
    <p>${hasHigh ? `近一年最高收盘 ${qqqFibPoints(high.close)} · ${qqqRetracementEscape(high.date)}` : '暂无参考高点'}</p></div></div>${policyNote}`;
  if (spread <= 1e-10) return summary + '<p role="status">初始折现率须高于长期增长率，调整参数后可计算理论点位。</p>';
  if (!hasHigh) return summary;
  const priceHint = validPrice ? '' : '<p role="status">请输入大于零的当前点位，以计算隐含折现率升幅。</p>';
  const tiers = [0, 25, 50, 75, 100, 125, 150, 200];
  if (actualBp !== null && !tiers.includes(actualBp)) tiers.push(actualBp);
  const scenarios = tiers.sort((a, b) => a - b).map(bp => {
    const adjusted = spread + bp / 100;
    return {bp, ratio: adjusted > 1e-10 ? spread / adjusted : null};
  });
  const barScale = Math.max(1, ...scenarios.map(row => row.ratio ?? 0));
  const rows = scenarios.map(({bp, ratio}) => {
    const points = ratio === null ? '—' : (high.close * ratio).toLocaleString('en-US', {maximumFractionDigits:0});
    const change = ratio === null ? '—' : `${((ratio - 1) * 100).toFixed(2)}%`;
    return `<tr${bp === actualBp ? ' class="qqq-rate-highlight" aria-current="true"' : ''}><th scope="row">${bp} BP</th>
      <td aria-hidden="true">${ratio === null ? '' : `<span class="qqq-rate-bar" style="width:${ratio / barScale * 100}%"></span>`}</td>
      <td>${points}</td><td>${change}</td></tr>`;
  }).join('');
  return summary + priceHint + `<table aria-label="以近一年最高收盘为基准的利率情景理论点位"><thead><tr><th scope="col">利率变动</th><th aria-hidden="true"></th><th scope="col">理论点位</th><th scope="col">较高点</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

// Verified official monthly release, used offline until a newer observation is available.
const qqqPublishedErp = {date:'2026-12-01', value:3.97};

function initQqqRateCalculator(root) {
  root.innerHTML = `<h3 id="qqq-rate-title">加息折现率</h3><div class="qqq-rate-layout">
    <fieldset><legend>折现率动态计算器</legend>${qqqRateFields.map(({key,label,value,max}) =>
      `<div class="qqq-rate-field"><label for="qqq-rate-${key}">${label}</label><span data-rate-value="${key}" aria-hidden="true"></span>
      <input type="range" id="qqq-rate-${key}" name="${key}" min="0" max="${max}" step="0.01" value="${value}">
      ${['riskFree','premium'].includes(key) ? `<div class="qqq-yield-source"><small id="${key === 'riskFree' ? 'qqq-yield-note' : 'qqq-erp-note'}"></small>
        <button type="button" class="button-secondary" data-rate-follow="${key}" hidden>${key === 'riskFree' ? '恢复日线值' : '恢复月度值'}</button></div>` : ''}</div>`).join('')}
    <label for="qqq-rate-price">纳斯达克100当前点位</label><input id="qqq-rate-price" type="number" step="any" min="0">
    <p data-rate-source></p><button class="button-secondary" type="button" data-rate-reset hidden>使用最新收盘</button></fieldset>
    <div data-rate-chart></div></div><p class="qqq-rate-status" hidden></p>`;
  const price = root.querySelector('#qqq-rate-price'), reset = root.querySelector('[data-rate-reset]');
  const source = root.querySelector('[data-rate-source]'), note = root.querySelector('.qqq-rate-status');
  const chart = root.querySelector('[data-rate-chart]');
  const feeds = [
    {key:'riskFree', label:'美国10年期国债', period:'日线', noteId:'qqq-yield-note'},
    {key:'premium', label:'Damodaran · 过去12个月现金收益率', period:'月报', noteId:'qqq-erp-note'},
  ].map(feed => {
    const field = root.querySelector(`[name="${feed.key}"]`);
    field.setAttribute('aria-describedby', feed.noteId);
    return {...feed,field,note:root.querySelector('#'+feed.noteId),follow:root.querySelector(`[data-rate-follow="${feed.key}"]`),manual:false};
  });
  let current, high, policy, manual = false;
  function paint() {
    const values = {};
    for (const {key, unit} of qqqRateFields) {
      const field = root.querySelector(`[name="${key}"]`);
      values[key] = field.valueAsNumber;
      const formatted = values[key].toFixed(2) + unit;
      field.setAttribute('aria-valuetext', formatted);
      root.querySelector(`[data-rate-value="${key}"]`).textContent = formatted;
    }
    const missing = [];
    for (const feed of feeds) {
      if (!feed.manual && !feed.row) {
        root.querySelector(`[data-rate-value="${feed.key}"]`).textContent = '—';
        feed.field.setAttribute('aria-valuetext', '暂无' + feed.period);
        missing.push(feed.label);
      }
      feed.note.textContent = (feed.manual ? '手动试算 · ' : '') + feed.market;
      feed.follow.hidden = !feed.manual || !feed.row;
    }
    if (missing.length) chart.textContent = `等待${missing.join('、')}后计算。`;
    else chart.innerHTML = renderQqqRateScenarios(price.valueAsNumber, values, high, policy);
    source.textContent = manual ? '手动输入点位' : current ? `收盘日 ${current.date}` : '暂无收盘数据，可手动输入点位。';
    reset.hidden = !manual || !current;
  }
  root.addEventListener('input', event => {
    if (event.target === price) manual = true;
    const feed = feeds.find(item => item.field === event.target);
    if (feed) feed.manual = true;
    paint();
  });
  for (const feed of feeds) feed.follow.addEventListener('click', () => {
    feed.manual = false;
    feed.field.value = feed.row.value;
    paint();
    feed.field.focus();
  });
  reset.addEventListener('click', () => {
    manual = false;
    price.value = current.close;
    paint();
    price.focus();
  });
  return (wave, status, treasury, erp, fedPolicy) => {
    const today = qqqCheckDay();
    if (fedPolicy?.status !== 'loading' || !policy) {
      const usToday = new Date().toLocaleDateString('sv-SE', {timeZone:'America/New_York'});
      const feedPolicy = ['latest', 'snapshot', 'expired'].includes(fedPolicy?.status) ? fedPolicy.data : null;
      const live = feedPolicy && feedPolicy.asOf <= usToday ? feedPolicy : null;
      const saved = qqqFedPolicySnapshot?.asOf <= usToday ? qqqFedPolicySnapshot : null;
      const chosen = live && (!saved || live.asOf >= saved.asOf) ? live : saved;
      policy = chosen ? {...chosen, cached: chosen !== live || fedPolicy.status !== 'latest'} : null;
    }
    for (const feed of feeds) {
      const monthly = feed.key === 'premium';
      const entry = monthly ? erp : treasury;
      const usable = ['latest', 'snapshot', 'expired'].includes(entry?.status);
      let row = usable ? (monthly ? entry.data : entry.data?.at(-1)) : null;
      if (!Number.isFinite(row?.value) || !row.date || row.date > today ||
          (monthly && row.basis !== 'trailing-12-month-cash-yield')) row = null;
      let suffix = {snapshot:' · 缓存', expired:' · 缓存过期'}[entry?.status] ?? '';
      if (monthly && qqqPublishedErp.date <= today && (!row || qqqPublishedErp.date > row.date)) {
        row = qqqPublishedErp;
        suffix = ' · 已保存月报';
      }
      feed.row = row;
      if (monthly && row && row.date.slice(0,7) < today.slice(0,7)) suffix += ' · 本月待更新';
      feed.market = row ? `${feed.label} · ${row.date}${suffix}` : `${feed.label}${feed.period}暂不可用`;
      feed.field.disabled = !row && !feed.manual;
      if (row) {
        feed.field.min = Math.min(0, Math.floor(row.value), feed.manual ? Math.floor(feed.field.valueAsNumber) : 0);
        feed.field.max = Math.max(monthly ? 12 : 10, Math.ceil(row.value), feed.manual ? Math.ceil(feed.field.valueAsNumber) : 0);
        if (!feed.manual) feed.field.value = row.value;
      }
    }
    current = wave.current;
    high = wave.high;
    if (!manual) price.value = current?.close ?? '';
    note.textContent = status;
    note.hidden = !status;
    paint();
  };
}

export function updateQqqRetracement(root, envelope, nasdaq = {}, dialog = null, snapshot = null, rateRoot = null, treasury = null, erp = null, vxnRanks = null, vxnCloses = null, fedPolicy = null) {
  if (!root) return;
  const history = nasdaq.data?.returnHistory;
  const validIndex = !nasdaq.data?.symbol || ['NDX', '^NDX'].includes(nasdaq.data.symbol);
  if (validIndex && root.ndxSource !== history) {
    const daily = history?.rows?.flatMap(row => row.daily ?? []) ?? [];
    if (daily.length) root.ndxHistory = { symbol:'NDX', unit:'点', daily, source:history.source || nasdaq.proxySource };
    root.ndxSource = history;
    root.ndxHasLiveRows = daily.length > 0;
  }
  if (!root.ndxHistory && snapshot?.symbol === 'NDX' && snapshot.daily?.length)
    root.ndxHistory = {symbol:'NDX', unit:'点', daily:snapshot.daily, source:snapshot.source};
  const error = nasdaq.error
    ? `${nasdaq.error}；${root.ndxHistory ? '保留已有指数读数。' : '暂无可用指数读数。'}`
    : !validIndex ? '指数代码与 NDX 不一致。' : nasdaq.status === 'loading' ? '正在刷新指数收盘行情。'
      : root.ndxHasLiveRows ? '' : root.ndxHistory ? '显示已保存的指数收盘数据。' : '暂无可用指数收盘行情。';
  const showMethod = root.querySelector('details')?.open;
  const day = qqqCheckDay();
  if (!root.ndxWave || root.ndxWaveRows !== root.ndxHistory?.daily || root.ndxWaveDay !== day) {
    root.ndxWave = calculateQqqRetracement(root.ndxHistory?.daily);
    root.ndxWaveRows = root.ndxHistory?.daily;
    root.ndxWaveDay = day;
  }
  const wave = root.ndxWave;
  wave.vxnRanks = vxnRanks;
  wave.vxnCloses = vxnCloses;
  if (rateRoot) {
    rateRoot.updateRateCalculator ??= initQqqRateCalculator(rateRoot);
    rateRoot.updateRateCalculator(wave, error, treasury, erp, fedPolicy);
  }
  if (dialog) {
    root.updateQqqWavePlan ??= initQqqWavePlan(root, dialog);
    root.updateQqqWavePlan(wave, error, envelope, root.ndxHistory);
  } else {
    root.innerHTML = renderQqqRetracement(envelope, { ...root.ndxHistory, error }, wave);
    if (showMethod) root.querySelector('details').open = true;
  }
}
