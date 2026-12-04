const broadEtfEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const broadEtfNumber = (value, digits=2) => Number.isFinite(value) ? value.toLocaleString('zh-CN', {minimumFractionDigits:digits,maximumFractionDigits:digits}) : '—';
const broadEtfSigned = value => `${value > 0 ? '+' : ''}${broadEtfNumber(value)}`;

export function broadEtfChart(points, selected, {unit='亿元',digits=2,label='每日净额',description='每个点代表一个交易日；零线上方为净流入，下方为净流出，缺项断线。'}={}) {
  const number=value=>broadEtfNumber(value,digits);
  const signed=value=>`${value>0?'+':''}${number(value)}`;
  const visible = points, width=800, height=160;
  const values=visible.map(p=>p.value).filter(Number.isFinite);
  const minimum=Math.min(0,...values), maximum=Math.max(0,...values);
  const span=maximum-minimum || 1;
  const yFor=value=>145-(value-minimum)/span*130;
  const middle=yFor(0);
  let path = '', connected = false;
  const dots = visible.map((p,i) => {
    const x = visible.length === 1 ? 400 : 40 + i * 720 / (visible.length - 1);
    if (!Number.isFinite(p.value)) {
      connected = false;
      return `<text x="${x}" y="85" text-anchor="middle">—<title>${broadEtfEscape(p.date)}：样本不全，折线在此断开</title></text>`;
    }
    const y = yFor(p.value);
    path += `${connected ? 'L' : 'M'}${x},${y} `;
    connected = true;
    return `<path d="M${x},${y} l0.001,0" class="broad-etf-point${p.date===selected ? ' is-selected' : ''}"><title>${broadEtfEscape(p.date)}：${signed(p.value)}${unit}</title></path>`;
  }).join('');
  return `<div class="broad-etf-chart-labels"><span>${broadEtfEscape(label)} · ${broadEtfEscape(unit)}</span><span>纵轴 ${number(minimum)}～${number(maximum)}</span></div><svg class="broad-etf-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${broadEtfEscape(label)}，最近${visible.length}个交易日，缺项断线；每日数值见历史表"><desc>${broadEtfEscape(description)}</desc><line x1="30" x2="775" y1="${middle}" y2="${middle}"/><path class="broad-etf-line" d="${path.trim()}"/>${dots}</svg><div class="broad-etf-chart-labels"><span>${broadEtfEscape(visible[0]?.date)}</span><span>${broadEtfEscape(visible.at(-1)?.date)}</span></div>`;
}


export function broadEtfRanking(points, order='asc') {
  const direction = order === 'desc' ? -1 : 1;
  const sorted = [...points].sort((a,b) => {
    if (!Number.isFinite(a.value)) return Number.isFinite(b.value) ? 1 : b.date.localeCompare(a.date);
    if (!Number.isFinite(b.value)) return -1;
    return direction * (a.value-b.value) || b.date.localeCompare(a.date);
  });
  let rank = 0;
  return sorted.map((p,i) => {
    if (!Number.isFinite(p.value)) return {...p,rank:null};
    if (!i || p.value !== sorted[i-1].value) rank=i+1;
    return {...p,rank};
  });
}

function broadEtfTable(points, selected, options) {
  const ranked=broadEtfRanking(points,options.order), latest=points.at(-1);
  const limit=options.expanded ? ranked.length : 10, desc=options.order==='desc';
  return `<section class="turnover-ranking broad-etf-ranking" aria-label="每日净买入表格"><div class="turnover-ranking-toolbar"><h3>净买入排名</h3><div class="turnover-sort" role="group" aria-label="净买入排序"><button type="button" data-broad-etf-order="asc" aria-pressed="${!desc}">从低到高</button><button type="button" data-broad-etf-order="desc" aria-pressed="${desc}">从高到低</button></div></div><div class="turnover-rank-summary"><p>已保存 <strong>${points.length}</strong> 个交易日 · 亿元</p><button type="button" data-broad-etf-locate>定位最近交易日</button></div><div class="turnover-ranking-scroll${options.expanded?' is-expanded':''}"><table><thead><tr><th scope="col">排名</th><th scope="col">交易日期</th><th scope="col" aria-sort="${desc?'descending':'ascending'}">净买入（亿元） ${desc?'↓':'↑'}</th></tr></thead><tbody>${ranked.slice(0,limit).map(p=>`<tr class="${p.date===latest.date?'is-latest ':''}${p.date===selected?'is-selected':''}" data-broad-etf-row="${broadEtfEscape(p.date)}"><td>${p.rank ?? '—'}</td><td><button type="button" data-broad-etf-select="${broadEtfEscape(p.date)}" aria-label="在走势图定位${broadEtfEscape(p.date)}">${broadEtfEscape(p.date)}</button>${p.date===latest.date?'<span class="turnover-latest-badge">最新</span>':''}</td><td>${broadEtfSigned(p.value)}${p.complete?'':`<small>待补齐 · ${p.received}/${p.expected}</small>`}</td></tr>`).join('')}</tbody></table></div><div class="turnover-ranking-footer"><span>显示 ${Math.min(limit,ranked.length)} / ${ranked.length} 个交易日</span>${ranked.length>10?`<button type="button" class="button-secondary" data-broad-etf-expand>${options.expanded?'收起为前10名':'展开全部交易日'}</button>`:''}</div></section>`;
}

function broadEtfCumulative(data, selectedDate) {
  const c=data.cumulative;
  const valid=c?.complete && Number.isFinite(c.netInflowYi) && c.targetYi===4000;
  const cutoff=c?.throughDate && c.throughDate!==selectedDate ? `（累计截至 ${broadEtfEscape(c.throughDate)}）` : '';
  return `<span class="broad-etf-cumulative">${data.status==='stale'?'旧数据 · ':''}自11.19起，累计宽基净流入 ${valid?broadEtfNumber(c.netInflowYi):'—'}亿 /（慢牛期生产队还需买入的额度）4000亿${cutoff}${valid?'':`；${broadEtfEscape(c?.reason || '累计数据待更新。')}`}</span>`;
}

export function renderBroadEtf(data={}, selectedDate='', loading=false, options={}) {
  const points = data.points ?? [], selected=points.find(p=>p.date===selectedDate) ?? points.at(-1);
  const heading = '<h2 id="broad-etf-heading">头部宽基ETF每日净买入</h2>';
  const status = loading ? '正在读取份额与成交数据，首次读取可能需要几分钟…' : data.error || (!selected ? '暂无数据，请点击日报右上方“刷新”。' : '');
  const head = `<header class="broad-etf-heading">${heading}${selected ? `<label>交易日 <select data-broad-etf-date aria-label="选择ETF净买入交易日">${[...points].reverse().map(p=>`<option value="${broadEtfEscape(p.date)}"${p.date===selected.date?' selected':''}>${broadEtfEscape(p.date)}</option>`).join('')}</select></label>` : ''}</header><p class="broad-etf-note">18只ETF · 申赎净额估算</p><p role="status" class="broad-etf-status">${broadEtfEscape(status)}</p>`;
  if (!selected) return head;
  const stale = data.status==='stale';
  const cells = selected.funds.map(r=>`<tr><th scope="row">${broadEtfEscape(r.name)}<small>${broadEtfEscape(r.code)}</small></th><td>${broadEtfNumber(r.sharesYi)}</td><td>${broadEtfNumber(r.previousSharesYi)}</td><td>${broadEtfSigned(r.changeYi)}</td><td>${broadEtfNumber(r.average,4)}</td><td>${broadEtfSigned(r.value)}${r.reason?`<small>${broadEtfEscape(r.reason)}</small>`:''}</td></tr>`).join('');
  return `<div class="turnover-layout broad-etf-layout"><div class="turnover-trend">${head}<div class="broad-etf-result"><p><strong>${stale?'旧数据 · ':''}${selected.complete?'合计':'完整合计待补齐'}：${broadEtfSigned(selected.value)} 亿元</strong><span>有效覆盖 ${selected.received} / ${selected.expected} 只${selected.complete?'':` · 已取得样本净额 ${broadEtfSigned(selected.partialValue)} 亿元`}</span>${broadEtfCumulative(data,selected.date)}</p></div>
    <figure class="turnover-chart">${broadEtfChart(points,selected.date)}<input type="range" data-broad-etf-slider min="0" max="${points.length-1}" value="${points.indexOf(selected)}" step="1" aria-label="查看每日ETF净买入" aria-valuetext="${broadEtfEscape(selected.date)}，${broadEtfSigned(selected.value)}亿元"><output aria-live="polite">${broadEtfSigned(selected.value)} 亿元</output></figure>
    </div>${broadEtfTable(points,selected.date,options)}</div>
    <dl class="broad-etf-groups">${selected.groups.map(g=>`<div><dt>${broadEtfEscape(g.name)}</dt><dd>${broadEtfSigned(g.value)}<small>${g.received}/${g.expected}只</small></dd></div>`).join('')}</dl>
    <details data-broad-etf-disclosure="funds"><summary>查看18只ETF计算明细</summary><div class="broad-etf-table-scroll" tabindex="0" role="region" aria-label="ETF计算明细，可横向滚动"><table><caption>所选交易日份额与成交均价；前一交易日 ${broadEtfEscape(selected.previousDate)}；份额单位：亿份</caption><thead><tr><th scope="col">ETF</th><th scope="col">当日份额</th><th scope="col">前日份额</th><th scope="col">份额变动</th><th scope="col">均价（元）</th><th scope="col">净买入（亿元）</th></tr></thead><tbody>${cells}</tbody><tfoot><tr><th scope="row" colspan="5">${selected.complete?'合计':'完整合计（待补齐）'}</th><td>${broadEtfSigned(selected.value)}</td></tr></tfoot></table></div></details>

    <details data-broad-etf-disclosure="source"><summary>数据来源与计算口径</summary><p>累计宽基净流入自2026-11-19起（含当日），净流出扣减累计；截至最新累计数据日，不随历史日期选择改变。4000亿元为用户设定的固定额度。</p><p>${broadEtfEscape(data.source)}。按参考图固定18只，不是每日按规模重排，也不是全市场ETF合计。中证500与中证A500分别汇总。</p><p>均价＝成交额（千元）×10÷成交量（手）；净买入＝份额变化 × 当日成交均价，份额以万份计时除以10000换算为亿元。用未四舍五入值计算，明细展示值可能有尾差。份额与行情严格按同一交易日配对，前日由沪深交易日历确认；截至前一自然日的已发布数据。</p><p>“净买入”指申赎份额变化的金额估算，不是场内主动买卖净额或已确认现金到账。缺份额、成交量为0、均价异常或净值复权比例变化的基金不计入；复权筛查为保守检查，并非完备公司行为库。缺一只不发布18只完整合计，走势图缺项留空。</p><p>最近成功读取：${broadEtfEscape(data.fetchedAt ? new Date(data.fetchedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '暂无')}（北京时间）。首次补近8个自然日，本机最多保留260个交易日。</p><p><a href="https://tushare.pro/document/2?doc_id=127" target="_blank" rel="noopener noreferrer">成交行情口径</a> · <a href="https://tushare.pro/document/2?doc_id=207" target="_blank" rel="noopener noreferrer">基金份额口径</a></p></details>`;
}

export function initBroadEtf(container, {fetcher=globalThis.fetch}={}) {
  let data={}, selectedDate='', loading=false;
  const options={order:'asc',expanded:false};
  const render = () => {
    const open=new Set([...container.querySelectorAll('details[open]')].map(el=>el.dataset.broadEtfDisclosure));
    container.innerHTML=renderBroadEtf(data,selectedDate,loading,options);
    container.querySelectorAll('details').forEach(el=>{el.open=open.has(el.dataset.broadEtfDisclosure);});
  };
  container.addEventListener('change',event=>{if(event.target.matches('[data-broad-etf-date]')){selectedDate=event.target.value;render();container.querySelector('[data-broad-etf-date]')?.focus();}});
  container.addEventListener('input',event=>{
    if(event.target.matches('[data-broad-etf-slider]')) {
      selectedDate=data.points?.[Number(event.target.value)]?.date ?? selectedDate;
      render();container.querySelector('[data-broad-etf-slider]')?.focus();
    }
  });
  container.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    let focus='';
    if(button.dataset.broadEtfOrder){options.order=button.dataset.broadEtfOrder;options.expanded=false;focus=`[data-broad-etf-order="${options.order}"]`;}
    else if(button.dataset.broadEtfSelect){selectedDate=button.dataset.broadEtfSelect;focus=`[data-broad-etf-select="${selectedDate}"]`;}
    else if(button.hasAttribute('data-broad-etf-expand')){options.expanded=!options.expanded;focus='[data-broad-etf-expand]';}
    else if(button.hasAttribute('data-broad-etf-locate')){selectedDate=data.points?.at(-1)?.date;options.expanded=true;focus='[data-broad-etf-locate]';}
    else return;
    render();container.querySelector(focus)?.focus();
    if(focus==='[data-broad-etf-locate]')container.querySelector('.broad-etf-ranking .is-latest')?.scrollIntoView({block:'nearest'});
  });
  render();
  return {async load(force=false) {
    if(loading)return;
    loading=true;render();
    try {
      const response=await fetcher(`/api/liquidity/broad-etf${force?'?refresh=1':''}`,{cache:'no-store',signal:AbortSignal.timeout(240_000)});
      const result=await response.json();
      if(!response.ok || result.basis!=='reference18_share_change_vwap_v1' || !Array.isArray(result.points)) throw new Error('unavailable');
      data=result;
    }catch {
      data={...data,status:data.points?.length?'stale':'missing',error:'头部宽基ETF读取失败，请稍后刷新；已有数据保留原日期。'};
    }finally{loading=false;render();}
  }};
}
