import {
  PENDULUM_FIELDS, PENDULUM_FIRST_YEAR, PENDULUM_SENTIMENT, pendulumExperimentDefaults, pendulumTarget,
  runPendulumExperiment, validatePendulumExperiment,
} from './pendulum-strategy.mjs';

// Public series used by scripts/market_pendulum.py. Link to the provider pages, not raw downloads.
const pendulumSources = {
  P01: [['Shiller · CAPE', 'https://shillerdata.com/', '月度，取 12 月']],
  P02: [['Damodaran · ERP (FCFE)', 'https://pages.stern.nyu.edu/adamodar/New_Home_Page/datafile/histimpl.html', '年度，取年末值']],
  P03: [
    ['FRED · Baa', 'https://fred.stlouisfed.org/series/BAA', '月度，取 12 月收益率'],
    ['FRED · Aaa', 'https://fred.stlouisfed.org/series/AAA', '月度，取 12 月收益率'],
  ],
  P04: [['美联储 Z.1 · FRED', 'https://fred.stlouisfed.org/series/BOGZ1FL153064486Q', '季度，取第四季度末']],
  P05: [
    ['FINRA · 融资余额', 'https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics', '月度，取 12 月末'],
    ['世界银行 · 美国总市值', 'https://data.worldbank.org/indicator/CM.MKT.LCAP.CD?locations=US', '年度，取年末值'],
  ],
  P06: [['Jay Ritter · IPO 统计表 9', 'https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf', '年度，只取完整年份']],
};

function pendulumComparison(rows) {
  const state = (r) => {
    if (!r.marketState) {
      const relevant = r.issues.filter((issue) =>
        r.dataStatus === 'PENDING' ? issue.year === r.year : r.dataStatus === 'INVALID'
          ? !['MISSING', 'MISSING_COMPONENT'].includes(issue.code) : r.dataStatus === 'HISTORY_GAP');
      const missing = [...new Set(relevant.map((issue) => issue.indicatorId))];
      const label = { WARMUP: '样本不足', INVALID: '数据异常', HISTORY_GAP: '历史缺项', PENDING: '当时缺项' };
      return (label[r.dataStatus] || '暂无判断') + (missing.length && missing.length < 6 ? ' ' + missing.join('、') : '');
    }
    const name = r.marketState === 'OPTIMISTIC' ? '乐观' : '悲观';
    return `<strong data-state="${r.marketState}">${r.score.toFixed(1)} ${name}</strong>`;
  };
  return `<table><thead><tr><th>年度</th><th>实验方案</th><th>V1.1</th><th>分差</th></tr></thead>
    <tbody>${rows.slice().reverse().map(({ year, trial, reference }) => {
      const both = trial.marketState && reference.marketState;
      const diff = both ? trial.score - reference.score : null;
      return `<tr class="${both && trial.marketState !== reference.marketState ? 'ps-changed' : ''}">
        <th scope="row">${year}</th><td>${state(trial)}</td><td>${state(reference)}</td>
        <td>${both ? (diff > 0 ? '+' : '') + diff.toFixed(1) : '—'}</td></tr>`;
    }).join('')}</tbody></table>`;
}

export function initPendulumBacktest(doc, service, settingsUrl) {
  const get = (name) => doc.getElementById('pendulum-' + name);
  const form = get('form');
  const field = (name) => form.elements.namedItem(name);
  const storage = get('storage');
  const error = get('error');
  const report = get('comparison');
  const scalar = ['start', 'end', 'windowSize', 'low', 'initial', 'high'];
  const year = () => pendulumTarget(new Date().toISOString());
  let revision = null, loaded = false, hasReport = false;
  get('weights').innerHTML = PENDULUM_FIELDS.map(({ id, name }) =>
    `<div class="ps-weight-row"><span><small>${id}</small> ${name}</span>
     <div class="ps-source-info">${pendulumSources[id].map(([label, url, frequency]) =>
       `<div><a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a><span>${frequency}</span></div>`
     ).join('')}</div>
     <select name="sign${id}" aria-label="${name}与市场情绪的关系">
       <option value="1">${PENDULUM_SENTIMENT[1]}</option><option value="-1">${PENDULUM_SENTIMENT[-1]}</option></select>
     <input type="number" name="weight${id}" aria-label="${name}权重" min="0" max="100"></div>`).join('');

  function fill(config) {
    const options = Array.from({ length: year() - PENDULUM_FIRST_YEAR + 1 }, (_, i) =>
      '<option>' + (PENDULUM_FIRST_YEAR + i) + '</option>').join('');
    field('start').innerHTML = field('end').innerHTML = options;
    for (const key of [...scalar, 'mode']) field(key).value = config[key];
    PENDULUM_FIELDS.forEach(({ id }, i) => {
      field('weight' + id).value = config.weights[i];
      field('sign' + id).value = config.signs[i];
    });
    updateSum();
  }

  function read() {
    const config = pendulumExperimentDefaults(year());
    for (const key of scalar) config[key] = field(key).value === '' ? NaN : Number(field(key).value);
    config.mode = field('mode').value;
    config.weights = PENDULUM_FIELDS.map(({ id }) => field('weight' + id).valueAsNumber);
    config.signs = PENDULUM_FIELDS.map(({ id }) => Number(field('sign' + id).value));
    return validatePendulumExperiment(config);
  }

  function updateSum() {
    const sum = PENDULUM_FIELDS.reduce((n, { id }) => n + field('weight' + id).valueAsNumber, 0);
    get('sum').textContent = '合计 ' + (Number.isFinite(sum) ? sum + '%' : '—');
    get('sum').classList.toggle('ps-invalid', sum !== 100);
  }

  function invalidate(message) {
    hasReport = false;
    get('report-title').textContent = '历年对照';
    get('basis').textContent = '';
    get('stats').textContent = message;
    report.replaceChildren();
  }

  function run() {
    error.textContent = '';
    try {
      const config = read();
      const observations = service.observations;
      if (!observations.length) throw new Error('缺少年度观测，请先在当前结果页检查数据');
      const rows = runPendulumExperiment(observations, config);
      const valid = rows.filter(({ trial }) => trial.marketState);
      const optimistic = valid.filter(({ trial }) => trial.marketState === 'OPTIMISTIC').length;
      const comparable = valid.filter(({ reference }) => reference.marketState);
      const changed = comparable.filter(({ trial, reference }) => trial.marketState !== reference.marketState).length;
      get('report-title').textContent = '历年对照 · ' + config.start + '–' + config.end;
      get('basis').textContent = config.mode === 'latest'
        ? '按最新数据复算，包含事后修订，不能视为当年已知的信号。'
        : '按次年末可用数据回测，未到次年末则截至当前。缺少发布记录的年份不作判断。';
      if (config.mode === 'vintage' && observations.every(r => r.availabilityBasis === 'FIRST_SEEN')) {
        const first = Math.min(...observations.map(r => Date.parse(r.availableAt)));
        if (Number.isFinite(first)) get('basis').textContent += ' 当前观测最早采集于 ' +
          new Date(first).toLocaleDateString('zh-CN', { timeZone: 'America/New_York' }) + '。';
      }
      get('stats').innerHTML = `<span>有效 <b>${valid.length} / ${rows.length}</b> 年</span>
        <span>乐观 <b>${optimistic}</b> 年</span><span>悲观 <b>${valid.length - optimistic}</b> 年</span>
        <span>判断不同 <b>${changed} / ${comparable.length}</b> 个可比年</span>`;
      report.innerHTML = pendulumComparison(rows);
      hasReport = true;
      return config;
    } catch (e) {
      invalidate('请检查参数或数据后重新运行。');
      error.textContent = e.message;
    }
  }

  function status(text, failed = false) {
    storage.classList.toggle('ps-invalid', failed);
    storage.textContent = text;
  }

  async function request(payload) {
    if (!settingsUrl) throw new Error('请通过本地看板服务打开页面');
    const response = await doc.defaultView.fetch(settingsUrl, {
      cache: 'no-store', signal: AbortSignal.timeout(10000),
      ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '本地服务不可用');
    if (!Number.isSafeInteger(result.revision) || result.revision < 0 ||
        (payload && result.revision !== payload.expectedRevision + 1)) throw new Error('项目版本无效');
    if (result.revision > 0) validatePendulumExperiment(result.config);
    return result;
  }

  async function open() {
    if (loaded) return;
    loaded = true;
    const controls = form.querySelector('fieldset');
    controls.disabled = true;
    fill(pendulumExperimentDefaults(year()));
    status('正在读取项目方案…');
    try {
      const result = await request();
      revision = result.revision;
      fill(result.config ?? pendulumExperimentDefaults(year()));
      status(revision ? '已载入项目方案 · 版本 ' + revision : '当前使用默认参数');
    } catch {
      status('未读取到项目配置，正在使用默认参数。可试算，保存前请检查本地服务。', true);
    } finally {
      controls.disabled = false;
      run();
    }
  }

  function edited() {
    updateSum();
    error.textContent = '';
    invalidate('参数已修改，请运行回测。');
    if (revision !== null) status('修改尚未保存');
  }
  form.addEventListener('input', edited);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!run()) return;
    const title = get('report-title');
    const top = title.getBoundingClientRect().top;
    if (top < 0 || top > doc.defaultView.innerHeight / 2) {
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: 'start' });
    }
  };
  get('defaults').onclick = () => {
    fill(pendulumExperimentDefaults(year()));
    edited();
    run();
  };
  get('save').onclick = async () => {
    const config = run();
    if (!config) return;
    const controls = form.querySelector('fieldset');
    controls.disabled = true;
    status('正在保存…');
    try {
      if (revision === null) {
        const current = await request();
        if (current.revision !== 0) throw new Error('项目已有方案，请刷新后重新编辑');
        revision = 0;
      }
      const result = await request({ config, expectedRevision: revision });
      revision = result.revision;
      status('实验方案已保存到项目 · 版本 ' + revision);
    } catch (e) {
      status('未保存。' + (e.name === 'Error' ? e.message : '请检查本地服务后重试。'), true);
    } finally {
      controls.disabled = false;
    }
  };
  return { open, refresh() { if (hasReport) run(); } };
}
