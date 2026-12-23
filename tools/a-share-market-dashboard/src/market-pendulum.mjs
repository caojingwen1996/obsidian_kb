import { initP2View } from './pendulum-v2-view.mjs';
import { initPendulumBacktest } from './pendulum-backtest.mjs';
import { createPendulum } from './pendulum.mjs';
import {
  pendulumTarget,
  getPendulumView,
  PENDULUM_FIRST_YEAR,
  PENDULUM_FIELDS,
  PENDULUM_SENTIMENT,
  PENDULUM_VERSION,
} from './pendulum-strategy.mjs';
import { pendulumService, pendulumEmbedded, pendulumColumns } from './pendulum-data.mjs';

const pendulumLabels = {
  OPTIMISTIC: '乐观',
  PESSIMISTIC: '悲观',
  PENDING: '数据待齐',
  HISTORY_GAP: '历史缺口',
  INVALID: '数据异常',
  YEAR_OPEN: '本年度尚未结束',
  WARMUP: '历史样本不足 15 年',
};
const pendulumReasons = {
  INIT_AT_OR_ABOVE_50: '首次有效得分达到 50 分，判为乐观。',
  INIT_BELOW_50: '首次有效得分低于 50 分，判为悲观。',
  SWITCH_TO_OPTIMISTIC: '得分达到 60 分，转为乐观。',
  SWITCH_TO_PESSIMISTIC: '得分降至 40 分或以下，转为悲观。',
  KEEP_OPTIMISTIC: '得分高于 40 分，延续乐观。',
  KEEP_PESSIMISTIC: '得分低于 60 分，延续悲观。',
};
const pendulumProblems = {
  MISSING: '缺值',
  MISSING_COMPONENT: '分量缺失',
  WITHDRAWN: '已撤回',
  CONFLICT: '版本冲突',
  INVALID_TIME: '时间无效',
  INVALID_UNIT: '单位错误',
  INVALID_RANGE: '超出范围',
  INVALID_PERIOD: '期间错误',
  INVALID_NUMBER: '非数值',
  INVALID_VERSION: '版本无效',
  INVALID_COMPONENT: '分量不符',
};
const pendulumEscape = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const pendulumDate = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '未知');
const pendulumReading = (cell, f) =>
  !cell || cell.code ? '—' : (cell.key / 1e8).toFixed(f.id === 'P06' ? 0 : 2) + f.symbol;
function pendulumReference(url) {
  const label = pendulumEscape(url);
  if (!/^https:\/\//i.test(url)) return label;
  try {
    return (
      '<a href="' +
      label +
      '" target="_blank" rel="noopener noreferrer">' +
      pendulumEscape(new URL(url).hostname) +
      '</a>'
    );
  } catch {
    return label;
  }
}

function pendulumGapYears(issues) {
  const years = issues.map((item) => item.year);
  if (years.length === 1) return years[0] + ' 年';
  if (years.at(-1) - years[0] === years.length - 1) return years[0] + '–' + years.at(-1) + ' 年';
  return years.join('、') + ' 年';
}

function pendulumIndicators(data, r) {
  const esc = pendulumEscape;
  const cell = (year, f) => data.selected.get(year + f.id);
  const windowStart = r.year - 15;
  const body = PENDULUM_FIELDS.map((f, i) => {
    const entry = cell(r.year, f),
      row = entry?.row,
      d = r.details[i];
    const missing = r.issues.filter((issue) => issue.indicatorId === f.id);
    const problemText =
      missing.every((m) => m.code === 'MISSING') && missing.length
        ? pendulumGapYears(missing) + '缺值'
        : missing.map((m) => m.year + ' ' + (pendulumProblems[m.code] ?? '异常')).join('、');
    const history = Array.from({ length: 16 }, (_, k) => windowStart + k);
    const available = history.slice(0, -1).filter((y) => cell(y, f)?.key != null && !cell(y, f).code).length;
    const counts = d ? d.lowerCount + ' / ' + d.equalCount : available + ' 年';
    const parts = row?.components
      ?.map(
        (p) =>
          esc(p.key) +
          ' ' +
          esc(p.value) +
          ' ' +
          ({ PERCENT: '%', USD: '美元', MILLION_USD: '百万美元', MULTIPLE: '倍' }[p.unit] ?? '') +
          '（' +
          esc(p.sourcePeriod) +
          ' · ' +
          pendulumDate(p.availableAt) +
          '）',
      )
      .join('，');
    return `<details class="ps-indicator">
    <summary class="ps-grid"><span><small>${f.id}</small>${f.name}</span>
    <b>${pendulumReading(entry, f)}</b><span>${PENDULUM_SENTIMENT[f.sign]} · ${f.shares * 10}%</span>
    <span>${counts}</span><span>${d ? d.percentile.toFixed(2) + '%' : '—'}</span><span>${d ? d.adjustedScore.toFixed(2) : '—'}</span>
    <strong>${d ? d.contribution.toFixed(2) : missing.length ? '待核对' : '—'}</strong></summary>
    <div class="ps-evidence">
     <p>${f.formula}</p>
     ${d ? `<p>历史 15 年中，${d.lowerCount} 年低于当年，${d.equalCount} 年与当年相同。该项得分 ${d.adjustedScore.toFixed(2)} 分 × ${f.shares * 10}% ≈ ${d.contribution.toFixed(2)} 分。</p>` : ''}
     ${
       row
         ? `<p>${esc(row.source)} · ${esc(row.sourcePeriod)} · ${esc(row.value)}${f.symbol} · ${String(
             row.sourceRef ?? '',
           )
             .split(' | ')
             .map(pendulumReference)
             .join(' / ')}</p>
     <p>${row.availabilityBasis === 'FIRST_SEEN' ? '首次采集' : '发布'}于 ${pendulumDate(row.availableAt)} · 修订 ${esc(row.revision)} ${esc(row.revisionReason)}</p>`
         : ''
     }
     ${parts ? `<p>原始字段　${parts}</p>` : ''}
     <div class="ps-observations">${history
       .map((y) => {
         const c = cell(y, f);
         return `<span><small>${y}</small>${c?.code ? esc(pendulumProblems[c.code] ?? '异常') : pendulumReading(c, f)}</span>`;
       })
       .join('')}</div>
    </div></details>
    ${missing.length ? `<p class="ps-error">${f.id}　${problemText}。缺口会影响该年及其后 15 年。</p>` : ''}
    ${entry?.warning ? `<p class="ps-error">${f.id}　${entry.warning}</p>` : ''}`;
  }).join('');
  return `<div class="ps-heading"><h3>六项指标</h3><span>参照 ${windowStart}–${r.year - 1} 年</span></div>
 <div class="ps-grid ps-head"><span>指标</span><span>${r.year} 年原值</span><span>情绪判断 · 权重</span><span>${r.marketState ? '低于 / 相同' : '历史覆盖'}</span><span>原始百分位</span><span>调整得分</span><span>贡献分</span></div>${body}`;
}

function pendulumSummary(r) {
  if (
    r.dataStatus === 'HISTORY_GAP' &&
    r.issues.every((issue) => issue.indicatorId === 'P05' && issue.year < 1997 && issue.code === 'MISSING')
  ) {
    return `<h3>${r.year} 年 · 历史数据不足</h3><p>当年六项原值已齐。FINRA 的融资余额从 1997 年开始，缺少 ${pendulumGapYears(r.issues)}的记录，未满足连续 15 年的要求。本年不评分、不作判断。</p>`;
  }
  if (!r.marketState)
    return `<h3>${r.year} 年 · ${pendulumLabels[r.dataStatus]}</h3><p>本年没有正式得分和判断。请核对下方 ${r.issues.length} 条观测问题。</p>`;
  const gap = r.previousValidYear && r.year - r.previousValidYear > 1;
  return `<div class="ps-score"><strong>${r.score.toFixed(1)}</strong><span>/ 100</span><b>${pendulumLabels[r.marketState]}</b></div>
 <div class="ps-scale" aria-hidden="true"><i style="left:${r.score}%"></i></div>
 <div class="ps-ticks"><span>0</span><span>40</span><span>60</span><span>100</span></div>
 <p>上次有效判断　<b>${r.previousState ? r.previousValidYear + ' 年 · ' + pendulumLabels[r.previousState] : '无'}</b></p>
 ${gap ? '<p class="ps-error">中间有数据缺口，沿用上次有效状态。</p>' : ''}
 <p>${pendulumReasons[r.reason]}</p>`;
}

export function initMarketPendulum(doc, initial = pendulumEmbedded, request, settingsUrl) {
  const model = doc.getElementById('pendulum-model');
  const legacy = initLegacyPendulum(doc,initial,request,settingsUrl);
  const modern = initP2View(doc,legacy.service,settingsUrl);
  let active = false;
  function sync() {
    const v2 = model.value === 'v2';
    doc.getElementById('pendulum-v1').hidden = v2;
    doc.getElementById('pendulum-v2').hidden = !v2;
    legacy.setActive(active && !v2);
    modern.setActive(active && v2);
  }
  model.onchange = sync;
  return {
    setActive(visible) {
      if (active === visible) return;
      active = visible;
      if (!active) model.value = 'v2';
      sync();
    },
    checkYear() { legacy.checkYear(); modern.checkYear(); },
    async refresh(force = false) {
      await legacy.refresh(force);
      await modern.refresh(force);
    },
  };
}

export function initLegacyPendulum(doc, initial = pendulumEmbedded, request, settingsUrl) {
  const get = (name) => doc.getElementById('pendulum-' + name);
  const card = get('card'),
    view = get('view'),
    picker = get('year'),
    canvas = view.querySelector('#pendulum-current canvas');
  const service = pendulumService(doc.defaultView, initial, request);
  const lab = initPendulumBacktest(doc, service, settingsUrl);
  let editing = false,
    active = false,
    live,
    data,
    animation,
    asOf = null;
  const label = (r) => pendulumLabels[r.marketState ?? r.dataStatus];
  const feedback = (text) => {
    get('feedback').textContent = text;
  };
  function stop() {
    animation?.destroy();
    animation = null;
  }
  function show(year, replay = false) {
    const r = data?.timeline.get(year);
    picker.value = String(year);
    get('prev').disabled = !r || year === PENDULUM_FIRST_YEAR;
    get('next').disabled = !r || year === data.end;
    const valid = Boolean(r?.marketState);
    canvas.hidden = !valid;
    if (valid) {
      animation ??= createPendulum(canvas);
      animation?.show(r.marketState, { replay });
    } else stop();
    canvas.hidden = !animation;
    get('replay').hidden = !animation;
    get('result').dataset.state = r?.marketState ?? '';
    get('result').innerHTML = r ? pendulumSummary(r) : '暂无有效年度结论';
    get('indicators').classList.toggle('ps-incomplete', !valid);
    get('indicators').innerHTML = r ? pendulumIndicators(data, r) : '';
    const years = data ? [...data.timeline.values()].filter((v) => v.year >= PENDULUM_FIRST_YEAR) : [];
    get('history').innerHTML = years.length
      ? `<div class="ps-heading"><h3>历年判断</h3><span>${years[0].year}–${data.end} 年</span></div>
    <div class="ps-years">${years.map((v) => `<button type="button" data-year="${v.year}" data-state="${v.marketState ?? ''}" aria-pressed="${year === v.year}"><span>${v.year}</span><b>${v.score?.toFixed(1) ?? '—'}</b>${label(v)}</button>`).join('')}</div>`
      : '';
    get('version').textContent = data
      ? `${PENDULUM_VERSION} · 数据截止 ${pendulumDate(data.asOf)} · 计算于 ${pendulumDate(data.computedAt)} · 快照 ${data.snapshotId}` +
        (valid ? ` · N = ${r.scoreNumerator}，综合分 = N ÷ 3 · ${r.reason}` : '')
      : '没有可用快照';
  }
  function renderPage(preferred) {
    data = asOf ? service.query(asOf) : live;
    const years = data ? [...data.timeline.values()].filter((v) => v.year >= PENDULUM_FIRST_YEAR).reverse() : [];
    picker.replaceChildren(...years.map((r) => new doc.defaultView.Option(r.year + ' · ' + label(r), String(r.year))));
    picker.disabled = !years.length;
    get('mode').textContent = asOf ? '历史时点' : '美股 · 年度';
    get('clear').hidden = !service.localCount;
    show(years.find((v) => v.year === preferred)?.year ?? years[0]?.year);
  }
  function refreshView() {
    const before = live;
    live = service.query();
    const view = live ? getPendulumView(live.timeline, live.end, 'latest') : null;
    const row = view?.displayed;
    const state = row ? label(row) : '';
    if (!get('v2')) {
      card.dataset.judgment = state;
      get('latest').textContent = state || '暂无有效年度结论';
      get('period').textContent = row ? '数据截至 ' + row.year + ' 年' : '';
      const alerts = [
        service.warning && '数据刷新异常',
        service.localCount && '含本地补录',
        view && !view.requested.marketState && live.end + ' 年' + label(view.requested),
      ].filter(Boolean);
      get('alert').textContent = alerts.join(' · ');
      get('alert').hidden = !alerts.length;
    }
    const msg = [
      service.warning && service.warning + '，上次检查 ' + pendulumDate(service.checkedAt),
      service.localCount && '含 ' + service.localCount + ' 条本地补录',
      asOf && '查询截止 ' + pendulumDate(asOf),
    ].filter(Boolean);
    get('warning').textContent = msg.join(' · ');
    get('warning').hidden = !msg.length;
    get('checked').textContent = service.checkedAt
      ? '最近检查（北京时间）' + new Date(service.checkedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
      : '暂无检查记录';
    if (live !== before) {
      lab.refresh();
      if (active && !editing && !asOf) renderPage(Number(picker.value));
    }
  }
  function selectPage(next) {
    if (editing === next) return;
    editing = next;
    for (const name of ['current', 'lab']) {
      const selected = editing === (name === 'lab');
      get(name).hidden = !selected;
      if (selected) get(name + '-tab').setAttribute('aria-current', 'page');
      else get(name + '-tab').removeAttribute('aria-current');
    }
    if (editing) {
      stop();
      if (asOf) reset();
      void lab.open();
    } else if (active) {
      renderPage(Number(picker.value));
    }
  }
  get('current-tab').onclick = () => selectPage(false);
  get('lab-tab').onclick = () => selectPage(true);
  function setActive(visible) {
    if (active === visible) return;
    active = visible;
    if (active) {
      renderPage(live && getPendulumView(live.timeline, live.end, 'latest').displayed?.year);
    } else {
      stop();
      selectPage(false);
      asOf = null;
      get('asof').value = '';
      feedback('');
      refreshView();
    }
  }
  picker.addEventListener('change', () => show(Number(picker.value)));
  get('prev').onclick = () => show(Number(picker.value) - 1);
  get('next').onclick = () => show(Number(picker.value) + 1);
  get('replay').onclick = () => animation?.show(data.timeline.get(Number(picker.value)).marketState, { replay: true });
  get('history').onclick = (e) => {
    const button = e.target.closest('button[data-year]');
    if (!button) return;
    show(Number(button.dataset.year));
    doc.defaultView.scrollTo({ top: 0 });
    picker.focus({ preventScroll: true });
  };
  function reset() {
    asOf = null;
    get('asof').value = '';
    refreshView();
    if (active && !editing) renderPage();
    feedback('');
  }
  get('query').onclick = () => {
    const date = new Date(get('asof').value);
    if (!Number.isFinite(+date) || date > Date.now() || pendulumTarget(date.toISOString()) < PENDULUM_FIRST_YEAR)
      return feedback(`请选择纽约时间 ${PENDULUM_FIRST_YEAR + 1} 年 1 月 1 日至当前的有效时间`);
    asOf = date.toISOString();
    refreshView();
    renderPage(Number(picker.value));
    feedback('已按所选时点重算，首页仍展示最新快照。');
    doc.defaultView.scrollTo({ top: 0 });
  };
  get('reset').onclick = reset;
  get('template').href = 'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + pendulumColumns + '\r\n');
  get('file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const count = service.importFile(await file.text());
      reset();
      feedback('已在本浏览器保存 ' + count + ' 条观测。');
    } catch (error) {
      feedback('未导入，' + error.message);
    }
    e.target.value = '';
  };
  get('clear').onclick = () => {
    if (!doc.defaultView.confirm('移除当前浏览器全部钟摆补录记录？')) return;
    try {
      service.clear();
      reset();
      feedback('已恢复公开来源快照。');
    } catch {
      feedback('移除失败，原记录保留。');
    }
  };
  refreshView();
  return {
    service, setActive,
    checkYear() {
      if (live && live.end !== pendulumTarget(new Date().toISOString())) refreshView();
    },
    async refresh(force = false) {
      await service.refresh(force);
      refreshView();
    },
  };
}
