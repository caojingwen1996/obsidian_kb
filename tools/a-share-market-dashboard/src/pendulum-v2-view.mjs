import {
  P2_VERSION,
  P2_FIELDS,
  P2_GROUPS,
  P2_STATES,
  p2Defaults,
  validateP2,
  p2Timeline,
  p2Points,
  p2ImportRow,
} from './pendulum-v2.mjs';
import { pendulumTarget } from './pendulum-strategy.mjs';
import { pendulumRecords, pendulumColumns } from './pendulum-data.mjs';
import { createPendulum } from './pendulum.mjs';
import { homeRefreshDay } from './startup-checks.mjs';

const p2Embedded = /* PENDULUM_V2_INPUTS */ null;
const p2Esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const p2Num = (n) => (n == null ? '—' : n.toFixed(2));
const p2Status = {
  COMPLETE: '数据完整',
  BOUNDED: '区间可判定',
  INSUFFICIENT: '数据不足',
  INVALID: '数据异常',
  YEAR_OPEN: '年度未结束',
};
const p2Label = (r) => P2_STATES[r.marketState]?.[0] ?? p2Status[r.dataStatus];
const p2Bounds = (a) => (!a ? '—' : a.score != null ? p2Num(a.score) : p2Num(a.lower) + ' – ' + p2Num(a.upper));
function p2Formula({ id, group }) {
  if (id === 'R01-A08')
    return '实际 EPS 同比 =（本年第四季度 EPS ÷ 上年第四季度 EPS − 1）× 100%。纳斯达克月报中尚未全部披露的增速仅作参考，不参与排名。';
  if (group === 'R01' && id !== 'R01-A02') {
    const period = ['R01-A05', 'R01-A06'].includes(id) ? ' 12 月' : '第四季度';
    return `同比增速 =（本年${period}值 ÷ 上年同期值 − 1）× 100%`;
  }
  if (group === 'E01' && !['E01-A02', 'E01-A06', 'E01-A08'].includes(id))
    return '预测增速 =（第四季度 SPF 次年水平中位数 ÷ 同轮当年水平中位数 − 1）× 100%';
  return {
    'R01-A02': '年度值 = 12 月失业率',
    'R02-A01': 'CAPE = 实际股价 ÷ 过去 10 年平均实际每股收益',
    'R02-A02': '市值比 = 年末总市值 ÷ 第四季度年化名义 GDP。趋势值 = 将此前 10 年市值比的对数线性趋势外推一年后取指数。偏离率 =（市值比 ÷ 趋势值 − 1）× 100%',
    'R02-A03': '实际利率变化（百分点） = 本年末实际利率 − 上年末实际利率',
    'R02-A04': '股票配置比例 = 家庭及非营利机构直接和间接持股市值 ÷ 金融资产总额 × 100%',
    'R02-A05': '融资占比 = 年末融资余额（百万美元）× 1,000,000 ÷ 年末总市值（美元）× 100%',
    'R02-A06': '亏损企业占比 = 上市前每股收益为负的 IPO 数 ÷ 全年有效 IPO 数 × 100%',
    'E01-A02': '年度值 = 第四季度 SPF 对次年年均失业率的预测中位数',
    'E01-A06': '年度值 = 第四季度 SPF 对次年第四季度 CPI 同比增速的预测中位数',
    'E01-A08': 'EPS 增长率 =（未来 12 个月预期 EPS ÷ 过去 12 个月实际 EPS − 1）× 100%。日频参考值 =（同日滚动 PE ÷ 远期 PE − 1）× 100%。两种 PE 的成分覆盖和加权方法不同，推算值不参与年度计分。',
    'E02-A01': '远期 PE = 纳指100点位 ÷ 未来 12 个月预期 EPS',
    'E02-A02': '股债利差（百分点） = 100 ÷ 远期 PE − 同日美国 10 年期国债收益率（%）',
    'E02-A03': '隐含股票风险溢价 = 隐含股权回报率 − 无风险利率',
    'E02-A04': '信用利差（百分点） = 12 月 Baa 收益率（%）− 同月 Aaa 收益率（%）',
    'E02-A05': '年度值 = 年末美国高收益债期权调整利差（OAS）',
  }[id];
}
const p2Scoring = { '+': '数值越高，得分越高', '-': '数值越低，得分越高', C: '通胀与增长', T: '利率变化与增长' };

function p2Axis(a, x) {
  if (!x) return '';
  const name = a === 'R' ? '经济现实' : '经济预期';
  const side = !x.enough ? '覆盖不足' : x.high == null ? '区间跨越分界' : x.high ? '较强' : '较弱';
  return `<div class="p2-axis"><span>${name} · ${a}</span><b>${p2Bounds(x)}</b><span>${side} · 覆盖 ${x.coverage}%</span>
    <div class="p2-bar"><i style="left:${x.lower}%;width:${x.upper - x.lower}%"></i></div></div>`;
}

function p2Quadrants(config = {}) {
  const cell = (state) => {
    const [label, angle] = P2_STATES[state];
    return `<td data-state="${state}">
      <svg viewBox="0 0 64 42" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6">
        <path d="M5 22 A32 32 0 0 0 59 22 M32 7 V38" opacity=".45" stroke-dasharray="2 2"/>
        <g transform="rotate(${-angle} 32 7)">
          <path d="M32 7 V31"/><circle cx="32" cy="31" r="5" fill="currentColor"/>
        </g>
        <circle cx="32" cy="7" r="3" fill="currentColor"/>
      </svg>
      <strong>${label}</strong>
    </td>`;
  };
  return `<table aria-label="经济现实与经济预期的四种组合">
      <thead><tr><td></td>
        <th scope="col">弱预期<span>&lt; <b data-cutoff="E">${config.E ?? ''}</b> 分</span></th>
        <th scope="col">强预期<span>≥ <b data-cutoff="E">${config.E ?? ''}</b> 分</span></th>
      </tr></thead>
      <tbody>
        <tr><th scope="row">强现实<span>≥ <b data-cutoff="R">${config.R ?? ''}</b> 分</span></th>
          ${cell('OPTIMISM_FALTERING')}${cell('OPTIMISM_STRENGTHENING')}</tr>
        <tr><th scope="row">弱现实<span>&lt; <b data-cutoff="R">${config.R ?? ''}</b> 分</span></th>
          ${cell('PESSIMISM_STRENGTHENING')}${cell('PESSIMISM_EASING')}</tr>
      </tbody>
    </table>`;
}

function p2Method(c, source) {
  const ranked = P2_FIELDS.filter(f => f.rule === '+' || f.rule === '-').length;
  const groups = Object.entries(P2_GROUPS).map(([group, [name, total, min]]) => {
    const rows = P2_FIELDS.filter(d => d.group === group).map(d => {
      const { rule, weight } = c.items[d.id];
      const credit = d.id === 'E01-A08'
        ? `<small>日频估算数据来自 <a href="${d.sources[0][1]}" target="_blank" rel="noopener noreferrer">History of Market (historyofmarket.com)</a></small>`
        : '';
      return `<tr data-id="${d.id}">
        <th scope="row"><small>${d.id}</small>${d.name}</th>
        <td>${p2Esc(p2Formula(d))}${credit}</td><td>${p2Scoring[rule]}</td><td>${weight} 点</td>
      </tr>`;
    }).join('');
    return `<section class="p2-group" data-chapter="${name}"><h4>${group[0] === 'R' ? '经济现实' : '经济预期'} · ${name}
      <span>权重 ${total} 点，至少覆盖 ${min} 点</span></h4>
      <table aria-label="${name}计算公式"><thead><tr><th>指标</th><th>年度取值公式</th><th>计分规则</th><th>权重</th></tr></thead>
      <tbody>${rows}</tbody></table></section>`;
  }).join('');
  const gdp = c.items['R01-A01'];
  // Only the relative order matters for this illustrative 15-year sample.
  const sample = [...Array(9).fill(-1), 0, 0, ...Array(4).fill(1)];
  const score = p2Points(gdp.rule, 0, sample) / 3;
  return `<div class="p2-guide">
    <nav aria-label="计算公式目录" class="p2-contents">
      <b>本页目录</b><select aria-label="跳转到章节"></select>
      <div></div>
    </nav>
    <article>
      <section data-chapter="四象限判断">
        <div class="ps-heading"><h3>市场心理钟摆方法论</h3><span>${source}</span></div>
        <p>市场预期与经济现实一致吗？钟摆用 ${P2_FIELDS.length} 项指标衡量两者的强弱，给出四种年度判断。</p>
        <div class="p2-map">
          <div>${p2Quadrants(c)}</div>
          <div>
            <h4>经济现实</h4>
            <p>看当年的产出、就业、盈利和估值。经济现实达到 ${c.R} 分算强。</p>
            <h4>经济预期</h4>
            <p>看经济预测、远期盈利和市场定价。经济预期达到 ${c.E} 分算强。</p>
          </div>
        </div>
        <p>例如，当年经济表现较强，但市场预期偏弱，模型就判为「乐观动摇」。判断只看当年两轴的组合，无需先确定上一年的象限。</p>
      </section>
      <section data-chapter="单项计分">
        <h3>不同单位的指标如何比较</h3>
        <p>增速、利差和估值的单位各不相同。${ranked} 项指标把当年值与此前连续 15 年比较，按相对位置换算为 0 至 100 分。用 N 表示当年表现优于过去多少年，同值按半次计算。</p>
        <div class="p2-equation" role="math" aria-label="得分等于 N 加上相同年数的一半，再除以 15，乘以 100">
          <span>得分 =</span>
          <span class="p2-ratio"><span>N + 0.5 × 相同年数</span><span>15</span></span>
          <span>× 100</span>
        </div>
        <dl>
          <dt>${p2Scoring['+']}</dt><dd>N 为低于当年值的年数，例如基准方案中的实际 GDP 同比增速。</dd>
          <dt>${p2Scoring['-']}</dt><dd>N 为高于当年值的年数，例如基准方案中的失业率。</dd>
        </dl>
        <h4>通胀和实际利率如何计分</h4>
        <p>其余 ${P2_FIELDS.length - ranked} 项结合增长情况分档。总体 CPI 和实际利率用当年实际 GDP 增速，CPI 预测用次年 GDP 增速预测。缺少必要数据时该项缺失。</p>
        <table class="p2-bands" aria-label="通胀与实际利率的分档规则">
          <thead><tr><th>得分</th><th>通胀或通胀预测</th><th>实际利率变化</th></tr></thead>
          <tbody>
            <tr><th scope="row">75 分</th><td>通胀在 1% 至 3% 之间（含两端），且经济增长为正</td><td>下降至少 0.50 个百分点，且经济增长为正</td></tr>
            <tr><th scope="row">25 分</th><td>通胀 ≤ 0% 或 ≥ 4%，或通胀超出 1% 至 3% 且经济增长 ≤ 0</td><td>上升至少 0.50 个百分点，或下降至少 0.50 个百分点且经济增长 ≤ 0</td></tr>
            <tr><th scope="row">50 分</th><td>其余情况</td><td>升降幅度小于 0.50 个百分点</td></tr>
          </tbody>
        </table>
      </section>
      <section data-chapter="权重与贡献">
        <h3>单项得分如何计入两轴</h3>
        <p>两轴各有 100 点权重。每轴分给基本面组 60 点、市场组 40 点。单项权重已经按整条轴分配，组内求和后直接相加。</p>
        <div class="p2-equation">单项贡献 = 得分 × 权重 ÷ 100</div>
        <dl>
          <dt>经济现实得分</dt><dd>经济基本面贡献之和 + 市场运行状况贡献之和</dd>
          <dt>经济预期得分</dt><dd>经济基本面预期贡献之和 + 市场隐含预期贡献之和</dd>
        </dl>
        <div class="p2-example">
          <h4>算例 · 实际 GDP 同比增速</h4>
          <p>假设过去 15 年中有 9 年低于当年，2 年相同，4 年高于当年。按本页方案，${p2Scoring[gdp.rule]}，权重为 ${gdp.weight} 点。</p>
          <p>得分 =（${gdp.rule === '+' ? 9 : 4} + 0.5 × 2）÷ 15 × 100 ≈ <b>${p2Num(score)} 分</b></p>
          <p>贡献 = 得分 × ${gdp.weight} ÷ 100 ≈ <b>${p2Num(score * gdp.weight / 100)} 分</b></p>
        </div>
      </section>
      <section data-chapter="覆盖率与缺项">
        <h3>数据不齐时还能判断吗</h3>
        <p>先检查覆盖率。可计分的指标权重合计就是已覆盖点数。每轴至少覆盖 75 点，其中基本面组至少 30 点、市场组至少 20 点。权重为 0 的项目不影响覆盖率。</p>
        <p>再把缺失指标分别按 0 分和 100 分计算，得到整条轴的得分区间。缺项的权重不转给其他指标。</p>
        <dl>
          <dt>覆盖率</dt><dd>已覆盖点数 ÷ 100 × 100%</dd>
          <dt>得分下限</dt><dd>已知指标的贡献之和</dd>
          <dt>得分上限</dt><dd>下限 +（100 − 已覆盖点数）</dd>
        </dl>
        <p>下限 ≥ 分界算强，上限 &lt; 分界算弱。若下限低于分界而上限恰好等于分界，强弱仍无法确定。任一轴覆盖不足或强弱不明，页面显示「数据不足」。</p>
      </section>
      <section data-chapter="回测口径">
        <h3>回测时能用哪些数据</h3>
        <p>本页采用<b>「${c.mode === 'vintage' ? '各年结束时' : '年度复盘'}」</b>。历年对照里的实验方案与 V2.0 基准使用相同的数据截止时间，比较每年的象限判断。</p>
        <dl>
          <dt>年度复盘</dt><dd>按查询截止时已知的最新修订值重算各年，可能包含当时尚未公布的修订。</dd>
          <dt>各年结束时</dt><dd>只取纽约时间当年年末已知的版本，次年公布的数据不回填。</dd>
        </dl>
        <p>排名需要此前连续 15 年的同口径数据，缺一年就不计分。纳指 100 的 EPS 序列要求同源，企业利润预测的参照期不能跨越 2006 年的口径变更。</p>
        <p>年度值在表格中显示两位小数，计分时保留六位小数。强弱判断使用未舍入的得分。年度未结束或非零权重指标所需的数据有误时，不给出象限。</p>
      </section>
      <h3>${P2_FIELDS.length} 项指标的年度取值</h3>
      ${groups}
    </article>
  </div>`;
}

function p2Summary(r) {
  return `<h3>${r.year} 年 · ${p2Label(r)}</h3>${p2Axis('R', r.R)}${p2Axis('E', r.E)}
    <p>两轴分别以 50 分为界，达到 50 分视为强。缺项按 0 至 100 分计算可能区间。</p>
    <p>${r.marketState ? p2Status[r.dataStatus] + ' · ' : ''}${r.missing?.length ? '缺 ' + r.missing.length + ' 项 · ' + r.details.filter(d => r.missing.includes(d.id)).map(d => d.name).join('、') : ''}${p2Esc(r.issues.join(' · '))}</p>`;
}

function p2Metric(d, edit) {
  const { id, name, weight, rule, rawValue, pointsX3, row, reason } = d;
  const unit = { PERCENT: '%', PERCENTAGE_POINT: ' 个百分点', MULTIPLE: ' 倍' }[d.unit];
  const choices = ['+', '-'].map((s) => [
    s,
    '越' + (s === '+' ? '高' : '低') + (id[0] === 'R' ? '现实越强' : '预期越强'),
  ]);
  const condition = rule === 'C' || rule === 'T';
  const ruleText = condition ? p2Scoring[rule] : choices.find(([s]) => s === rule)[1];
  const scorecard = id === 'R01-A08' && !row?.imported && !row?.withdrawn &&
    /^https:\/\/www\.nasdaq\.com\/articles\/global-indexes\/[a-z0-9-]+$/.test(row?.sourceRef);
  const provisional = scorecard && row.partial && Number.isFinite(row.inputs?.reportedGrowth);
  const frequency = id === 'R01-A08' && row?.imported ? '季度' :
    d.period.split('，', 1)[0].split('、').map(part => part[0] + '度').join(' / ');
  const sources = scorecard ? [[d.sources[0][0], row.sourceRef]] : d.sources;
  const source = row?.imported
    ? p2Esc(row.source) + ' · 补录'
    : sources
        .map(([text, url]) => (url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>` : text))
        .join(' / ');
  return `<div class="p2-metric" data-id="${id}">
    <div class="p2-line">
      <div><small>${id}</small><b>${name}</b>${reason ? `<span class="ps-error">${p2Esc(reason)}</span>` : ''}</div>
      <div data-label="数据源">${source}</div>
      <div data-label="更新频率">${frequency}</div>
      <div>${edit && !condition ? `<select aria-label="${name}计分规则" name="${id}-rule">${choices.map(([s, t]) => `<option value="${s}" ${s === rule ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ruleText}</div>
      <div data-label="权重">${edit ? `<input type="number" aria-label="${name}权重" min="0" max="60" name="${id}" value="${weight}">` : weight}</div>
      <div data-label="年度值">${provisional ? p2Num(row.inputs.reportedGrowth) + '%<small>阶段值</small>' : rawValue == null ? '—' : p2Num(rawValue) + unit}</div>
      <div data-label="得分">${p2Num(pointsX3 == null ? null : pointsX3 / 3)}</div>
      <div data-label="贡献"><b>${p2Num(d.contribution)}</b></div>
    </div>
    ${id === 'E01-A08' ? '<div class="p2-eps-estimate" hidden></div>' : ''}
  </div>`;
}

function p2Groups(r, edit) {
  let html = `<div class="ps-heading"><h3>${r.year} 年 · ${P2_FIELDS.length} 项指标</h3><span>每轴 100 点，至少覆盖 75 点</span></div>`;
  for (const [g, [name, total, min]] of Object.entries(P2_GROUPS)) {
    const fields = r.details.filter((d) => d.group === g);
    html += `<section class="p2-group"><h4>${g[0] === 'R' ? '经济现实' : '经济预期'} · ${name}
      <span>已覆盖 ${r.coverage[g]} 点，最低 ${min} 点　权重 <b data-total="${g}">${total}</b> / ${total}</span></h4>
      <div class="p2-line p2-head"><span>指标</span><span>数据源</span><span>更新频率</span><span>计分规则</span><span>权重</span><span>年度值</span><span>得分</span><span>贡献</span></div>
      ${fields.map((d) => p2Metric(d, edit)).join('')}</section>`;
  }
  return html;
}

export function initP2View(doc, service, settingsUrl) {
  const get = (k) => doc.getElementById('p2-' + k),
    home = (k) => doc.getElementById('pendulum-' + k);
  const canvas = get('result').querySelector('canvas'),
    picker = get('year'),
    form = get('form'),
    controls = form.querySelector('fieldset');
  const now = () => new Date().toISOString(),
    url = (path) => new URL('/api/' + path, new URL(settingsUrl, doc.baseURI));
  const field = (k) => form.elements.namedItem(k);
  let remote = p2Embedded,
    imported = [],
    asOf = null,
    active = false,
    panel = 'current',
    methodFromEditor = false,
    animation,
    timeline,
    selected,
    end;
  let notices = [],
    fallback = '',
    config,
    revision = null,
    loaded = false,
    fetching = false,
    dirty = false,
    warning = '',
    labYear,
    experiment;
  const rows = () => [...(remote?.observations ?? []), ...imported];
  const status = (s, error = false) => {
    get('status').textContent = s;
    get('status').classList.toggle('ps-error', error);
  };
  function stop() {
    animation?.destroy();
    animation = null;
    canvas.hidden = true;
    get('replay').hidden = true;
    delete canvas.dataset.angle;
  }
  function update() {
    const time = now(),
      live = p2Timeline(rows(), service.observations, time);
    const last = [...live.values()].reverse().find((r) => r.marketState),
      target = pendulumTarget(time);
    const [label, angle] = P2_STATES[last?.marketState] ?? ['', 0];
    home('card').dataset.judgment = label;
    home('card').querySelector('.pendulum-arm').style.transform = 'rotate(' + -angle + 'deg)';
    home('latest').textContent = label;
    home('period').textContent = last ? '数据截至 ' + last.year + ' 年' : '暂无有效年度结论';
    const alerts = [
      !live.get(target)?.marketState && target + ' 年' + p2Label(live.get(target)),
      (warning || service.warning || remote?.errors?.length) && '刷新异常',
      (imported.length || service.localCount) && '含补录',
    ].filter(Boolean);
    home('alert').textContent = alerts.join(' · ');
    home('alert').hidden = !alerts.length;
    end = pendulumTarget(asOf ?? time);
    timeline = asOf ? p2Timeline(rows(), service.observations, asOf) : live;
    if (!timeline.has(selected)) selected = asOf ? end : (last?.year ?? end);
    if (labYear == null) labYear = target;
    notices = [
      asOf && '历史时点 ' + asOf,
      warning,
      service.warning,
      ...(remote?.errors ?? []),
      (imported.length || service.localCount) && '含本地补录',
    ].filter(Boolean);
    fallback =
      !asOf && last?.year !== target && last
        ? target + ' 年' + p2Label(live.get(target)) + '，最近可判定年份为 ' + last.year + ' 年'
        : '';
    if (active && panel === 'current') render();
    if (active && panel === 'edit' && config && !dirty) run(config);
  }
  function showEpsEstimate() {
    const editing = panel === 'edit';
    const box = get(editing ? 'editor' : 'evidence').querySelector('.p2-eps-estimate');
    if (!box) return;
    const latest = pendulumTarget(now());
    box.hidden = editing ? labYear !== latest || field('mode').value !== 'review' : selected !== latest || !!asOf;
    if (box.hidden) return;
    const estimate = remote?.ndxEpsEstimate;
    const failed = warning || remote?.ndxEpsError;
    if (estimate?.growth == null || !Number.isFinite(Number(estimate.growth))) {
      box.textContent = failed ? 'PE 推算刷新失败，暂无可用数据' : '暂无同日 PE 推算值';
      return;
    }
    const { date, trailing, forwardOwn, trailingDate, forwardDate } = estimate;
    const mismatch = trailingDate !== forwardDate
      ? `${trailingDate > forwardDate ? '滚动' : '远期'} PE 已更新至 ${trailingDate > forwardDate ? trailingDate : forwardDate}，按共同日期计算` : '';
    const stale = Date.now() - Date.parse(date) > 7 * 86400000;
    const note = [failed ? '刷新失败，保留上次估算' : '', stale ? '超过 7 天未更新' : '', mismatch].filter(Boolean).join(' · ');
    box.innerHTML = `<b>PE 推算 ${p2Num(Number(estimate.growth))}%</b>
      <span>${p2Esc(date)} · 滚动 PE ${p2Esc(trailing)} 倍 / 远期 PE ${p2Esc(forwardOwn)} 倍 · 仅供参考，不计入年度得分</span>
      ${note ? `<span class="ps-error">${p2Esc(note)}</span>` : ''}`;
  }
  function render(keepDraft = false) {
    const editing = panel === 'edit';
    get('warning').textContent = [...notices.filter((x) => !editing || !x.startsWith('历史时点')), !editing && fallback]
      .filter(Boolean)
      .join(' · ');
    get('warning').hidden = !get('warning').textContent;
    const year = editing ? labYear : selected,
      data = editing ? experiment : timeline;
    if (!data?.size) return;
    const r = data.get(year);
    if (!r) return;
    picker.disabled = false;
    picker.innerHTML = [...data]
      .reverse()
      .map(([y, x]) => `<option value="${y}">${editing ? y + ' 年' : y + ' · ' + p2Label(x)}</option>`)
      .join('');
    picker.value = String(year);
    get('prev').disabled = !data.has(year - 1);
    get('next').disabled = !data.has(year + 1);
    get('mode').textContent = editing
      ? config.mode === 'vintage'
        ? '实验 · 年末时点'
        : '实验 · 年度复盘'
      : asOf
        ? '历史时点'
        : '年度复盘';
    if (editing) {
      if (!keepDraft) get('editor').innerHTML = p2Groups(r, true);
      showEpsEstimate();
      return;
    }
    if (r.marketState) {
      canvas.hidden = false;
      animation ??= createPendulum(canvas);
      animation?.show(r.marketState);
      get('replay').hidden = !animation;
    } else stop();
    get('summary').innerHTML = p2Summary(r);
    get('range').textContent = '1999—' + end + ' 年';
    get('years').innerHTML = [...timeline]
      .map(
        ([y, x]) =>
          `<button type="button" data-year="${y}" data-state="${x.marketState ?? ''}" aria-pressed="${year === y}">${y}<b>${p2Label(x)}</b></button>`,
      )
      .join('');
    get('version').textContent =
      '最近检查 ' +
      (remote?.checkedAt ?? '未知') +
      ' · ' +
      r.inputSnapshotId +
      ' · 配置 ' +
      r.configVersion +
      ' · 截止 ' +
      r.asOf +
      ' · 计算 ' +
      r.computedAt;
    get('evidence').innerHTML = p2Groups(r, false);
    showEpsEstimate();
  }
  function readConfig() {
    const c = p2Defaults(pendulumTarget(now()));
    for (const k of ['start', 'end', 'R', 'E']) c[k] = Number(field(k).value);
    c.mode = field('mode').value;
    for (const d of P2_FIELDS)
      c.items[d.id] = { rule: field(d.id + '-rule')?.value ?? d.rule, weight: field(d.id).valueAsNumber };
    return validateP2(c);
  }
  get('rule-chart').innerHTML = p2Quadrants();
  function showCutoff(input) {
    input.setAttribute('aria-valuetext', `${input.value} 分，达到此分数算强，低于此分数算弱`);
    for (const node of get('rules').querySelectorAll(`[data-cutoff="${input.name}"]`)) {
      node.textContent = input.value;
    }
  }
  function run(c) {
    config = c;
    const time = now();
    experiment = p2Timeline(rows(), service.observations, time, c);
    const base = p2Timeline(rows(), service.observations, time, { ...p2Defaults(c.end), start: c.start, mode: c.mode });
    if (!experiment.has(labYear)) labYear = c.end;
    const results = [...experiment.values()].reverse();
    get('report').innerHTML =
      `<div class="ps-heading"><h3>历年对照 · ${c.start}—${c.end}</h3><span>可判定 ${results.filter((x) => x.marketState).length} / ${results.length} 年</span></div>
      <p>${c.mode === 'review' ? '按当前可见的修订值复盘，不代表当年已知。' : '按各年纽约时间年末已知的版本计算，缺失版本不回填。'} 分界为现实 ${c.R} 分、预期 ${c.E} 分。</p>
      <div class="p2-scroll"><table><thead><tr><th>年度</th><th>实验方案</th><th>经济现实</th><th>经济预期</th><th>V2.0 基准</th><th>缺项</th></tr></thead><tbody>
      ${results.map((x) => `<tr class="${x.marketState !== base.get(x.year).marketState ? 'ps-changed' : ''}"><td>${x.year}</td><td>${p2Label(x)}</td><td>${p2Bounds(x.R)}</td><td>${p2Bounds(x.E)}</td><td>${p2Label(base.get(x.year))}</td><td>${x.missing.length}</td></tr>`).join('')}</tbody></table></div>`;
    get('report').hidden = false;
    if (panel === 'edit') render();
    else get('editor').innerHTML = p2Groups(experiment.get(labYear), true);
  }
  function fill(c) {
    for (const k of ['start', 'end'])
      field(k).innerHTML = Array.from(
        { length: pendulumTarget(now()) - 1998 },
        (_, i) => '<option>' + (1999 + i) + '</option>',
      ).join('');
    for (const k of ['start', 'end', 'R', 'E', 'mode']) field(k).value = String(c[k]);
    showCutoff(field('R'));
    showCutoff(field('E'));
    run(c);
  }
  function choose(y) {
    if (panel === 'edit') {
      try {
        const c = readConfig();
        labYear = y;
        run(c);
      } catch (e) {
        picker.value = String(labYear);
        status(e.message, true);
      }
    } else {
      selected = y;
      if (!dirty) labYear = y;
      render();
    }
  }
  picker.onchange = () => choose(Number(picker.value));
  get('prev').onclick = () => choose(Number(picker.value) - 1);
  get('next').onclick = () => choose(Number(picker.value) + 1);
  get('years').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) {
      choose(Number(b.dataset.year));
      picker.focus({ preventScroll: true });
      picker.scrollIntoView({ block: 'nearest' });
    }
  };
  get('replay').onclick = () => animation?.show(timeline.get(selected).marketState, { replay: true });
  async function settings(payload) {
    if (!settingsUrl) throw new Error('请通过本地服务打开看板');
    const res = await doc.defaultView.fetch(url('pendulum-v2-settings'), {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      ...(payload
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
        : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '服务不可用');
    if (!Number.isInteger(data.revision) || data.revision < 0 || (payload && data.revision !== revision + 1))
      throw new Error('项目版本异常');
    if (data.revision) validateP2(data.config);
    revision = data.revision;
    return data.config;
  }
  let chapterObserver;
  function setupContents() {
    const method = get('method');
    const chapters = [...method.querySelectorAll('[data-chapter]')];
    const nav = method.querySelector('.p2-contents');
    const select = nav.querySelector('select');
    const list = nav.querySelector('div');
    const jump = chapter => {
      const heading = chapter.querySelector('h3, h4');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      chapter.scrollIntoView({ block: 'start' });
    };
    const buttons = chapters.map(chapter => {
      const option = doc.createElement('option');
      option.textContent = chapter.dataset.chapter;
      select.add(option);
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = option.textContent;
      button.onclick = () => jump(chapter);
      if (chapter.classList.contains('p2-group')) button.className = 'p2-group-link';
      list.append(button);
      return button;
    });
    select.onchange = () => jump(chapters[select.selectedIndex]);
    const visible = new Map();
    chapterObserver?.disconnect();
    chapterObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target, entry.intersectionRatio);
        else visible.delete(entry.target);
      }
      const first = visible.get(chapters.at(-1)) === 1
        ? chapters.length - 1
        : chapters.findIndex(chapter => visible.has(chapter));
      if (first < 0) return;
      select.selectedIndex = first;
      buttons.forEach((button, i) => button.setAttribute('aria-current', i === first ? 'location' : 'false'));
    }, { rootMargin: '-88px 0px 0px', threshold: [0, 1] });
    chapters.forEach(chapter => chapterObserver.observe(chapter));
  }
  function showMethod() {
    let c = p2Defaults(pendulumTarget(now()));
    let source = '当前结果 · V2.0 基准';
    let warning = '';
    if (methodFromEditor && experiment) {
      try {
        c = readConfig();
        source = dirty ? '实验方案 · 未保存' : '实验方案';
      } catch (error) {
        warning = '实验参数无效，以下显示 V2.0 基准。' + error.message;
      }
    } else if (methodFromEditor) {
      warning = '实验方案尚未载入，以下显示 V2.0 基准。';
    }
    get('method').innerHTML = (warning ? `<div class="ps-error" role="status">${p2Esc(warning)}</div>` : '') +
      p2Method(c, source);
    setupContents();
  }
  const panels = ['current', 'edit', 'formulas'];
  function tab(next) {
    if (next === panel) return;
    const previous = panel;
    chapterObserver?.disconnect();
    panel = next;
    form.hidden = panel !== 'edit';
    get('result').hidden = get('evidence').hidden = panel !== 'current';
    get('method').hidden = panel !== 'formulas';
    get('controls').hidden = panel === 'formulas';
    for (const name of panels) get(name).setAttribute('aria-current', name === panel ? 'page' : 'false');
    if (panel === 'current') {
      render();
      return;
    }
    stop();
    get('warning').hidden = true;
    if (panel === 'formulas') {
      methodFromEditor = previous === 'edit';
      return showMethod();
    }
    openEditor();
  }
  async function openEditor() {
    if (!loaded) {
      loaded = true;
      controls.disabled = true;
      picker.disabled = true;
      get('prev').disabled = true;
      get('next').disabled = true;
      status('正在读取实验方案…');
      let c;
      try {
        c = await settings();
        status('');
      } catch (e) {
        status('无法读取项目方案，使用默认参数 · ' + e.message, true);
      }
      controls.disabled = false;
      picker.disabled = false;
      fill(c ?? p2Defaults(pendulumTarget(now())));
      if (panel === 'formulas' && methodFromEditor) showMethod();
    } else if (experiment) {
      if (!dirty) run(config);
      else render(true);
    }
  }
  for (const name of panels) get(name).onclick = () => tab(name);
  form.oninput = ({ target }) => {
    if (target.name === 'mode') showEpsEstimate();
    dirty = true;
    get('report').hidden = true;
    status('参数已修改，指标表与回测结果待重算，尚未保存。');
    if (target.name === 'R' || target.name === 'E') return showCutoff(target);
    for (const [g, [, total]] of Object.entries(P2_GROUPS)) {
      const count = P2_FIELDS.filter((f) => f.group === g).reduce((s, f) => s + Number(field(f.id).value), 0);
      const el = form.querySelector('[data-total="' + g + '"]');
      el.textContent = count;
      el.classList.toggle('ps-error', count !== total);
    }
  };
  get('defaults').onclick = () => {
    fill(p2Defaults(pendulumTarget(now())));
    dirty = true;
    status('已恢复默认参数，尚未保存。');
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    try {
      run(readConfig());
      status('已完成回测' + (dirty ? '，尚未保存。' : '。'));
      get('report').focus({ preventScroll: true });
      get('report').scrollIntoView({ block: 'start' });
    } catch (e) {
      status(e.message, true);
    }
  };
  get('save').onclick = async () => {
    try {
      const c = readConfig();
      if (revision == null) throw new Error('未取得项目版本，请刷新后重试');
      controls.disabled = true;
      await settings({ config: c, expectedRevision: revision });
      dirty = false;
      run(c);
      if (panel === 'formulas' && methodFromEditor) showMethod();
      status('实验方案已保存，当前结果仍使用 V2.0 基准。');
    } catch (e) {
      status('未保存 · ' + e.message, true);
    } finally {
      controls.disabled = false;
    }
  };
  get('query').onclick = () => {
    const date = new Date(get('asof').value);
    if (!Number.isFinite(+date) || date > Date.now() || pendulumTarget(date.toISOString()) < 1999) {
      get('feedback').textContent = '请选择 1999 年结束后、不晚于现在的时刻。';
      return;
    }
    asOf = date.toISOString();
    selected = null;
    update();
    get('feedback').textContent = '已按截止时间重算。';
  };
  get('reset').onclick = () => {
    asOf = null;
    selected = null;
    update();
    get('feedback').textContent = '';
  };
  get('template').href =
    'data:text/csv;charset=utf-8,' +
    encodeURIComponent(
      pendulumColumns +
        ',forecastTarget,methodId,actual,base,ntm,ltm,pe,dgs10\n',
    );
  get('file').onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      const additions = pendulumRecords(await file.text(), now()).map(p2ImportRow);
      imported = imported.concat(additions);
      get('clear').hidden = false;
      update();
      get('feedback').textContent = '已加入 ' + additions.length + ' 条试算数据。';
    } catch (error) {
      get('feedback').textContent = '导入失败 · ' + error.message;
    } finally {
      e.target.value = '';
    }
  };
  get('clear').onclick = () => {
    imported = [];
    get('clear').hidden = true;
    update();
    get('feedback').textContent = '已移除本次导入。';
  };
  update();
  return {
    setActive(value) {
      active = value;
      if (!active) stop();
      else if (panel === 'edit') openEditor();
      else if (panel === 'current') render();
    },
    checkYear() {
      if (!asOf && end !== pendulumTarget(now())) update();
    },
    async refresh(force = false) {
      if (!settingsUrl || fetching) return;
      fetching = true;
      try {
        if (force || !remote?.checkedAt || homeRefreshDay(Date.parse(remote.checkedAt)) !== homeRefreshDay()) {
          const res = await doc.defaultView.fetch(url('market-pendulum-v2' + (force ? '?refresh=1' : '')), {
            cache: 'no-store',
            signal: AbortSignal.timeout(90000),
          });
          const data = await res.json();
          if (
            !res.ok ||
            !Number.isFinite(Date.parse(data.checkedAt)) ||
            data.strategyVersion !== P2_VERSION ||
            !Array.isArray(data.observations) ||
            !data.observations.length
          )
            throw new Error();
          p2Timeline(data.observations, service.observations, now());
          remote = data;
          warning = '';
        }
      } catch {
        warning = 'V2 数据刷新失败，保留上次快照';
      } finally {
        fetching = false;
        update();
        if (active && panel === 'edit' && dirty) showEpsEstimate();
      }
    },
  };
}
