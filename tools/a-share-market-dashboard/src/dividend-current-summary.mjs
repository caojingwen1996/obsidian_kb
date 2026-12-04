import { renderDividendTemperatureReading } from './dividend-temperature-view.mjs';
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
  const signalDate = /^\d{4}-\d{2}-\d{2}$/.test(data.priceThrough ?? '') && data.priceThrough <= (expectedDate || today) ? data.priceThrough : null;
  const signals = [...(data.signals ?? [])].filter(item => item.date <= (signalDate || today)).sort((a, b) => b.date.localeCompare(a.date));
  const describe = signal => signal ? { ...signal, entry: states.get(signal.id), suggested: signal.side === 'sell' ? Math.max(1, totals.outstanding) : signal.quantity } : null;
  const current = side => signalDate ? describe(signals.find(item => item.side === side && item.date === signalDate)) : null;
  const history = Object.fromEntries(['buy', 'sell'].map(side => [side, describe(signals.find(item => item.side === side && item.date !== signalDate))]));
  return { today, year, trading, expectedDate, signalDate, fresh, totals, triggered: dcsAnnualTriggered(data, today), buy: current('buy'), sell: current('sell'), history };
}

function dcsDecision(model, data, { loading, error, ledgerError }) {
  if (ledgerError) return { state: 'unknown', title: '记录待核验', note: '实际买卖记录无法读取，请到策略页检查。', quantities: false };
  if (!model.signalDate) return { state: 'unknown', title: loading ? '正在读取' : '暂无数据', note: '取得有效收盘数据后再判断，不将缺失数据视为未触发。', quantities: false };
  if (error) return { state: 'unknown', title: '数据待核验', note: '本轮价格更新失败，已保留已有数据，请核对后处理。', quantities: false };
  if (!data.readiness?.weekly || !data.readiness?.monthly || !data.readiness?.lower) return { state: 'unknown', title: '历史数据不足', note: '正式指标尚无足够的收盘周期，暂不判断加减仓。', quantities: false };
  const buy = model.buy && !model.buy.entry, sell = model.sell && !model.sell.entry;
  if (buy || sell) return { state: 'action', title: buy && sell ? '加减仓触发' : `${buy ? '加仓' : '减仓'} ${model[buy ? 'buy' : 'sell'].suggested}份`, note: '依据最新收盘确认，实际成交仍需手动记录。', quantities: true };
  if (model.buy || model.sell) return { state: 'handled', title: '本次已处理', note: '最新收盘信号已有处理记录，不重复提示执行。', quantities: true };
  if (data.incomplete) return { state: 'unknown', title: '数据待核验', note: '部分历史周期不完整，暂不能完整判定本次信号。', quantities: false };
  return { state: 'watch', title: '观望', note: '最近收盘未触发新的加仓或减仓条件。', quantities: true };
}

function dcsSignalLine(signal, verb, totals) {
  if (!signal) return '';
  const entry = signal.entry;
  const status = entry?.status === 'confirmed' ? `已确认${verb} ${entry.quantity}份`
    : entry?.status === 'skipped' ? '已跳过本次加仓' : entry?.status === 'deferred' ? '已暂缓本次减仓' : `待确认${verb} ${signal.suggested}份`;
  const note = signal.side === 'sell' && !entry ? totals.outstanding ? `按待卖出超额 ${totals.outstanding}份提示` : '无超额，默认提示减仓1份' : '';
  return `<p><b>${dcsEscape(status)}</b></p><p>${dcsEscape(signal.reasons.map(reason => DIVIDEND_PLAN_REASONS[reason]).join(' / '))}</p>${note ? `<p>${note}</p>` : ''}`;
}

function dcsRuleHint(side, model, decision, compact) {
  const verb=side==='buy' ? '加仓' : '减仓';
  if (!decision.quantities) return `<p><b>${dcsEscape(decision.title)}</b></p><p>${dcsEscape(decision.note)}</p>`;
  return model?.[side] ? dcsSignalLine(model[side],verb,model.totals)
    : `<p><b>未触发${verb}</b></p>${compact ? '' : `<p>最近收盘未满足${verb}规则。</p>`}`;
}

function dcsProgressGauge(annual) {
  const ratio = annual ? Math.max(0, Math.min(1, annual.bought / 10)) : 0;
  const angle = Math.PI * (1 - ratio), x = 118 + 68 * Math.cos(angle), y = 112 - 68 * Math.sin(angle);
  return `<div class="dcs-dial"><svg viewBox="0 0 236 140" role="img" aria-label="${annual ? `年度10份额度，已确认买入${annual.bought}份` : '买入记录待核验'}"><path class="dcs-dial-track" d="M28 112 A90 90 0 0 1 208 112"/><path class="dcs-dial-fill" d="M28 112 A90 90 0 0 1 208 112" pathLength="100" stroke-dasharray="${ratio * 100} 100"/>${annual ? `<line x1="118" y1="112" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}"/><circle cx="118" cy="112" r="4"/>` : ''}<text x="20" y="135">0</text><text x="118" y="14" text-anchor="middle">5</text><text x="216" y="135" text-anchor="end">10</text></svg></div>`;
}

function dcsTemperatureContent(temperature, expectedDate, compact = false) {
  const state=temperature?.parameterState;
  const unavailable=!temperature || ['loading','error','invalid'].includes(state);
  const result=temperature?.result;
  const dates=temperature?.dates ?? {};
  const reason=temperature?.request?.error || temperature?.signalError ? '本轮数据更新失败，保留上次有效读数，仅供参考。'
    : temperature?.request?.loading ? '正在更新数据，当前读数仅供参考。'
    : expectedDate && dates.close < expectedDate ? '最新收盘数据尚未齐备，当前温度仅供参考。' : result?.blockReason;
  const note=state==='saved' ? '按项目已保存参数计算' : state==='draft' ? '参数调整预览 · 尚未保存' : '按当前参数预览 · 尚未保存到项目';
  const empty=state==='error' ? '项目参数读取失败，请刷新后重试。' : state==='invalid' ? '参数未通过校验，请到温度计设置中修正。'
    : state==='loading' || !temperature ? '正在读取温度计参数与数据…' : '指标数据不足，暂不能计算温度。';
  const parameterNote = compact ? (state === 'saved' ? '' : note) : note + ' · 随收盘数据更新';
  const status = unavailable ? '' : [parameterNote, reason].filter(Boolean).map(dcsEscape).join('<br>');
  return `${unavailable || !result || result.errors.length ? `<p class="dcs-temperature-empty" role="status">${empty}</p>` : renderDividendTemperatureReading({...result,blockReason:reason},{summary:true})}${status ? `<p class="dcs-temperature-note" role="status">${status}</p>` : ''}`;
}

const dcsTemperatureTarget = 'href="#dt-simulator-title" data-dividend-view="dividend-management-view" data-dividend-target="dt-simulator-title" aria-label="查看温度计模型及指标评分"';

export function renderCurrentTemperature(temperature, expectedDate) {
  return `<a class="dcs-temperature-link" ${dcsTemperatureTarget}><div class="dcs-temperature" aria-label="实时温度计"><h3>实时温度计<span class="dcs-temperature-entry">查看指标明细</span></h3>${dcsTemperatureContent(temperature, expectedDate)}</div></a>`;
}

function dcsDates(model, data, market, job, today, temperature) {
  const rows = [['应有收盘', model?.expectedDate], ['年度统计', today.slice(0, 4)], ['更新计划', '每日 09:00 · 北京时间']];
  for(const [key,label] of [['close','温度计ETF收盘'],['dividend','中证红利股息率（000922）'],['bond','温度计国债'],['fetched','温度计读取时间']]) rows.push([label,temperature?.dates?.[key]]);
  const weekly = market?.latestWeeklyRsi, monthly = market?.latestMonthlyRsi;
  rows.push(['周RSI比较基准', market?.dailyRsiChanges?.week?.previousDate], ['月RSI比较基准', market?.dailyRsiChanges?.month?.previousDate]);
  const weekTime = weekly?.quoteAt || weekly?.date, monthTime = monthly?.quoteAt || monthly?.date;
  if (weekTime && weekTime === monthTime && Boolean(weekly?.quoteAt) === Boolean(monthly?.quoteAt)) rows.push([weekly?.quoteAt ? '周/月 RSI 报价' : '周/月 RSI 收盘', weekTime]);
  else {
    rows.push([weekly?.quoteAt ? '周 RSI 报价' : '周 RSI 收盘', weekTime]);
    rows.push([monthly?.quoteAt ? '月 RSI 报价' : '月 RSI 收盘', monthTime]);
  }
  rows.push(['最近任务日期', job?.runDate], ['任务完成时间', job?.endedAt]);
  for (const [key, label] of [['buy', '加仓'], ['sell', '减仓']]) {
    for (const [signal, prefix] of [[model?.[key], '当前'], [model?.history?.[key], '历史最近']]) {
      if (signal) rows.push([prefix + label + '触发', signal.date], [prefix + label + '成交', signal.entry?.executionDate]);
    }
  }
  return `<div class="dcs-dates"><p class="dcs-date-primary"><span>页面 <time datetime="${today}">${today}</time></span><span>收盘 <time>${dcsEscape(data.priceThrough || '待更新')}</time></span></p><details data-dcs-times><summary>时间明细</summary><dl>${rows.filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${dcsEscape(value)}</dd></div>`).join('')}</dl></details></div>`;
}

export function renderDividendCurrentSummary(data, raw, { now = new Date(), loading = false, error = '', job = null, market = null, temperature = null, todayOnly = false } = {}) {
  let model, ledgerError = '';
  try { model = dividendCurrentSummary(data, parseDividendPlanLedger(raw), now); }
  catch (issue) { ledgerError = `确认记录无法读取：${issue.message}。请到策略页检查。`; }
  const annual = model?.totals, today = dividendPlanToday(now), year = today.slice(0, 4);
  const triggered = model ? model.triggered : dcsAnnualTriggered(data, today);
  const decision = dcsDecision(model, data, { loading, error, ledgerError });
  const quantity = side => decision.quantities ? model?.[side] && !model[side].entry ? model[side].suggested : 0 : '—';
  const exceed = decision.quantities && model?.buy && !model.buy.entry ? Math.max(0, annual.bought + model.buy.suggested - 10) : 0;
  const actions = `<dl class="dcs-actions" aria-label="加仓与减仓提示" aria-live="polite">${[['buy','加仓'],['sell','减仓']].map(([side,verb])=>`<div data-dcs-rule="${side}"><dt>${verb}提示</dt><dd data-dcs-${side}>${quantity(side)}<small>份</small></dd><dd class="dcs-rule-hint">${dcsRuleHint(side,model,decision,todayOnly)}${side==='buy' && exceed ? `<p class="dcs-warning">本次确认后将超出年度额度 ${exceed}份</p>` : ''}</dd></div>`).join('')}</dl>`;
  if (todayOnly) {
    return `<a class="overview-card is-clickable-card dcs-overview" href="#dividend-signal-view" data-dividend-view="dividend-signal-view" aria-label="查看红利策略指标与信号">
      <div class="overview-card-head"><span>南方红利低波50ETF</span><strong>实时温度计</strong></div>
      <div class="dcs-temperature">${dcsTemperatureContent(temperature, model?.signalDate, true)}</div>
      ${actions}
      <span class="source-link">查看指标与信号 →</span>
    </a>`;
  }
  const todayCard = `<section class="dcs-today" aria-label="实时温度与策略状态">${renderCurrentTemperature(temperature, model?.signalDate)}${actions}</section>`;
  const quoteWarning = market?.latestWeeklyRsi?.warning;
  const officialMeterUrl = 'https://wap.southernfund.com/new//#/micro/bonusThermometer/index?_p=a2b2b75c';
  const status = job?.status;
  const jobText = status ? `最近任务 · ${{ success: '更新完成', partial: '部分更新失败', failed: '更新失败', skipped: '非交易日跳过', running: '正在更新' }[status] ?? status}` : '尚未取得后台执行记录';
  const warnings = [ledgerError, error, job?.error].filter(Boolean);
  return `<section class="dcs-sheet" aria-labelledby="dcs-title" data-dcs-state="${decision.state}"><header><h2 id="dcs-title">今日指示</h2>${dcsDates(model, data, market, job, today, temperature)}</header>
    <div class="dcs-grid"><section class="dcs-progress" aria-labelledby="dcs-progress-title"><h3 id="dcs-progress-title">年度买入进度</h3>${dcsProgressGauge(annual)}<strong class="dcs-bought" data-dcs-bought>${annual ? annual.bought : '—'}<small> / 10份</small></strong><p>仅计手动确认的实际买入</p><div class="dcs-quota-line"><span>已触发</span><b data-dcs-triggered>${triggered ?? '—'}份</b></div><div class="dcs-quota-line"><span>已买入</span><b data-dcs-purchased>${annual ? annual.bought : '—'}份</b></div><div class="dcs-quota-line"><span>剩余额度</span><b data-dcs-remaining>${annual ? annual.remaining : '—'}份</b></div><button type="button" data-dividend-view="dividend-management-view">前往策略页处理</button></section>
    ${todayCard}
    <section class="dcs-observation" aria-labelledby="dcs-observation-title">
      <div class="dcs-meter-heading"><h3 id="dcs-observation-title">南方基金红利温度计</h3>
        <div><button type="button" data-dcs-refresh-meter aria-label="刷新南方基金温度计">刷新</button>
        <a href="${officialMeterUrl}" target="_blank" rel="noopener noreferrer">官网</a></div>
      </div>
      <div class="dcs-meter-card">
        <iframe title="南方基金官方红利温度计" loading="lazy" tabindex="-1" inert sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" src="${officialMeterUrl}"></iframe>
        <a href="${officialMeterUrl}" target="_blank" rel="noopener noreferrer" aria-label="在南方基金官网查看当前及历史红利温度"></a>
      </div></section></div>
    <footer><p>每日更新收盘数据${loading ? ' · 正在更新…' : ''}</p><p>${dcsEscape(jobText)}</p>${warnings.length ? `<p class="dcs-error" role="status">${dcsEscape(warnings.join('；'))}</p>` : ''}${data.incomplete ? '<p class="dcs-error">部分历史周期不完整，相关信号未生成。</p>' : ''}</footer>
    <details class="dcs-details" data-dcs-details><summary>历史记录与判定说明</summary><div class="dcs-history"><section><h3>历史最近一次加仓</h3>${model?.history.buy ? dcsSignalLine(model.history.buy, '加仓', annual) : '<p>暂无更早的已确认触发</p>'}</section><section><h3>历史最近一次减仓</h3>${model?.history.sell ? dcsSignalLine(model.history.sell, '减仓', annual) : '<p>暂无更早的已确认触发</p>'}</section></div><p>上述历史记录不作为今日新增指示。加减仓提示按最近已保存的收盘日判断，盘前、盘中及休市日沿用该日结果；新收盘数据入库后切换，已有处理记录不重复提示。待确认信号不计入买入进度，买卖确认仍在策略页处理。</p><p>已触发按本年度加仓信号对应的份数累计，同日多条件取较大值，包含尚未买入或已跳过的信号；已买入按实际成交日期归入年度，仅统计手动确认份数。剩余额度为10份减去已买入，最低为0；卖出不恢复额度。</p>${quoteWarning ? `<p>行情说明：${dcsEscape(quoteWarning)}</p>` : ''}</details></section>`;
}

export function renderDividendCurrentSummaryFromStorage(root, data, options = {}, overviewRoot = null) {
  if (!root) return;
  const open = root.querySelector('[data-dcs-details]')?.open ?? false;
  const timesOpen = root.querySelector('[data-dcs-times]')?.open ?? false;
  let ledger;
  try { ledger = root.ownerDocument.defaultView.localStorage.getItem(DIVIDEND_PLAN_KEY); }
  catch { ledger = 'unreadable'; }
  const next = root.ownerDocument.createElement('template');
  next.innerHTML = renderDividendCurrentSummary(data, ledger, options);
  const sheet = root.querySelector('.dcs-sheet');
  if (sheet) {
    // Keep the official page connected so quote polling preserves its scroll position.
    sheet.dataset.dcsState = next.content.firstElementChild.dataset.dcsState;
    for (const selector of ['header', '.dcs-progress', '.dcs-today', 'footer', '.dcs-details']) {
      sheet.querySelector(selector).replaceWith(next.content.querySelector(selector));
    }
  } else {
    root.replaceChildren(next.content);
    const card = root.querySelector('.dcs-meter-card');
    // The official mobile page sizes its dial on initial load. Keep its viewport
    // fixed and scale the measured card as the dashboard column changes width.
    const resize = new ResizeObserver(([entry]) => {
      card.style.setProperty('--meter-scale', String(entry.contentRect.width / 374));
    });
    resize.observe(card);
    root.querySelector('[data-dcs-refresh-meter]').addEventListener('click', () => {
      const frame = root.querySelector('.dcs-observation iframe');
      frame.replaceWith(frame.cloneNode(false));
    });
  }
  if (overviewRoot) {
    const markup = renderDividendCurrentSummary(data, ledger, { ...options, todayOnly: true });
    const restoreFocus = overviewRoot.contains(root.ownerDocument.activeElement);
    overviewRoot.innerHTML = markup;
    if (restoreFocus) overviewRoot.querySelector('.dcs-overview')?.focus({ preventScroll: true });
  }
  const details = root.querySelector('[data-dcs-details]');
  if (details) details.open = open;
  const times = root.querySelector('[data-dcs-times]');
  if (times) times.open = timesOpen;
}
