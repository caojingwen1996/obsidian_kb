import { DIVIDEND_TEMPERATURE_BANDS } from './dividend-temperature.mjs';
import { investmentConfig, qqqInvestmentUnitsByBand, editInvestmentFile, reloadInvestmentFile } from './qqq-investment-config.mjs';
import { ndxTemperatureKey, ndxDefaultTradeMaPeriod, ndxMonthlyBandRule } from './qqq-temperature.mjs';

const qqqDetailsKey = 'a-share-market-dashboard:qqq-strategy-details:v1';
const qqqBuyBands = DIVIDEND_TEMPERATURE_BANDS.map(band => band.name);
const qqqEmptyDetails = {buy:[], sell:[]};
const qqqBlankRule = {condition:'', threshold:null, unit:'', units:null};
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
    && (item.buyThresholds.type === ndxMonthlyBandRule.type || (!qqqStrategyThresholdError(item.buyThresholds) && qqqBuyBands.includes(item.buyThresholds.temperatureBand)))
    && validSize(item.buyUnits) && Array.isArray(item.sell) && item.sell.every(validRule);
  if (plan?.buyThresholds && typeof plan.buyThresholds === 'object' && plan.buyThresholds.type !== ndxMonthlyBandRule.type) {
    const {retracementCold, rsiCrossBelow = 39, ...rest} = plan.buyThresholds;
    plan.buyThresholds = {maPeriod:ndxDefaultTradeMaPeriod, ...rest, rsiCrossBelow};
  }
  if (!plan || !validSize(plan.buyUnits)
      || (plan.enhancementProfiles !== undefined && (!Array.isArray(plan.enhancementProfiles) || !plan.enhancementProfiles.every(validProfile)))
      || (plan.enhancementName !== undefined && typeof plan.enhancementName !== 'string')
      || (plan.enhancementActive !== undefined && typeof plan.enhancementActive !== 'boolean')
      || (plan.buyThresholds !== undefined && (!plan.buyThresholds || (plan.buyThresholds.type !== ndxMonthlyBandRule.type && qqqStrategyThresholdError(plan.buyThresholds))))
      || (plan.buyThresholds?.temperatureBand !== undefined && !qqqBuyBands.includes(plan.buyThresholds.temperatureBand))
      || (plan.investmentUnits !== undefined && !qqqBuyBands.every(name => qqqValidInvestmentUnits(plan.investmentUnits?.[name])))
      || !['buy', 'sell'].every(side => Array.isArray(plan[side]) && plan[side].every(validRule))) {
    throw new Error('保存的策略格式无效');
  }
  return plan;
}

function qqqLegacyBuyThresholds(saved) {
  const cut = saved?.drawdownCold ?? saved?.drawdown?.[3];
  return {rsiCrossBelow:39, maPeriod:ndxDefaultTradeMaPeriod, drawdownCold:Number.isFinite(cut) && cut > 0 && cut < 100 ? cut : 20};
}

function qqqSellRuleEditor(rule) {
  const esc = qqqRuleEscape;
  return `<fieldset class="qqq-rule-editor" aria-label="卖出规则">
    <label class="qqq-rule-condition">卖出触发方式<select name="trigger">
      <option value="">关闭（仅记录）</option>
      <option value="gain" ${rule.trigger === 'gain' ? 'selected' : ''}>较增强持仓成本上涨（%）</option>
      <option value="loss" ${rule.trigger === 'loss' ? 'selected' : ''}>较增强持仓成本下跌（%）</option>
    </select></label>
    <button class="qqq-remove-rule" type="button" data-qqq-remove aria-label="移除这条卖出规则">移除</button>
    <label class="qqq-rule-note">触发条件<input name="condition" type="text" value="${esc(rule.condition)}"></label>
    <label>数值<input name="threshold" type="number" step="any" value="${esc(rule.threshold)}"></label>
    <label>单位<input name="unit" type="text" ${rule.trigger ? 'readonly' : ''} value="${esc(rule.unit)}"></label>
    <label>卖出份数<input name="units" type="number" min="1" step="1" value="${esc(rule.units)}"></label>
  </fieldset>`;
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

export function initQqqStrategyDetails(root) {
  if (!root) return;
  const win = root.ownerDocument.defaultView;
  const form = root.querySelector('form');
  const notice = form.querySelector('[role="status"]');
  const section = side => root.querySelector(`[data-qqq-rules="${side}"]`);
  let plan = structuredClone(qqqEmptyDetails), original = null, dirty = false;
  let thresholds = qqqLegacyBuyThresholds(null);
  const readInvestmentUnits = initQqqDailyInvestment(root.ownerDocument.getElementById('qqq-daily-investment'));
  form.elements.temperatureBand.innerHTML = qqqBuyBands.map(name => `<option>${name}</option>`).join('');

  const enhancementList = root.querySelector('[data-enhancement-list]');
  const currentLabel = '默认增强策略';
  let editingName = '';
  let editingMonthlyRule = false;
  function currentSettings() {
    const monthly = !plan.enhancementName || plan.enhancementName === currentLabel || thresholds.type === ndxMonthlyBandRule.type;
    const buyThresholds = monthly ? ndxMonthlyBandRule : {...thresholds,temperatureBand:thresholds.temperatureBand ?? '冷'};
    return {buyThresholds,sell:plan.sell,buyUnits:plan.buyUnits ?? null};
  }
  function availableEnhancements() {
    const saved = plan.enhancementProfiles ?? [];
    const active = plan.enhancementActive !== false;
    const name = plan.enhancementName || currentLabel;
    const current = active ? [{name,...currentSettings(),current:true}] : [];
    return current.concat(saved.filter(item => !active || item.name !== name)).map(item =>
      item.name === currentLabel ? {...item,buyThresholds:ndxMonthlyBandRule} : item);
  }
  function renderList() {
    enhancementList.innerHTML = availableEnhancements().map(({name,current,buyThresholds:rule,buyUnits}) => {
      const label = qqqRuleEscape(name);
      return `<li${name === editingName ? ' aria-current="true"' : ''}><div><strong>${label}</strong>${current ? '<small>当前使用</small>' : ''}<p>${rule.type === ndxMonthlyBandRule.type ? '月线中轨及下轨三档 · 每档 1 笔' : `RSI 下穿 ${rule.rsiCrossBelow} · 回撤 ≥ ${rule.drawdownCold}% · MA${rule.maPeriod} · ${rule.temperatureBand}区`}${buyUnits ? ` · 买入 ${buyUnits} 份` : ''}</p></div>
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
    const rule = settings.buyThresholds;
    editingMonthlyRule = name === currentLabel || rule.type === ndxMonthlyBandRule.type;
    form.querySelector('[data-monthly-buy-rules]').hidden = !editingMonthlyRule;
    form.querySelector('[data-legacy-buy-rules]').hidden = editingMonthlyRule;
    renderList();
    dirty = false;
    for (const field of form.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
    if (!editingMonthlyRule) {
      form.elements.maPeriod.value = rule.maPeriod;
      form.elements.vxnMin.value = rule.vxnMin ?? '';
      form.elements.rsiCrossBelow.value = rule.rsiCrossBelow;
      form.elements.drawdownCold.value = rule.drawdownCold;
      form.elements.temperatureBand.value = rule.temperatureBand ?? '冷';
    }
    section('sell').innerHTML = (settings.sell.length ? settings.sell : [qqqBlankRule]).map(qqqSellRuleEditor).join('')
      + '<button class="button-secondary qqq-add-rule" type="button" data-qqq-add="sell">添加卖出规则</button>';
    root.ownerDocument.dispatchEvent(new win.Event('qqq-strategy-rules-loaded'));
  }

  function load() {
    try {
      original = win.localStorage.getItem(qqqDetailsKey);
      plan = readQqqStrategyDetails(original);
      thresholds = plan.buyThresholds ?? qqqLegacyBuyThresholds(JSON.parse(win.localStorage.getItem(ndxTemperatureKey)));
    } catch {
      original = undefined;
      notice.textContent = '未能读取策略设置，请核对后再保存。';
    }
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
    const next = {sell:[],buyUnits:existing?.buyUnits ?? null};
    if (editingMonthlyRule) next.buyThresholds = ndxMonthlyBandRule;
    else {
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
    for (const row of section('sell').querySelectorAll('fieldset')) {
      const {condition, threshold, unit, units, trigger} = row.elements;
      if (threshold.validity.badInput) return invalid(threshold, '请输入有效的规则数值。');
      if (units.validity.badInput || (units.value && !qqqValidUnits(units.valueAsNumber))) return invalid(units, '卖出份数应为正整数。');
      if (trigger.value) {
        if (!(threshold.valueAsNumber > 0)) return invalid(threshold,'请填写大于 0 的触发百分比。');
        if (trigger.value === 'loss' && threshold.valueAsNumber > 100) return invalid(threshold,'下跌幅度不能超过 100%。');
        if (!(units.valueAsNumber > 0)) return invalid(units,'请填写卖出份数。');
        next.sell.push({condition:condition.value.trim() || trigger.selectedOptions[0].textContent,
          trigger:trigger.value,threshold:threshold.valueAsNumber,unit:'%',units:units.valueAsNumber});
        continue;
      }
      if (![condition, threshold, unit, units].some(field => field.value.trim())) continue;
      if (!condition.value.trim()) return invalid(condition, '请填写卖出触发条件。');
      if (unit.value.trim() && !threshold.value) return invalid(threshold, '填写单位后，请同时填写对应数值。');
      next.sell.push({condition:condition.value.trim(), threshold:threshold.value === '' ? null : threshold.valueAsNumber,
        unit:unit.value.trim(), units:units.value === '' ? null : units.valueAsNumber});
    }
    return next;
  }
  root.querySelector('[data-enhancement-new]').addEventListener('click',() => {
    render({buyThresholds:ndxMonthlyBandRule,sell:[]},'');
    notice.textContent = '';
    form.elements.enhancementName.focus();
  });
  form.addEventListener('click', event => {
    const add = event.target.closest('[data-qqq-add]');
    if (add) {
      dirty = true;
      add.insertAdjacentHTML('beforebegin', qqqSellRuleEditor(qqqBlankRule));
      add.previousElementSibling.elements.condition.focus();
    }
    const remove = event.target.closest('[data-qqq-remove]');
    if (remove) {
      dirty = true;
      const row = remove.closest('fieldset');
      const target = row.nextElementSibling;
      row.remove();
      (target.elements?.condition ?? target).focus();
    }
    if (event.target.closest('[data-qqq-cancel-rules]')) {
      notice.textContent = '';
      load();
      const selected = availableEnhancements().find(item => item.name === editingName);
      if (selected) render(selected,selected.name);
      else render();
    }
  });
  form.addEventListener('input', event => {
    dirty = true;
    if (event.target.name === 'enhancementName') updateSubmitLabel();
    notice.textContent = '';
    event.target.removeAttribute('aria-invalid');
    event.target.removeAttribute('aria-describedby');
  });
  form.addEventListener('change',event => {
    if (event.target.name !== 'trigger') return;
    const unit = event.target.closest('fieldset').elements.unit;
    unit.readOnly = Boolean(event.target.value);
    if (unit.readOnly) unit.value = '%';
  });
  function persist(next) {
    try {
      if (win.localStorage.getItem(qqqDetailsKey) !== original) {
        notice.textContent = '其他窗口已更新参数，点击“取消”可载入最新设置。';
        return false;
      }
      const serialized = JSON.stringify(next);
      win.localStorage.setItem(qqqDetailsKey,serialized);
      original = serialized;
    } catch { notice.textContent = '保存失败，请检查浏览器存储后重试。'; return false; }
    plan = next;
    thresholds = next.buyThresholds ?? thresholds;
    return true;
  }
  enhancementList.addEventListener('click',event => {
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
    if (!persist(next)) return;
    render();
    notice.textContent = action === 'delete' ? '已删除「' + name + '」。' : '当前使用「' + name + '」。';
  });
  form.addEventListener('submit', event => {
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
    if (!persist(next)) return;
    render(settings,name);
    notice.textContent = '已保存增强方案「' + name + '」。';
  });
  win.addEventListener('storage', event => {
    if (event.key === ndxTemperatureKey && !plan.buyThresholds && !dirty) { load(); render(); return; }
    if (event.key !== qqqDetailsKey && event.key !== null) return;
    if (dirty) notice.textContent = '其他窗口已更新参数，点击“取消”可载入最新设置。';
    else { notice.textContent = ''; load(); render(); }
  });
  load();
  render();
  return () => {
    const trade = currentSettings().buyThresholds;
    const investment = readInvestmentUnits();
    const tradeEdited = ['rsiCrossBelow','drawdownCold','maPeriod'].some(key => form.elements[key].valueAsNumber !== trade[key])
      || form.elements.vxnMin.validity.badInput
      || (form.elements.vxnMin.value === '' ? undefined : form.elements.vxnMin.valueAsNumber) !== trade.vxnMin
      || form.elements.temperatureBand.value !== trade.temperatureBand;
    const editingCurrent = plan.enhancementActive !== false && editingName === (plan.enhancementName || currentLabel);
    return {trade:plan.enhancementActive === false ? null : trade, ...investment,
      tradeEdited:!editingMonthlyRule && editingCurrent && tradeEdited};
  };
}
