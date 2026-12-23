import { default as enhancementFileSnapshot } from '../data/qqq-enhancement-strategies.json' with { type:'json' };
import { DIVIDEND_TEMPERATURE_BANDS } from './dividend-temperature.mjs';
import { ndxDefaultSellRule, ndxSellLabel, ndxSellRuleNames } from './dividend-price-rsi.mjs';
import { investmentConfig, qqqInvestmentUnitsByBand, editInvestmentFile, reloadInvestmentFile } from './qqq-investment-config.mjs';
import { ndxTemperatureKey, ndxDefaultTradeMaPeriod, ndxMonthlyBandRule, ndxDefaultDrawdownBuyRule, ndxDrawdownBuyLevels, ndxDrawdownBuyTolerance, ndxActualDrawdownThreshold, ndxDefaultBuyCycle } from './qqq-temperature.mjs';

const qqqDetailsKey = 'a-share-market-dashboard:qqq-strategy-details:v1';
const qqqBuyBands = DIVIDEND_TEMPERATURE_BANDS.map(band => band.name);
const qqqEmptyDetails = {buy:[], sell:[]};
const qqqBuyCycleIsValid = cycle => cycle && ['crossing','cycle'].includes(cycle.frequency)
  && ['reclaim-high','enter-hot'].includes(cycle.reset);
const qqqRuleEscape = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);

function qqqValidInvestmentUnits(value) {
  return Number.isFinite(value);
}

function qqqValidUnits(value) {
  return value === null || (Number.isSafeInteger(value) && value > 0);
}

function qqqStrategyThresholdError({rsiCrossBelow, drawdownCold, maPeriod, vxnMin}) {
  if (!Number.isFinite(rsiCrossBelow) || rsiCrossBelow < 0 || rsiCrossBelow >= 100)
    return {field:'rsiCrossBelow', message:'RSI 下穿门槛须在 0 到 100 之间，且小于 100。'};
  if (!Number.isFinite(drawdownCold) || drawdownCold <= 0 || drawdownCold >= 100)
    return {field:'drawdownCold', message:'距波段高点跌幅门槛须小于 100% 且大于 0%。'};
  if (vxnMin !== undefined && (!Number.isFinite(vxnMin) || vxnMin < 0))
    return {field:'vxnMin', message:'VXN 点位下限须为非负数，留空表示不限。'};
  if (!Number.isSafeInteger(maPeriod) || maPeriod < 1)
    return {field:'maPeriod', message:'日线均线周期须为正整数交易日。'};
  return null;
}

function qqqDrawdownRuleError(rule) {
  const {thresholds,unitsByTier} = rule;
  const count = ndxDefaultDrawdownBuyRule.thresholds.length;
  if (!Array.isArray(thresholds) || thresholds.length !== count || !Array.isArray(unitsByTier) || unitsByTier.length !== count)
    return {field:'thresholds',index:0,message:'请填写完整的五档回撤门槛和买入份数。'};
  for (let index = 0; index < count; index++) {
    const floor = thresholds[index], units = unitsByTier[index];
    if (!Number.isFinite(floor) || floor <= -100 || floor >= 0)
      return {field:'thresholds',index,message:'回撤门槛须大于 −100% 且小于 0%。'};
    if (index && floor >= thresholds[index-1])
      return {field:'thresholds',index,message:'回撤门槛须按档位逐档加深，且不能相同。'};
    if (!Number.isFinite(units) || units < 0)
      return {field:'unitsByTier',index,message:'买入份数须为非负数，0 份表示跳过该档。'};
  }
  const tolerance = ndxDrawdownBuyTolerance(rule);
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance >= -thresholds[0])
    return {field:'tolerance',message:'触发容差须为非负数，且小于第一档目标跌幅。'};
  return null;
}

function migrateQqqDrawdownRule(rule) {
  if (rule?.type === ndxMonthlyBandRule.type) return structuredClone(ndxDefaultDrawdownBuyRule);
  if (rule?.type !== ndxDefaultDrawdownBuyRule.type || rule.unitsByTier !== undefined) return rule;
  const {remainingBudget,...settings} = rule;
  if (!Array.isArray(remainingBudget)) return rule;
  const unitsByTier = remainingBudget.map((remaining,i) => {
    const previous = i ? remainingBudget[i-1] : 100;
    if (!Number.isFinite(remaining) || remaining < 0 || remaining >= previous) return NaN;
    return Number(((previous - remaining) / 20).toPrecision(15));
  });
  return {...settings,unitsByTier};
}

function qqqBuyRuleIsValid(rule,requireBand = false) {
  if (!rule) return false;
  if (rule.type === ndxDefaultDrawdownBuyRule.type) return !qqqDrawdownRuleError(rule);
  return !qqqStrategyThresholdError(rule)
    && (rule.temperatureBand === undefined ? !requireBand : qqqBuyBands.includes(rule.temperatureBand));
}

function qqqSellRuleError(rule) {
  if (typeof rule?.type !== 'string' || !Object.hasOwn(ndxSellRuleNames,rule.type))
    return {field:'sellType',message:'请选择卖出规则。'};
  if (!Number.isFinite(rule.gain) || rule.gain <= 0)
    return {field:'gain',message:'目标收益率须大于 0%。'};
  if (!Number.isFinite(rule.recovery) || rule.recovery <= 0 || rule.recovery > 100)
    return {field:'recovery',message:'目标反弹比例须大于 0% 且不超过 100%。'};
  if (!Number.isFinite(rule.trail) || rule.trail <= 0 || rule.trail >= 100)
    return {field:'trail',message:'前高后回撤幅度须大于 0% 且小于 100%。'};
  return null;
}

export function readQqqStrategyDetails(raw) {
  if (raw === null) return structuredClone(qqqEmptyDetails);
  const plan = JSON.parse(raw);
  const validRule = rule => rule && typeof rule.condition === 'string' && rule.condition.trim()
    && (rule.threshold === null || Number.isFinite(rule.threshold))
    && typeof rule.unit === 'string' && (!rule.unit || rule.threshold !== null) && qqqValidUnits(rule.units)
    && (rule.trigger === undefined || (['gain','loss'].includes(rule.trigger) && rule.unit === '%'
      && rule.threshold > 0 && (rule.trigger !== 'loss' || rule.threshold <= 100) && rule.units > 0));
  const validSize = units => units == null || (Number.isFinite(units) && units > 0);
  const validProfile = item => item && typeof item.name === 'string' && item.name.trim() && item.buyThresholds
    && (item.buyCycle === undefined || qqqBuyCycleIsValid(item.buyCycle))
    && (item.sellRule === undefined || !qqqSellRuleError(item.sellRule))
    && qqqBuyRuleIsValid(item.buyThresholds,true)
    && validSize(item.buyUnits) && Array.isArray(item.sell) && item.sell.every(validRule);
  if (plan?.buyThresholds && typeof plan.buyThresholds === 'object') {
    plan.buyThresholds = migrateQqqDrawdownRule(plan.buyThresholds);
    if (plan.buyThresholds.type !== ndxDefaultDrawdownBuyRule.type) {
      const {retracementCold, rsiCrossBelow = 39, ...rest} = plan.buyThresholds;
      plan.buyThresholds = {maPeriod:ndxDefaultTradeMaPeriod, ...rest, rsiCrossBelow};
    }
  }
  if (Array.isArray(plan?.enhancementProfiles)) {
    for (const profile of plan.enhancementProfiles) {
      if (profile?.buyThresholds) profile.buyThresholds = migrateQqqDrawdownRule(profile.buyThresholds);
    }
  }
  if (!plan || !validSize(plan.buyUnits)
      || (plan.buyCycle !== undefined && !qqqBuyCycleIsValid(plan.buyCycle))
      || (plan.sellRule !== undefined && qqqSellRuleError(plan.sellRule))
      || (plan.enhancementProfiles !== undefined && (!Array.isArray(plan.enhancementProfiles) || !plan.enhancementProfiles.every(validProfile)))
      || (plan.enhancementName !== undefined && typeof plan.enhancementName !== 'string')
      || (plan.enhancementActive !== undefined && typeof plan.enhancementActive !== 'boolean')
      || (plan.buyThresholds !== undefined && !qqqBuyRuleIsValid(plan.buyThresholds))
      || (plan.investmentUnits !== undefined && !qqqBuyBands.every(name => qqqValidInvestmentUnits(plan.investmentUnits?.[name])))
      || !['buy', 'sell'].every(side => Array.isArray(plan[side]) && plan[side].every(validRule))) {
    throw new Error('保存的策略格式无效');
  }
  return plan;
}

export function seedNdxSellProfiles(plan,settings) {
  if (plan.sellProfilesInitialized === true) return plan;
  const profiles = [...(plan.enhancementProfiles ?? [])];
  const sellRule = {...ndxDefaultSellRule,...settings.sellRule};
  const base = {...settings,sellRule};
  const next = {...plan,enhancementProfiles:profiles,sellProfilesInitialized:true};
  const types = new Map(profiles.map(item=>[item.name,item.sellRule?.type ?? ndxDefaultSellRule.type]));
  function unusedName(label) {
    let name = label;
    for (let i = 2; types.has(name); i++) name = label + ' ' + i;
    return name;
  }
  if (plan.enhancementActive !== false) {
    if (!plan.enhancementName) {
      const name = ndxSellRuleNames[sellRule.type];
      Object.assign(next,base,{enhancementName:unusedName(name)});
    }
    types.set(next.enhancementName,sellRule.type);
  }
  // Store the initial snapshot with the next user save, so deletions survive reload.
  for (const [type,name] of Object.entries(ndxSellRuleNames)) {
    if (types.get(name) === type) continue;
    profiles.push({...structuredClone(base),name:unusedName(name),sellRule:{...sellRule,type}});
  }
  return next;
}

function qqqLegacyBuyThresholds(saved) {
  const cut = saved?.drawdownCold ?? saved?.drawdown?.[3];
  return {rsiCrossBelow:39, maPeriod:ndxDefaultTradeMaPeriod, drawdownCold:Number.isFinite(cut) && cut > 0 && cut < 100 ? cut : 20};
}

function initQqqDailyInvestment(root) {
  const win = root.ownerDocument.defaultView;
  const form = root.querySelector('form');
  const notice = form.querySelector('[role="status"]');
  const profileName = form.elements.profileName;
  const submit = form.querySelector('[type="submit"]');
  const saveTarget = form.querySelector('#qqq-save-target');
  const copyButton = form.querySelector('[data-copy-investment]');
  const currentLabel = '当前日定投';
  const list = root.querySelector('[data-qqq-profile-list]');
  const editTitle = root.querySelector('[data-qqq-edit-title]');
  const listNotice = root.querySelector('[data-qqq-list-feedback]');
  const sameUnits = (a,b) => qqqBuyBands.every(band => a?.[band] === b?.[band]);
  let profiles = [];
  let savedName = '', effectiveName = '', draftName = '';
  let editingUnnamed = false;
  let draftBase, useBaseline = false, savedBaseline = false;
  const isRebalanceEnabled = name => investmentConfig.rebalanceNames.includes(name);
  list.addEventListener('change', async event => {
    const input = event.target.closest('[data-profile-rebalance]');
    if (!input) return;
    try {
      await editInvestmentFile(config => {
        const names = new Set(config.rebalanceNames);
        if (input.checked) names.add(input.value);
        else names.delete(input.value);
        config.rebalanceNames = [...names];
      });
      listNotice.textContent = '';
      root.ownerDocument.dispatchEvent(new win.Event('qqq-rebalance-changed'));
    } catch (error) {
      input.checked = isRebalanceEnabled(input.value);
      listNotice.textContent = error.message;
    }
  });
  function updateSaveTarget() {
    const name = profileName.value.trim();
    const editing = Boolean(draftName) || editingUnnamed || name === currentLabel;
    copyButton.hidden = !(draftName || editingUnnamed) || !name || name === (draftName || currentLabel);
    submit.textContent = editing ? '修改保存' : '保存';
    if (editing && name && name !== (draftName || currentLabel)) {
      saveTarget.textContent = '将「' + (draftName || currentLabel) + '」重命名为「' + name + '」。';
    } else if (editing && useBaseline && name === (effectiveName || currentLabel)) {
      saveTarget.textContent = '修改将保存到此方案，当前信号使用基线策略。';
    } else if (editing) {
      saveTarget.textContent = draftName && draftName !== effectiveName
        ? '修改将保存到「' + draftName + '」。'
        : '可修改当前方案的名称和份额。';
    } else {
      saveTarget.textContent = name ? '将另存为独立回测方案。' : '保存后将这组份额用于当前日定投。';
    }
  }
  function renderList() {
    const active = profiles.find(p => p.name === effectiveName && sameUnits(p.units,effectiveUnits));
    const row = (name,units,selected) => {
      const current = selected && !useBaseline;
      const label = qqqRuleEscape(name);
      const amounts = qqqBuyBands.map(band => band + ' ' + units[band]).join(' · ') + ' 份';
      const rebalanceName = selected && !active ? '' : name;
      const toggle = `<label class="qqq-profile-rebalance"><input type="checkbox" data-profile-rebalance value="${qqqRuleEscape(rebalanceName)}" aria-label="${label}：启动再平衡"${isRebalanceEnabled(rebalanceName) ? ' checked' : ''}>启动再平衡</label>`;
      const action = current ? '取消使用' : '设为当前';
      const activate = selected ? `<button type="button" class="button-secondary" data-toggle-current aria-label="${action}：${label}">${action}</button>` : `<button type="button" class="button-secondary" data-activate-profile="${label}" aria-label="设为当前：${label}">设为当前</button>`;
      const edit = selected
        ? `<button type="button" class="button-secondary" data-edit-current aria-label="${current ? '编辑当前策略' : '编辑：'+label}">编辑</button>`
        : `<button type="button" class="button-secondary" data-edit-profile="${label}" aria-label="载入编辑：${label}">载入编辑</button>`;
      const deleteAction = selected && !active ? 'data-delete-current' : `data-delete-profile="${label}"`;
      const remove = `<button type="button" class="button-secondary" ${deleteAction} aria-label="删除：${label}">删除</button>`;
      return `<li><div><strong>${label}</strong>${current ? '<small>当前使用</small>' : ''}<p>${amounts}</p></div><div class="qqq-profile-actions">${toggle}${activate}${edit}${remove}</div></li>`;
    };
    const current = effectiveUnits ? row(active?.name ?? '当前日定投',effectiveUnits,true) : effectiveUnits === null ? '<li>未设置当前策略</li>' : '<li>当前策略暂不可用</li>';
    list.innerHTML = (useBaseline && effectiveUnits ? '<li>当前信号：基线策略（每个交易日 1 份）</li>' : '') + current + profiles.filter(p => p !== active).map(p => row(p.name,p.units,false)).join('');
  }
  function loadProfiles() {
    profiles = investmentConfig.profiles.slice().sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
    if (draftName && !profiles.some(p => p.name === draftName)) {
      if (profileName.value.trim() === draftName) profileName.value = '';
      draftName = '';
      updateSaveTarget();
      editTitle.textContent = '编辑份额';
      notice.textContent = '';
    }
    form.querySelector('[data-view-qqq-profiles]').hidden = !profiles.length;
    renderList();
  }
  let saved = qqqInvestmentUnitsByBand, effectiveUnits = null, dirty = false;
  const notifyRules = () => root.ownerDocument.dispatchEvent(new win.Event('qqq-strategy-rules-loaded'));
  function unavailable(message) {
    effectiveUnits = undefined;
    renderList();
    notice.textContent = message;
    notifyRules();
  }

  root.querySelector('[data-qqq-investment-units]').innerHTML = qqqBuyBands.map(name =>
    `<tr><th scope="row"><label for="qqq-units-${name}">${name}区</label></th>
      <td><div class="qqq-unit-field"><input id="qqq-units-${name}" name="units-${name}" aria-label="${name}区每日定投份额" type="number" step="any" required aria-describedby="qqq-full-position qqq-limit-${name}"><span>份</span></div><span class="qqq-band-hint" id="qqq-limit-${name}" aria-live="polite"></span></td></tr>`).join('');

  function readActive() {
    const active = investmentConfig.active;
    if (!active) return {units:null,name:'',useBaseline:false};
    const profile = investmentConfig.profiles.find(p=>p.name === active.name);
    return {...active,units:profile?.units ?? active.units ?? qqqInvestmentUnitsByBand};
  }
  function updateLimit(field) {
    const band = field.name.slice('units-'.length);
    const amount = Math.abs(field.valueAsNumber);
    const action = field.valueAsNumber < 0 ? '减仓' : '买入';
    const hint = root.ownerDocument.getElementById('qqq-limit-' + band);
    hint.textContent = amount >= investmentConfig.rules.coldBudgetUnits ? action + ' ' + amount + ' 份，' + (amount === investmentConfig.rules.coldBudgetUnits ? '达到' : '超过') + '满仓份额。' : '';
    field.setAttribute('aria-describedby','qqq-full-position ' + hint.id);
  }
  function fillDraft(units,name) {
    draftName = name;
    editingUnnamed = false;
    draftBase = units;
    profileName.value = name || currentLabel;
    updateSaveTarget();
    profileName.removeAttribute('aria-invalid');
    editTitle.textContent = name ? '编辑份额 · ' + name : '编辑份额';
    for (const band of qqqBuyBands) {
      const field = form.elements['units-' + band];
      field.value = units[band];
      field.removeAttribute('aria-invalid');
      updateLimit(field);
    }
  }
  function show({units,name,useBaseline:baseline = false},keepDraft = false) {
    useBaseline = savedBaseline = baseline;
    effectiveUnits = saved = units;
    effectiveName = savedName = name;
    dirty = keepDraft;
    if (keepDraft) updateSaveTarget();
    else if (units) fillDraft(units,name);
    else {
      fillDraft(qqqInvestmentUnitsByBand,'');
      profileName.value = '';
      updateSaveTarget();
    }
    renderList();
    notice.textContent = '';
    notifyRules();
  }
  list.addEventListener('click', async event => {
    if (event.target.closest('[data-toggle-current]')) {
      try {
        const latest = readActive();
        if (latest.name !== effectiveName || !sameUnits(latest.units,effectiveUnits) || latest.useBaseline !== useBaseline) {
          show(latest,dirty);
          listNotice.textContent = '当前策略已变动，请核对后再切换。';
          return;
        }
        const baseline = !useBaseline;
        await editInvestmentFile(config => { config.active.useBaseline = baseline; });
        show({...latest,useBaseline:baseline},dirty);
      } catch (error) { listNotice.textContent = error.message; return; }
      listNotice.textContent = useBaseline ? '已取消使用，日定投信号跟随基线策略。' : '已启用日定投策略。';
      list.querySelector('[data-toggle-current]').focus({preventScroll:true});
      return;
    }
    const activate = event.target.closest('[data-activate-profile]');
    if (activate) {
      const name = activate.dataset.activateProfile;
      const profile = profiles.find(p => p.name === name);
      if (!profile) return;
      try {
        await editInvestmentFile(config => { config.active = {name,units:null,useBaseline:false}; });
      } catch (error) { listNotice.textContent = error.message; return; }
      const keepDraft = dirty && (profileName.value !== (draftName || currentLabel)
        || qqqBuyBands.some(band => form.elements['units-' + band].valueAsNumber !== draftBase?.[band]));
      show(profile,keepDraft);
      listNotice.textContent = '当前使用「' + name + '」。' + (keepDraft ? '编辑区保留了未保存的修改。' : '');
      list.querySelector('[data-edit-current]').focus({preventScroll:true});
      return;
    }
    if (event.target.closest('[data-delete-current]')) {
      if (!win.confirm('确认删除当前日定投？删除后将暂停当前策略信号，可在列表中重新选择方案。')) return;
      try {
        const latest = readActive();
        if (latest.name !== effectiveName || !sameUnits(latest.units,effectiveUnits)) {
          loadProfiles();
          show(latest);
          listNotice.textContent = '当前策略已变动，请核对后再删除。';
          return;
        }
        await editInvestmentFile(config => {
          config.active = null;
          config.rebalanceNames = config.rebalanceNames.filter(n=>n !== '');
        });
      } catch (error) { listNotice.textContent = error.message; return; }
      show({units:null,name:''},dirty && Boolean(draftName));
      listNotice.textContent = '已删除当前日定投。';
      (list.querySelector('[data-activate-profile]') ?? root.querySelector('#qqq-profile-list-title')).focus();
      return;
    }
    const remove = event.target.closest('[data-delete-profile]');
    if (remove) {
      const name = remove.dataset.deleteProfile;
      const activeNote = effectiveName === name ? '当前五档份额将继续生效。' : '';
      if (!win.confirm('确认删除「' + name + '」？' + activeNote)) return;
      const index = [...list.querySelectorAll('[data-delete-profile]')].indexOf(remove);
      try {
        const latest = readActive();
        await editInvestmentFile(config => {
          if (latest.name === name) config.active = {...latest,name:''};
          config.profiles = config.profiles.filter(p=>p.name !== name);
          config.rebalanceNames = config.rebalanceNames.filter(n=>n !== name);
        });
        if (latest.name === name) {
          savedName = effectiveName = '';
          effectiveUnits = latest.units;
        }
        notice.textContent = '';
        listNotice.textContent = '已删除「' + name + '」。';
      } catch (error) {
        listNotice.textContent = error.message;
      }
      loadProfiles();
      root.ownerDocument.dispatchEvent(new win.Event('qqq-investment-profiles-changed'));
      const remaining = list.querySelectorAll('[data-delete-profile]');
      (remaining[Math.min(index,remaining.length-1)] ?? root.querySelector('#qqq-profile-list-title')).focus();
      return;
    }
    if (event.target.closest('[data-edit-current]')) {
      reload();
      if (effectiveUnits) {
        editingUnnamed = !effectiveName;
        updateSaveTarget();
        notice.textContent = useBaseline ? '正在编辑方案，当前信号使用基线策略。' : '正在编辑当前策略，保存后生效。';
        form.elements['units-' + qqqBuyBands[0]].focus();
      }
      return;
    }
    const button = event.target.closest('[data-edit-profile]');
    if (!button) return;
    const profile = profiles.find(p => p.name === button.dataset.editProfile);
    if (!profile) return;
    fillDraft(profile.units,profile.name);
    dirty = true;
    notice.textContent = '';
    form.elements['units-' + qqqBuyBands[0]].focus();
    notifyRules();
  });
  function reload() {
    try { show(readActive()); }
    catch { unavailable('未能读取日定投份额，请检查策略 JSON 后重试。'); }
  }
  const changed = units => !sameUnits(units,saved);
  form.addEventListener('input', event => {
    dirty = true;
    notice.textContent = '';
    event.target.removeAttribute('aria-invalid');
    if (event.target === profileName) updateSaveTarget();
    else updateLimit(event.target);
  });
  form.querySelector('[data-qqq-cancel-units]').addEventListener('click', async () => {
    reload();
    try {
      if (await reloadInvestmentFile()) root.ownerDocument.dispatchEvent(new win.Event('qqq-investment-file-loaded'));
    } catch (error) { notice.textContent = error.message; }
  });
  function draftUnits() {
    const next = {};
    for (const name of qqqBuyBands) {
      const field = form.elements['units-' + name];
      if (!qqqValidInvestmentUnits(field.valueAsNumber)) {
        notice.textContent = name + '区每日定投份额须填写有效数字。';
        field.setAttribute('aria-invalid','true');
        field.setAttribute('aria-describedby',notice.id);
        field.focus();
        return;
      }
      next[name] = field.valueAsNumber;
    }
    return next;
  }
  function validProfileName(name,original) {
    let error;
    if (!name || name.length > 40) error = '请输入 1 至 40 个字符的方案名称。';
    else if ([currentLabel,'每日 1 份'].includes(name)) error = '该名称用于当前策略或基准，请换一个名称。';
    else if (name !== original && investmentConfig.profiles.some(p=>p.name === name)) error = '已有同名方案，请换一个名称。';
    if (!error) return true;
    notice.textContent = error;
    profileName.setAttribute('aria-invalid','true');
    profileName.focus();
    return false;
  }
  async function saveProfile(name,units) {
    if (!validProfileName(name)) return;
    try {
      await editInvestmentFile(config => { config.profiles.push({name,units}); });
    } catch (error) { notice.textContent = error.message; return; }
    listNotice.textContent = '';
    fillDraft(units,name);
    dirty = true;
    loadProfiles();
    notice.textContent = '已保存「' + name + '」，可在收益对比中查看。';
    root.ownerDocument.dispatchEvent(new win.CustomEvent('qqq-investment-profiles-changed', {detail:name}));
  }
  copyButton.addEventListener('click', () => {
    const next = draftUnits();
    if (next) saveProfile(profileName.value.trim(),next);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const next = draftUnits();
    if (!next) return;
    const enteredName = profileName.value.trim();
    const renamingUnnamed = editingUnnamed && enteredName !== currentLabel;
    const name = draftName || renamingUnnamed ? enteredName : '';
    if (!draftName && !editingUnnamed && profileName.value !== '' && enteredName !== currentLabel) {
      await saveProfile(enteredName,next);
      return;
    }
    if ((draftName || renamingUnnamed) && !validProfileName(enteredName,draftName)) return;
    try {
      const latest = readActive();
      if (draftName) {
        const source = investmentConfig.profiles.find(p=>p.name === draftName);
        if (!source || !sameUnits(source.units,draftBase) || (latest.name === draftName) !== (savedName === draftName)) {
          notice.textContent = '方案已变动，请重新载入后再保存。';
          return;
        }
        const original = draftName;
        await editInvestmentFile(config => {
          Object.assign(config.profiles.find(p=>p.name === original),{name,units:next});
          if (config.active?.name === original) config.active.name = name;
          config.rebalanceNames = config.rebalanceNames.map(n=>n === original ? name : n);
        });
        if (latest.name === original) show(readActive());
        else fillDraft(next,name);
        loadProfiles();
        notice.textContent = '已修改「' + name + '」。';
        root.ownerDocument.dispatchEvent(new win.CustomEvent('qqq-investment-profiles-changed',{detail:latest.name === original ? '' : name}));
        return;
      }
      if (changed(latest.units) || latest.name !== savedName || latest.useBaseline !== savedBaseline) {
        notice.textContent = '其他窗口已更新份额，点击“取消”可载入最新设置。';
        return;
      }
      await editInvestmentFile(config => {
        if (renamingUnnamed) {
          config.profiles.push({name,units:next});
          config.rebalanceNames = config.rebalanceNames.map(n=>n === '' ? name : n);
        }
        config.active = {name,units:name ? null : next,useBaseline:savedBaseline};
      });
      loadProfiles();
    } catch (error) { notice.textContent = error.message; return; }
    show({units:next,name,useBaseline:savedBaseline});
    notice.textContent = name && !useBaseline ? '当前使用「' + name + '」。' : '日定投份额已保存。';
  });
  root.ownerDocument.addEventListener('qqq-investment-file-loaded', () => {
    loadProfiles();
    const latest = readActive();
    if (!dirty) show(latest);
    else {
      effectiveUnits = latest.units;
      effectiveName = latest.name;
      useBaseline = latest.useBaseline;
      renderList();
      notifyRules();
    }
  });
  loadProfiles();
  reload();
  return () => ({
    profiles, investmentUnits:effectiveUnits, activeProfile:effectiveName, useBaseline:useBaseline && !!effectiveUnits, isRebalanceEnabled,
  });
}

export function qqqEnhancementFile(profiles) {
  return {version:1,initialized:true,active:profiles.find(item=>item.current)?.name ?? null,
    profiles:profiles.map(({name,buyThresholds,buyCycle,sellRule,buyUnits,sell})=>({
      name,buyCycle,buyUnits:buyUnits ?? null,sell,
      buyThresholds:buyThresholds.type === ndxDefaultDrawdownBuyRule.type
        ? {...buyThresholds,tolerance:ndxDrawdownBuyTolerance(buyThresholds)} : buyThresholds,
      // 旧版项目服务校验 v1 文件时仍要求这两个字段，保留兼容值。
      sellRule:{...ndxDefaultSellRule,sellMaPeriod:200,sellMaDeviation:10,...sellRule},
    }))};
}

export function qqqEnhancementPlan(config) {
  if (config?.version !== 1 || typeof config.initialized !== 'boolean' || !Array.isArray(config.profiles))
    throw new Error('增强策略文件格式无效');
  const plan = readQqqStrategyDetails(JSON.stringify({buy:[],sell:[],sellProfilesInitialized:true,
    enhancementProfiles:config.profiles,enhancementName:config.active ?? '',enhancementActive:config.active !== null}));
  const active = plan.enhancementProfiles.find(item=>item.name === config.active);
  if ((config.active !== null && !active) || new Set(config.profiles.map(p=>p.name)).size !== config.profiles.length)
    throw new Error('当前增强方案不存在或方案重名');
  if (active) Object.assign(plan,active);
  return plan;
}

async function requestEnhancementFile(revision,config) {
  const response = await fetch('/api/qqq-enhancement-strategies',{cache:'no-store',signal:AbortSignal.timeout(10000),
    ...(config ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,config})} : {})});
  if (response.status === 409) throw new Error('其他窗口已更新策略，点击“取消”载入最新文件后再编辑。');
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data?.revision) throw new Error(data?.error || '请检查本地看板服务是否已更新。');
  return {revision:data.revision,config:data.config,plan:qqqEnhancementPlan(data.config)};
}

export async function initQqqStrategyDetails(root) {
  if (!root) return;
  const win = root.ownerDocument.defaultView;
  const form = root.querySelector('form');
  const notice = form.querySelector('[role="status"]');
  const fileStatus = root.querySelector('[data-enhancement-file-status]');
  let plan = structuredClone(qqqEmptyDetails), revision, dirty = false;
  const readInvestmentUnits = initQqqDailyInvestment(root.ownerDocument.getElementById('qqq-daily-investment'));
  form.elements.temperatureBand.innerHTML = qqqBuyBands.map(name => `<option>${name}</option>`).join('');
  const drawdownFields = form.querySelector('[data-drawdown-buy-rules]');
  const defaultLevels = ndxDrawdownBuyLevels(ndxDefaultDrawdownBuyRule);
  drawdownFields.querySelector('[data-enhancement-buy-levels]').innerHTML = defaultLevels.map(({key},index) => {
    const tier = index + 1;
    return `<tr>
      <th scope="row"><div class="qqq-buy-threshold">
        <label for="qqq-drawdown-threshold-${tier}"><span class="ndx-buy-swatch" data-buy-level="${key}" aria-hidden="true"></span>第 ${tier} 档</label>
        <input id="qqq-drawdown-threshold-${tier}" name="thresholds" aria-label="第 ${tier} 档回撤门槛（%）" type="number" step="any" required><span aria-hidden="true">%</span>
      </div><br><small class="qqq-details-caption">实际触发 <span data-ndx-actual-threshold></span></small></th>
      <td><div class="qqq-unit-field">
        <input name="unitsByTier" aria-label="第 ${tier} 档买入份数" type="number" min="0" step="any" required><span aria-hidden="true">份</span>
      </div></td>
      ${index === 0 ? `<td rowspan="${defaultLevels.length}">最多 1 笔</td>` : ''}
    </tr>`;
  }).join('');
  const drawdownInputs = Object.fromEntries(['thresholds','unitsByTier'].map(name=>[name,[...form.elements[name]]]));
  const toleranceInput = form.elements.drawdownTolerance;
  const actualThresholds = [...drawdownFields.querySelectorAll('[data-ndx-actual-threshold]')];
  function showActualThresholds() {
    const tolerance = toleranceInput.valueAsNumber;
    drawdownInputs.thresholds.forEach((input,index) => {
      const target = input.valueAsNumber;
      const actual = ndxActualDrawdownThreshold(target,tolerance);
      actualThresholds[index].textContent = Number.isFinite(actual) && target > -100 && tolerance >= 0 && actual < 0
        ? '−' + Math.abs(actual) + '%' : '—';
    });
  }

  const enhancementList = root.querySelector('[data-enhancement-list]');
  const currentLabel = '默认增强策略';
  const frequencyInput = form.elements.buyFrequency;
  const resetInput = form.elements.buyCycleReset;
  const resetFields = form.querySelector('[data-buy-cycle-reset]');
  const resetNote = form.querySelector('[data-buy-cycle-note]');
  const sellSettings = form.querySelector('.qqq-sell-settings');
  const sellInputs = [...sellSettings.querySelectorAll('input')];
  const sellValues = [...form.querySelectorAll('[data-sell-value]')];
  const reboundPresets = sellSettings.querySelectorAll('.qqq-rebound-presets button');
  for (const preset of reboundPresets) {
    preset.addEventListener('click',()=>{
      const input = form.elements.recovery;
      input.value = preset.value;
      input.dispatchEvent(new win.Event('input',{bubbles:true}));
    });
  }
  function updateSellFields() {
    const type = form.elements.sellType.value;
    for (const input of sellInputs) {
      const field = input.closest('[data-sell-type]');
      field.hidden = input.disabled = field.dataset.sellType !== type;
    }
    sellSettings.hidden = sellInputs.every(input=>input.disabled);
    if (sellSettings.hidden) sellSettings.open = false;
    showSellValues();
  }
  function showSellValues() {
    for (const preset of reboundPresets) {
      preset.setAttribute('aria-pressed',String(form.elements.recovery.valueAsNumber === Number(preset.value)));
    }
    for (const output of sellValues) {
      const input = form.elements[output.dataset.sellValue];
      output.textContent = input.validity.valid && input.valueAsNumber > 0 ? input.valueAsNumber + '%' : '—';
    }
  }
  let editingName = '';
  let editingDrawdownRule = false;
  function buyCycleFor(settings,name) {
    return settings.buyCycle ?? (name === currentLabel || !name
      ? ndxDefaultBuyCycle : {...ndxDefaultBuyCycle,frequency:'crossing'});
  }
  function updateBuyCycleFields() {
    const once = frequencyInput.value === 'cycle';
    form.querySelector('[data-drawdown-cycle]').hidden = !editingDrawdownRule;
    form.querySelector('[data-buy-lock-label]').textContent = editingDrawdownRule ? '各档触发一次后锁定' : '各条件触发一次后锁定';
    resetFields.querySelector('legend').textContent = editingDrawdownRule ? '档位解锁条件' : '信号解锁条件';
    resetFields.querySelector('[data-buy-release-label]').textContent = editingDrawdownRule ? '对应本金全额收回' : '重新收复下跌前高点';
    resetFields.hidden = resetFields.disabled = !once;
    resetNote.textContent = resetInput.value === 'enter-hot'
      ? '相邻两个有效交易日从非热区进入热区时重置。'
      : editingDrawdownRule ? '回本后再次下穿才买入。卖光仍亏损的档位等收复前高后解锁，仍持仓的档位继续锁定。'
        : '首笔买入时锁定此前一年最高收盘价。收盘达到或超过该价位时重置。';
  }
  function currentSettings(state = plan) {
    const thresholds = state.buyThresholds ?? ndxDefaultDrawdownBuyRule;
    const buyThresholds = thresholds.type === ndxDefaultDrawdownBuyRule.type ? thresholds
      : !state.enhancementName || state.enhancementName === currentLabel ? ndxDefaultDrawdownBuyRule
        : {...thresholds,temperatureBand:thresholds.temperatureBand ?? '冷'};
    return {buyThresholds,sell:state.sell,sellRule:state.sellRule,buyUnits:state.buyUnits ?? null,buyCycle:state.buyCycle};
  }
  function availableEnhancements(state = plan) {
    const saved = state.enhancementProfiles ?? [];
    const active = state.enhancementActive !== false;
    const name = state.enhancementName || currentLabel;
    const current = active ? [{name,...currentSettings(state),current:true}] : [];
    return current.concat(saved.filter(item => !active || item.name !== name)).map(item => ({
      ...item,
      buyThresholds:item.name === currentLabel && item.buyThresholds.type !== ndxDefaultDrawdownBuyRule.type
        ? ndxDefaultDrawdownBuyRule : item.buyThresholds,
      buyCycle:buyCycleFor(item,item.name),
      sellRule:item.sellRule ?? ndxDefaultSellRule,
    }));
  }
  function renderList() {
    enhancementList.innerHTML = availableEnhancements().map(({name,current,buyThresholds:rule,buyUnits,sellRule}) => {
      const label = qqqRuleEscape(name);
      const namedByRule = name === ndxSellRuleNames[sellRule.type];
      const sellText = ndxSellLabel(sellRule,name);
      return `<li${name === editingName ? ' aria-current="true"' : ''}><div><strong>${label}</strong>${namedByRule && sellText ? ' ' + sellText : ''}${current ? '<small>当前使用</small>' : ''}<p>${rule.type === ndxDefaultDrawdownBuyRule.type ? '回撤 ' + rule.thresholds.map(value=>'−' + Math.abs(value) + '%').join('、') + ' · 同日最多 1 笔' : `RSI 下穿 ${rule.rsiCrossBelow} · 回撤 ≥ ${rule.drawdownCold}% · MA${rule.maPeriod} · ${rule.temperatureBand}区`}${buyUnits ? ` · 买入 ${buyUnits} 份` : ''}${namedByRule ? '' : ' · ' + sellText}</p></div>
        <div class="qqq-profile-actions">${current ? '' : `<button class="button-secondary" type="button" data-enhance-action="activate" value="${label}">设为当前</button>`}
        <button class="button-secondary" type="button" data-enhance-action="edit" value="${label}">${current ? '编辑' : '载入编辑'}</button>
        <button class="button-secondary" type="button" data-enhance-action="delete" value="${label}">删除</button></div></li>`;
    }).join('') || '<li>未设置增强策略</li>';
  }
  function updateSubmitLabel() {
    const name = form.elements.enhancementName.value.trim();
    form.querySelector('[type="submit"]').textContent = name && name !== editingName
      ? (editingName ? '另存方案' : '保存方案') : name && name !== currentLabel ? '修改保存' : '保存参数';
  }
  function render(settings = currentSettings(),name = plan.enhancementActive === false ? '' : plan.enhancementName || currentLabel) {
    editingName = name;
    form.elements.enhancementName.value = name;
    updateSubmitLabel();
    const buyCycle = buyCycleFor(settings,name);
    frequencyInput.value = buyCycle.frequency;
    resetInput.value = buyCycle.reset;
    const sellRule = {...ndxDefaultSellRule,...settings.sellRule};
    form.elements.sellType.value = sellRule.type;
    for (const input of sellInputs) input.value = sellRule[input.name];
    updateSellFields();
    const rule = settings.buyThresholds;
    editingDrawdownRule = rule.type === ndxDefaultDrawdownBuyRule.type;
    updateBuyCycleFields();
    drawdownFields.hidden = !editingDrawdownRule;
    form.querySelector('[data-legacy-buy-rules]').hidden = editingDrawdownRule;
    renderList();
    dirty = false;
    for (const field of form.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
    if (editingDrawdownRule) {
      for (const [key,fields] of Object.entries(drawdownInputs)) fields.forEach((input,index)=>{input.value = rule[key][index];});
      toleranceInput.value = ndxDrawdownBuyTolerance(rule);
      showActualThresholds();
    } else {
      form.elements.maPeriod.value = rule.maPeriod;
      form.elements.vxnMin.value = rule.vxnMin ?? '';
      form.elements.rsiCrossBelow.value = rule.rsiCrossBelow;
      form.elements.drawdownCold.value = rule.drawdownCold;
      form.elements.temperatureBand.value = rule.temperatureBand ?? '冷';
    }
    const activeEnhancement = availableEnhancements().find(item => item.current) ?? null;
    root.ownerDocument.dispatchEvent(new win.CustomEvent('qqq-strategy-rules-loaded',{detail:{activeEnhancement}}));
  }

  function legacyPlan() {
    const raw = win.localStorage.getItem(qqqDetailsKey);
    if (!raw) return null;
    const legacy = readQqqStrategyDetails(raw);
    if (!legacy.enhancementName && !legacy.enhancementProfiles && !legacy.buyThresholds
        && !legacy.sellRule && legacy.enhancementActive !== false) return null;
    legacy.buyThresholds ??= qqqLegacyBuyThresholds(JSON.parse(win.localStorage.getItem(ndxTemperatureKey)));
    const settings = currentSettings(legacy);
    return seedNdxSellProfiles(legacy,{...settings,buyCycle:buyCycleFor(settings,legacy.enhancementName)});
  }
  function acceptFile(result) {
    revision = result.revision;
    plan = result.plan;
    fileStatus.textContent = '策略列表和当前方案保存在本地增强策略文件中。';
  }
  function busy(pending) {
    root.inert = pending;
    if (pending) root.setAttribute('aria-busy','true');
    else root.removeAttribute('aria-busy');
  }
  async function load(initial = false) {
    busy(true);
    try {
      if (win.location.protocol === 'file:') {
        plan = qqqEnhancementPlan(enhancementFileSnapshot);
        fileStatus.textContent = '仅显示构建快照。请通过「启动面板」打开后编辑。';
      } else {
        let result = await requestEnhancementFile();
        if (!result.config.initialized) {
          const legacy = legacyPlan();
          if (legacy) {
            result = await requestEnhancementFile(result.revision,qqqEnhancementFile(availableEnhancements(legacy)));
          }
        }
        acceptFile(result);
      }
      return true;
    } catch (error) {
      revision = null;
      if (initial) plan = qqqEnhancementPlan(enhancementFileSnapshot);
      fileStatus.textContent = '增强策略文件读取或迁移失败，当前仅供查看。' + error.message;
      notice.textContent = '请检查本地服务及策略文件，点击“取消”重试。';
      return false;
    } finally { busy(false); }
  }
  function invalid(field, message) {
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',notice.id);
    notice.textContent = message;
    field.focus();
    return null;
  }
  function collect() {
    const existing = availableEnhancements().find(item => item.name === editingName);
    const buyCycle = {frequency:frequencyInput.value,reset:resetInput.value};
    if (!qqqBuyCycleIsValid(buyCycle)) return invalid(frequencyInput[0],'请选择有效的触发频率和解锁条件。');
    const sellRule = {...ndxDefaultSellRule,...existing?.sellRule,type:form.elements.sellType.value};
    for (const input of sellInputs) if (!input.disabled) sellRule[input.name] = input.valueAsNumber;
    const sellError = qqqSellRuleError(sellRule);
    if (sellError) {
      if (sellError.field === 'sellType') return invalid(form.elements.sellType[0],sellError.message);
      sellSettings.open = true;
      return invalid(form.elements[sellError.field],sellError.message);
    }
    const next = {sell:existing?.sell ?? [],sellRule,buyUnits:existing?.buyUnits ?? null,buyCycle};
    if (editingDrawdownRule) {
      const rule = {type:ndxDefaultDrawdownBuyRule.type,tolerance:toleranceInput.valueAsNumber, ...Object.fromEntries(Object.entries(drawdownInputs)
        .map(([key,fields])=>[key,fields.map(input=>input.valueAsNumber)]))};
      const error = qqqDrawdownRuleError(rule);
      if (error) return invalid(error.field === 'tolerance' ? toleranceInput : drawdownInputs[error.field][error.index],error.message);
      next.buyThresholds = rule;
    } else {
      next.buyThresholds = {rsiCrossBelow:form.elements.rsiCrossBelow.valueAsNumber, drawdownCold:form.elements.drawdownCold.valueAsNumber,
        maPeriod:form.elements.maPeriod.valueAsNumber};
      const vxn = form.elements.vxnMin;
      if (vxn.value || vxn.validity.badInput) next.buyThresholds.vxnMin = vxn.valueAsNumber;
      const error = qqqStrategyThresholdError(next.buyThresholds);
      if (error) return invalid(form.elements[error.field], error.message);
      const band = form.elements.temperatureBand;
      if (!qqqBuyBands.includes(band.value)) return invalid(band, '请选择有效的市场温区。');
      next.buyThresholds.temperatureBand = band.value;
    }
    return next;
  }
  root.querySelector('[data-enhancement-new]').addEventListener('click',() => {
    render({buyThresholds:ndxDefaultDrawdownBuyRule,sell:[]},'');
    notice.textContent = '';
    form.elements.enhancementName.focus();
  });
  form.addEventListener('click', async event => {
    if (event.target.closest('[data-qqq-cancel-rules]')) {
      notice.textContent = '';
      if (!await load()) return;
      const selected = availableEnhancements().find(item => item.name === editingName);
      if (selected) render(selected,selected.name);
      else render();
    }
  });
  form.addEventListener('input', event => {
    dirty = true;
    if (event.target.name === 'enhancementName') updateSubmitLabel();
    if (sellSettings.contains(event.target)) showSellValues();
    if (event.target === toleranceInput || drawdownInputs.thresholds.includes(event.target)) showActualThresholds();
    notice.textContent = '';
    event.target.removeAttribute('aria-invalid');
    event.target.removeAttribute('aria-describedby');
  });
  form.addEventListener('change',event => {
    if (event.target.name === 'sellType') updateSellFields();
    if (['buyFrequency','buyCycleReset'].includes(event.target.name)) updateBuyCycleFields();
  });
  async function persist(next) {
    if (!revision) {
      notice.textContent = '未保存。请通过「启动面板」打开看板，点击“取消”重新读取策略文件。';
      return false;
    }
    busy(true);
    try {
      const result = await requestEnhancementFile(revision,qqqEnhancementFile(availableEnhancements(next)));
      acceptFile(result);
      updates?.postMessage(revision);
      return true;
    } catch (error) {
      notice.textContent = '增强策略保存失败。' + error.message;
      return false;
    } finally { busy(false); }
  }
  enhancementList.addEventListener('click',async event => {
    const button = event.target.closest('[data-enhance-action]');
    if (!button) return;
    const profile = availableEnhancements().find(item => item.name === button.value);
    if (!profile) return;
    const {name,current,...settings} = profile;
    const action = button.dataset.enhanceAction;
    if (action === 'edit') {
      render(settings,name);
      form.elements.enhancementName.focus();
      notice.textContent = '正在编辑「' + name + '」。';
      return;
    }
    if (action === 'delete' && !win.confirm('确认删除增强方案「' + name + '」？')) return;
    const next = {...plan};
    if (action === 'delete') {
      next.enhancementProfiles = (plan.enhancementProfiles ?? []).filter(item => item.name !== name);
      if (current) { next.enhancementActive = false; next.enhancementName = ''; }
    } else {
      next.enhancementProfiles = availableEnhancements().map(({current,...item}) => item);
      Object.assign(next,settings,{enhancementName:name,enhancementActive:true});
    }
    if (!await persist(next)) return;
    render();
    notice.textContent = action === 'delete' ? '已删除「' + name + '」。' : '当前使用「' + name + '」。';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const settings = collect();
    if (!settings) return;
    const name = form.elements.enhancementName.value.trim();
    if (!name) return invalid(form.elements.enhancementName,'请填写增强方案名称。');
    if (name !== editingName && availableEnhancements().some(item => item.name === name)) {
      invalid(form.elements.enhancementName,'已有同名增强方案，请载入编辑或更换名称。');
      return;
    }
    const activeName = plan.enhancementName || currentLabel;
    const isCurrent = (plan.enhancementActive !== false && activeName === name)
      || !availableEnhancements().length;
    const next = {...plan};
    const saved = (plan.enhancementProfiles ?? []).filter(item => item.name !== name);
    next.enhancementProfiles = [...saved,{name,...settings}];
    if (isCurrent) Object.assign(next,settings,{enhancementName:name,enhancementActive:true});
    if (!await persist(next)) return;
    render(settings,name);
    notice.textContent = '已保存增强方案「' + name + '」。';
  });
  const updates = win.BroadcastChannel && win.location.protocol !== 'file:'
    ? new win.BroadcastChannel('qqq-enhancement-updates') : null;
  updates?.addEventListener('message', async event => {
    if (event.data === revision || root.inert) return;
    if (dirty) notice.textContent = '其他窗口已更新参数，点击“取消”可载入最新设置。';
    else if (await load()) { notice.textContent = ''; render(); }
  });
  await load(true);
  render();
  return () => {
    const enhancements = availableEnhancements();
    return {enhancements,enhancement:enhancements.find(item => item.name === editingName),...readInvestmentUnits()};
  };
}
