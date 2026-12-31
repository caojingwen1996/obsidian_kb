import { renderTemperatureHistory } from './dividend-price-rsi.mjs';
import { backtestDividendTemperature, normalizeDividendTemperatureParameters, dividendTemperatureTimeframe, DIVIDEND_TEMPERATURE_BANDS, calculateDividendTemperature, dividendTemperatureTechnicals, DIVIDEND_TEMPERATURE_DEFAULTS, DIVIDEND_TEMPERATURE_CONFIG_KEY, validateDividendTemperatureParameters, dividendExecutionChecks } from './dividend-temperature.mjs';

const temperatureEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const temperatureNumber = (value, digits=2) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const dividendTemperatureBacktestKey = 'dividend-temperature:backtest:last-run:v1';
export const temperatureDividendLabel='515450 成分股加权股息率';
const temperatureDividendBasis='按清单股数 × 同日未复权收盘价归一化权重，加权 Tushare 个股股息率（TTM）。股债利差 = 加权股息率 − 中国10年国债收益率';
export const temperatureTimeframeLabel = value => ({day:'日线',week:'周线',month:'月线'}[value] || '日线');
export const temperaturePeriodUnit = value => ({day:'交易日',week:'周',month:'月'}[value] || '交易日');
function temperatureScale(band, score) {
  return `<div class="dt-scale" aria-label="五档温度，越向右温度越高">${DIVIDEND_TEMPERATURE_BANDS.map((item,i) => `<div class="dt-band dt-${item.color}${band === i ? ' is-selected' : ''}"${band === i ? ' aria-current="true"' : ''}><strong>${item.name}</strong><span>${item.action}</span><small>${['＜1.8','1.8～2.6','＞2.6～3.4','＞3.4～＜4.2','≥4.2'][i]}</small></div>`).join('')}</div><p class="dt-scale-note">${Number.isFinite(score) ? `原始温度 ${score.toFixed(2)} / 5.00；` : ''}冷、热需完成技术确认，未确认时分别显示凉、温。</p>`;
}
function temperatureContributions(result) {
  return `<div class="dt-metrics">${(result.components.length ? result.components : ['股息率','股债利差','MA250偏离率','RSI(14)'].map((name,i) => ({name, value:null,unit:['%','个百分点','%',''][i],score:null,weight:[.3,.3,.2,.2][i],contribution:null}))).map(row => `<div><span>${row.name} <small>${row.weight*100}%</small></span><strong>${temperatureNumber(row.value)}<small> ${row.unit}</small></strong><div class="dt-contribution"><span>${row.score ?? '—'}分</span><span>贡献 ${temperatureNumber(row.contribution)}</span></div></div>`).join('')}</div>`;
}
export function renderDividendTemperatureLive(signal, history = [], asOf = new Date()) {
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Shanghai', year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false }).format(asOf);
  const today = local.slice(0,10), afterClose = local.slice(11,16) >= '15:30';
  const technical = dividendTemperatureTechnicals(history.filter(row => row.date < today || (row.date === today && afterClose)));
  const result = calculateDividendTemperature({ dividendYield:signal?.dividendYield2, bondYield:signal?.bond10yYield, maDeviation:technical.maDeviation, rsi:technical.rsi }, technical);
  const aligned = technical.date && signal?.indexDate === technical.date && signal?.bondDate === technical.date;
  const missing = result.errors.length > 0;
  const blocked = missing || !aligned;
  const label = missing ? '等待完整数据' : !aligned ? '数据待对齐' : '模型预览';
  return `<header class="dt-section-head"><div><h3>中证红利投资温度计</h3><p>从低估超卖到高估超买 · 000922 · V2.1</p></div><span class="dt-status">${label}</span></header>
    <div class="dt-live-summary"><div><span class="dt-muted">${blocked ? '温度读数仅供参考' : '五档模型信号'}</span><h4>${blocked ? '先核对数据，再判断温度' : `${DIVIDEND_TEMPERATURE_BANDS[result.band].name} · ${DIVIDEND_TEMPERATURE_BANDS[result.band].action}`}</h4><p>${missing ? `需要250个交易日的有效收盘价及完整估值；当前有${technical.count}条日线。` : !aligned ? '股息率、国债与收盘数据日期不一致，下列读数仅作参考。' : '按已有收盘数据试算；模型阈值待回测验证，尚未应用到每日任务。'}</p></div><div class="dt-live-score"><span>${blocked ? '参考温度' : '综合温度'}</span><strong>${temperatureNumber(result.score)}<small> / 5</small></strong></div></div>
    ${temperatureScale(blocked ? null : result.band, result.score)}${temperatureContributions(result)}
    <div class="dt-dates"><span>股息率 ${temperatureEscape(signal?.indexDate || '待取得')}</span><span>10年国债 ${temperatureEscape(signal?.bondDate || '待取得')}</span><span>指数收盘 ${temperatureEscape(technical.date || '待取得')}</span></div>
    <details class="dt-disclosure"><summary>技术确认与计算依据</summary><div class="dt-detail-copy"><p>买入确认：ΔRSI₁ > 0 ${technical.buyRsi ? '已满足' : '未满足'}；连续两日收盘高于各自MA5 ${technical.buyMa ? '已满足' : '未满足'}。</p><p>卖出确认：ΔRSI₁ < 0 ${technical.sellRsi ? '已满足' : '未满足'}；连续两日收盘低于各自MA20 ${technical.sellMa ? '已满足' : '未满足'}。</p><p>RSI(14)前值 ${temperatureNumber(technical.rsiTrend?.pastByLookback?.[1])} → 当前 ${temperatureNumber(technical.rsiTrend?.current)}；MA5 ${temperatureNumber(technical.ma5)}；MA20 ${temperatureNumber(technical.ma20)}。</p><p>股息率沿用中证股息率2，国债沿用每日信号记录，价格使用中证红利收盘日线。技术条件按各自当日均线判断；盘中当日数据不计入。此处是页面模型预览，不生成成交记录。</p></div></details>`;
}

export function dividendConfirmationChecks(result, confirmation = {}) {
  const deviation = result.components.find(row => row.key === 'P')?.value;
  const config = result.config ?? DIVIDEND_TEMPERATURE_DEFAULTS;
  const valid = result.errors.length === 0;
  const execution=valid ? dividendExecutionChecks(confirmation,config) : null;
  const buy = [valid && (result.score < config.bands[0] || deviation <= config.thresholds.deviation[0] || Boolean(confirmation.recentCold)), valid && execution.buy.rsiMet, valid && execution.buy.maMet];
  const sell = [valid && (result.score >= config.bands[3] || deviation >= config.thresholds.deviation[3] || Boolean(confirmation.recentHot)), valid && execution.sell.rsiMet, valid && execution.sell.maMet];
  return { buy, sell, execution };
}

export function renderDividendConfirmation(result, confirmation = {}) {
  const checks = dividendConfirmationChecks(result, confirmation);
  const config = result.config ?? DIVIDEND_TEMPERATURE_DEFAULTS;
  const arrow = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m2 14 5-5 4 3 6-8m-5 0h5v5"/></svg>`;
  return `<section class="dt-trade-confirmation" aria-labelledby="dt-confirmation-title"><header class="dt-confirmation-heading"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m3 5 2 2 3-4m-5 10 2 2 3-4m-5 10 2 2 3-4M12 5h9M12 13h9M12 21h9"/></svg><div><h4 id="dt-confirmation-title">交易信号确认</h4><p>自动并行检查买入与卖出条件，无须手动选择方向</p></div></header><div class="dt-confirmation-columns">
    ${['buy','sell'].map(direction => {
      const buying = direction === 'buy', label = buying ? '买入' : '卖出';
      const rule=config.execution[direction], enabled=[true,rule.rsiEnabled,rule.maEnabled];
      const trend=checks.execution?.[direction];
      const rsiDetail=trend?.rsiReady ? `RSI(14)：${rule.rsiLookback}个交易日前 ${temperatureNumber(trend.referenceRsi)} → 今日 ${temperatureNumber(trend.currentRsi)}；ΔRSI = ${trend.deltaRsi>0?'+':''}${temperatureNumber(trend.deltaRsi)}` : '等待今日及对应交易日前的RSI(14)历史数据';
      const states = checks[direction], count = states.filter((state,i)=>enabled[i] && state).length;
      const total=enabled.filter(Boolean).length;
      const observed = states[0] && Boolean(checks.execution?.[direction].confirmed);
      const gate = buying ? result.score < config.bands[0] : result.score >= config.bands[3];
      const complete = observed && gate && !result.blockReason;
      const rows = buying ? [
        ['低温观察状态',`综合评分＜${config.bands[0]}、MA${config.maPeriod}偏离率≤${config.thresholds.deviation[0]}%，或近10日曾有效进入低温区`],
        [`ΔRSI（回看${config.execution.buy.rsiLookback ?? '—'}日）> ${config.execution.buy.deltaRsiThreshold ?? '—'}`,rsiDetail],['价格止跌确认',`连续两日收盘价高于MA${config.execution.buy.maPeriod ?? '—'}`],
      ] : [
        ['高温观察状态',`综合评分≥${config.bands[3]}、MA${config.maPeriod}偏离率≥${config.thresholds.deviation[3]}%，或近10日曾有效进入高温区`],
        [`ΔRSI（回看${config.execution.sell.rsiLookback ?? '—'}日）< ${config.execution.sell.deltaRsiThreshold ?? '—'}`,rsiDetail],['价格走弱确认',`连续两日收盘价低于MA${config.execution.sell.maPeriod ?? '—'}`],
      ];
      return `<article class="dt-confirmation-card" data-dt-direction="${direction}"><header><h5><span class="dt-direction-icon dt-direction-${direction}">${arrow}</span>${label}条件</h5><span>${complete ? '已确认' : '检查中'}</span></header><ul>${rows.map(([title,detail],index)=>`<li data-dt-check-row="${index}" data-met="${states[index]}"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">${states[index] ? '<circle cx="10" cy="10" r="7.5"/><path d="m6.5 10 2.3 2.5 4.7-5"/>' : '<circle cx="10" cy="10" r="7.5" stroke-dasharray="3 3"/>'}</svg><div><strong>${title}</strong><p>${detail}</p><span class="dt-check-status">${!enabled[index] ? '已停用 · 不参与确认' : states[index] ? '已满足' : index === 0 ? '未满足' : '待确认'}</span></div></li>`).join('')}</ul><footer><div><span>条件满足</span><strong data-dt-condition-count>${count} / ${total}</strong></div><p data-dt-direction-verdict>${result.blockReason ? `${label}确认暂不输出` : complete ? `${label}确认已完成` : observed && !gate ? `${label}观察已确认，等待综合分进入交易区` : `${label}确认尚未完成`}</p></footer></article>`;
    }).join('')}</div><p class="dt-confirmation-footnote">${result.live ? '观察状态根据当前评分与MA偏离率计算。' : '模拟中，观察状态可由当前评分、MA偏离率或手动标记的近10日历史状态满足。'}执行仍要求综合分进入交易区，已启用的 RSI 或均线任一满足即可；两项均停用时仅按温区触发。停用项不计入条件数量。当前只展示规则计算结果，不自动执行交易。</p></section>`;
}

export function renderDividendFinalSignal(result) {
  if (result.errors.length) return '';
  const note=result.blockReason || (result.live ? '' : '示例温度，仅用于预览评分规则。');
  return `<section class="dt-final-signal" aria-label="温度计模型读数">${renderDividendTemperatureReading(result)}${note ? `<p class="dt-final-note" role="status">${temperatureEscape(note)}</p>` : ''}</section>`;
}

export function renderDividendTemperatureCalculator(result, confirmation = {}, round = {}) {
  if (result.errors.length) return `<p class="dt-error" role="status">${result.errors.map(temperatureEscape).join('；')}。补全后继续模拟。</p>`;
  return renderDividendFinalSignal(result, confirmation, round);
}

export function renderDividendTemperatureReading(result, {summary=false, ndx=false} = {}) {
  const market = DIVIDEND_TEMPERATURE_BANDS[result.rawBand];
  const edges = [1,...(result.config ?? DIVIDEND_TEMPERATURE_DEFAULTS).bands,5];
  // Keep the marker inside its temperature band when custom boundaries are uneven.
  const index=result.rawBand;
  const position = Math.min(100, Math.max(0, (index+(result.score-edges[index])/(edges[index+1]-edges[index]))*20));
  const temperatureName = ndx ? '基础温度' : '综合温度';
  return `<div class="${summary ? 'dcs-temperature-reading' : 'dt-calculator-reading'}"><div><span>${result.blockReason ? '参考' : '当前'}${temperatureName}</span><strong>${result.score.toFixed(2)} <small>/ 5.00</small></strong></div><div class="dt-market-reading"><span>当前市场温度</span><strong ${ndx ? 'data-ndx-temperature-band' : summary ? 'data-dcs-temperature-band' : 'data-dt-market-temperature'}>${market.name}</strong></div></div>
    ${renderTemperatureTrack(position, `${temperatureName}${result.score.toFixed(2)}分，市场温度${market.name}，满分5分`)}`;
}

export function renderTemperatureTrack(position, label) {
  return `<div class="dt-thermometer" role="img" aria-label="${temperatureEscape(label)}">
      <div class="dt-thermometer-track"><div class="dt-temperature-segments" aria-hidden="true">${DIVIDEND_TEMPERATURE_BANDS.map(item => `<span class="dt-segment-${item.color}"></span>`).join('')}</div>${Number.isFinite(position) ? `<span class="dt-temperature-pointer" style="left:${position}%" aria-hidden="true"></span>` : ''}</div>
      <div class="dt-temperature-labels" aria-hidden="true">${DIVIDEND_TEMPERATURE_BANDS.map(item => `<span>${item.name}</span>`).join('')}</div>
    </div>`;
}

export function dividendTemperatureETFData(data) {
  if(data?.instrumentId!=='515450' || data.priceBasis!=='qfq') return null;
  return {instrumentId:'515450',data:data.daily ?? [],valuation:data.valuation,source:data.source,fetchedAt:data.fetchedAt,status:data.sourceStatus?.status ?? 'cached'};
}

export function dividendTemperatureMarketModel(signal, market, config = DIVIDEND_TEMPERATURE_DEFAULTS) {
  const technical=dividendTemperatureTechnicals(market?.data ?? [],config);
  const basket=market?.basketYield?.date===technical.date ? market?.basketYield : null;
  const result=calculateDividendTemperature({dividendYield:basket?.value,bondYield:signal?.bond10yYield,maDeviation:technical.maDeviation,rsi:technical.rsi},technical,config);
  const reason=market?.status!=='updated' ? '当前使用已保存的行情，温度读数仅供参考。' : signal?.bondDate!==technical.date ? '国债收益率与收盘日期未对齐，温度读数仅供参考。' : '';
  return {technical,basket,result:{...result,live:true,blockReason:reason}};
}

export function renderDividendTemperatureMarket(signal, market, config, request = {}) {
  const {technical,basket,result}=dividendTemperatureMarketModel(signal,market,config);
  if(request.loading) result.blockReason='正在更新日线，温度读数仅供参考。';
  if(request.error) result.blockReason=request.error;
  const basketStatus=request.basketError || (request.basketLoading ? '正在读取申赎清单与个股股息率。' : '');
  if(basketStatus && basket) result.blockReason=`${basketStatus} 当前使用上次成功结果。`;
  const source=market?.source || '价格数据待取得';
  const text=request.loading ? '正在读取价格日线…' : request.error || market?.message || (market?.status==='updated' ? '日线读取成功；收盘日期以实际返回为准。' : '等待读取价格日线');
  const stamp=value=>temperatureEscape(value || '待取得');
  const details=`<div class="dt-dates"><span>行情来源 ${temperatureEscape(source)}</span><span>股息率 ${stamp(basket?.date)}</span><span>国债 ${stamp(signal?.bondDate)}</span><span>读取时间 ${stamp(market?.fetchedAt)}</span></div>`;
  const dividendDate = stamp(basket?.date);
  const spreadDate = basket?.date === signal?.bondDate ? dividendDate
    : `股息率 ${dividendDate}<br>国债 ${stamp(signal?.bondDate)}`;
  const closeDate = stamp(technical.date);
  const rows=[
    ['D',`${temperatureDividendLabel}（估算）`,basket?.value,'%',config.weights.dividend,dividendDate],
    ['B','股债利差',Number.isFinite(basket?.value) && Number.isFinite(signal?.bond10yYield) ? basket.value-signal.bond10yYield : null,'个百分点',config.weights.spread,spreadDate],
    ['P',`${temperatureTimeframeLabel(technical.maTimeframe)} MA${config.maPeriod}偏离率`,technical.maDeviation,'%',config.weights.deviation,closeDate],
    ['R',`${temperatureTimeframeLabel(technical.rsiTimeframe)}评分 RSI(${config.rsiPeriod})`,technical.rsi,'',config.weights.rsi,closeDate],
  ];
  const metrics=`<div class="dt-metrics dt-indicator-breakdown" role="region" aria-label="温度计指标实际值与评分，可横向滚动" tabindex="0"><table><caption>指标实际值与评分</caption><thead><tr><th scope="col">指标</th><th scope="col">实际值</th><th scope="col">计算日期</th><th scope="col">评分</th><th scope="col">权重</th><th scope="col">加权分</th></tr></thead><tbody>${rows.map(([key,name,value,unit,weight,date])=>{
    const component=result.components.find(item=>item.key===key);
    return `<tr data-dt-component="${key}"><th scope="row">${temperatureEscape(name)}</th><td>${temperatureNumber(value)}${Number.isFinite(value) && unit ? `<small> ${unit}</small>` : ''}</td><td>${Number.isFinite(value) ? date : '—'}</td><td>${component ? `${component.score} / 5` : '—'}</td><td>${temperatureNumber(weight,0)}%</td><td>${temperatureNumber(component?.contribution)}</td></tr>`;
  }).join('')}</tbody><tfoot><tr><th scope="row" colspan="5">综合温度</th><td>${temperatureNumber(result.score)}</td></tr></tfoot></table></div>`;
  const basketSource=basket ? `<p class="dt-parameters-note">申赎清单 ${temperatureEscape(basket.source)} · 列示 ${basket.listedCount} 只 · 非零权重 ${basket.positiveCount} 只</p>` : '';
  const basis=`<p class="dt-parameters-note">${temperatureDividendBasis}。</p>${basketSource}<p class="dt-parameters-note">收盘价 ${temperatureNumber(market?.data?.at(-1)?.close,3)} 元 · 10年国债收益率 ${temperatureNumber(signal?.bond10yYield)}% · 加权分 = 指标评分 × 权重</p>`;
  const reading = result.errors.length
    ? `<p class="dt-error" role="status">${temperatureEscape(request.error || (request.loading ? '正在更新日线。' : '') || basketStatus)}数据不足，暂不评分：${result.errors.map(error=>temperatureEscape(error==='股息率需为不小于0的数值' ? '缺少同日成分股加权股息率' : error)).join('；')}。</p>`
    : renderDividendTemperatureCalculator(result,technical);
  const coverage = result.errors.length ? `<p>MA已有${technical.maCount}条${temperatureTimeframeLabel(technical.maTimeframe)}记录，需要${config.maPeriod}条；RSI已有${technical.rsiCount}条${temperatureTimeframeLabel(technical.rsiTimeframe)}记录，需要${config.rsiPeriod+1}条。</p>` : '';
  return `<p class="dt-parameters-note">收盘 ${stamp(technical.date)}</p>${reading}${metrics}
    <details class="dt-disclosure" data-dt-model-details><summary>数据与计算说明</summary><div class="dt-detail-copy">
    <p>${temperatureEscape(text)}${market?.status==='cached' ? ' 当前使用上次成功缓存。' : ''}</p>${details}${basis}${coverage}
    ${(market?.warnings ?? []).map(warning=>`<p>${temperatureEscape(warning)}</p>`).join('')}</div></details>`;
}

const dividendTemperatureExample = Object.freeze({ dividendYield:5.2, bondYield:1.7, maDeviation:-18, rsi:28 });

function dividendWeightFormula(weights) {
  return [['dividend','股息率'],['spread','股债利差'],['deviation','MA偏离率'],['rsi','RSI']].map(([key,name])=>`${name}评分×${Number.isFinite(weights[key]) ? weights[key] : '—'}%`).join(' + ');
}

function dividendExecutionMode(rule) {
  return rule.rsiEnabled || rule.maEnabled ? '条件确认后触发' : '进入温区即触发';
}
function dividendExecutionCopy(rule, direction) {
  const buying=direction==='buy', threshold=Number.isFinite(rule.deltaRsiThreshold) ? rule.deltaRsiThreshold : '—', lookback=Number.isFinite(rule.rsiLookback) ? rule.rsiLookback : '—', period=Number.isFinite(rule.maPeriod) ? rule.maPeriod : '—';
  return {
    rsi:`比较今日与${lookback}个交易日前的RSI(14)，ΔRSI ${buying?'>':'<'} ${threshold} 时满足${buying?'买入':'卖出'}趋势条件；等于阈值不确认。`,
    ma:`连续2日收盘价${buying?'高':'低'}于MA${period}，确认${buying?'短期价格企稳':'价格趋势走弱'}。`,
  };
}
export function renderDividendExecutionParameters(config = DIVIDEND_TEMPERATURE_DEFAULTS) {
  const arrow='<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m2 14 5-5 4 3 6-8m-5 0h5v5"/></svg>';
  return `<section class="dt-execution-parameters" aria-labelledby="dt-execution-title"><header class="dt-section-head"><div><h4 id="dt-execution-title">03 · 交易执行规则</h4><p>中证红利 · 买卖信号规则配置</p></div><button type="button" class="dt-reset" data-dt-execution-reset aria-label="重置交易执行规则"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 9a8 8 0 1 1 1 9M4 4v5h5"/></svg>重置</button></header>
  <div class="dt-execution-columns">${['buy','sell'].map(direction=>{
    const buying=direction==='buy', label=buying?'买入':'卖出', zone=buying?'冷':'热', rule=config.execution[direction], copy=dividendExecutionCopy(rule,direction);
    const field=(key,type,enabled=true)=>`<input type="${type}" data-dt-execution="${direction}" data-dt-rule="${key}" aria-label="${label}${key==='rsiEnabled'?'启用RSI趋势确认':key==='maEnabled'?'启用均线确认':key==='rsiLookback'?'RSI回看交易日数N':key==='deltaRsiThreshold'?'ΔRSI确认阈值':'确认均线周期'}" aria-describedby="dt-parameters-status" ${type==='checkbox' ? (rule[key]?'checked':'') : `value="${rule[key] ?? ''}" min="${key==='deltaRsiThreshold'?-100:key==='maPeriod'?2:1}" max="${key==='deltaRsiThreshold'?100:250}" step="${key==='deltaRsiThreshold'?'any':1}" required ${enabled?'':'disabled'}`}>`;
    return `<article class="dt-execution-card" data-dt-execution-card="${direction}"><h5><span class="dt-direction-icon dt-direction-${direction}">${arrow}</span>${zone} · ${label}规则</h5>
    <div class="dt-execution-base"><span>基础触发条件</span><strong>综合温度进入${zone}区</strong><p>${zone}区边界由「02 · 综合温度分档」决定</p></div>
    <div class="dt-execution-option"><label class="dt-execution-toggle">${field('rsiEnabled','checkbox')}启用 ΔRSI 趋势确认</label><label class="dt-execution-field">回看 N ${field('rsiLookback','number',rule.rsiEnabled)} 个交易日</label><label class="dt-execution-field">ΔRSI ${buying?'>':'<'} ${field('deltaRsiThreshold','number',rule.rsiEnabled)} <span>RSI点</span></label><p class="dt-rsi-formula">ΔRSI<sub>N</sub> = RSI(14)<sub>今日</sub> − RSI(14)<sub>N个交易日前</sub></p><p data-dt-rule-copy="${direction}.rsi">${copy.rsi}</p></div>
    <div class="dt-execution-option"><label class="dt-execution-toggle">${field('maEnabled','checkbox')}启用均线确认</label><label class="dt-execution-field">${label}确认均线 <strong>MA</strong> ${field('maPeriod','number',rule.maEnabled)}</label><p data-dt-rule-copy="${direction}.ma">${copy.ma}</p></div>
    <footer><span>${label}触发方式</span><strong data-dt-execution-mode="${direction}">${dividendExecutionMode(rule)}</strong></footer></article>`;
  }).join('')}</div><p class="dt-parameters-note">启用 RSI 与均线时，任一条件满足即可确认；两项都关闭时，仅按温区触发。同一轮信号只执行一次首笔交易。</p></section>`;
}

export function renderTemperatureScoreLegend() {
  return `<div class="dt-parameter-scale" aria-label="冷凉平温热分别对应1至5分">${DIVIDEND_TEMPERATURE_BANDS.map((band,i)=>`<div><strong class="dt-segment-${band.color}">${band.name}</strong><span>${i+1}分</span></div>`).join('')}</div>`;
}

export function renderDividendTemperatureParameters(config = DIVIDEND_TEMPERATURE_DEFAULTS, {live=false} = {}) {
  const rows = [['dividend',temperatureDividendLabel,'TTM · % · 越低越热'],['spread','股债利差','百分点 · 越低越热'],['deviation',`MA${config.maPeriod}偏离率`,'% · 越高越热'],['rsi',`RSI(${config.rsiPeriod})`,'越高越热']];
  const boundaries=['冷/凉界','凉/平界','平/温界','温/热界'];
  return `<section class="panel dt-parameters" aria-labelledby="dt-parameters-title"><header class="dt-section-head"><div><h3 id="dt-parameters-title">温度计参数</h3><p>1～5分制</p></div><button type="button" class="dt-reset" data-dt-parameters-reset><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 9a8 8 0 1 1 1 9M4 4v5h5"/></svg>重置</button></header>
  <h4 class="dt-parameters-heading">01 · 核心指标评分</h4><div class="dt-period-fields">${[['ma','MA 均线','maPeriod','maTimeframe',1000],['rsi','RSI','rsiPeriod','rsiTimeframe',250]].map(([id,label,periodKey,timeKey,max])=>`<div class="dt-indicator-period"><label><span data-dt-period-label="${id}">${label}${id==='rsi'?' ':''}周期（${temperaturePeriodUnit(dividendTemperatureTimeframe(config,timeKey))}）</span><input type="number" data-dt-config="${periodKey}" min="2" max="${max}" step="1" required value="${config[periodKey]}" aria-describedby="dt-parameters-status"></label><label><span>${label}单位</span><select data-dt-config="${timeKey}" aria-label="${label}周期单位" aria-describedby="dt-period-help dt-parameters-status">${[['day','日线 · 交易日'],['week','周线 · 周'],['month','月线 · 月']].map(([value,text])=>`<option value="${value}"${dividendTemperatureTimeframe(config,timeKey)===value?' selected':''}>${text}</option>`).join('')}</select></label></div>`).join('')}</div><p id="dt-period-help" class="dt-parameters-note">MA与RSI各自使用所选周期。周／月取各周期最后一个有效收盘，当前周期随已收盘日线更新；历史不足的指标留空。</p>
  <div class="dt-parameters-table" role="region" aria-label="核心指标分界值" tabindex="0"><table><thead><tr><th scope="col">指标</th>${boundaries.map(name=>`<th scope="col">${name}</th>`).join('')}</tr></thead><tbody>${rows.map(([key,label,unit])=>`<tr><th scope="row"><strong data-dt-parameter-label="${key}">${label}</strong><small>${unit}</small></th>${config.thresholds[key].map((value,i)=>`<td><input type="number" data-dt-threshold="${key}" data-dt-boundary="${i}" step="any" required value="${value}" aria-label="${label} ${boundaries[i]}" aria-describedby="dt-parameters-status"${key==='rsi' ? ' min="0" max="100"' : key==='dividend' ? ' min="0"' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="dt-parameters-note">股息率口径：${temperatureDividendBasis}。</p>
  ${renderTemperatureScoreLegend()}
  <p class="dt-parameters-note">MA偏离率 =（收盘价 ÷ 对应周期均线 − 1）×100%。均线周期与RSI周期在此统一设置，评分表名称同步更新。</p>
  <section class="dt-composite-parameters" aria-labelledby="dt-composite-title"><header class="dt-composite-heading"><h4 id="dt-composite-title">02 · 综合温度分档</h4><span data-dt-weight-total>权重合计 ${Object.values(config.weights).reduce((sum,value)=>sum+value,0)}%</span></header>
  <fieldset><legend>指标权重</legend><div class="dt-composite-grid">${rows.map(([key,label])=>`<label>${key==='deviation' ? 'MA偏离率' : key==='rsi' ? 'RSI' : label} %<input type="number" data-dt-weight="${key}" min="0" max="100" step="1" required value="${config.weights[key]}" aria-describedby="dt-parameters-status"></label>`).join('')}</div></fieldset>
  <fieldset><legend>综合温度分界值</legend><div class="dt-composite-grid dt-band-sliders">${boundaries.map((name,i)=>`<label for="dt-band-${i}"><span>${name.replace('界','')}<output for="dt-band-${i}" data-dt-band-value="${i}">${config.bands[i].toFixed(1)}</output></span><input id="dt-band-${i}" type="range" data-dt-band="${i}" min="1.1" max="4.9" step="0.1" value="${config.bands[i]}" aria-describedby="dt-band-help dt-parameters-status" aria-valuetext="${config.bands[i].toFixed(1)}分"></label>`).join('')}</div><p id="dt-band-help" class="dt-parameters-note">拖动或用方向键调整，每次0.1分；相邻分界至少间隔0.1分，不可交叉。</p></fieldset>
  <div class="dt-score-formula"><h5>综合评分公式</h5><p data-dt-weight-formula>${dividendWeightFormula(config.weights)}</p><p class="dt-parameters-note">各指标评分范围1～5，权重和为100%时综合评分范围也是1～5。</p></div></section>
  <div class="dt-parameters-actions"><button type="button" class="button-primary" data-dt-parameters-save>保存参数</button>${live ? '<button type="button" class="button-secondary" data-dt-backtest aria-controls="dt-backtest-result">回测计算</button>' : ''}<p id="dt-parameters-status" role="status" aria-live="polite">当前使用默认参数。</p></div>
  ${live ? '' : '<p class="dt-parameters-note">上方固定示例为股息率5.2%、国债1.7%、MA偏离率−18%、RSI 28；修改分界会重新评分，修改周期不会重算这些示例指标。</p>'}</section>`;
}

export function renderDividendTemperaturePage(config = DIVIDEND_TEMPERATURE_DEFAULTS, {live=false} = {}) {
  const example = calculateDividendTemperature(dividendTemperatureExample, {}, config);
  return `<section class="panel dt-simulator" aria-labelledby="dt-simulator-title"><header class="dt-section-head"><div><h3 id="dt-simulator-title">温度计模型</h3><p>温度模型 V2.1 · ${live ? '已收盘日线' : '示例预览 · 非实时行情'}</p></div>${live ? '<button type="button" class="dt-reset" data-dt-data-refresh>刷新数据</button>' : ''}</header><div class="dt-sim-output"><div id="dt-sim-result">${live ? '<p role="status">等待读取ETF日线</p>' : renderDividendTemperatureCalculator(example)}</div>${live ? '<section class="dt-growth" aria-label="515450 成分股基本面观察" data-dt-growth></section>' : ''}</div></section>${renderDividendTemperatureParameters(config,{live})}${live ? '<section id="dt-backtest-result" class="panel ndx-backtest" data-dt-backtest-result aria-label="红利温度回测结果" hidden></section>' : ''}`;
}

export function initDividendTemperaturePage(root, {live=false,fetcher=globalThis.fetch,externalMarket=false,backtestHistory} = {}) {
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = 'true';
  let config=structuredClone(DIVIDEND_TEMPERATURE_DEFAULTS), storage=null, notice='当前使用默认参数。';
  try {
    storage=globalThis.localStorage;
    const raw=storage?.getItem(DIVIDEND_TEMPERATURE_CONFIG_KEY);
    if (raw) {
      const saved=normalizeDividendTemperatureParameters(JSON.parse(raw));
      // Older V2.1 settings predate configurable weights and composite boundaries.
      if(saved && typeof saved==='object') {
        for(const key of ['maTimeframe','rsiTimeframe']) if(!Object.hasOwn(saved,key)) saved[key]=dividendTemperatureTimeframe(saved,key);
        if(!Object.hasOwn(saved,'weights')) saved.weights=structuredClone(DIVIDEND_TEMPERATURE_DEFAULTS.weights);
        if(!Object.hasOwn(saved,'bands')) saved.bands=[...DIVIDEND_TEMPERATURE_DEFAULTS.bands];
        if(!Object.hasOwn(saved,'execution')) saved.execution=structuredClone(DIVIDEND_TEMPERATURE_DEFAULTS.execution);
        for(const direction of ['buy','sell']) {
          const rule=saved.execution?.[direction];
          if(rule && !Object.hasOwn(rule,'deltaRsiThreshold')) rule.deltaRsiThreshold=0;
          if(rule && !Object.hasOwn(rule,'rsiLookback') && Object.hasOwn(rule,'rsiThreshold')) {
            rule.rsiLookback=1;delete rule.rsiThreshold;
            notice='已载入参数；RSI趋势确认已改为ΔRSI，回看默认1日，请保存新规则。';
          }
        }
      }
      if(saved.version!=='2.1' || validateDividendTemperatureParameters(saved).length) throw new Error('invalid parameters');
      config=saved; if(notice==='当前使用默认参数。') notice='旧浏览器参数已载入，点击保存后写入项目文件。';
    }
  } catch { notice='保存的参数无法读取，已使用默认值。'; }
  root.innerHTML=renderDividendTemperaturePage(config,{live});
  let market=null,signal=null,pending=null,loadedAt=0,request={},signalError='';
  let basketYield=null, basketRequest={};
  let parameterState='loading';
  const notify=()=>root.dispatchEvent(new CustomEvent('dividend-temperature-changed',{bubbles:true}));
  const closeDate=()=>market?.data?.at(-1)?.date;
  const modelMarket=()=>({...market,basketYield});
  const modelRequest=()=>({...request,basketLoading:basketRequest.date===closeDate() && Boolean(basketRequest.abort),basketError:basketRequest.date===closeDate() ? basketRequest.error : ''});
  const getSnapshot=()=>{
    const model=dividendTemperatureMarketModel(signal,modelMarket(),config);
    return {...model,request:modelRequest(),signalError,parameterState,dates:{close:closeDate(),dividend:model.basket?.date,bond:signal?.bondDate,fetched:market?.fetchedAt}};
  };
  const renderResult=()=>{
    const output=root.querySelector('#dt-sim-result');
    const previous=output.querySelector('[data-dt-model-details]');
    const open=previous?.open;
    const focused=previous?.querySelector('summary') === root.ownerDocument.activeElement;
    output.innerHTML=live ? renderDividendTemperatureMarket(signal,modelMarket(),config,modelRequest()) : renderDividendTemperatureCalculator(calculateDividendTemperature(dividendTemperatureExample,{},config));
    const details=output.querySelector('[data-dt-model-details]');
    if(details && open) details.open=true;
    if(details && focused) details.querySelector('summary').focus({preventScroll:true});
    notify();
  };
  const refreshBasket=async(force=false)=>{
    const date=closeDate();
    if (!date || (basketRequest.date===date && (basketRequest.abort || (!force && (basketYield?.date===date || Date.now()-basketRequest.checkedAt<60_000))))) return;
    basketRequest.abort?.abort();
    const abort=new AbortController();
    const timeout=setTimeout(()=>abort.abort(),30000);
    basketRequest={date,abort};
    renderResult();
    try {
      const response=await fetcher(`/api/dividend-basket-yield?date=${encodeURIComponent(date)}${force?'&refresh=1':''}`,{cache:'no-store',signal:abort.signal});
      const payload=await response.json().catch(()=>null);
      if(!response.ok) throw new Error(payload?.error || '加权股息率读取失败');
      if(payload?.date!==date || payload.instrumentId!=='515450' || !Number.isFinite(payload.value) || payload.value<0
        || payload.listedCount!==50 || !Number.isInteger(payload.positiveCount) || payload.positiveCount<1 || payload.positiveCount>50
        || typeof payload.source!=='string' || !payload.source) throw new Error('加权股息率响应无效');
      if(basketRequest.abort===abort) basketYield=payload;
    } catch(error) {
      if(basketRequest.abort===abort) {
        basketRequest.error=abort.signal.aborted ? '加权股息率读取超时。'
          : error instanceof TypeError ? '无法连接本地服务，请刷新数据重试。' : `${error.message}。`;
      }
    } finally {
      clearTimeout(timeout);
      if(basketRequest.abort===abort) {
        basketRequest={date,error:basketRequest.error,checkedAt:Date.now()};
        renderResult();
      }
    }
  };
  const refresh=async(force=false)=>{
    if(externalMarket) return live ? refreshBasket(force) : undefined;
    if(!live || pending || (!force && Date.now()-loadedAt<60_000)) return pending;
    const button=root.querySelector('[data-dt-data-refresh]');
    request={loading:true};button.disabled=true;renderResult();
    pending=(async()=>{
      const abort=new AbortController(), timeout=setTimeout(()=>abort.abort(),60000);
      try {
        const response=await fetcher(`/api/dividend-index-history?code=000922${force?'&refresh=1':''}`,{cache:'no-store',signal:abort.signal});
        const payload=await response.json();
        if(payload?.instrumentId!=='000922' || payload?.provider!=='akshare' || !Array.isArray(payload.data) || !['updated','cached','missing'].includes(payload.status) || payload.data.some(row=>!/^\d{4}-\d{2}-\d{2}$/.test(row?.date ?? '') || !Number.isFinite(row.close) || row.close<=0)) throw new Error('指数日线响应无效');
        if(!response.ok && payload.status!=='missing') throw new Error('指数日线读取失败');
        market=payload;request={};loadedAt=Date.now();
      } catch {request={error:'指数日线更新失败，请稍后重试；已有数据仅供参考。'};}
      finally {clearTimeout(timeout);pending=null;button.disabled=false;renderResult();}
    })();
    return pending;
  };
  let projectReady=false, projectRevision=0, saving=false;
  const endpoint='/api/dividend-temperature-settings';
  const parameters=root.querySelector('.dt-parameters');
  const status=root.querySelector('#dt-parameters-status');
  const save=root.querySelector('[data-dt-parameters-save]');
  status.textContent=notice;
  const read=()=>({version:'2.1',dividendDirection:'descending',execution:structuredClone(config.execution),...Object.fromEntries([...root.querySelectorAll('[data-dt-config]')].map(field=>[field.dataset.dtConfig,field.tagName==='SELECT'?field.value:field.valueAsNumber])),weights:Object.fromEntries([...root.querySelectorAll('[data-dt-weight]')].map(field=>[field.dataset.dtWeight,field.valueAsNumber])),bands:[...root.querySelectorAll('[data-dt-band]')].map(field=>field.valueAsNumber),thresholds:Object.fromEntries(['dividend','spread','deviation','rsi'].map(key=>[key,[...root.querySelectorAll(`[data-dt-threshold="${key}"]`)].map(field=>field.valueAsNumber)]))});
  const backtest = root.querySelector('[data-dt-backtest-result]');
  let lastRun=null;
  try {
    const saved=JSON.parse(storage?.getItem(dividendTemperatureBacktestKey) ?? 'null');
    if (saved && !validateDividendTemperatureParameters(saved).length) lastRun=saved;
  } catch { /* Storage and saved preferences are optional. */ }
  const scoringConfig=({execution,...scoring})=>JSON.stringify(scoring);
  const updateBacktestNotice=draft=>{
    const note=backtest?.querySelector('[data-dt-backtest-notice]');
    if (note) note.hidden=scoringConfig(draft)===scoringConfig(lastRun);
  };
  const getBacktestPoints=(draft=config)=>backtestDividendTemperature(market?.data ?? [],backtestHistory ?? {},draft);
  const renderBacktest=draft=>{
    const points=getBacktestPoints(draft);
    if (points.length < 2) return false;
    const scored=points.filter(p=>p.score !== null).length;
    const dividendStart=backtestHistory?.dividends?.[0]?.date;
    const bondEnd=points.findLast(p=>Number.isFinite(p.bondYield))?.date;
    backtest.innerHTML='<p class="dt-backtest-notice" data-dt-backtest-notice role="status" hidden>参数已变更。图表保留上次结果，点击「回测计算」应用当前参数。</p>'
      + renderTemperatureHistory(points,{title:'红利综合温度回测',key:'dividend-temperature-backtest',unit:'元',decimals:4,
        coverage:`可评分 ${scored} 天 · 515450 前复权收盘`,showYieldReadouts:true})
      + `<details><summary>回测口径</summary><p>股息率采用 515450 跟踪的标普中国A股大盘红利低波50指数（SPCLLHCP）股息率（TTM）${dividendStart ? `，首条记录为 ${temperatureEscape(dividendStart)}` : ''}。股债利差采用同日股息率减去中国10年期国债收益率。</p><p>国债收益率来自东方财富 / AKShare${bondEnd ? `，回测最近一条记录为 ${temperatureEscape(bondEnd)}` : ''}。按 ETF 交易日对齐，评分所需数据缺失时标记为温度样本不足。</p></details>`;
    backtest.hidden=false;
    const disclosure=root.closest('.dividend-plan-legacy');
    if (disclosure) disclosure.open=true;
    return true;
  };
  const restoreBacktest=()=>{
    if (backtest?.hidden && lastRun && renderBacktest(lastRun)) updateBacktestNotice(read());
  };
  const update=()=>{
    const draft=read(), errors=validateDividendTemperatureParameters(draft);
    updateBacktestNotice(draft);
    parameterState=errors.length ? 'invalid' : 'draft';
    root.querySelectorAll('[data-dt-config], [data-dt-threshold], [data-dt-weight], [data-dt-band], [data-dt-execution]').forEach(field=>field.setAttribute('aria-invalid',String(errors.some(error=>error.field===(field.dataset.dtConfig || field.dataset.dtThreshold || (field.dataset.dtExecution ? `${field.dataset.dtExecution}.${field.dataset.dtRule}` : '') || (field.hasAttribute('data-dt-weight') ? 'weights' : 'bands'))))));
    const total=Object.values(draft.weights).reduce((sum,value)=>sum+value,0);
    const totalLabel=root.querySelector('[data-dt-weight-total]');
    totalLabel.textContent=`权重合计 ${Number.isFinite(total) ? Number(total.toFixed(8)) : '—'}%`;
    totalLabel.classList.toggle('dt-error',errors.some(error=>error.field==='weights'));
    root.querySelector('[data-dt-weight-formula]').textContent=dividendWeightFormula(draft.weights);
    root.querySelectorAll('[data-dt-band]').forEach((field,i)=>{
      root.querySelector(`[data-dt-band-value="${i}"]`).textContent=draft.bands[i].toFixed(1);
      field.setAttribute('aria-valuetext',`${draft.bands[i].toFixed(1)}分`);
    });
    save.disabled=errors.length>0 || !projectReady || saving;
    status.classList.toggle('dt-error',Boolean(errors.length));
    if(errors.length) { notify();status.textContent=errors.map(error=>error.message).join('；')+'。上方保留最近有效的计算结果。'; return false; }
    config=draft;
    root.querySelector('[data-dt-period-label="ma"]').textContent=`MA 均线周期（${temperaturePeriodUnit(dividendTemperatureTimeframe(config,'maTimeframe'))}）`;
    root.querySelector('[data-dt-period-label="rsi"]').textContent=`RSI 周期（${temperaturePeriodUnit(dividendTemperatureTimeframe(config,'rsiTimeframe'))}）`;
    for(const [key,label] of [['deviation',`MA${config.maPeriod}偏离率`],['rsi',`RSI(${config.rsiPeriod})`]]) {
      root.querySelector(`[data-dt-parameter-label="${key}"]`).textContent=label;
      root.querySelectorAll(`[data-dt-threshold="${key}"]`).forEach((field,i)=>field.setAttribute('aria-label',`${label} ${['冷/凉界','凉/平界','平/温界','温/热界'][i]}`));
    }
    renderResult();
    status.textContent='参数已修改，尚未保存。';return true;
  };
  root.addEventListener('input',event=>{
    if(event.target.matches('[data-dt-band]')) {
      const fields=[...root.querySelectorAll('[data-dt-band]')], i=Number(event.target.dataset.dtBand);
      const low=i===0 ? 1.1 : fields[i-1].valueAsNumber+0.1;
      const high=i===3 ? 4.9 : fields[i+1].valueAsNumber-0.1;
      event.target.value=Math.min(high,Math.max(low,event.target.valueAsNumber)).toFixed(1);
    }
    if(event.target.matches('[data-dt-config], [data-dt-threshold], [data-dt-weight], [data-dt-band], [data-dt-execution]')) update();
  });
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-dt-backtest]')) {
      const draft = read();
      if (validateDividendTemperatureParameters(draft).length) { update(); return; }
      if (!renderBacktest(draft)) { status.textContent='ETF 收盘数据不足。'; return; }
      lastRun=draft;
      try { storage?.setItem(dividendTemperatureBacktestKey,JSON.stringify(lastRun)); } catch { /* The current result stays visible. */ }
      status.textContent='已按当前参数回测。';
      return;
    }
    if(event.target.closest('[data-dt-data-refresh]')) {void refresh(true);root.dispatchEvent(new CustomEvent('dividend-temperature-refresh',{bubbles:true}));}
    if(event.target.closest('[data-dt-parameters-reset]')) {
      root.querySelectorAll('[data-dt-config]').forEach(field=>{field.value=DIVIDEND_TEMPERATURE_DEFAULTS[field.dataset.dtConfig] ?? (field.dataset.dtConfig.endsWith('Timeframe') ? 'day' : '');});
      root.querySelectorAll('[data-dt-threshold]').forEach(field=>{field.value=DIVIDEND_TEMPERATURE_DEFAULTS.thresholds[field.dataset.dtThreshold][Number(field.dataset.dtBoundary)];});
      root.querySelectorAll('[data-dt-weight]').forEach(field=>{field.value=DIVIDEND_TEMPERATURE_DEFAULTS.weights[field.dataset.dtWeight];});
      root.querySelectorAll('[data-dt-band]').forEach(field=>{field.value=DIVIDEND_TEMPERATURE_DEFAULTS.bands[Number(field.dataset.dtBand)];});
      update();status.textContent='已恢复默认参数，点击保存后保留。';
    }
    if(event.target.closest('[data-dt-parameters-save]') && projectReady && !saving && update()) {
      saving=true;parameters.inert=true;save.disabled=true;status.textContent='正在保存到项目…';
      try {
        const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({config:structuredClone(config),expectedRevision:projectRevision}),signal:AbortSignal.timeout(15000)});
        const payload=await response.json();
        if(!response.ok)throw new Error(payload.error || '保存失败');
        if(!Number.isInteger(payload.revision)||payload.revision<=projectRevision)throw new Error('保存结果无法确认');
        projectRevision=payload.revision;parameterState='saved';notify();status.textContent='已保存到项目 data/红利温度计参数配置.json。';
      } catch(error) {status.classList.add('dt-error');status.textContent=`未能确认保存：${error.message}。当前修改仍保留在页面，请检查本地服务；冲突时刷新后重试。`;}
      finally {saving=false;parameters.inert=false;save.disabled=false;}
    }
  });
  parameters.inert=true;save.disabled=true;status.textContent='正在读取项目参数…';
  const ready=(async()=>{
    try {
      const response=await fetcher(endpoint,{cache:'no-store',signal:AbortSignal.timeout(15000)}), payload=await response.json();
      if(!response.ok)throw new Error(payload.error || '读取失败');
      if(payload.schemaVersion!==1||!Number.isInteger(payload.revision)||payload.revision<0)throw new Error('项目配置格式无效');
      if(payload.config!==null){
        payload.config=normalizeDividendTemperatureParameters(payload.config);
        if(payload.config?.version!=='2.1'||validateDividendTemperatureParameters(payload.config).length)throw new Error('项目参数校验失败');
        config=payload.config;
        root.querySelectorAll('[data-dt-config]').forEach(field=>{field.value=field.dataset.dtConfig.endsWith('Timeframe') ? dividendTemperatureTimeframe(config,field.dataset.dtConfig) : config[field.dataset.dtConfig];});
        root.querySelectorAll('[data-dt-threshold]').forEach(field=>{field.value=config.thresholds[field.dataset.dtThreshold][Number(field.dataset.dtBoundary)];});
        root.querySelectorAll('[data-dt-weight]').forEach(field=>{field.value=config.weights[field.dataset.dtWeight];});
        root.querySelectorAll('[data-dt-band]').forEach(field=>{field.value=config.bands[Number(field.dataset.dtBand)];});
      }
      projectRevision=payload.revision;projectReady=true;update();
      parameterState=payload.config!==null ? 'saved' : 'local';notify();
      status.textContent=payload.config!==null ? '已载入项目配置。' : notice!=='当前使用默认参数。' ? notice : '项目尚无配置文件，点击保存后创建。';
    } catch(error) {parameterState='error';notify();status.classList.add('dt-error');status.textContent=`项目配置读取失败：${error.message}。已保留当前预览，请重启本地服务并刷新；未写入文件。`;}
    finally {parameters.inert=false;save.disabled=!projectReady;}
  })();

  return {refresh,ready,getSnapshot,getBacktestPoints,setInstrument(data,options={}){
    if(!externalMarket)return;
    market=dividendTemperatureETFData(data);request={loading:Boolean(options.loading),error:options.error || data?.sourceStatus?.error || ''};
    renderResult();
    if(!request.loading) restoreBacktest();
    if(live && !request.loading) void refreshBasket();
  },setSignal(value,error=''){signal=value;signalError=error;if(live) renderResult();}};
}

// Keep the two observation panels independent of the temperature result and its backtest.
function validDividendGrowth(data) {
  return data?.instrumentId==='515450' && /^\d{4}-\d\d-\d\d$/.test(data.date)
    && /^\d{4}-(03-31|06-30|09-30)$/.test(data.quarter) && Number.isInteger(data.year)
    && data.listed===50 && Number.isInteger(data.positive) && data.positive>0 && data.positive<=50
    && [data.profit,data.dividend].every(item=>item && Number.isInteger(item.count)
      && item.count>=0 && item.count<=data.positive && Number.isFinite(item.coverage)
      && item.coverage>=0 && item.coverage<=100 && (item.coverage<90 ? item.value===null : Number.isFinite(item.value)));
}

export function renderDividendGrowth(snapshot, {day, expected, loading, error} = {}) {
  const data=validDividendGrowth(snapshot) ? snapshot : null;
  const signed=value=>(value>0 ? '+' : '') + value.toFixed(2);
  const quarter=data && data.quarter.slice(0,4)+({ '03':'年一季度','06':'年上半年','09':'年前三季度' })[data.quarter.slice(5,7)];
  const measures=[['加权归母净利润同比',quarter,data?.profit],['加权每股现金分红同比',data && data.year+'年度',data?.dividend]];
  const rows=measures.map(([label,period,item])=>{
    const coverage=item && item.count<data.positive ? ' · 覆盖 '+item.count+' 只（'+item.coverage.toFixed(1)+'% 权重）' : '';
    const value=Number.isFinite(item?.value) ? signed(item.value)+'%' : '—';
    return `<div><dt>${label}</dt><dd>${value}</dd><small>${period || '待取得报告期'}${coverage}${item?.coverage<90 ? ' · 覆盖不足' : ''}</small></div>`;
  }).join('');
  const impacts=measures.map(([label,,item])=>Number.isFinite(item?.value) && Number.isFinite(item?.leader?.points)
    ? `<p>${label}中，贡献绝对值最大的是 ${temperatureEscape(item.leader.code)}（${signed(item.leader.points)} 个百分点）。</p>` : '').join('');
  const warning=[error, day && data && day!==data.date ? '权重日期与 ETF 收盘日 '+day+' 未对齐' : '',
    !day ? 'ETF 收盘日待核对' : data && expected && day===data.date && day<expected ? '权重待更新，应有收盘 '+expected : '', !data && !loading ? '暂无有效快照' : ''].filter(Boolean).join(' · ');
  return `<div class="dt-growth-head"><h3>成分股基本面观察</h3><span>515450 · 仅观察，不计分</span><a href="#dividend-growth-trend" data-dividend-view="dividend-history-view" data-dividend-target="dividend-growth-trend">对比历史走势</a></div>
    <dl>${rows}</dl>
    <div class="dt-growth-meta">${data ? '估算权重 '+data.date+' · '+data.positive+'/'+data.listed+' 只非零权重' : ''}
      <span role="status">${loading ? '更新中…' : ''}${temperatureEscape(warning)}</span></div>
    <details><summary>计算口径与主要贡献</summary>
      <p>${temperatureEscape(data?.source || '515450')}申赎清单股数 × Tushare 同日收盘价估算权重，与指数官方权重有差异。按有效权重加权个股同比，剔除缺数及基期非正的样本，覆盖低于 90% 时不显示增速。</p>
      <p>盈利取合并报表年初至报告期末归母净利润，与上年同期比较。分红按所属年度合计已实施并除息的税前每股现金分红，与上一年比较。未复权，送转股及特别分红可能影响同比。</p>
      ${impacts}</details>`;
}

export function initDividendGrowth(roots, initial, fetcher=globalThis.fetch, onUpdate=()=>{}) {
  let snapshot=validDividendGrowth(initial) ? initial : null;
  let active=null, checked='', expected='', error='';
  function paint(day) {
    for (const root of roots) {
      const open=root.querySelector('details')?.open;
      const focused=root.querySelector('summary')===root.ownerDocument.activeElement;
      root.innerHTML=renderDividendGrowth(snapshot,{day,expected,loading:Boolean(active),error});
      if(open) root.querySelector('details').open=true;
      if(focused) root.querySelector('summary').focus({preventScroll:true});
    }
  }
  paint();
  return async (day,force=false,expectedDate)=>{
    expected=expectedDate;
    if(!day || active?.day===day) return;
    active?.controller.abort();
    active=null;
    if(!force && checked===day && !error) {paint(day);return;}
    if(globalThis.location?.protocol==='file:') {
      error='离线快照，启动本地服务后可更新';paint(day);return;
    }
    const controller=new AbortController();
    active={day,controller};error='';paint(day);
    const timeout=setTimeout(()=>controller.abort(),120000);
    try {
      const response=await fetcher('/api/dividend-growth?date='+encodeURIComponent(day)+(force?'&refresh=1':''),{cache:'no-store',signal:controller.signal});
      const data=await response.json().catch(()=>null);
      if(active?.controller!==controller) return;
      if(!response.ok || data?.date!==day || !validDividendGrowth(data)) {
        error=data?.error || '基本面数据无法核验，请检查本地服务';
      } else {
        snapshot=data;checked=day;
      }
    } catch {
      if(active?.controller===controller) error='基本面刷新失败，请重试';
    } finally {
      clearTimeout(timeout);
      if(active?.controller===controller) {
        active=null;
        if(error && snapshot) error+='，保留上次读数';
        paint(day);
        onUpdate(snapshot,error);
      }
    }
  };
}
