const etfRatioEscape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const etfRatioNumber=(v,d=2)=>Number.isFinite(v)?v.toLocaleString('zh-CN',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const etfRatioValue=p=>Number.isFinite(p?.value)?`${p.approximate?'≈ ':''}${etfRatioNumber(p.value,4)}%`:'—';

function etfRatioTable(points, label) {
  return `<div class="broad-etf-table-scroll" tabindex="0" role="region" aria-label="${label}"><table><thead><tr><th scope="col">交易日</th><th scope="col">比率</th><th scope="col">总资产（万亿元）</th><th scope="col">自由流通市值（万亿元）</th><th scope="col">数据状态</th></tr></thead><tbody>${points.map(p=>`<tr><th scope="row">${etfRatioEscape(p.date)}</th><td>${etfRatioValue(p)}</td><td>${etfRatioNumber(Number.isFinite(p.assetsYi)?p.assetsYi/10000:null)}</td><td>${p.approximate&&Number.isFinite(p.capYi)?'≈ ':''}${etfRatioNumber(Number.isFinite(p.capYi)?p.capYi/10000:null)}</td><td>${etfRatioEscape(p.reason || (p.approximate?'近似值':'原始值'))}</td></tr>`).join('')}</tbody></table></div>`;
}

export function renderEtfRatio(data={}, loading=false) {
  const points=[...(data.points??[])].sort((a,b)=>b.date.localeCompare(a.date));
  const count=points.filter(p=>Number.isFinite(p.value)).length;
  return `<header class="broad-etf-heading"><h2 id="broad-etf-ratio-heading">头部宽基ETF总资产占沪深300自由流通市值比率</h2></header>
  <p class="broad-etf-note">慢牛期比例：<strong>10%</strong></p>
  <p class="broad-etf-status" role="status">${etfRatioEscape(loading?'正在核对同日分子和分母…':data.error || '')}</p>
  ${points.length?`<p class="broad-etf-note">${data.status==='stale'?'旧数据 · ':''}同日有效观测 ${count} / ${points.length} 个交易日</p>
  ${etfRatioTable(points.slice(0, 1), '最新交易日总资产市值比率')}
  ${points.length > 1 ? `<details data-etf-ratio-details="history"><summary>历史数据（${points.length - 1} 个交易日）</summary>${etfRatioTable(points.slice(1), '历史总资产市值比率')}</details>` : '<p class="etf-ratio-no-history">暂无历史数据</p>'}`:'<p>暂无同日配对数据；等待ETF总资产与自由流通市值更新，不以0代替。</p>'}
  <details data-etf-ratio-details="source"><summary>数据来源与计算口径</summary><p class="broad-etf-note">18只宽基ETF当日总资产 ÷ 同日沪深300自由流通市值 × 100%</p><p>慢牛期比例为用户设定的固定参考值，用于对照每日实际占比。</p><p>${etfRatioEscape(data.source??'分子为固定18只ETF当日份额×单位净值之和，分母使用理杏仁网页沪深300自由流通市值。')}</p><p>仅用同一交易日的数据相除。ETF样本不足18只或缺少同日市值时留空，不前向填充。总资产采用基金规模口径：当日份额（万份）×当日单位净值÷10000，求和得到亿元，即净资产估算。总资产与自由流通市值展示时换算为万亿元、保留两位小数，占比使用未四舍五入值计算。这里比较基金规模与沪深300自由流通市值，不表示这些ETF全部持有沪深300成分股。</p><p>分母来自理杏仁沪深300网页的“自由流通市值”。读取该页面加载的原始值及数据日期，并与页面显示值核对；仅有四舍五入显示值的旧观测标注≈。只与同日总资产配对，保存每日观测后逐步积累历史，不用普通流通市值补缺。网页读取失败时保留原日期和来源，并显示状态。</p><p><a href="https://www.lixinger.com/equity/index/detail/sh/000300/300/fundamental/valuation/pe-ttm" target="_blank" rel="noopener noreferrer">理杏仁沪深300网页</a></p></details>`;
}

export function initEtfRatio(container,{fetcher=globalThis.fetch}={}) {
  let data={},loading=false;
  const render=()=>{
    const open=new Set([...container.querySelectorAll('details[open]')].map(el=>el.dataset.etfRatioDetails));
    container.innerHTML=renderEtfRatio(data,loading);
    container.querySelectorAll('details').forEach(el=>el.open=open.has(el.dataset.etfRatioDetails));
  };
  render();
  return {async load(force=false){
    if(loading)return;loading=true;render();
    try{
      const response=await fetcher(`/api/liquidity/broad-etf-ratio${force?'?refresh=1':''}`,{cache:'no-store',signal:AbortSignal.timeout(40_000)});
      const payload=await response.json();
      if(!response.ok || payload.basis!=='reference18_assets_csi300_web_free_float_v1' || !Array.isArray(payload.points))throw new Error('invalid');
      data=payload;
    }catch{data={...data,status:'stale',error:'比率读取失败，已有观测保留原日期，请稍后刷新。'};}
    finally{loading=false;render();}
  }};
}
