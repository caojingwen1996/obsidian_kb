import { DIVIDEND_PLAN_KEY, DIVIDEND_PLAN_QUOTA, DIVIDEND_PLAN_REASONS, dividendPlanToday, calculateDividendPlanSignals, parseDividendPlanLedger, dividendPlanLatest, dividendPlanTotals, appendDividendPlanEntry, saveDividendPlanLedger } from './dividend-plan.mjs';

function dpEscape(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function dpReasons(reasons) {
  return reasons.map(reason => `<span class="dp-reason"><i aria-hidden="true" class="dp-signal ${reason === 'rsi30' ? 'dp-30' : reason === 'lower' ? 'dp-lower' : reason === 'sell80' ? 'dp-up' : ''}"></i>${DIVIDEND_PLAN_REASONS[reason]}</span>`).join('');
}

export function renderDividendPlanDetails(data = {}) {
  return `<article class="dp-sheet dp-strategy-details" aria-labelledby="dp-strategy-details-title">
    <header class="dp-sectionhead"><h2 id="dp-strategy-details-title">策略详情</h2></header>
    <p class="dp-footnote">信号提供计划提示，实际买卖须在上方手动确认后记账。</p>
    <div class="dp-rules-grid">
      <section aria-labelledby="dp-buy-rules-title"><h3 id="dp-buy-rules-title">买入规则</h3>
        <dl class="dp-rule-rows"><div><dt>${dpReasons(['rsi30'])}</dt><dd>买入 <strong>1</strong> 份</dd></div><div><dt>${dpReasons(['rsi25'])}</dt><dd>买入 <strong>5</strong> 份</dd></div><div><dt>${dpReasons(['lower'])}</dt><dd>买入 <strong>1</strong> 份</dd></div></dl>
        <p class="dp-footnote">同日触发多项买入条件，取最大份数，不相加。</p>
      </section>
      <section aria-labelledby="dp-sell-rules-title"><h3 id="dp-sell-rules-title">卖出规则</h3>
        <dl class="dp-rule-rows"><div><dt>触发条件</dt><dd>${dpReasons(['sell80'])}</dd></div><div><dt>有待卖出超额</dt><dd>卖出超额份数</dd></div><div><dt>无待卖出超额</dt><dd>默认卖出 <strong>1</strong> 份</dd></div></dl>
        <p class="dp-footnote">确认卖出后，优先扣除最早年度尚未卖出的超额。</p>
        <p class="dp-footnote">卖出依据：根据你的回测观察，月线 RSI(6) 超过 80 后，可能出现持续月级别的回撤，因此设置减仓提示。</p>
      </section>
    </div>
    <section class="dp-allocation-rules" aria-labelledby="dp-allocation-rules-title"><div class="dp-sectionhead"><h3 id="dp-allocation-rules-title">加仓计划</h3><span class="dp-secondary">按自然年管理 · 按实际成交日期统计</span></div>
      <dl class="dp-allocation-grid"><div><dt>年度额度</dt><dd>每年 <strong>${DIVIDEND_PLAN_QUOTA}份</strong>。额度用满仍可买入，再次触发时提示超出份数。</dd></div><div><dt>确认后累计</dt><dd>只累计手动确认的实际买入。待确认分段半透明，确认后变实心。</dd></div><div><dt>跨年处理</dt><dd>未用额度不结转；未卖出超额继续结转，卖出时优先扣除。</dd></div><div><dt>卖出与额度</dt><dd>卖出不减少年度累计已买入，也不恢复当年已用额度。</dd></div></dl>
    </section>
    <details data-dp-details="rules"><summary>计算口径与执行细则</summary><ul class="dp-rule-list"><li>RSI采用Wilder(6)。周线下穿按周末收盘确认；月线动态上穿80按日收盘确认，前一交易日小于80、当天大于或等于80即触发。当月用当天收盘替换当月价格，无需等待月底；连续高位不重复，回落至80以下后再次上穿可重新触发，月底回落不撤销已确认信号。盘中报价仅观察。</li><li>周线下轨为BOLL(20,2)，日收盘价触及或低于下轨即产生当日信号；回放仅使用当日可知价格，不引用未来周末价格。</li><li>图上的下穿20没有独立买入档位；如果同周同时下穿25，按5份提示。从25以下单独下穿20不新增RSI买入信号。</li><li>实际成交份数可以与建议不同。按成交日期计入年度，补记历史会重新计算后续年度超额。同日买入与卖出分别处理，不自动抵销。</li><li>同一信号仅可确认一次；跳过、暂缓不增加份数，可以重新处理。首次使用为空账册，历史信号不会自动变成真实买卖记录。</li><li>卖出先扣最早年度超额；剩余卖出计入成交年度，参与该年“买入－${DIVIDEND_PLAN_QUOTA}－已分配卖出”的超额计算，最低为0。实际份数请按真实成交登记，本页不核验未登记的证券持仓。</li></ul><p>已确认信号截至：周线 ${dpEscape(data.weeklyThrough ?? '暂无数据')}；月线动态RSI（日收盘）${dpEscape(data.monthlyThrough ?? '暂无数据')}。历史信号用于核对和补记，不代表今天仍在触发。</p></details>
  </article>`;
}

export function initDividendPlan(root, { storage, now = () => new Date(), onRefresh = () => {} } = {}) {
  if (!root) return null;
  let raw = null, ledger = parseDividendPlanLedger(null), ledgerError = '', feedback = '', saving = false;
  let data = { signals: [], priceThrough: null }, sourceError = '', loading = true, signature = '';
  let year = dividendPlanToday(now()).slice(0, 4), selectedId = '', quantity = '', executionDate = dividendPlanToday(now()), page = 0, reopened = '';
  const doc = root.ownerDocument, win = doc.defaultView;
  function readLedger() {
    try { storage ??= win.localStorage; raw = storage.getItem(DIVIDEND_PLAN_KEY); ledger = parseDividendPlanLedger(raw); ledgerError = ''; }
    catch (error) { ledgerError = `无法读取已确认记录：${error.message}`; }
  }
  readLedger();
  const selected = () => data.signals.find(signal => signal.id === selectedId);
  const resolved = () => {
    const entry = dividendPlanLatest(ledger).get(selectedId);
    return reopened === selectedId && entry?.status !== 'confirmed' ? null : entry;
  };
  const totals = () => dividendPlanTotals(ledger, year);
  function suggestion(signal) {
    return signal?.side === 'sell' ? Math.max(1, dividendPlanTotals(ledger, executionDate.slice(0, 4), executionDate).outstanding) : signal?.quantity ?? 0;
  }
  function choose(id) {
    selectedId = id;
    executionDate = dividendPlanToday(now());
    quantity = String(suggestion(selected()));
  }
  function inputError() {
    const value = Number(quantity), signal = selected();
    if (!Number.isSafeInteger(value) || value < 1) return { field: 'quantity', message: '请输入可精确记录的正整数份数。' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(executionDate) || executionDate < signal?.date || executionDate > dividendPlanToday(now())) return { field: 'date', message: '成交日期须在触发日与今天之间。' };
    return '';
  }
  function renderMeter() {
    const annual = totals(), signal = selected();
    const pending = signal?.side === 'buy' && !resolved() && !ledgerError && !inputError() && executionDate.startsWith(year) ? Number(quantity) : 0;
    const count = Math.max(DIVIDEND_PLAN_QUOTA, annual.bought + pending);
    // Preserve individual units in normal use; aggregate large ledgers without thousands of DOM nodes.
    const step = Math.max(1, Math.ceil((count - 10) / 190));
    const blocks = [];
    for (let i = 0; i < count;) {
      const size = i < 10 ? 1 : Math.min(step, count - i, i < annual.bought ? annual.bought - i : count - i);
      blocks.push(`<span class="${i < annual.bought + pending ? i < 10 ? 'dp-used' : 'dp-over' : ''}${i >= annual.bought && i < annual.bought + pending ? ' dp-pending' : ''}" style="flex-grow:${size}"></span>`);
      i += size;
    }
    const meter = root.querySelector('[data-dp-meter]');
    meter.innerHTML = blocks.join('');
    meter.setAttribute('aria-label', `已确认买入${annual.bought}份，待确认${pending}份，年度额度10份`);
    root.querySelector('[data-dp-meter-label]').textContent = `年度额度使用：${Math.min(10, annual.bought)} / 10份`;
    root.querySelector('[data-dp-meter-right]').textContent = annual.bought > 10 ? `累计买入超出${annual.bought - 10}份` : `剩余额度${annual.remaining}份`;
    root.querySelector('[data-dp-meter-key]').textContent = `${pending ? `实心：已确认 ${annual.bought}份 · 半透明：待确认 ${pending}份` : '实心：已确认买入；浅灰：未用额度'}${step > 1 ? ' · 超额部分合并显示，份数以上方数字为准' : ''}`;
  }
  function renderNotice() {
    const signal = selected(), notice = root.querySelector('[data-dp-notice]');
    if (!signal || !notice) return;
    const amount = Number(quantity), annual = dividendPlanTotals(ledger, executionDate.slice(0, 4), executionDate);
    const issue = inputError();
    const planned = root.querySelector('[data-dp-planned]');
    if (planned) planned.textContent = `${signal.side === 'buy' ? '计划买入' : '提示卖出'} ${suggestion(signal)}份`;
    const sell = signal.side === 'sell', over = !sell && annual.bought + amount > 10;
    notice.dataset.tone = over ? 'warning' : sell ? 'sell' : 'normal';
    notice.hidden = Boolean(issue || ledgerError);
    for (const input of root.querySelectorAll('[data-dp-field]')) {
      const invalid = issue?.field === input.dataset.dpField;
      input.setAttribute('aria-invalid', String(invalid));
      const hint = root.querySelector(`#dp-error-${input.dataset.dpField}`);
      hint.textContent = invalid ? issue.message : '';
    }
    if (!notice.hidden) {
      const metrics = sell
        ? [['待卖出超额', annual.outstanding], ['本次卖出', amount], ['确认后待卖超额', Math.max(0, annual.outstanding - amount)]]
        : [['截至成交日已买', annual.bought], ['确认后累计', annual.bought + amount],
           [over ? '超出额度' : '剩余额度', Math.abs(DIVIDEND_PLAN_QUOTA - annual.bought - amount)]];
      const title = sell ? (annual.outstanding ? '优先扣除最早年度超额' : '无待卖出超额，默认卖出1份')
        : over ? '本次买入将超过年度额度' : '年度额度内买入';
      notice.innerHTML = `<div class="dp-preview-head"><strong>${title}</strong><span>${executionDate.slice(0, 4)} 年度</span></div>
        <dl class="dp-preview-values">${metrics.map(([label,value]) => `<div><dt>${label}</dt><dd>${value}<small>份</small></dd></div>`).join('')}</dl>
        ${sell && amount > annual.outstanding ? '<p>超过待卖超额的部分计入普通卖出。</p>' : ''}`;
    }
    const button = root.querySelector('[data-dp-confirm]');
    if (button) button.disabled = Boolean(issue || ledgerError || saving);
  }
  function revealSelection(list) {
    const row = list?.querySelector(':checked')?.closest('label');
    if (!row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }
  let lastWidth;
  new win.ResizeObserver(([entry]) => {
    if (entry.contentRect.width === lastWidth) return;
    lastWidth = entry.contentRect.width;
    revealSelection(root.querySelector('.dp-queue-list'));
  }).observe(root);
  function render() {
    const active = doc.activeElement, field = root.contains(active) ? active?.dataset.dpField : null;
    const oldList = root.querySelector('.dp-queue-list');
    const listScroll = oldList?.dataset.year === year ? oldList.scrollTop : 0;
    const previousId = oldList?.querySelector('[checked]')?.value;
    const expanded = [...root.querySelectorAll('details[open]')].map(node => node.dataset.dpDetails);
    const annual = totals(), statuses = dividendPlanLatest(ledger);
    const years = [...new Set([dividendPlanToday(now()).slice(0, 4), year, ...data.signals.map(item => item.date.slice(0, 4)), ...ledger.entries.flatMap(entry => [entry.signalDate.slice(0, 4), entry.executionDate?.slice(0, 4)].filter(Boolean))])].sort().reverse();
    const candidates = data.signals.filter(item => item.date.startsWith(year) &&
      (!statuses.has(item.id) || (item.id === reopened && statuses.get(item.id).status !== 'confirmed')));
    if (!candidates.some(item => item.id === selectedId)) {
      reopened = '';
      choose(candidates[0]?.id ?? '');
    }
    const signal = selected();
    const records = [...ledger.entries].reverse().filter(entry => (entry.executionDate ?? entry.signalDate).startsWith(year));
    page = Math.min(page, Math.max(0, Math.ceil(records.length / 10) - 1));
    const queue = `<section class="dp-queue" aria-labelledby="dp-queue-title">
      <header><h4 id="dp-queue-title">历史信号</h4><span>${candidates.length} 条待处理</span></header>
      <div class="dp-queue-list" role="radiogroup" aria-labelledby="dp-queue-title" data-year="${year}">${candidates.map(item => {
        return `<label class="dp-queue-row"><input type="radio" name="dp-history-signal" data-dp-signal value="${dpEscape(item.id)}" ${item.id === selectedId ? 'checked' : ''} ${saving ? 'disabled' : ''}>
          <span class="dp-queue-copy"><span class="dp-queue-meta"><time>${item.date}</time><span>${item.side === 'buy' ? '买入' : '卖出'}${item.id === reopened ? ' · 重新处理' : ''}</span></span>
          <span class="dp-queue-trigger">${item.reasons.map(reason => DIVIDEND_PLAN_REASONS[reason]).join(' / ')}</span></span></label>`;
      }).join('')}</div></section>`;
    const actions = signal ? `<section class="dp-entry" aria-labelledby="dp-plan-title">
        <p class="dp-signal-date"><time>${signal.date}</time> · ${signal.date < dividendPlanToday(now()) ? '历史触发' : '当日触发'}</p>
        <h4 class="dp-actiontitle" id="dp-plan-title" data-dp-planned></h4>
        <div class="dp-reasons">${dpReasons(signal.reasons)}</div>
        <h4 class="dp-entry-label">登记实际成交</h4>
        <div class="dp-execution"><label>实际${signal.side === 'buy' ? '买入' : '卖出'}份数<input type="number" min="1" step="1" inputmode="numeric" data-dp-field="quantity" value="${dpEscape(quantity)}" aria-describedby="dp-error-quantity"><span id="dp-error-quantity" class="dp-input-error"></span></label>
        <label>成交日期<input type="date" data-dp-field="date" min="${signal.date}" max="${dividendPlanToday(now())}" value="${dpEscape(executionDate)}" aria-describedby="dp-error-date"><span id="dp-error-date" class="dp-input-error"></span></label></div>
        <div class="dp-notice" data-dp-notice></div>
        <div class="dp-entry-actions"><button type="button" class="dp-primary" data-dp-confirm ${ledgerError || saving ? 'disabled' : ''}>${saving ? '正在保存…' : `确认已${signal.side === 'buy' ? '买入' : '卖出'}`}</button>
        <button type="button" data-dp-skip ${ledgerError || saving ? 'disabled' : ''}>${signal.side === 'buy' ? '跳过本次' : '暂缓处理'}</button></div>
      </section>`
      : `<p class="dp-empty">${loading && !data.priceThrough ? '正在读取行情与触发信号…' : !data.priceThrough ? '暂无可用行情，请刷新重试。已保存记录仍保留。' : `${year} 年暂无待处理信号。`}</p>`;
    root.innerHTML = `<article class="dp-sheet" aria-labelledby="dp-title"><section class="dp-annual"><header class="dp-sectionhead"><h2 id="dp-title">加仓计划</h2><label class="dp-secondary">年度 <select data-dp-year ${saving ? 'disabled' : ''} aria-label="加仓计划年度">${years.map(value => `<option ${value === year ? 'selected' : ''}>${value}</option>`).join('')}</select></label></header>
      <dl class="dp-stats"><div><dt>年度额度</dt><dd>10<small>份</small></dd></div><div><dt>累计已买入</dt><dd data-dp-bought>${ledgerError ? '—' : annual.bought}<small>份</small></dd></div><div><dt>累计已卖出</dt><dd data-dp-sold>${ledgerError ? '—' : annual.sold}<small>份</small></dd></div><div><dt>待卖出超额</dt><dd data-dp-outstanding>${ledgerError ? '—' : annual.outstanding}<small>份</small></dd></div></dl>
      <div class="dp-meter" data-dp-meter role="img"></div><div class="dp-meterlabels"><span data-dp-meter-label></span><span class="dp-warning-text" data-dp-meter-right></span></div><p class="dp-meter-key" data-dp-meter-key></p>
      ${annual.carryIn ? `<p class="dp-footnote">年初结转超额 ${annual.carryIn}份；待卖出超额含历年尚未卖出部分。</p>` : ''}</section>
      <section class="dp-workspace" aria-labelledby="dp-pending-title"><header class="dp-sectionhead"><div><h3 id="dp-pending-title">待处理信号</h3>
      <p class="dp-price-through">日线截至 ${data.priceThrough ?? '暂无数据'}</p></div><button type="button" data-dp-refresh ${loading ? 'disabled' : ''}>${loading ? '正在刷新…' : '刷新信号'}</button></header>
      ${sourceError ? `<p class="dp-error" role="status">${dpEscape(sourceError)}；仅展示已取得的历史信号及其日期。</p>` : ''}${data.incomplete ? '<p class="dp-error">部分历史周期缺失或交易日尚不能核验，对应信号未生成。</p>' : ''}
      ${candidates.length ? `<div class="dp-ticket">${queue}${actions}</div>` : actions}
      <p class="dp-feedback ${ledgerError || /^(未完成|导入失败)/.test(feedback) ? 'dp-error' : ''}" id="dp-feedback" role="status" aria-live="polite">${dpEscape(ledgerError || feedback)}</p></section>
      <details class="dp-records" data-dp-details="records"><summary>执行记录<span class="dp-secondary">${year}年 · ${records.length}条</span></summary>
      <table><thead><tr><th scope="col">成交／处理日期</th><th scope="col">触发条件</th><th scope="col">实际份数</th><th scope="col">处理状态</th></tr></thead><tbody>${records.slice(page * 10, page * 10 + 10).map(entry => `<tr><td>${entry.executionDate ?? dividendPlanToday(new Date(entry.recordedAt))}<span class="dp-secondary">触发 ${entry.signalDate}</span></td><td>${dpReasons(entry.reasons)}</td><td>${entry.status === 'confirmed' ? `${entry.side === 'buy' ? '买入' : '卖出'} ${entry.quantity}份` : '—'}</td><td>${entry.status === 'confirmed' ? '已确认' : entry.status === 'skipped' ? '已跳过' : '已暂缓'}${entry.status !== 'confirmed' && statuses.get(entry.signalId)?.id === entry.id && data.signals.some(item => item.id === entry.signalId) ? `<button class="dp-record-action" type="button" data-dp-reopen-id="${entry.signalId}">重新处理</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="4" class="dp-empty">${ledgerError ? '记录暂不可读，请查看上方错误。' : '本年度尚无手动确认记录。行情信号不会自动计入买卖份数。'}</td></tr>`}</tbody></table>
      ${records.length > 10 ? `<div class="dp-pagination"><button type="button" data-dp-page="-1" ${page === 0 ? 'disabled' : ''}>上一页</button><span>${page + 1} / ${Math.ceil(records.length / 10)}</span><button type="button" data-dp-page="1" ${(page + 1) * 10 >= records.length ? 'disabled' : ''}>下一页</button></div>` : ''}</details>
      <details data-dp-details="storage"><summary>记录保存与备份</summary><p>记录保存在当前浏览器的本站点中，刷新后保留。更换浏览器、地址或清理站点数据不会自动同步，请导出备份。首次使用为空账册，不导入预览中的示例成交。</p><div class="dp-backup"><button type="button" data-dp-export>导出记录</button><label class="dp-import">导入备份<input type="file" accept="application/json,.json" data-dp-import></label><button type="button" data-dp-reload>重新读取记录</button></div></details></article>${renderDividendPlanDetails(data)}`;
    root.querySelectorAll('details').forEach(node => { node.open = expanded.includes(node.dataset.dpDetails); });
    const list = root.querySelector('.dp-queue-list');
    if (list) {
      list.scrollTop = listScroll;
      const checked = list.querySelector(':checked');
      if (checked && checked.value !== previousId) {
        revealSelection(list);
      }
      if (active?.matches('[data-dp-signal]')) checked?.focus({ preventScroll: true });
    }
    renderMeter();
    if (ledgerError) { root.querySelector('[data-dp-meter]').hidden = true; root.querySelector('[data-dp-meter-key]').textContent = '记录未读取，额度使用情况未知。'; root.querySelector('[data-dp-meter-label]').textContent = ''; root.querySelector('[data-dp-meter-right]').textContent = ''; }
    renderNotice();
    if (field) root.querySelector(`[data-dp-field="${field}"]`)?.focus({ preventScroll: true });
  }
  // Deferred/skipped entries remain in the audit trail. A reopened draft is local
  // only; the next explicit decision appends a new transition to the same signal.
  async function commit(status) {
    const signal = selected();
    if (!signal || saving || ledgerError || resolved()) return;
    saving = true; feedback = ''; render();
    try {
      const persist = () => {
        const next = appendDividendPlanEntry(ledger, signal, { status, quantity: Number(quantity), executionDate, now: now() });
        raw = saveDividendPlanLedger(storage, raw, next); ledger = next;
        win.dispatchEvent(new win.Event('dividend-plan-changed'));
      };
      if (win.navigator.locks?.request) await win.navigator.locks.request(DIVIDEND_PLAN_KEY, persist); else persist();
      reopened = '';
      if (status === 'confirmed') { year = executionDate.slice(0, 4); page = 0; }
      feedback = status === 'confirmed' ? '已保存确认记录，份数已更新。' : '已保存处理状态，份数未改变。';
    } catch (error) { feedback = `未完成记账：${error.message} 请重新读取记录后再试。`; }
    finally { saving = false; render(); (root.querySelector('[data-dp-signal]:checked') ?? root.querySelector('[data-dp-refresh]'))?.focus({ preventScroll: true }); root.querySelector('#dp-feedback')?.scrollIntoView({ block: 'nearest' }); }
  }
  root.addEventListener('input', event => {
    if (event.target.dataset.dpField === 'quantity') quantity = event.target.value;
    else if (event.target.dataset.dpField === 'date') {
      const followSuggestion = Number(quantity) === suggestion(selected());
      executionDate = event.target.value;
      if (followSuggestion && selected()?.side === 'sell') {
        quantity = String(suggestion(selected()));
        root.querySelector('[data-dp-field="quantity"]').value = quantity;
      }
    }
    else return;
    renderMeter(); renderNotice();
  });
  root.addEventListener('change', async event => {
    if (event.target.matches('[data-dp-year]')) { year = event.target.value; page = 0; reopened = ''; feedback = ''; render(); }
    if (event.target.matches('[data-dp-signal]')) { reopened = ''; feedback = ''; choose(event.target.value); render(); }
    if (event.target.matches('[data-dp-import]') && event.target.files?.[0]) {
      try {
        if (ledgerError) throw new Error('当前记录不可读，请先导出原记录并检查，避免覆盖。');
        if (event.target.files[0].size > 5_000_000) throw new Error('备份文件过大。');
        const incoming = parseDividendPlanLedger(await event.target.files[0].text());
        const entries = new Map(ledger.entries.map(entry => [entry.id, entry]));
        for (const entry of incoming.entries) {
          if (entries.has(entry.id) && JSON.stringify(entries.get(entry.id)) !== JSON.stringify(entry)) throw new Error('备份与现有记录冲突，未导入。');
          entries.set(entry.id, entry);
        }
        const next = parseDividendPlanLedger(JSON.stringify({ ...ledger, entries: [...entries.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)) }));
        const expected = raw;
        const persist = () => { raw = saveDividendPlanLedger(storage, expected, next); ledger = next; win.dispatchEvent(new win.Event('dividend-plan-changed')); };
        if (win.navigator.locks?.request) await win.navigator.locks.request(DIVIDEND_PLAN_KEY, persist); else persist();
        feedback = '备份已合并，已有记录未覆盖。';
      } catch (error) { feedback = `导入失败：${error.message}`; }
      render();
    }
  });
  root.addEventListener('click', event => {
    if (event.target.closest('[data-dp-confirm]')) void commit('confirmed');
    if (event.target.closest('[data-dp-skip]')) void commit(selected()?.side === 'sell' ? 'deferred' : 'skipped');
    if (event.target.closest('[data-dp-refresh]')) onRefresh();
    if (event.target.closest('[data-dp-reload]')) { readLedger(); feedback = ledgerError ? '' : '已重新读取记录。'; reopened = ''; render(); }
    const reopen = event.target.closest('[data-dp-reopen-id]');
    if (reopen && !saving) { feedback = ''; choose(reopen.dataset.dpReopenId); reopened = selectedId; render(); root.querySelector('[data-dp-field="quantity"]')?.focus(); }
    const paging = event.target.closest('[data-dp-page]');
    if (paging) { page += Number(paging.dataset.dpPage); render(); }
    if (event.target.closest('[data-dp-export]')) {
      const url = win.URL.createObjectURL(new Blob([raw ?? JSON.stringify(ledger, null, 2)], { type: 'application/json' }));
      const link = doc.createElement('a'); link.href = url; link.download = `515450-加仓记录-${dividendPlanToday(now())}.json`; link.click(); win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
    }
  });
  win.addEventListener('storage', event => {
    if (event.key === DIVIDEND_PLAN_KEY || event.key === null) { readLedger(); feedback = '其他页面的记录变更已同步。'; reopened = ''; render(); }
  });
  render();
  return { getData: () => data, setData(history, options = {}) {
    const nextSignature = JSON.stringify([history, options.loading, options.error, dividendPlanToday(now())]);
    if (signature === nextSignature) return;
    signature = nextSignature; data = calculateDividendPlanSignals(history, { asOf: now() });
    sourceError = options.error ?? ''; loading = Boolean(options.loading);
    render();
  } };
}
