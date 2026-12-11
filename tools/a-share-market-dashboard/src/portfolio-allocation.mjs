export async function initPortfolioAllocation(host) {
  if (host.shadowRoot) return;
  const root = host.attachShadow({ mode: 'open' });
  root.append(host.querySelector('template').content.cloneNode(true));

  const styles = ['进取', '稳健', '防守'];
  const $ = (id) => root.getElementById(id),
    defaultAccounts = () => [
      {
        name: '投资账户',
        style: '进取',
        investment: 280000,
        cash: 70000,
        target: 30,
        color: '#5579bd',
      },
      {
        name: '现金流账户',
        style: '稳健',
        investment: 210000,
        cash: 90000,
        target: 35,
        color: '#3d9b91',
      },
      {
        name: '现金储备账户',
        style: '防守',
        investment: 120000,
        cash: 80000,
        target: 20,
        color: '#9a8bc2',
      },
      {
        name: '交易账户',
        style: '进取',
        investment: 0,
        cash: 0,
        target: 0,
        color: '#ab6a32',
      },
      {
        name: '生活账户',
        cashPool: true,
        style: null,
        investment: 0,
        cash: 150000,
        target: 15,
        color: '#b5bbc5',
      },
    ];
  let accounts,
    tolerance = 3,
    mode = 'transfer',
    from = 0,
    to = 1,
    transfer = 0,
    mixEdited = false,
    added = 200000,
    lastPreview = null,
    toastTimer;
  const yuanPerWan = 10_000;
  const maxAsset = 100_000_000_000;
  const holdingsValue = (holdings = []) => holdings.reduce((total, item) => total + item.amount, 0);
  const strategyValue = strategy => holdingsValue(strategy.holdings) + (strategy.unlistedInvestment ?? 0);
  const strategyCash = strategies => strategies.reduce((sum, strategy) => sum + strategy.cash, 0);
  const cashAvailable = account => account.cashPool ? account.cash : account.strategies[0].cash;
  function withStrategies(account, strategies) {
    return {
      ...account, strategies,
      strategyEnabled: account.strategyEnabled ?? (account.name === '投资账户'),
      cash: strategyCash(strategies),
      investment: strategies.reduce((sum, strategy) => sum + strategyValue(strategy), 0),
    };
  }
  function withUnassigned(account, cash, investment = account.investment) {
    if (account.cashPool) return { ...account, cash };
    const [unassigned, ...strategies] = account.strategies;
    return withStrategies(account, [{
      ...unassigned,
      cash: cash - (account.cash - unassigned.cash),
      unlistedInvestment: unassigned.unlistedInvestment + investment - account.investment,
    }, ...strategies]);
  }
  function fromLegacy(account, holdings = []) {
    if (account.cashPool) return account;
    return withStrategies(account, [{
      name: '待归属', cash: account.cash,
      unlistedInvestment: account.investment - holdingsValue(holdings), holdings,
    }]);
  }
  accounts = defaultAccounts().map(account => fromLegacy(account));
  const hasDuplicateCodes = holdings => {
    const codes = holdings.map(item => item.code.toUpperCase()).filter(Boolean);
    return new Set(codes).size !== codes.length;
  };
  const toYuan = wan => Math.round(Number(wan) * yuanPerWan);
  const wanFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 });
  const money = yuan => wanFormat.format(yuan / yuanPerWan) + '万元',
    pct = (n) => n.toFixed(1) + '%',
    pp = (n) => (n > 0 ? '+' : '') + n.toFixed(1) + ' pp',
    signed = (n) => (n === 0 ? '—' : (n > 0 ? '+' : '−') + money(Math.abs(n))),
    amt = (a) => a.investment + a.cash,
    totalOf = (as) => as.reduce((s, a) => s + amt(a), 0),
    actual = (a, t) => (t ? (amt(a) / t) * 100 : 0),
    sumTarget = () => accounts.reduce((s, a) => s + a.target, 0),
    validTarget = () => Math.abs(sumTarget() - 100) < 1e-7,
    clamp = (n, min, max) => Math.max(min, Math.min(max, n)),
    num = (v, min = 0, max = 1e11) =>
      clamp(Number.isFinite(Number(v)) ? Number(v) : 0, min, max),
    dot = (a) => `<i class="dot" style="--c:${a.color}"></i>`;
  function showToast(msg) {
    $('toast').textContent = msg;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2300);
  }
  function stateFor(d) {
    return Math.abs(d) <= tolerance + 1e-8
      ? ['正常', 'ok']
      : d > 0
        ? ['超配', 'warn']
        : ['低配', 'low'];
  }
  function stacked(values, labels = true) {
    let total = values.reduce((s, x) => s + x, 0);
    return `<div class="stack${labels ? '' : ' slim'}">${values
      .map((v, i) => {
        let p = total ? (100 * v) / total : 0;
        return p > 0
          ? `<div class="${accounts[i].cashPool ? 'cash-seg' : ''}" style="width:${p}%;background:${accounts[i].color}" title="${accounts[i].name} ${pct(p)}">${labels && p >= 9 ? pct(p) : ''}</div>`
          : '';
      })
      .join('')}</div>`;
  }
  function renderAllocationCharts(financialAccounts, total) {
    const byAccount = financialAccounts.map(account => ({
      name: account.name, color: account.color, amount: amt(account),
    }));
    const colors = ['#5579bd', '#3d9b91', '#9a8bc2'];
    const byRisk = styles.map((style, index) => ({
      name: style,
      color: colors[index],
      amount: totalOf(financialAccounts.filter(account => account.style === style)),
    }));
    renderAllocationChart($('accountAllocationChart'), byAccount, total);
    renderAllocationChart($('riskAllocationChart'), byRisk, total);
  }
  function renderAllocationChart(figure, groups, total) {
    let offset = 0;
    const stops = [];
    for (const group of groups) {
      if (!group.amount) continue;
      const start = offset;
      offset += group.amount;
      stops.push(`${group.color} ${100 * start / total}% ${100 * offset / total}%`);
    }
    const ring = figure.querySelector('.allocation-ring');
    ring.style.background = stops.length ? `conic-gradient(${stops.join(', ')})` : 'var(--line)';
    const ringAmount = ring.querySelector('strong');
    const formattedTotal = wanFormat.format(total / yuanPerWan);
    ringAmount.classList.toggle('long-amount', formattedTotal.length > 5);
    ringAmount.replaceChildren(formattedTotal, document.createElement('wbr'), '万元');
    ring.title = '金融资产合计 ' + money(total);
    figure.querySelector('tbody').innerHTML = groups.map(group =>
      `<tr><th scope="row"><span>${dot(group)}${group.name}</span></th><td>${money(group.amount)}</td><td>${total ? pct(100 * group.amount / total) : '—'}</td></tr>`
    ).join('');
  }

  function buildTargets() {
    $('targetBody').innerHTML = accounts
      .map(
        (a, i) => a.cashPool ? '' :
          `<tr><td><span style="display:inline-flex;gap:8px;align-items:center">${dot(a)}<strong>${a.name}</strong></span></td><td class="numcol" id="cur${i}"></td><td id="bars${i}"></td><td class="numcol" id="act${i}"></td><td class="numcol"><input class="target" type="number" min="0" max="100" step="0.1" value="${a.target}" data-target="${i}" aria-label="${a.name}目标比例"> %</td><td class="numcol" id="dev${i}"></td><td class="numcol" id="adj${i}"></td></tr>`,
      )
      .join('');
    root.querySelectorAll('[data-target]').forEach((el) => {
      const i = Number(el.dataset.target);
      let committed = accounts[i].target;
      el.addEventListener('input', () => {
        accounts[i].target = num(el.value, 0, 100);
        renderAll();
      });
      el.addEventListener('change', async () => {
        const target = accounts[i].target;
        el.value = target;
        if (target === committed) return;
        if (await persist()) {
          committed = target;
          return;
        }
        accounts[i].target = committed;
        el.value = committed;
        renderAll();
        $('targetTotal').textContent = storageState.textContent;
      });
    });
  }
  function renderTargets() {
    let t = totalOf(accounts);
    accounts.forEach((a, i) => {
      if (a.cashPool) return;
      let p = actual(a, t),
        d = p - a.target;
      let s = stateFor(d);
      $('cur' + i).textContent = money(amt(a));
      $('bars' + i).innerHTML =
        `<div class="tiny-bars" title="实际 ${pct(p)} / 目标 ${pct(a.target)}"><div class="tiny-line"><i style="width:${p}%;background:${a.color}"></i></div><div class="tiny-line"><i style="width:${a.target}%;background:#a9afb9"></i></div></div>`;
      $('act' + i).innerHTML = t
        ? `<span class="status actual-share ${s[1]}">${s[0]} · ${Number(p.toFixed(1))}%</span>`
        : '—';
      $('dev' + i).innerHTML = t
        ? `<span class="status ${s[1]}">${pp(d)}</span>`
        : '—';
      $('adj' + i).textContent =
        validTarget() && t
          ? signed(Math.round((t * a.target) / 100) - amt(a))
          : '—';
    });
    const livingTarget = accounts.find(account => account.cashPool).target;
    const totalLabel = `全部账户目标比例 ${pct(sumTarget())}（含生活账户 ${pct(livingTarget)}）`;
    $('targetTotal').innerHTML = validTarget()
      ? `<span class="valid">${totalLabel}</span>`
      : `<span class="err">${totalLabel}，需等于 100%</span>`;
  }
  function renderCards() {
    let t = totalOf(accounts);
    $('accountCards').innerHTML = accounts
      .map((a, i) => {
        if (a.cashPool) return '';
        let v = amt(a),
          c = v ? (a.cash / v) * 100 : 0,
          p = v ? (a.investment / v) * 100 : 0;
        const count = a.strategies.reduce((sum, strategy) => sum + strategy.holdings.length, 0);
        return `<div class="panel account" style="--c:${a.color}"><div class="account-top"><div class="account-heading"><h3>${dot(a)}${a.name}</h3><span class="account-style">${a.style}</span></div><span>总资产占比 ${pct(actual(a, t))}</span></div><div class="amount">${money(v)}</div><div class="pair"><div><span class="muted">投资市值</span><b>${money(a.investment)}</b></div><div><span class="muted">现金储备</span><b>${money(a.cash)}</b></div></div><div class="stack slim"><div style="width:${p}%;background:${a.color}"></div><div style="width:${c}%;background:#b5bbc5"></div></div><div class="pair labels"><span>投资仓位 ${pct(p)}</span><span>现金比例 ${pct(c)}</span></div>
          <div class="account-holdings"><span class="muted">${count ? count + ' 个标的' : '暂无持仓明细'}</span><button class="btn small" type="button" id="holdings${i}" data-edit-holdings="${i}" aria-haspopup="dialog" aria-label="编辑持仓 · ${a.name}">编辑持仓</button></div></div>`;
      })
      .join('');
  }
  function setupSelects() {
    for (let id of ['from', 'to'])
      $(id).innerHTML = accounts
        .map((a, i) => `<option value="${i}">${a.name}</option>`)
        .join('');
    accounts.forEach((account, i) => {
      if (!account.cashPool) {
        for (const id of ['depositAccount', 'mixAccount']) $(id).add(new Option(account.name, String(i)));
      }
    });
    $('from').value = from;
    $('to').value = to;
  }
  function syncTransfer() {
    let max = from === to ? 0 : cashAvailable(accounts[from]);

    $('transferRange').max = max / yuanPerWan;
    $('transferRange').value = transfer / yuanPerWan;
    $('transferAmount').max = max / yuanPerWan;

    $('transferLimit').textContent = '可用现金 ' + money(max);
    $('receivingCash').textContent = '当前现金 ' + money(accounts[to].cash);
    $('targetTransfer').disabled = !validTarget() || from === to || !max;
  }
  function mixRows(current, next) {
    return [
      { name: '投资市值', before: current.investment, after: next.investment },
      { name: '现金储备', before: current.cash, after: next.cash },
    ];
  }
  function mixTable(rows) {
    const table = document.createElement('table');
    table.className = 'preview-table';
    table.innerHTML = '<thead><tr><th>资产</th><th class="numcol">当前</th><th class="numcol">调整后</th><th class="numcol">变动</th></tr></thead><tbody></tbody>';
    for (const row of rows) {
      const tr = table.tBodies[0].insertRow();
      tr.insertCell().textContent = row.name;
      for (const value of [row.before, row.after]) {
        const cell = tr.insertCell();
        cell.className = 'numcol';
        cell.textContent = money(value);
      }
      const delta = row.after - row.before;
      const change = tr.insertCell();
      change.className = 'numcol ' + (delta > 0 ? 'amount-in' : delta < 0 ? 'amount-out' : '');
      change.textContent = signed(delta);
    }
    return table;
  }
  function renderMix() {
    const index = Number($('mixAccount').value);
    const account = accounts[index];
    const total = amt(account);
    const input = $('mixAmount');
    input.max = total / yuanPerWan;
    if (!mixEdited) input.value = account.investment / yuanPerWan;
    const investment = toYuan(input.valueAsNumber);
    const listed = account.investment - account.strategies[0].unlistedInvestment;
    const maxInvestment = account.investment + cashAvailable(account);
    const valid = input.value !== '' && input.validity.valid &&
      investment >= listed && investment <= maxInvestment && Math.max(investment, total - investment) <= maxAsset;
    const next = valid ? withUnassigned(account, total - investment, investment) : account;
    const percent = total ? 100 * next.investment / total : 0;
    $('mixRange').value = percent;
    $('mixRange').disabled = input.disabled = !total;
    $('mixPercent').textContent = valid && total ? pct(percent) : '—';
    $('previewTitle').textContent = account.name + ' · 调仓预览';
    $('previewTotal').textContent = money(total);
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.append(mixTable(mixRows(account, next)));
    const change = next.investment - account.investment;
    const caption = document.createElement('p');
    caption.className = 'muted';
    caption.textContent = change ? (change > 0 ? '现金转入投资 ' : '投资转回现金 ') + money(Math.abs(change))
      : '当前投资市值与现金储备';
    $('preview').replaceChildren(caption, wrap);
    $('simError').textContent = !total ? '账户暂无资产，可先转入现金。'
      : valid ? '' : '请输入账户资产范围内的金额，最多 4 位小数。';
    if (input.validity.valid && investment < listed)
      $('simError').textContent = `已登记标的市值为 ${money(listed)}，可在账户持仓中调整标的市值。`;
    else if (input.validity.valid && investment > maxInvestment)
      $('simError').textContent = '可用于账户内调仓的待归属现金为 ' + money(cashAvailable(account)) + '。';
    else if (input.validity.valid && Math.max(investment, total - investment) > maxAsset)
      $('simError').textContent = '调整后单项资产超过金额上限。';
    lastPreview = valid && investment !== account.investment
      ? accounts.map((a, i) => i === index ? next : a) : null;
    $('apply').disabled = !lastPreview;
  }
  function renderSimulation() {
    if (mode === 'mix') {
      renderMix();
      return;
    }
    $('previewTitle').textContent = '调整后仓位预览';
    syncTransfer();
    let t = totalOf(accounts),
      error = '',
      deltas = accounts.map(() => 0);
    const depositAccount = $('depositAccount').value;
    if (mode === 'transfer') {
      if (from === to) error = '请选择不同的调出与调入账户。';
      else {
        deltas[from] = -transfer;
        deltas[to] = transfer;
      }
    } else if (depositAccount === '' || !accounts[depositAccount] || accounts[depositAccount].cashPool) {
      error = '请选择增量资金的入账账户。';
    } else {
      deltas[depositAccount] = added;
    }
    const amountInput = $(
      mode === 'transfer' ? 'transferAmount' : 'addedAmount',
    );
    if (!error && ((mode !== 'transfer' && !amountInput.value) || !amountInput.validity.valid)) {
      error =
        mode === 'transfer'
          ? `可用现金为 ${money(cashAvailable(accounts[from]))}，划转金额最多 4 位小数。`
          : '请输入有效的非负金额（万元），最多 4 位小数。';
    }
    let next = accounts.map((a, i) => deltas[i] ? withUnassigned(a, a.cash + deltas[i]) : a),
      nt = totalOf(next),
      before = accounts.reduce(
        (s, a) => s + Math.abs(actual(a, t) - a.target),
        0,
      ),
      after = next.reduce((s, a) => s + Math.abs(actual(a, nt) - a.target), 0);
    if (!error && next.some(a => cashAvailable(a) < 0))
      error = '划转金额超过调出账户的待归属现金。';
    if (!error && next.some((a) => a.cash > maxAsset))
      error = '调整后单个账户现金超过金额上限。';
    lastPreview = error ? null : next;
    $('previewTotal').textContent = money(error ? t : nt);
    if (error) $('previewTitle').textContent = '当前账户仓位';
    $('simError').textContent = error;
    $('apply').disabled = !!error || !deltas.some((x) => x !== 0);
    $('preview').innerHTML = error
      ? stacked(accounts.map(amt))
      : `${stacked(next.map(amt))}<div class="result-summary"><span>配置前 <strong>${money(t)}</strong></span><span>配置后 <strong>${money(nt)}</strong></span></div><div class="table-wrap"><table class="preview-table"><thead><tr><th>账户</th><th class="numcol">资金变动</th><th class="numcol">调整前</th><th class="numcol">调整后</th><th>目标</th></tr></thead><tbody>${next.map((a, i) => `<tr><td>${dot(a)} ${a.name}</td><td class="numcol ${deltas[i] > 0 ? 'amount-in' : deltas[i] < 0 ? 'amount-out' : ''}">${signed(deltas[i])}</td><td class="numcol">${pct(actual(accounts[i], t))}</td><td class="numcol"><strong>${pct(actual(a, nt))}</strong></td><td>${pct(a.target)}</td></tr>`).join('')}</tbody></table></div><div class="note">整体绝对偏离度：<strong>${t && validTarget() ? before.toFixed(2) + ' pp' : '—'}</strong> → <strong class="${nt && t && after < before ? 'green' : ''}">${nt && validTarget() ? after.toFixed(2) + ' pp' : '—'}</strong>。${mode === 'increment' ? `增量资金全额存入${accounts[depositAccount].name}的待归属现金储备。` : '划转不改变总资产及投资市值。'}</div>`;
  }
  function renderAll() {
    const financialAccounts = accounts.filter(account => !account.cashPool);
    renderAllocationCharts(financialAccounts, totalOf(financialAccounts));
    renderTargets();
    renderCards();
    renderSimulation();
  }
  $('from').addEventListener('change', (e) => {
    from = +e.target.value;
    renderSimulation();
  });
  $('to').addEventListener('change', (e) => {
    to = +e.target.value;
    renderSimulation();
  });
  $('transferAmount').addEventListener('input', (e) => {
    transfer = num(toYuan(e.target.value));
    renderSimulation();
  });
  $('transferAmount').addEventListener('change', (e) => {
    renderSimulation();
  });
  $('transferRange').addEventListener('input', (e) => {
    transfer = toYuan(e.target.value);
    $('transferAmount').value = transfer / yuanPerWan;
    renderSimulation();
  });
  $('targetTransfer').addEventListener('click', () => {
    let t = totalOf(accounts),
      excess = Math.max(
        0,
        amt(accounts[from]) - (t * accounts[from].target) / 100,
      ),
      gap = Math.max(0, (t * accounts[to].target) / 100 - amt(accounts[to]));
    transfer = Math.round(Math.min(excess, gap, cashAvailable(accounts[from])));
    $('transferAmount').value = transfer / yuanPerWan;
    renderSimulation();
    if (!transfer) showToast('所选账户当前没有可匹配的目标资金差额');
  });
  function setAdded(wan, updateInput = true) {
    added = num(toYuan(wan));
    if (updateInput) $('addedAmount').value = added / yuanPerWan;
    $('addedRange').max = Math.max(50, Math.ceil(added / yuanPerWan / 10) * 10);
    $('addedRange').value = added / yuanPerWan;
    renderSimulation();
  }
  $('mixAccount').addEventListener('change', () => {
    mixEdited = false;
    renderSimulation();
  });
  $('mixAmount').addEventListener('input', () => {
    mixEdited = true;
    renderSimulation();
  });
  $('mixRange').addEventListener('input', () => {
    const total = amt(accounts[Number($('mixAccount').value)]);
    mixEdited = true;
    const investment = Math.round(total * $('mixRange').valueAsNumber / 100);
    $('mixAmount').value = investment / yuanPerWan;
    renderSimulation();
  });
  $('depositAccount').addEventListener('change', renderSimulation);
  $('addedAmount').addEventListener('input', (e) =>
    setAdded(e.target.value, false),
  );
  $('addedAmount').addEventListener('change', () => {
    renderSimulation();
  });
  $('addedRange').addEventListener('input', (e) => setAdded(e.target.value));
  function switchMode(m) {
    mode = m;
    for (let [id, active] of [
      ['transferTab', m === 'transfer'],
      ['incrementTab', m === 'increment'],
      ['mixTab', m === 'mix'],
    ]) {
      $(id).classList.toggle('active', active);
      $(id).setAttribute('aria-selected', String(active));
    }
    $('mixControls').classList.toggle('hide', m !== 'mix');
    $('transferControls').classList.toggle('hide', m !== 'transfer');
    $('incrementControls').classList.toggle('hide', m !== 'increment');
    renderSimulation();
  }
  $('transferTab').addEventListener('click', () => switchMode('transfer'));
  $('mixTab').addEventListener('click', () => switchMode('mix'));
  $('incrementTab').addEventListener('click', () => switchMode('increment'));
  $('apply').addEventListener('click', async () => {
    if (!lastPreview || $('apply').disabled) return;
    const next = lastPreview;
    const entry = makeHistoryEntry(next);
    const nextHistory = [entry, ...history];
    if (!await persist(next, nextHistory)) {
      $('simError').textContent = storageState.textContent;
      return;
    }
    accounts = next;
    mixEdited = false;
    history = nextHistory;
    $('historyEmpty').hidden = true;
    $('historyList').prepend(historyItem(entry));
    if (mode === 'transfer') {
      transfer = 0;
      $('transferAmount').value = 0;
    } else if (mode === 'increment') {
      added = 0;
      $('addedAmount').value = 0;
      $('addedRange').value = 0;
    }
    renderAll();
    showToast('已更新余额并记录再平衡');
  });
  const historyDate = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    second: '2-digit', hour12: false, timeZone: 'Asia/Shanghai',
  });
  function makeHistoryEntry(next) {
    if (mode === 'mix') {
      const index = Number($('mixAccount').value);
      return { appliedAt: Date.now(), mode, account: accounts[index].name,
        rows: mixRows(accounts[index], next[index]) };
    }
    return {
      appliedAt: Date.now(),
      mode,
      rows: accounts.map((account, i) => ({
        name: account.name,
        before: amt(account),
        after: amt(next[i]),
        target: account.target,
      })),
    };
  }
  function historyItem(entry) {
    const item = document.createElement('details');
    const summary = document.createElement('summary');
    const time = document.createElement('time');
    time.dateTime = new Date(entry.appliedAt).toISOString();
    time.textContent = historyDate.format(entry.appliedAt);
    const title = document.createElement('strong');
    const outgoing = entry.rows.find(row => row.after < row.before);
    const incoming = entry.rows.filter(row => row.after > row.before);
    if (entry.mode === 'mix') {
      title.textContent = entry.account + (entry.rows[0].after > entry.rows[0].before ? ' · 现金转投资' : ' · 投资转现金');
      const amount = document.createElement('span');
      amount.textContent = money(Math.abs(entry.rows[0].after - entry.rows[0].before));
      summary.append(time, title, amount);
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      wrap.append(mixTable(entry.rows));
      item.append(summary, wrap);
      return item;
    }
    title.textContent = entry.mode === 'transfer'
      ? outgoing.name + ' → ' + incoming[0].name
      : incoming.length === 1 ? '增量入账 → ' + incoming[0].name : '增量资金配置';
    const before = entry.rows.reduce((sum, row) => sum + row.before, 0);
    const after = entry.rows.reduce((sum, row) => sum + row.after, 0);
    const amount = document.createElement('span');
    amount.textContent = money(outgoing ? outgoing.before - outgoing.after : after - before);
    summary.append(time, title, amount);
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.innerHTML = '<table class="preview-table" aria-label="本次再平衡明细"><thead><tr><th>账户</th><th class="numcol">资金变动</th><th class="numcol">调整前仓位</th><th class="numcol">调整后仓位</th><th class="numcol">当时目标</th></tr></thead><tbody></tbody></table>';
    const tbody = wrap.querySelector('tbody');
    for (const row of entry.rows) {
      const tr = tbody.insertRow();
      tr.insertCell().textContent = row.name;
      const delta = row.after - row.before;
      const change = tr.insertCell();
      change.className = 'numcol ' + (delta > 0 ? 'amount-in' : delta < 0 ? 'amount-out' : '');
      change.textContent = signed(delta);
      for (const text of [before ? pct(100 * row.before / before) : '—',
        after ? pct(100 * row.after / after) : '—', pct(row.target)]) {
        const cell = tr.insertCell();
        cell.className = 'numcol';
        cell.textContent = text;
      }
    }
    item.append(summary, wrap);
    return item;
  }
  function styleSelector(account, index) {
    const options = styles.map(style =>
      `<option${style === account.style ? ' selected' : ''}>${style}</option>`
    ).join('');
    return `<select id="style${index}" aria-label="${account.name}风格标签">${options}</select>`;
  }
  function openModal() {
    $('editError').textContent = '';
    $('editBody').innerHTML = accounts
      .map((a, i) => {
        if (a.cashPool) return '';
        return `<tr><td>${dot(a)} ${a.name}</td><td>${styleSelector(a, i)}</td><td><input id="inv${i}" aria-label="${a.name}投资市值（万元）" type="number" min="0" max="10000000" step="0.0001" value="${a.investment / yuanPerWan}"></td><td><input id="cash${i}" aria-label="${a.name}待归属现金（万元）" type="number" min="0" max="10000000" step="0.0001" value="${cashAvailable(a) / yuanPerWan}"></td></tr>`;
      })
      .join('');
    $('modal').showModal();
    $('inv0').focus();
  }
  function closeModal() {
    $('modal').close();
    $('edit').focus();
  }
  $('edit').addEventListener('click', openModal);
  $('close').addEventListener('click', closeModal);
  $('cancel').addEventListener('click', closeModal);
  $('modal').addEventListener('click', (e) => {
    if (
      e.target === $('modal') &&
      (e.clientX < e.target.getBoundingClientRect().left ||
        e.clientX > e.target.getBoundingClientRect().right ||
        e.clientY < e.target.getBoundingClientRect().top ||
        e.clientY > e.target.getBoundingClientRect().bottom)
    )
      closeModal();
  });
  $('save').addEventListener('click', async () => {
    let inputs = [...$('editBody').querySelectorAll('input:not(:disabled)')];
    if (inputs.some((i) => i.value.trim() === '' || !i.checkValidity())) {
      $('editError').textContent =
        '请输入 0 至 10,000,000 万元之间的金额，最多保留 4 位小数。';
      return;
    }
    const edited = accounts.map((account, i) => {
      if (account.cashPool) return account;
      const investment = toYuan($('inv' + i).valueAsNumber);
      const cash = account.cash - cashAvailable(account) + toYuan($('cash' + i).valueAsNumber);
      return withUnassigned({ ...account, style: $('style' + i).value }, cash, investment);
    });
    const belowHoldings = edited.find(a => !a.cashPool && a.strategies[0].unlistedInvestment < 0);
    if (belowHoldings) {
      const listed = belowHoldings.investment - belowHoldings.strategies[0].unlistedInvestment;
      $('editError').textContent = `${belowHoldings.name}已登记标的市值为 ${money(listed)}，可在账户持仓中调整标的市值。`;
      return;
    }
    if (edited.some(account => account.cash > maxAsset)) {
      $('editError').textContent = '账户现金储备合计超过金额上限。';
      return;
    }
    if (!await persist(edited)) {
      $('editError').textContent = storageState.textContent;
      return;
    }
    accounts = edited;
    mixEdited = false;
    closeModal();
    renderAll();
    showToast('账户资产已保存');
  });

  const holdingDialog = $('holdingDialog');
  const strategyEditor = $('strategyEditor');
  const strategyGroups = $('holdingStrategies');
  const strategyMode = $('holdingStrategyMode');
  const flatHoldings = $('holdingFlat');
  let holdingAccountIndex, strategyDraft, expanded, editing;

  function holdingRow(table, holding, total) {
    const row = table.insertRow();
    const name = row.insertCell();
    name.textContent = holding.name;
    if (holding.code) {
      const code = document.createElement('small');
      code.className = 'muted';
      code.textContent = holding.code;
      name.append(code);
    }
    row.insertCell().textContent = wanFormat.format(holding.amount / yuanPerWan);
    row.insertCell().textContent = total ? pct(holding.amount / total * 100) : '—';
    return row.insertCell();
  }

  function holdingEditButton(i, j, name) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'strategy-action';
    button.textContent = '编辑';
    button.dataset.action = 'edit';
    button.dataset.strategyIndex = i;
    button.dataset.holding = j;
    button.setAttribute('aria-label', '编辑' + strategyDraft[i].name + '的' + name);
    return button;
  }

  function renderFlatHoldings(total) {
    const grouped = new Map();
    strategyDraft.forEach((strategy, i) => strategy.holdings.forEach((holding, j) => {
      const key = holding.code ? 'code:' + holding.code.toUpperCase() : 'name:' + holding.name;
      if (!grouped.has(key)) grouped.set(key, { ...holding, amount: 0, sources: [] });
      const entry = grouped.get(key);
      entry.amount += holding.amount;
      entry.sources.push({ i, j, holding });
    }));
    const table = flatHoldings.querySelector('table');
    const body = table.tBodies[0];
    body.replaceChildren();
    table.hidden = !grouped.size;
    const unlisted = strategyDraft[0].unlistedInvestment;
    $('emptyFlatHoldings').hidden = Boolean(grouped.size || unlisted);
    $('flatUnlisted').hidden = !unlisted;
    $('flatUnlistedAmount').textContent = '未细分市值 ' + money(unlisted);
    for (const entry of grouped.values()) {
      const cell = holdingRow(body, entry, total);
      const [first] = entry.sources;
      if (entry.sources.length === 1) {
        cell.append(holdingEditButton(first.i, first.j, first.holding.name));
        continue;
      }
      const details = body.insertRow();
      details.className = 'flat-sources';
      details.hidden = true;
      const sources = details.insertCell();
      sources.colSpan = 4;
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'strategy-action';
      toggle.textContent = '编辑';
      toggle.setAttribute('aria-label', '编辑' + entry.name + '的分策略持仓');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => {
        details.hidden = !details.hidden;
        toggle.setAttribute('aria-expanded', String(!details.hidden));
      });
      cell.append(toggle);
      for (const { i, j, holding } of entry.sources) {
        const row = document.createElement('div');
        row.className = 'flat-source';
        row.append(strategyDraft[i].name + ' · ' + money(holding.amount), holdingEditButton(i, j, holding.name));
        sources.append(row);
      }
    }
  }

  function renderHoldingDraft() {
    const total = strategyDraft.reduce((sum, strategy) => sum + strategyValue(strategy), 0);
    $('holdingTotal').textContent = money(total);
    $('holdingCash').textContent = money(strategyCash(strategyDraft));
    $('unassignedCash').textContent = money(strategyDraft[0].cash);
    const account = accounts[holdingAccountIndex];
    const byStrategy = strategyMode.checked;
    $('saveHoldings').disabled = byStrategy === account.strategyEnabled &&
      JSON.stringify(strategyDraft) === JSON.stringify(account.strategies);
    $('holdingViewTitle').textContent = byStrategy ? '策略与持仓' : '持仓明细';
    $('holdingSummary').classList.toggle('is-flat', !byStrategy);
    $('addStrategy').hidden = $('unassignedCashMetric').hidden = strategyGroups.hidden = !byStrategy;
    flatHoldings.hidden = byStrategy;
    if (!byStrategy) {
      renderFlatHoldings(total);
      return;
    }
    strategyGroups.replaceChildren();
    strategyDraft.forEach((strategy, i) => {
      const group = $('strategyGroup').content.firstElementChild.cloneNode(true);
      const total = strategyValue(strategy);
      group.dataset.strategy = i;
      group.open = expanded.has(i);
      group.addEventListener('toggle', () => {
        if (!group.isConnected) return;
        if (group.open) expanded.add(i);
        else expanded.delete(i);
      });
      group.querySelector('.strategy-name').textContent = strategy.name;
      group.querySelector('[data-strategy-value]').textContent = money(total);
      group.querySelector('[data-strategy-cash]').textContent = money(strategy.cash);
      group.querySelector('[data-empty]').hidden = strategy.holdings.length > 0 || strategy.unlistedInvestment > 0;
      const unlisted = group.querySelector('[data-unlisted]');
      unlisted.hidden = !strategy.unlistedInvestment;
      unlisted.querySelector('[data-unlisted-amount]').textContent =
        strategy.unlistedInvestment ? '未细分市值 ' + money(strategy.unlistedInvestment) : '';
      group.querySelector('[data-action="buy"]').hidden = !strategy.holdings.length;
      group.querySelector('[data-action="transfer"]').hidden = strategyDraft.length < 2;
      group.querySelector('[data-action="delete"]').hidden = i === 0;
      const table = group.querySelector('table');
      table.setAttribute('aria-label', strategy.name + '持仓');
      table.hidden = !strategy.holdings.length;
      strategy.holdings.forEach((holding, j) =>
        holdingRow(table.tBodies[0], holding, total).append(holdingEditButton(i, j, holding.name)));
      strategyGroups.append(group);
    });
  }

  function strategyField(label, key, type, value, options = []) {
    const field = document.createElement('label');
    field.textContent = label;
    const input = document.createElement(type === 'select' ? 'select' : 'input');
    input.name = key;
    if (type === 'select') {
      for (const [id, name] of options) input.add(new Option(name, id));
    } else {
      input.type = type;
      input.required = key !== 'code';
      if (type === 'number') {
        input.min = key === 'amount' || key === 'cash' ? 0 : 1 / yuanPerWan;
        input.step = 1 / yuanPerWan;
        input.max = maxAsset / yuanPerWan;
      } else {
        input.maxLength = key === 'code' ? 24 : 60;
      }
    }
    input.value = value ?? '';
    field.append(input);
    $('strategyEditFields').append(field);
  }

  function openStrategyEditor(action, i, j) {
    const strategy = strategyDraft[i];
    const holding = strategy?.holdings[j];
    const panels = {
      plan: '添加策略', add: '添加标的', edit: '编辑标的', cash: '调整现金储备',
      buy: '模拟买入', transfer: '策略间划转', delete: '删除策略', 'clear-unlisted': '清除未细分市值',
    };
    editing = { action, i, j };
    $('strategyEditTitle').textContent = panels[action];
    $('strategyEditHint').textContent = strategy?.name ?? accounts[holdingAccountIndex].name;
    $('strategyEditError').textContent = '';
    $('strategyEditFields').replaceChildren();
    $('removeStrategyHolding').hidden = action !== 'edit';
    const deleting = action === 'delete';
    const clearing = action === 'clear-unlisted';
    const confirm = $('confirmStrategyEdit');
    confirm.textContent = deleting ? '确认删除' : clearing ? '确认清除' : '确认';
    confirm.classList.toggle('danger', deleting || clearing);
    if (deleting) {
      $('strategyEditHint').textContent = `删除「${strategy.name}」后，其标的和现金储备会转入「待归属」。点击账户的「保存」后生效。`;
    }
    if (clearing) {
      $('strategyEditHint').textContent = `清除后，账户投资市值将扣除 ${money(strategy.unlistedInvestment)}。点击账户的「保存」后生效。`;
    }

    if (action === 'plan') {
      strategyField('策略名称', 'name', 'text');
      strategyField('现金储备（万元）', 'cash', 'number', 0);
    }
    if (action === 'add' || action === 'edit') {
      strategyField('标的名称', 'name', 'text', holding?.name);
      strategyField('代码（选填）', 'code', 'text', holding?.code);
      strategyField('市值（万元）', 'amount', 'number', (holding?.amount ?? 0) / yuanPerWan);
      if (strategyMode.checked) {
        strategyField('归属策略', 'strategy', 'select', i ?? 0,
          strategyDraft.map((item, k) => [k, k === 0 ? item.name + '（默认）' : item.name]));
      }
    }
    if (action === 'cash') strategyField('现金储备（万元）', 'cash', 'number', strategy.cash / yuanPerWan);
    if (action === 'buy') {
      $('strategyEditHint').textContent += ' · 试算结果计入本次编辑，保存后生效。';
      strategyField('买入标的', 'holding', 'select', 0, strategy.holdings.map((item, k) => [k, item.name]));
    }
    if (action === 'transfer') {
      const recipients = strategyDraft.map((item, k) => [k, item.name]).filter(([k]) => k !== i);
      strategyField('转入策略', 'recipient', 'select', recipients[0][0], recipients);
    }
    if (action === 'buy' || action === 'transfer') {
      strategyField(action === 'buy' ? '买入金额（万元）' : '划转金额（万元）', 'moveCash', 'number');
    }
    strategyEditor.showModal();
    ($('strategyEditFields').querySelector('input, select') ?? $('cancelStrategyEdit')).focus();
  }

  function finishStrategyEdit(groupIndex) {
    expanded.add(groupIndex);
    strategyEditor.close();
    $('holdingError').textContent = '';
    renderHoldingDraft();
    const focus = strategyMode.checked
      ? strategyGroups.querySelector(`[data-strategy="${groupIndex}"] summary`)
      : $('addStrategyHolding');
    focus?.focus();
  }

  function deleteStrategy(index) {
    const unassigned = strategyDraft[0];
    const [removed] = strategyDraft.splice(index, 1);
    unassigned.cash += removed.cash;
    for (const holding of removed.holdings) {
      const existing = unassigned.holdings.find(item => holding.code
        ? item.code.toUpperCase() === holding.code.toUpperCase()
        : !item.code && item.name === holding.name);
      if (existing) existing.amount += holding.amount;
      else unassigned.holdings.push(holding);
    }
    expanded = new Set([...expanded].filter(i => i !== index).map(i => i > index ? i - 1 : i));
    finishStrategyEdit(0);
  }

  $('strategyEditForm').addEventListener('submit', event => {
    event.preventDefault();
    const { action, i, j } = editing;
    if (action === 'delete') {
      if (i > 0) deleteStrategy(i);
      return;
    }
    if (action === 'clear-unlisted') {
      if (i === 0) {
        strategyDraft[i].unlistedInvestment = 0;
        finishStrategyEdit(i);
      }
      return;
    }
    const strategy = strategyDraft[i];
    const fields = new FormData(event.target);
    const name = fields.get('name')?.trim();
    const cash = toYuan(fields.get('cash'));
    const fail = message => { $('strategyEditError').textContent = message; };
    if (fields.has('name') && !name) return fail('请输入名称。');

    if (action === 'plan' || action === 'cash') {
      if (strategyCash(strategyDraft) - (strategy?.cash ?? 0) + cash > maxAsset)
        return fail('账户现金储备合计超过金额上限。');
      if (action === 'cash') {
        strategy.cash = cash;
      } else {
        if (strategyDraft.some(item => item.name === name)) return fail('策略名称已存在。');
        strategyDraft.push({ name, cash, holdings: [] });
      }
    } else if (action === 'add' || action === 'edit') {
      const destination = Number(fields.get('strategy') || (i ?? 0));
      const holdings = strategyDraft[destination].holdings;
      const code = fields.get('code').trim();
      const amount = toYuan(fields.get('amount'));
      const existing = action === 'edit' && destination === i ? j : -1;
      if (holdings.some((item, k) => k !== existing &&
        (code && item.code ? item.code.toUpperCase() === code.toUpperCase() : item.name === name))) {
        return fail('该策略已包含此标的，可编辑原有记录。');
      }
      const accountValue = strategyDraft.reduce((sum, item) => sum + strategyValue(item), 0);
      const previousAmount = action === 'edit' ? strategy.holdings[j].amount : 0;
      if (accountValue + amount - previousAmount > maxAsset)
        return fail('账户市值合计超过金额上限。');
      const next = { name, code, amount };
      if (existing >= 0) {
        holdings[existing] = next;
      } else {
        if (action === 'edit') strategy.holdings.splice(j, 1);
        holdings.push(next);
      }
      finishStrategyEdit(destination);
      return;
    } else if (action === 'buy' || action === 'transfer') {
      const amount = toYuan(fields.get('moveCash'));
      if (amount > strategy.cash) return fail('金额超过该策略的现金储备。');
      if (action === 'buy') {
        const accountValue = strategyDraft.reduce((sum, item) => sum + strategyValue(item), 0);
        if (accountValue + amount > maxAsset) return fail('账户市值合计超过金额上限。');
        strategy.holdings[Number(fields.get('holding'))].amount += amount;
      } else {
        strategyDraft[Number(fields.get('recipient'))].cash += amount;
      }
      strategy.cash -= amount;
    }
    finishStrategyEdit(i ?? strategyDraft.length - 1);
  });
  $('removeStrategyHolding').addEventListener('click', () => {
    strategyDraft[editing.i].holdings.splice(editing.j, 1);
    finishStrategyEdit(editing.i);
  });
  $('cancelStrategyEdit').addEventListener('click', () => strategyEditor.close());
  $('addStrategy').addEventListener('click', () => openStrategyEditor('plan'));
  $('addStrategyHolding').addEventListener('click', () => openStrategyEditor('add'));
  strategyMode.addEventListener('change', renderHoldingDraft);
  holdingDialog.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const index = button.dataset.strategyIndex ?? button.closest('[data-strategy]').dataset.strategy;
    openStrategyEditor(button.dataset.action, Number(index),
      button.hasAttribute('data-holding') ? Number(button.dataset.holding) : undefined);
  });
  $('accountCards').addEventListener('click', event => {
    const trigger = event.target.closest('[data-edit-holdings]');
    if (!trigger) return;
    holdingAccountIndex = Number(trigger.dataset.editHoldings);
    const { name, strategies, strategyEnabled } = accounts[holdingAccountIndex];
    strategyDraft = structuredClone(strategies);
    strategyMode.checked = strategyEnabled;
    expanded = new Set(strategyDraft.map((_, i) => i));
    $('holdingTitle').textContent = name + ' · 编辑持仓';
    $('holdingError').textContent = '';
    renderHoldingDraft();
    holdingDialog.showModal();
    $('addStrategy').focus();
  });
  holdingDialog.addEventListener('close', () => $('holdings' + holdingAccountIndex)?.focus());
  $('closeHoldings').addEventListener('click', () => holdingDialog.close());
  $('cancelHoldings').addEventListener('click', () => holdingDialog.close());
  $('holdingForm').addEventListener('submit', async event => {
    event.preventDefault();
    if ($('saveHoldings').disabled) return;
    const edited = accounts.map((account, i) => i === holdingAccountIndex
      ? withStrategies({ ...account, strategyEnabled: strategyMode.checked }, strategyDraft)
      : account);
    if (!await persist(edited)) {
      $('holdingError').textContent = storageState.textContent;
      return;
    }
    accounts = edited;
    mixEdited = false;
    holdingDialog.close();
    renderAll();
    showToast('账户资产已保存');
  });

  const legacyKey = 'a-share-market-dashboard:portfolio-allocation:v1';
  const endpoint = '/api/portfolio-allocation';
  const storageState = $('storageState');
  const shell = root.querySelector('.shell');
  function restore(saved) {
    const finite = (value, max) =>
      Number.isFinite(value) && value >= 0 && value <= max;
    const defaults = defaultAccounts();
    if (
      saved &&
      (!Array.isArray(saved.accounts) ||
        ![4, defaults.length].includes(saved.accounts.length) ||
        !finite(saved.tolerance, 100))
    )
      throw new Error();
    if (saved?.accounts.length === 4) {
      // Older records end with the public cash pool. Insert the new empty account before it.
      saved.accounts.splice(3, 0, defaults[3]);
    }
    const entries = saved?.history ?? [];
    if (!Array.isArray(entries) || !entries.every(entry =>
      entry && Number.isFinite(new Date(entry.appliedAt).getTime()) && Number.isInteger(entry.appliedAt) &&
      ['transfer', 'increment', 'mix'].includes(entry.mode) &&
      Array.isArray(entry.rows) && entry.rows.length > 0 && entry.rows.every(row =>
        row && typeof row.name === 'string' && Number.isSafeInteger(row.before) && row.before >= 0 &&
        Number.isSafeInteger(row.after) && row.after >= 0 && (entry.mode === 'mix' || finite(row.target, 100))) &&
      (entry.mode !== 'mix' || (typeof entry.account === 'string' && entry.rows.length === 2 &&
        entry.rows[0].before - entry.rows[0].after === entry.rows[1].after - entry.rows[1].before)) &&
      (entry.mode !== 'transfer' || (entry.rows.some(row => row.before > row.after) &&
        entry.rows.some(row => row.before < row.after)))
    )) throw new Error();
    accounts = defaults.map((base, i) => {
      if (!saved) return fromLegacy(base);
      const { investment, cash, target, holdings, strategies, strategyEnabled } = saved.accounts[i];
      const style = base.style && styles.includes(saved.accounts[i].style)
        ? saved.accounts[i].style : base.style;
      const account = { ...base, target, style };
      if (!finite(target, 100)) throw new Error();
      if (saved.version === 2 && !base.cashPool) return withStrategies({ ...account, strategyEnabled }, strategies);
      if (!Number.isInteger(cash) || !finite(cash, maxAsset)) throw new Error();
      if (base.cashPool) return { ...account, cash };
      if (!Number.isInteger(investment) || !finite(investment, maxAsset) ||
          (holdings !== undefined && (
            !Array.isArray(holdings) || !holdings.every(item =>
              item && typeof item.name === 'string' && item.name.trim() && item.name.length <= 60 &&
              typeof item.code === 'string' && item.code.length <= 24 &&
              Number.isInteger(item.amount) && finite(item.amount, maxAsset)) ||
            holdingsValue(holdings) > investment || hasDuplicateCodes(holdings)
          ))) throw new Error();
      return fromLegacy({ ...account, investment, cash }, holdings);
    });
    history = entries;
    tolerance = saved?.tolerance ?? 3;
  }
  let history = [];
  let revision;
  let saving = false;
  const dialogs = [$('modal'), holdingDialog];
  dialogs.forEach(dialog => dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
  }));
  async function requestConfig(payload) {
    const options = payload ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    } : { cache: 'no-store' };
    const response = await fetch(endpoint, { ...options, signal: AbortSignal.timeout(10000) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '本地仓位文件接口不可用。');
    if (!result || !Object.hasOwn(result, 'config') ||
        (result.config === null ? result.revision !== null : typeof result.revision !== 'string')) {
      throw new Error('本地仓位文件接口返回了无效数据。');
    }
    return result;
  }
  async function persist(nextAccounts = accounts, nextHistory = history) {
    if (revision === undefined || saving) return false;
    saving = true;
    const active = root.activeElement;
    const surfaces = [shell, ...dialogs];
    surfaces.forEach(surface => { surface.inert = true; });
    try {
      const config = {
        version: 2,
        accounts: nextAccounts.map(({ name, style, target, cashPool, cash, strategies, strategyEnabled }) =>
          cashPool ? { name, style, target, cash } : { name, style, target, strategies, strategyEnabled }),
        tolerance,
        history: nextHistory,
      };
      const result = await requestConfig({ revision, config });
      revision = result.revision;
      storageState.textContent = '已保存到本机仓位 JSON 文件';
      return true;
    } catch (error) {
      storageState.textContent = '仓位保存失败。' + error.message;
      return false;
    } finally {
      saving = false;
      surfaces.forEach(surface => { surface.inert = false; });
      active?.focus({ preventScroll: true });
    }
  }

  function restoreLegacy() {
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return false;
    restore(JSON.parse(raw));
    return true;
  }
  async function loadConfig() {
    storageState.textContent = '正在读取本机仓位 JSON 文件…';
    if (location.protocol === 'file:') {
      try { restoreLegacy(); } catch { /* Keep the view available if legacy storage is inaccessible. */ }
      storageState.textContent = '请通过「启动面板」打开看板后保存仓位。';
      return;
    }
    try {
      const result = await requestConfig();
      if (result.config) restore(result.config);
      revision = result.revision;
      if (result.config) {
        storageState.textContent = '已读取本机仓位 JSON 文件';
      } else if (restoreLegacy()) {
        if (await persist()) storageState.textContent = '已将浏览器里的仓位导入本机 JSON 文件';
      } else {
        storageState.textContent = '当前显示示例数据，首次保存将创建本机仓位 JSON 文件。';
      }
    } catch {
      revision = undefined;
      try { restoreLegacy(); } catch { /* Keep the view available if legacy storage is inaccessible. */ }
      storageState.textContent = '无法读取仓位 JSON，请重新启动本地面板或检查文件。';
    }
  }
  shell.inert = true;
  await loadConfig();
  shell.inert = false;
  root.querySelector('nav').addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    const section = $(link.hash.slice(1));
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  });

  $('historyEmpty').hidden = history.length > 0;
  const historyFragment = document.createDocumentFragment();
  for (const entry of history) historyFragment.append(historyItem(entry));
  $('historyList').append(historyFragment);
  setupSelects();
  buildTargets();
  renderAll();
}
