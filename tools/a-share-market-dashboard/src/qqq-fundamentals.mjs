import { initQqqBandSliders } from './qqq-temperature-bands.mjs';
import { renderTemperatureScoreLegend } from './dividend-temperature-view.mjs';
import { renderQqqTemperatureGauge } from './qqq-temperature-gauge.mjs';

// Thresholds are initial research settings. Normalized scores run from 1 (cold) to 5 (hot).
export const qqqFundamentalMetrics = [
  {key:'peRank', dimension:'D01 估值水平', code:'A01', frequency:'日度', label:'纳指100远期 PE 历史分位', weight:12.5, unit:'%', cold:'分位下降', cuts:[20,40,60,80], age:45,
    basis:'从 Dollar Liquidity 的纳指100远期 PE 历史图读取日期和倍数。取最新观测，与此前 120 个完整月份分别比较，每月取最后一条有效观测。分位等于 PE 小于或等于最新值的月份数除以 120，以百分比表示。日期为图中最新观测日。', missing:'缺近10年同口径远期 PE 分位'},
  {key:'spread', dimension:'D01 估值水平', code:'A02', frequency:'日度', label:'股债盈利收益率利差', weight:12.5, unit:'个百分点', cold:'利差扩大', inverse:true, cuts:[-1,0,1,2], age:45,
    references:[['Tushare 名义收益率字段','https://tushare.pro/document/2?doc_id=219']],
    basis:'从 Dollar Liquidity 读取纳指100远期 PE，从资金面日报的 us_DGS10 本地缓存读取美国10年期名义国债收益率（优先取 Tushare us_tycr 的 y10 字段）。取两组数据都有值的最近一天，计算 100 ÷ 远期 PE − 同日国债收益率（%），结果为百分点。表中日期为这个共同观测日。'},
  {key:'buffett', dimension:'D01 估值水平', code:'A03', frequency:'季度', label:'巴菲特指数趋势偏离率', weight:12.5, unit:'%', cold:'偏离率下降', cuts:[-20,-5,5,20], age:210,
    references:[['FRED 上市股权市值','https://fred.stlouisfed.org/series/BOGZ1LM883164115Q'],['FRED 名义 GDP','https://fred.stlouisfed.org/series/GDP']],
    basis:'从 FRED 下载美联储 Z.1 上市股权市值（BOGZ1LM883164115Q）和美国经济分析局名义 GDP（GDP）两条季度序列。统一金额单位后，逐季计算市值 ÷ GDP。用此前连续 40 季的比率拟合对数线性趋势并外推一季，偏离率为（当季比率 ÷ 趋势值 − 1）× 100%。日期为两条序列最新共同季度的季末。'},
  {key:'actualGrowth', dimension:'D02 盈利与成长性', code:'A01', frequency:'季度', label:'纳指100实际 EPS 同比增速', weight:12.5, unit:'%', cold:'增速提高', inverse:true, cuts:[0,5,15,25], age:185,
    basis:'从 Nasdaq Global Indexes 的指数月报摘录纳指100当季 EPS 相对上年同季的实际增速。日期为报告季度末；财报季内只计入当时已披露的业绩，统计截止日随读数列出。'},
  {key:'growth', dimension:'D02 盈利与成长性', code:'A02', frequency:'日度', label:'未来12个月 EPS 增长率', weight:12.5, unit:'%', cold:'增长率提高', inverse:true, cuts:[0,5,15,25], age:45,
    basis:'从 Nasdaq 指数研究报告摘录其引用的 Bloomberg 一致预期，表示未来 12 个月预计 EPS 相对过去 12 个月的增长率。表中日期为报告发布日期。'},
  {key:'revision', dimension:'D02 盈利与成长性', code:'A03', frequency:'日度', label:'远期 EPS 预测修正幅度', weight:12.5, unit:'%', cold:'盈利预测上修', inverse:true, cuts:[-5,-1,1,5], age:45,
    basis:'从 Nasdaq 指数研究报告摘录同一目标财年的 EPS 一致预期修正幅度，计算口径为（本期预测 ÷ 基准日预测 − 1）× 100%。表中日期为报告发布日期，目标财年和比较基准日见本期读数说明。', missing:'缺同一财年的两次 EPS 预测'},
  {key:'realYield', dimension:'D03 宏观金融环境', code:'A01', frequency:'日度', label:'美国10年期实际利率', weight:12.5, unit:'%', cold:'实际利率下降', cuts:[0,1,2,3], age:14,
    references:[['Tushare 实际收益率字段','https://tushare.pro/document/2?doc_id=220'],['FRED 实际收益率','https://fred.stlouisfed.org/series/DFII10']],
    basis:'查询 Tushare 美国国债实际收益率曲线 us_trycr，取最近 21 天窗口中日期最新的有效 y10（10 年期）读数。请求失败或没有有效值时改读 FRED 的 DFII10。两者均为美国10年期通胀保值国债实际收益率，单位为 %，日期为实际采用的序列观测日。'},
  {key:'oas', dimension:'D03 宏观金融环境', code:'A02', frequency:'日度', label:'美国高收益债 OAS', weight:12.5, unit:'%', cold:'信用利差收窄', cuts:[3,4,5,7], age:14,
    basis:'从 FRED 下载 ICE BofA 美国高收益债指数的期权调整利差序列 BAMLH0A0HYM2，跳过空值，取最近一个有效日值及其观测日期。直接使用来源公布的利差，1% 等于 100 个基点。'},
];

const fundStorage = 'a-share-market-dashboard:qqq-fundamentals:thresholds:v1';
const fundDay = 86400000;
const fundBands = [1.8,2.6,3.4,4.2];
const fundEsc = text => String(text ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fundDayText = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
function fundValidDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
}
function fundValidCuts(values) {
  return Array.isArray(values) && values.length === 4 && values.every((v,i) => Number.isFinite(v) && (!i || v > values[i-1]));
}
function fundValidValue(key, value) {
  return Number.isFinite(value) && (key !== 'peRank' || (value >= 0 && value <= 100));
}

const fundDefaultWeights = Object.fromEntries(qqqFundamentalMetrics.map(m => [m.key,m.weight]));
function validFundWeights(weights) {
  const values = qqqFundamentalMetrics.map(m => weights?.[m.key]);
  return values.every(value => Number.isFinite(value) && Number.isInteger(value * 10) && value >= 0 && value <= 100)
    && values.reduce((total,value) => total + Math.round(value * 10),0) === 1000;
}

export function evaluateQqqFundamentals(observations, thresholds = {}, today = fundDayText()) {
  const weights = validFundWeights(thresholds.weights) ? thresholds.weights : fundDefaultWeights;
  let coverage = 0, weighted = 0;
  const rows = qqqFundamentalMetrics.map(metric => {
    const weight = weights[metric.key];
    const obs = observations[metric.key];
    const cuts = thresholds[metric.key] ?? metric.cuts;
    let status = '';
    if (!obs) status = metric.missing || '缺少观测';
    else if (!fundValidValue(metric.key, obs.value) || !fundValidDate(obs.date) || obs.date > today || !obs.source)
      status = '观测无效';
    else if ((Date.parse(today) - Date.parse(obs.date)) / fundDay > metric.age) status = '观测已过期';
    else if (!fundValidCuts(cuts)) status = '分界无效';
    let score = null;
    if (!status) {
      const tier = cuts.filter(cut => obs.value >= cut).length;
      score = metric.inverse ? 5-tier : 1+tier;
      const weightTenths = Math.round(weight * 10);
      coverage += weightTenths;
      weighted += score * weightTenths;
    }
    return {...metric, weight, obs, cuts, score, status};
  });
  return {rows, coverage:coverage / 10, score:coverage === 1000 ? weighted / 1000 : null};
}

export function initQqqFundamentals(root, seed, onBuffettHistory) {
  if (!root) return;
  let observations = {...seed}, thresholds = {};
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const form = root.querySelector('form');
  const field = name => form.elements.namedItem(name);
  const message = root.querySelector('[data-fund-status]');
  try {
    const stored = win.localStorage.getItem(fundStorage);
    thresholds = stored === null
      ? JSON.parse(win.localStorage.getItem('a-share-market-dashboard:qqq-fundamentals:v1'))?.thresholds ?? {}
      : JSON.parse(stored) ?? {};
  } catch { message.textContent = '本地设置读取失败，显示默认分界。'; }
  const composite = {key:'composite', label:'综合温度', unit:'分', cuts:fundBands};
  const parameters = [...qqqFundamentalMetrics,composite];
  const boundaries = ['冷/凉界','凉/平界','平/温界','温/热界'];
  function thresholdTable(metrics, label) {
    const headers = boundaries.map(name => `<th scope="col">${name}</th>`).join('');
    const groups = new Map();
    for (const m of metrics) {
      if (!groups.has(m.dimension)) groups.set(m.dimension, []);
      const inputs = boundaries.map((name,i) => `<td><label><span>${name}</span><input name="${m.key}Cut${i}" aria-label="${m.label} ${name}" type="number" step="any" required></label></td>`).join('');
      groups.get(m.dimension).push(`<tr><th scope="row"><strong>${m.label}</strong><small>${m.code ? m.code + ' · ' : ''}${m.unit} · ${m.inverse ? '越高越冷' : '越高越热'}</small></th>${inputs}</tr>`);
    }
    const bodies = Array.from(groups, ([dimension, rows]) => {
      if (!dimension) return `<tbody>${rows.join('')}</tbody>`;
      const [code, title] = dimension.split(' ');
      return `<tbody aria-label="${dimension}"><tr class="fund-group-heading"><th scope="rowgroup" colspan="5"><span>${code}</span> ${title}</th></tr>${rows.join('')}</tbody>`;
    }).join('');
    return `<table class="ndx-thresholds" aria-label="${label}"><thead><tr><th scope="col">指标</th>${headers}</tr></thead>${bodies}</table>`;
  }
  form.querySelector('[data-fund-thresholds]').innerHTML = thresholdTable(qqqFundamentalMetrics,'基本面指标评分分界');
  form.querySelector('[data-fund-composite]').innerHTML = thresholdTable([composite],'综合温度分界');
  form.querySelector('[data-fund-legend]').innerHTML = renderTemperatureScoreLegend();
  const cutFields = metric => boundaries.map((_,i) => field(metric.key + 'Cut' + i));
  function fillCuts(metric, cuts) {
    cutFields(metric).forEach((input,i) => { input.value = cuts[metric.inverse ? 3-i : i]; });
  }
  const weightGrid = form.querySelector('[data-fund-weights]');
  weightGrid.innerHTML = qqqFundamentalMetrics.map(({key,label}) =>
    `<label>${label}权重（%）<input name="${key}Weight" type="number" min="0" max="100" step="0.1" required></label>`).join('');
  const readWeights = () => Object.fromEntries(qqqFundamentalMetrics.map(({key}) => [key,field(key+'Weight').valueAsNumber]));
  function previewWeights() {
    const sum = Object.values(readWeights()).reduce((total,value) => total + Math.round(value * 10),0) / 10;
    const total = form.querySelector('[data-fund-weight-total]');
    total.textContent = `权重合计 ${Number.isFinite(sum) ? sum : '—'}%`;
    total.classList.toggle('dt-error',sum !== 100);
  }
  weightGrid.addEventListener('input',previewWeights);
  const bandScale = form.querySelector('[data-fund-sliders]');
  const {sliders,updateBandScale} = initQqqBandSliders(bandScale,'fund',true);
  const compositeFields = cutFields(composite);
  function previewBands() {
    const cuts = compositeFields.map(input => input.valueAsNumber);
    if (fundValidCuts(cuts) && cuts[0] > 1 && cuts[3] <= 5) updateBandScale(cuts);
  }
  form.querySelector('[data-fund-composite]').addEventListener('input',previewBands);
  sliders.forEach((slider,i) => slider.addEventListener('input',() => {
    compositeFields[i].value = slider.value;
    const cuts = compositeFields.map(input => input.valueAsNumber);
    if (!fundValidCuts(cuts) || cuts[0] <= 1 || cuts[3] > 5) {
      fillCuts(composite,sliders.map(input => input.valueAsNumber));
    }
    previewBands();
  }));
  function fillParameters(config) {
    const weights = validFundWeights(config.weights) ? config.weights : fundDefaultWeights;
    for (const {key} of qqqFundamentalMetrics) field(key+'Weight').value = weights[key];
    parameters.forEach(metric => fillCuts(metric,config[metric.key] ?? metric.cuts));
    previewWeights();
    previewBands();
  }
  const refreshStatus = root.querySelector('[data-fund-refresh-status]');
  function draw() {
    const result = evaluateQqqFundamentals(observations,thresholds);
    const bands = thresholds.composite ?? fundBands;
    const bandIndex = bands.filter(cut => result.score >= cut).length;
    const band = ['冷','凉','平','温','热'][bandIndex];
    const gauge = doc.querySelector('[data-qqq-fundamental-gauge]');
    if (gauge) {
      gauge.innerHTML = renderQqqTemperatureGauge(result.score, bandIndex, bands);
      doc.querySelector('[data-qqq-fundamental-note]').textContent = result.score === null
        ? result.rows.filter(row=>row.status && row.weight > 0).map(row=>row.label + '：' + row.status).join('；') : '';
    }
    root.querySelector('[data-fund-bands]').textContent = bands.join('、');
    root.querySelector('[data-fund-score]').textContent = result.score === null ? '数据待齐' : band + ' · ' + result.score.toFixed(2) + ' / 5';
    root.querySelector('[data-fund-coverage]').textContent = `可计分 ${result.rows.filter(r=>r.score !== null).length} / ${result.rows.length} 项 · 覆盖权重 ${result.coverage}%`;
    root.querySelector('.fund-readings tbody').innerHTML = result.rows.map(r => {
      const obs = r.obs;
      const value = fundValidValue(r.key,obs?.value) ? obs.value.toFixed(2) + ' ' + r.unit : '—';
      return `<tr><th scope="row"><small>${r.dimension} · ${r.code}</small>${r.label}</th><td data-label="观测值"><strong>${value}</strong><small>${fundEsc(obs?.date)}</small>${obs?.note ? `<small>${fundEsc(obs.note)}</small>` : ''}${r.status ? `<small class="fund-warning">${r.status}</small>` : ''}</td><td data-label="观测频率">${r.frequency}${['growth','revision'].includes(r.key) ? '<small>披露快照</small>' : ''}</td><td data-label="权重">${r.weight}%</td><td data-label="评分">${r.score ?? '—'}</td></tr>`;
    }).join('');
    root.querySelector('[data-fund-methods]').innerHTML = result.rows.map(r => {
      const obs = r.obs;
      const links = new Map();
      if (obs?.url?.startsWith('https://')) links.set(obs.url, r.key === 'spread' ? '远期 PE 图表' : '查看本期来源');
      for (const [name,url] of r.references ?? []) links.set(url,name);
      const references = Array.from(links, ([url,name]) =>
        `<a href="${fundEsc(url)}" target="_blank" rel="noopener">${fundEsc(name)}</a>`).join(' · ');
      return `<li><h5>${r.dimension.split(' ')[0]} · ${r.code}　${r.label}</h5>
        <p>${r.basis}</p>
        ${obs ? `<p>本期采用 ${fundEsc(obs.source)}（${fundEsc(obs.date)}）。${fundEsc(obs.detail)}</p>` : '<p>本期尚无观测。</p>'}
        <p class="fund-method-meta">观测有效期 ${r.age} 天 · 评分分界 ${r.cuts.join(' / ')}（${r.unit}）</p>
        ${references ? `<p>${references}</p>` : ''}</li>`;
    }).join('');
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    const weights = readWeights();
    if (!validFundWeights(weights)) {
      message.textContent = '八项权重可填 0 至 100，最多一位小数，合计须为 100%。';
      return;
    }
    const next = {weights};
    for (const metric of parameters) {
      const fields = cutFields(metric);
      const ordered = metric.inverse ? fields.reverse() : fields;
      const cuts = ordered.map(input => input.valueAsNumber);
      const invalid = cuts.findIndex((value,i) => !Number.isFinite(value) || (i > 0 && value <= cuts[i-1]));
      if (invalid >= 0) {
        message.textContent = metric.label + '的四个分界应从左到右严格' + (metric.inverse ? '递减。' : '递增。');
        ordered[invalid].focus();
        return;
      }
      if (metric === composite && (cuts[0] <= 1 || cuts[3] > 5)) {
        message.textContent = '综合分界须大于 1 分且不超过 5 分。';
        fields[cuts[0] <= 1 ? 0 : 3].focus();
        return;
      }
      if (cuts.some((value,i) => value !== metric.cuts[i])) next[metric.key] = cuts;
    }
    try { win.localStorage.setItem(fundStorage,JSON.stringify(next)); }
    catch { message.textContent = '保存失败，请检查浏览器存储。'; return; }
    thresholds = next;
    draw();
    message.textContent = '已保存并重算。';
  });
  root.querySelector('[data-fund-reset]').addEventListener('click', () => {
    fillParameters({});
    message.textContent = '已填入默认权重和分界，保存后生效。';
  });
  fillParameters(thresholds);
  draw();
  // The local server exposes refreshed data files. The standalone HTML uses its embedded snapshot.
  if (['127.0.0.1','localhost'].includes(win.location.hostname)) {
    const button = root.querySelector('[data-fund-refresh]');
    button.hidden = false;
    const refresh = async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        const response = await win.fetch('/api/qqq-fundamentals',{cache:'no-store'});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!data.oas?.date) throw Error();
        observations = {...seed,...data};
        onBuffettHistory?.(data.buffettHistory);
        refreshStatus.textContent = '';
        draw();
      } catch {
        refreshStatus.textContent = '刷新失败，显示已载入的观测。';
        const note = doc.querySelector('[data-qqq-fundamental-note]');
        if (note && !note.textContent.includes('刷新失败')) note.textContent = [note.textContent,refreshStatus.textContent].filter(Boolean).join('；');
      } finally { button.disabled = false; }
    };
    button.addEventListener('click',refresh);
    doc.querySelector('[data-ndx-refresh]')?.addEventListener('click',refresh);
    root.closest('details').addEventListener('toggle',event=>{ if (event.target.open) refresh(); });
    return refresh;
  }
}
