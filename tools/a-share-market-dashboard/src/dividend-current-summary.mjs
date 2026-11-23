import { DIVIDEND_PLAN_KEY, DIVIDEND_PLAN_REASONS, dividendPlanToday, dividendPlanLatest, dividendPlanTotals, parseDividendPlanLedger } from './dividend-plan.mjs';
import { cnTradingDay } from './cn-trading-calendar.mjs';

const dcsEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function dcsAnnualTriggered(data, today) {
  const year = today.slice(0, 4);
  if (!data.priceThrough || data.priceThrough < `${year}-01-01` || data.incomplete
    || !data.readiness?.weekly || !data.readiness?.lower) return null;
  return (data.signals ?? []).filter(signal => signal.side === 'buy' && signal.date.startsWith(`${year}-`)
    && signal.date <= today && signal.date <= data.priceThrough).reduce((sum, signal) => sum + signal.quantity, 0);
}

function dcsExpectedClose(today, now) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hourCycle: 'h23' }).format(now));
  const start = Date.parse(`${today}T00:00:00Z`) - (hour < 15 ? 86400000 : 0);
  for (let i = 0; i < 32; i++) {
    const date = new Date(start - i * 86400000).toISOString().slice(0, 10), open = cnTradingDay(date);
    if (open === null) return null;
    if (open) return date;
  }
  return null;
}

export function dividendCurrentSummary(data, ledger, now = new Date()) {
  const today = dividendPlanToday(now), year = today.slice(0, 4), trading = cnTradingDay(today);
  const totals = dividendPlanTotals(ledger, year, today), states = dividendPlanLatest(ledger);
  const expectedDate = dcsExpectedClose(today, now), fresh = Boolean(expectedDate && data.priceThrough === expectedDate);
  const signals = [...(data.signals ?? [])].filter(item => item.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const describe = signal => signal ? { ...signal, entry: states.get(signal.id), suggested: signal.side === 'sell' ? Math.max(1, totals.outstanding) : signal.quantity } : null;
  const current = side => trading && fresh ? describe(signals.find(item => item.side === side && item.date === expectedDate)) : null;
  const history = Object.fromEntries(['buy', 'sell'].map(side => [side, describe(signals.find(item => item.side === side && item.date !== (trading && fresh ? expectedDate : null)))]));
  return { today, year, trading, expectedDate, fresh, totals, triggered: dcsAnnualTriggered(data, today), buy: current('buy'), sell: current('sell'), history };
}

function dcsDecision(model, data, { loading, error, ledgerError }) {
  if (ledgerError) return { state: 'unknown', title: '记录待核验', note: '实际买卖记录无法读取，请到策略页检查。', quantities: false };
  if (model.trading === false) return { state: 'rest', title: '今日休市', note: '非交易日，不产生新的加减仓指示。', quantities: true };
  if (model.trading === null || !model.expectedDate) return { state: 'unknown', title: '日历待更新', note: '交易日历未覆盖当前日期，暂不判断今日动作。', quantities: false };
  if (!data.priceThrough) return { state: 'unknown', title: loading ? '正在读取' : '暂无数据', note: '取得有效收盘数据后再判断，不将缺失数据视为未触发。', quantities: false };
  if (!model.fresh) return { state: 'unknown', title: '等待更新', note: `应更新至 ${model.expectedDate} 收盘，目前数据截至 ${data.priceThrough}。`, quantities: false };
  if (error) return { state: 'unknown', title: '数据待核验', note: '本轮价格更新失败，已保留已有数据，请核对后处理。', quantities: false };
  if (!data.readiness?.weekly || !data.readiness?.monthly || !data.readiness?.lower) return { state: 'unknown', title: '历史数据不足', note: '正式指标尚无足够的收盘周期，暂不判断加减仓。', quantities: false };
  const buy = model.buy && !model.buy.entry, sell = model.sell && !model.sell.entry;
  if (buy || sell) return { state: 'action', title: buy && sell ? '加减仓触发' : `${buy ? '加仓' : '减仓'} ${model[buy ? 'buy' : 'sell'].suggested}份`, note: `依据 ${model.expectedDate} 收盘确认，实际成交仍需手动记录。`, quantities: true };
  if (model.buy || model.sell) return { state: 'handled', title: '本次已处理', note: '最新收盘信号已有处理记录，不重复提示执行。', quantities: true };
  if (data.incomplete) return { state: 'unknown', title: '数据待核验', note: '部分历史周期不完整，暂不能完整判定本次信号。', quantities: false };
  return { state: 'watch', title: '观望', note: '最近收盘未触发新的加仓或减仓条件。', quantities: true };
}

function dcsSignalLine(signal, verb, totals) {
  if (!signal) return '';
  const entry = signal.entry;
  const status = entry?.status === 'confirmed' ? `已确认${verb} ${entry.quantity}份 · 成交日 ${entry.executionDate}`
    : entry?.status === 'skipped' ? '已跳过本次加仓' : entry?.status === 'deferred' ? '已暂缓本次减仓' : `待确认${verb} ${signal.suggested}份`;
  const note = signal.side === 'sell' && !entry ? totals.outstanding ? `按待卖出超额 ${totals.outstanding}份提示` : '无超额，默认提示减仓1份' : '';
  return `<p><b>${dcsEscape(status)}</b></p><p>${dcsEscape(signal.reasons.map(reason => DIVIDEND_PLAN_REASONS[reason]).join(' / '))}</p><p>触发日 ${dcsEscape(signal.date)}${note ? ` · ${note}` : ''}</p>`;
}

function dcsProgressGauge(annual) {
  const ratio = annual ? Math.max(0, Math.min(1, annual.bought / 10)) : 0;
  const angle = Math.PI * (1 - ratio), x = 118 + 68 * Math.cos(angle), y = 112 - 68 * Math.sin(angle);
  return `<div class="dcs-dial"><svg viewBox="0 0 236 140" role="img" aria-label="${annual ? `年度10份额度，已确认买入${annual.bought}份` : '买入记录待核验'}"><path class="dcs-dial-track" d="M28 112 A90 90 0 0 1 208 112"/><path class="dcs-dial-fill" d="M28 112 A90 90 0 0 1 208 112" pathLength="100" stroke-dasharray="${ratio * 100} 100"/>${annual ? `<line x1="118" y1="112" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}"/><circle cx="118" cy="112" r="4"/>` : ''}<text x="20" y="135">0</text><text x="118" y="14" text-anchor="middle">5</text><text x="216" y="135" text-anchor="end">10</text></svg></div>`;
}

function dcsReading(reading, label, rule) {
  const value = Number.isFinite(reading?.value) ? reading.value.toFixed(2) : '—';
  const time = reading?.quoteAt ? `报价 ${reading.quoteAt} · 估算` : reading?.date ? `收盘日 ${reading.date}${reading.status === 'confirmed' ? '' : ' · 动态值'}` : '暂无有效数据';
  return `<div class="dcs-reading"><div><h4>${label} RSI(6)</h4><strong>${value}</strong></div><p>${rule}</p><p>${dcsEscape(time)}</p></div>`;
}

export function renderDividendCurrentSummary(data, raw, { now = new Date(), loading = false, error = '', job = null, market = null } = {}) {
  let model, ledgerError = '';
  try { model = dividendCurrentSummary(data, parseDividendPlanLedger(raw), now); }
  catch (issue) { ledgerError = `确认记录无法读取：${issue.message}。请到策略页检查。`; }
  const annual = model?.totals, today = dividendPlanToday(now), year = today.slice(0, 4);
  const triggered = model ? model.triggered : dcsAnnualTriggered(data, today);
  const decision = dcsDecision(model, data, { loading, error, ledgerError });
  const quantity = side => decision.quantities ? model?.[side] && !model[side].entry ? model[side].suggested : 0 : '—';
  const exceed = decision.quantities && model?.buy && !model.buy.entry ? Math.max(0, annual.bought + model.buy.suggested - 10) : 0;
  const quoteWarning = market?.latestWeeklyRsi?.warning;
  const observationWarning = quoteWarning?.startsWith('报价更新失败') ? '盘中报价更新失败，保留上次有效读数与时间。' : quoteWarning;
  const status = job?.status;
  const jobText = status ? `最近任务 ${job.runDate} · ${{ success: '更新完成', partial: '部分更新失败', failed: '更新失败', skipped: '非交易日跳过', running: '正在更新' }[status] ?? status}` : '尚未取得后台执行记录';
  const warnings = [ledgerError, error, job?.error].filter(Boolean);
  return `<section class="dcs-sheet" aria-labelledby="dcs-title" data-dcs-state="${decision.state}"><header><h2 id="dcs-title">今日指示</h2><p><time datetime="${today}">${today}</time><span>南方红利低波50ETF · 515450</span></p></header>
    <div class="dcs-grid"><section class="dcs-progress" aria-labelledby="dcs-progress-title"><h3 id="dcs-progress-title">年度买入进度 <span>${year}</span></h3>${dcsProgressGauge(annual)}<strong class="dcs-bought" data-dcs-bought>${annual ? annual.bought : '—'}<small> / 10份</small></strong><p>仅计手动确认的实际买入</p><div class="dcs-quota-line"><span>已触发</span><b data-dcs-triggered>${triggered ?? '—'}份</b></div><div class="dcs-quota-line"><span>已买入</span><b data-dcs-purchased>${annual ? annual.bought : '—'}份</b></div><div class="dcs-quota-line"><span>剩余额度</span><b data-dcs-remaining>${annual ? annual.remaining : '—'}份</b></div></section>
    <section class="dcs-today" aria-label="今日策略动作"><p class="dcs-basis">${model?.fresh ? `信号依据 ${model.expectedDate} 收盘` : `收盘数据 ${dcsEscape(data.priceThrough || '待更新')}`}</p><strong class="dcs-headline" data-dcs-headline role="status">${decision.title}</strong><p class="dcs-instruction">${dcsEscape(decision.note)}</p><dl class="dcs-actions"><div><dt>加仓指示</dt><dd data-dcs-buy>${quantity('buy')}<small>份</small></dd></div><div><dt>减仓指示</dt><dd data-dcs-sell>${quantity('sell')}<small>份</small></dd></div></dl><div class="dcs-today-reasons">${decision.quantities ? dcsSignalLine(model?.buy, '加仓', annual) + dcsSignalLine(model?.sell, '减仓', annual) : ''}</div>${exceed ? `<p class="dcs-warning">本次确认后将超出年度额度 ${exceed}份</p>` : ''}<button type="button" data-dividend-view="dividend-management-view">前往策略页处理</button></section>
    <section class="dcs-observation" aria-labelledby="dcs-observation-title"><h3 id="dcs-observation-title">行情观察</h3>${dcsReading(market?.latestWeeklyRsi, '周线', '加仓条件：下穿30 / 25')}${dcsReading(market?.latestMonthlyRsi, '月线', '减仓条件：动态上穿80 · 日收盘确认')}<p class="dcs-observation-note">盘中读数仅供观察，报价可能延迟；周线信号按周收盘确认，月线动态上穿80按日收盘确认。</p>${observationWarning ? `<p class="dcs-observation-note">${dcsEscape(observationWarning)}</p>` : ''}</section></div>
    <footer><p>每日 09:00 更新收盘数据 · 北京时间${loading ? ' · 正在更新…' : ''}</p><p>${dcsEscape(jobText)}</p>${warnings.length ? `<p class="dcs-error" role="status">${dcsEscape(warnings.join('；'))}</p>` : ''}${data.incomplete ? '<p class="dcs-error">部分历史周期不完整，相关信号未生成。</p>' : ''}</footer>
    <details class="dcs-details" data-dcs-details><summary>历史记录与判定说明</summary><div class="dcs-history"><section><h3>历史最近一次加仓</h3>${model?.history.buy ? dcsSignalLine(model.history.buy, '加仓', annual) : '<p>暂无更早的已确认触发</p>'}</section><section><h3>历史最近一次减仓</h3>${model?.history.sell ? dcsSignalLine(model.history.sell, '减仓', annual) : '<p>暂无更早的已确认触发</p>'}</section></div><p>上述历史记录不作为今日新增指示。盘前和盘中使用上一交易日收盘结果；收盘后等待当日日线更新。休市日不提示新增动作。待确认信号不计入买入进度，买卖确认仍在策略页处理。</p><p>已触发按本年度加仓信号对应的份数累计，同日多条件取较大值，包含尚未买入或已跳过的信号；已买入按实际成交日期归入年度，仅统计手动确认份数。剩余额度为10份减去已买入，最低为0；卖出不恢复额度。</p>${quoteWarning ? `<p>行情说明：${dcsEscape(quoteWarning)}</p>` : ''}</details></section>`;
}

export function renderDividendCurrentSummaryFromStorage(root, data, options = {}) {
  if (!root) return;
  const open = root.querySelector('[data-dcs-details]')?.open ?? false;
  try { root.innerHTML = renderDividendCurrentSummary(data, root.ownerDocument.defaultView.localStorage.getItem(DIVIDEND_PLAN_KEY), options); }
  catch (error) { root.innerHTML = renderDividendCurrentSummary(data, 'unreadable', { ...options, error: error.message }); }
  const details = root.querySelector('[data-dcs-details]');
  if (details) details.open = open;
}
