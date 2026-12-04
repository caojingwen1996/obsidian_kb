import { DIVIDEND_TEMPERATURE_BANDS } from './dividend-temperature.mjs';
import { qqqInvestmentUnitsByBand } from './dividend-price-rsi.mjs';
import { ndxTemperatureKey, ndxDefaultTradeMaPeriod } from './qqq-temperature.mjs';

const qqqDetailsKey = 'a-share-market-dashboard:qqq-strategy-details:v1';
const qqqBuyBands = DIVIDEND_TEMPERATURE_BANDS.map(band => band.name);
const qqqEmptyDetails = {buy:[], sell:[], annualUnits:null, planNote:''};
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
    && typeof rule.unit === 'string' && (!rule.unit || rule.threshold !== null) && qqqValidUnits(rule.units);
  if (plan?.buyThresholds && typeof plan.buyThresholds === 'object') {
    const {retracementCold, rsiCrossBelow = 39, ...rest} = plan.buyThresholds;
    plan.buyThresholds = {maPeriod:ndxDefaultTradeMaPeriod, ...rest, rsiCrossBelow};
  }
  if (!plan || (plan.buyThresholds !== undefined && (!plan.buyThresholds || qqqStrategyThresholdError(plan.buyThresholds)))
      || (plan.buyThresholds?.temperatureBand !== undefined && !qqqBuyBands.includes(plan.buyThresholds.temperatureBand))
      || (plan.investmentUnits !== undefined && !qqqBuyBands.every(name => qqqValidInvestmentUnits(plan.investmentUnits?.[name])))
      || !qqqValidUnits(plan.annualUnits) || typeof plan.planNote !== 'string'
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
    <label class="qqq-rule-condition">触发条件<input name="condition" type="text" value="${esc(rule.condition)}"></label>
    <button class="qqq-remove-rule" type="button" data-qqq-remove aria-label="移除这条卖出规则">移除</button>
    <label>数值<input name="threshold" type="number" step="any" value="${esc(rule.threshold)}"></label>
    <label>单位<input name="unit" type="text" value="${esc(rule.unit)}"></label>
    <label>卖出份数<input name="units" type="number" min="1" step="1" value="${esc(rule.units)}"></label>
  </fieldset>`;
}

function initQqqDailyInvestment(root) {
  const win = root.ownerDocument.defaultView;
  const key = 'a-share-market-dashboard:qqq-daily-investment:v1';
  const form = root.querySelector('form');
  const notice = form.querySelector('[role="status"]');
  const profileName = form.elements.profileName;
  const submit = form.querySelector('[type="submit"]');
  const saveTarget = form.querySelector('#qqq-save-target');
  const currentLabel = '当前日定投';
  const profilePrefix = 'a-share-market-dashboard:qqq-investment-profile:v1:';
  const list = root.querySelector('[data-qqq-profile-list]');
  const editTitle = root.querySelector('[data-qqq-edit-title]');
  const listNotice = root.querySelector('[data-qqq-list-feedback]');
  const sameUnits = (a,b) => qqqBuyBands.every(band => a?.[band] === b?.[band]);
  let profiles = [];
  let savedName = '', effectiveName = '', draftName = '';
  let draftBase;
  function updateSaveTarget() {
    const name = profileName.value.trim();
    const editing = name === (draftName || currentLabel);
    submit.textContent = editing ? '修改保存' : '保存';
    if (editing) {
      saveTarget.textContent = draftName && draftName !== effectiveName
        ? '修改将保存到「' + draftName + '」。'
        : '修改将用于当前日定投。填写新名称可另存回测方案。';
    } else {
      saveTarget.textContent = name ? '将另存为独立回测方案。' : '保存后将这组份额用于当前日定投。';
    }
  }
  function renderList() {
    const active = profiles.find(p => p.name === effectiveName && sameUnits(p.units,effectiveUnits));
    const row = (name,units,current) => {
      const label = qqqRuleEscape(name);
      const amounts = qqqBuyBands.map(band => band + ' ' + units[band]).join(' · ') + ' 份';
      const activate = current ? '' : `<button type="button" class="button-secondary" data-activate-profile="${label}" aria-label="设为当前：${label}">设为当前</button>`;
      const edit = current
        ? '<button type="button" class="button-secondary" data-edit-current aria-label="编辑当前策略">编辑</button>'
        : `<button type="button" class="button-secondary" data-edit-profile="${label}" aria-label="载入编辑：${label}">载入编辑</button>`;
      const remove = !current || active ? `<button type="button" class="button-secondary" data-delete-profile="${label}" aria-label="删除：${label}">删除</button>` : '';
      return `<li><div><strong>${label}</strong>${current ? '<small>当前使用</small>' : ''}<p>${amounts}</p></div><div class="qqq-profile-actions">${activate}${edit}${remove}</div></li>`;
    };
    const current = effectiveUnits ? row(active?.name ?? '当前日定投',effectiveUnits,true) : '<li>当前策略暂不可用</li>';
    list.innerHTML = current + profiles.filter(p => p !== active).map(p => row(p.name,p.units,false)).join('');
  }
  function loadProfiles() {
    const next = [];
    try {
      const storage = win.localStorage;
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(profilePrefix)) continue;
        const name = key.slice(profilePrefix.length);
        let units;
        try { units = JSON.parse(storage.getItem(key)); } catch { /* Report the affected plan below. */ }
        if (qqqBuyBands.every(band => qqqValidInvestmentUnits(units?.[band]))) next.push({name, units});
        else listNotice.textContent = '方案「' + name + '」的份额无效。';
      }
      profiles = next.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
      if (draftName && !profiles.some(p => p.name === draftName)) {
        if (profileName.value.trim() === draftName) profileName.value = '';
        draftName = '';
        updateSaveTarget();
        editTitle.textContent = '编辑份额';
        notice.textContent = '';
      }
      form.querySelector('[data-view-qqq-profiles]').hidden = !profiles.length;
      renderList();
    } catch { listNotice.textContent = '无法读取回测方案，请检查浏览器存储。'; }
  }
  let saved = qqqInvestmentUnitsByBand, effectiveUnits = null, dirty = false;
  const notifyRules = () => root.ownerDocument.dispatchEvent(new win.Event('qqq-strategy-rules-loaded'));
  function unavailable(message) {
    effectiveUnits = null;
    renderList();
    notice.textContent = message;
    notifyRules();
  }

  root.querySelector('[data-qqq-investment-units]').innerHTML = qqqBuyBands.map(name =>
    `<tr><th scope="row"><label for="qqq-units-${name}">${name}区</label></th>
      <td><div class="qqq-unit-field"><input id="qqq-units-${name}" name="units-${name}" aria-label="${name}区每日定投份额" type="number" step="any" required aria-describedby="qqq-full-position qqq-limit-${name}"><span>份</span></div><span class="qqq-band-hint" id="qqq-limit-${name}" aria-live="polite"></span></td></tr>`).join('');

  function readActive() {
    const raw = win.localStorage.getItem(key);
    const units = raw === null
      ? readQqqStrategyDetails(win.localStorage.getItem(qqqDetailsKey)).investmentUnits ?? qqqInvestmentUnitsByBand
      : JSON.parse(raw);
    if (!qqqBuyBands.every(name => qqqValidInvestmentUnits(units?.[name]))) throw new Error('无效的定投份额');
    return {units:Object.fromEntries(qqqBuyBands.map(band => [band,units[band]])),
      name:typeof units.profileName === 'string' ? units.profileName : ''};
  }
  function updateLimit(field) {
    const band = field.name.slice('units-'.length);
    const amount = Math.abs(field.valueAsNumber);
    const action = field.valueAsNumber < 0 ? '减仓' : '买入';
    const hint = root.ownerDocument.getElementById('qqq-limit-' + band);
    hint.textContent = amount >= 5 ? action + ' ' + amount + ' 份，' + (amount === 5 ? '达到' : '超过') + '满仓份额。' : '';
    field.setAttribute('aria-describedby','qqq-full-position ' + hint.id);
  }
  function fillDraft(units,name) {
    draftName = name;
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
  function show({units,name},keepDraft = false) {
    effectiveUnits = saved = units;
    effectiveName = savedName = name;
    dirty = keepDraft;
    if (keepDraft) updateSaveTarget();
    else fillDraft(units,name);
    renderList();
    notice.textContent = '';
    notifyRules();
  }
  list.addEventListener('click', event => {
    const activate = event.target.closest('[data-activate-profile]');
    if (activate) {
      const name = activate.dataset.activateProfile;
      const profile = profiles.find(p => p.name === name);
      if (!profile) return;
      try {
        const storage = win.localStorage;
        const units = JSON.parse(storage.getItem(profilePrefix + name));
        if (!sameUnits(units,profile.units)) {
          loadProfiles();
          root.ownerDocument.dispatchEvent(new win.Event('qqq-investment-profiles-changed'));
          listNotice.textContent = '方案已变动，请核对最新列表后再切换。';
          return;
        }
        storage.setItem(key,JSON.stringify({...profile.units,profileName:name}));
      } catch { listNotice.textContent = '切换失败，请检查浏览器存储后重试。'; return; }
      const keepDraft = dirty && (profileName.value !== (draftName || currentLabel)
        || qqqBuyBands.some(band => form.elements['units-' + band].valueAsNumber !== draftBase?.[band]));
      show(profile,keepDraft);
      listNotice.textContent = '当前使用「' + name + '」。' + (keepDraft ? '编辑区保留了未保存的修改。' : '');
      list.querySelector('[data-edit-current]').focus({preventScroll:true});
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
        if (latest.name === name) {
          win.localStorage.setItem(key,JSON.stringify(latest.units));
          if (savedName === name && sameUnits(saved,latest.units)) savedName = '';
          effectiveName = '';
          effectiveUnits = latest.units;
        }
        win.localStorage.removeItem(profilePrefix + name);
        notice.textContent = '';
        listNotice.textContent = '已删除「' + name + '」。';
      } catch {
        listNotice.textContent = '删除失败，请检查浏览器存储后重试。';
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
        notice.textContent = '正在编辑当前策略，保存后生效。';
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
    catch { unavailable('未能读取日定投份额，请检查浏览器存储后重试。'); }
  }
  const changed = units => qqqBuyBands.some(name => units[name] !== saved[name]);
  form.addEventListener('input', event => {
    dirty = true;
    notice.textContent = '';
    event.target.removeAttribute('aria-invalid');
    if (event.target === profileName) updateSaveTarget();
    else updateLimit(event.target);
  });
  form.querySelector('[data-qqq-cancel-units]').addEventListener('click', reload);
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
  function saveProfile(name,units) {
    let error;
    try {
      if (!name || name.length > 40) error = '请输入 1 至 40 个字符的方案名称。';
      else if (['当前日定投','每日 1 份'].includes(name)) error = '该名称用于当前策略或基准，请换一个名称。';
      else if (win.localStorage.getItem(profilePrefix + name) !== null) error = '已有同名方案，请换一个名称。';
      if (error) {
        notice.textContent = error;
        profileName.setAttribute('aria-invalid','true');
        profileName.focus();
        return;
      }
      win.localStorage.setItem(profilePrefix + name, JSON.stringify(units));
    } catch { notice.textContent = '方案保存失败，请检查浏览器存储。'; return; }
    listNotice.textContent = '';
    fillDraft(units,name);
    dirty = true;
    loadProfiles();
    notice.textContent = '已保存「' + name + '」，可在收益对比中查看。';
    root.ownerDocument.dispatchEvent(new win.CustomEvent('qqq-investment-profiles-changed', {detail:name}));
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = draftUnits();
    if (!next) return;
    const enteredName = profileName.value.trim();
    const modifying = enteredName === (draftName || currentLabel);
    if (!modifying && profileName.value !== '') {
      saveProfile(enteredName,next);
      return;
    }
    const source = profiles.find(p => p.name === draftName);
    const editingActive = source && source.name === savedName && sameUnits(draftBase,saved);
    const name = source && (editingActive || sameUnits(source.units,next)) ? source.name : '';
    try {
      const storage = win.localStorage;
      const latest = readActive();
      if (modifying && draftName) {
        const stored = JSON.parse(storage.getItem(profilePrefix + draftName));
        if (!sameUnits(stored,draftBase)) {
          notice.textContent = '方案已变动，请重新载入后再保存。';
          return;
        }
        if (!editingActive) {
          if (latest.name === draftName) {
            notice.textContent = '当前策略已变动，请重新载入后再保存。';
            return;
          }
          storage.setItem(profilePrefix + draftName,JSON.stringify(next));
          fillDraft(next,draftName);
          dirty = true;
          loadProfiles();
          notice.textContent = '已修改「' + draftName + '」。';
          root.ownerDocument.dispatchEvent(new win.CustomEvent('qqq-investment-profiles-changed',{detail:draftName}));
          return;
        }
      }
      if (changed(latest.units) || latest.name !== savedName) {
        notice.textContent = '其他窗口已更新份额，点击“取消”可载入最新设置。';
        return;
      }
      const activeRecord = JSON.stringify(name ? {...next,profileName:name} : next);
      if (editingActive && changed(next)) {
        const profileKey = profilePrefix + name;
        const previous = storage.getItem(profileKey);
        if (!sameUnits(JSON.parse(previous),saved)) {
          notice.textContent = '已存方案有变动，请重新载入后再保存。';
          return;
        }
        const updated = JSON.stringify(next);
        storage.setItem(profileKey,updated);
        try { storage.setItem(key,activeRecord); }
        catch (error) {
          if (storage.getItem(profileKey) === updated) storage.setItem(profileKey,previous);
          throw error;
        }
        loadProfiles();
      } else storage.setItem(key,activeRecord);
    } catch { notice.textContent = '份额保存失败，请检查浏览器存储后重试。'; return; }
    show({units:next,name});
    notice.textContent = name ? '当前使用「' + name + '」。' : '日定投份额已保存。';
  });
  win.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(profilePrefix)) {
      loadProfiles();
      root.ownerDocument.dispatchEvent(new win.Event('qqq-investment-profiles-changed'));
    }
    if (![null,key,qqqDetailsKey].includes(event.key)) return;
    try {
      const active = readActive();
      if (active.name === effectiveName && sameUnits(effectiveUnits,active.units)) return;
      if (dirty) {
        effectiveUnits = active.units;
        effectiveName = active.name;
        renderList();
        notifyRules();
        notice.textContent = '其他窗口已更新份额，点击“取消”可载入最新设置。';
      } else show(active);
    } catch { unavailable('未能读取其他窗口保存的定投份额。'); }
  });
  loadProfiles();
  reload();
  return () => ({
    profiles, investmentUnits:effectiveUnits, activeProfile:effectiveName,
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

  function render() {
    dirty = false;
    for (const field of form.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
    form.elements.maPeriod.value = thresholds.maPeriod;
    form.elements.vxnMin.value = thresholds.vxnMin ?? '';
    form.elements.rsiCrossBelow.value = thresholds.rsiCrossBelow;
    form.elements.drawdownCold.value = thresholds.drawdownCold;
    form.elements.temperatureBand.value = thresholds.temperatureBand ?? '冷';
    section('sell').innerHTML = (plan.sell.length ? plan.sell : [qqqBlankRule]).map(qqqSellRuleEditor).join('')
      + '<button class="button-secondary qqq-add-rule" type="button" data-qqq-add="sell">添加卖出规则</button>';
    section('plan').innerHTML = `<label>年度计划额度（份）<input name="annualUnits" type="number" min="1" step="1" value="${qqqRuleEscape(plan.annualUnits)}"></label>
      <label>执行说明<textarea name="planNote" rows="2">${qqqRuleEscape(plan.planNote)}</textarea></label>`;
    root.ownerDocument.dispatchEvent(new win.Event('qqq-strategy-rules-loaded'));
  }

  function load() {
    try {
      original = win.localStorage.getItem(qqqDetailsKey);
      plan = readQqqStrategyDetails(original);
      thresholds = plan.buyThresholds ?? qqqLegacyBuyThresholds(JSON.parse(win.localStorage.getItem(ndxTemperatureKey)));
    } catch {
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
    const next = { ...plan, sell: [] };
    next.buyThresholds = {rsiCrossBelow:form.elements.rsiCrossBelow.valueAsNumber, drawdownCold:form.elements.drawdownCold.valueAsNumber,
      maPeriod:form.elements.maPeriod.valueAsNumber};
    const vxn = form.elements.vxnMin;
    if (vxn.value || vxn.validity.badInput) next.buyThresholds.vxnMin = vxn.valueAsNumber;
    const error = qqqStrategyThresholdError(next.buyThresholds);
    if (error) return invalid(form.elements[error.field], error.message);
    const band = form.elements.temperatureBand;
    if (!qqqBuyBands.includes(band.value)) return invalid(band, '请选择有效的市场温区。');
    next.buyThresholds.temperatureBand = band.value;
    for (const row of section('sell').querySelectorAll('fieldset')) {
      const {condition, threshold, unit, units} = row.elements;
      if (threshold.validity.badInput) return invalid(threshold, '请输入有效的规则数值。');
      if (units.validity.badInput || (units.value && !qqqValidUnits(units.valueAsNumber))) return invalid(units, '卖出份数应为正整数。');
      if (![condition, threshold, unit, units].some(field => field.value.trim())) continue;
      if (!condition.value.trim()) return invalid(condition, '请填写卖出触发条件。');
      if (unit.value.trim() && !threshold.value) return invalid(threshold, '填写单位后，请同时填写对应数值。');
      next.sell.push({condition:condition.value.trim(), threshold:threshold.value === '' ? null : threshold.valueAsNumber,
        unit:unit.value.trim(), units:units.value === '' ? null : units.valueAsNumber});
    }
    const annual = form.elements.annualUnits;
    if (annual.validity.badInput || (annual.value && !qqqValidUnits(annual.valueAsNumber))) return invalid(annual, '年度计划额度应为正整数。');
    next.annualUnits = annual.value === '' ? null : annual.valueAsNumber;
    next.planNote = form.elements.planNote.value.trim();
    return next;
  }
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
      render();
    }
  });
  form.addEventListener('input', event => {
    dirty = true;
    notice.textContent = '';
    event.target.removeAttribute('aria-invalid');
    event.target.removeAttribute('aria-describedby');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = collect();
    if (!next) return;
    try {
      if (win.localStorage.getItem(qqqDetailsKey) !== original) {
        notice.textContent = '其他窗口已更新参数，点击“取消”可载入最新设置。';
        return;
      }
      const serialized = JSON.stringify(next);
      win.localStorage.setItem(qqqDetailsKey, serialized);
      original = serialized;
    } catch { notice.textContent = '保存失败，请检查浏览器存储后重试。'; return; }
    plan = next;
    thresholds = next.buyThresholds;
    render();
    notice.textContent = '增强仓位交易策略已保存到当前浏览器。';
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
    const trade = {...thresholds, temperatureBand:thresholds.temperatureBand ?? '冷'};
    const {profiles, investmentUnits, activeProfile} = readInvestmentUnits();
    const tradeEdited = ['rsiCrossBelow','drawdownCold','maPeriod'].some(key => form.elements[key].valueAsNumber !== trade[key])
      || form.elements.vxnMin.validity.badInput
      || (form.elements.vxnMin.value === '' ? undefined : form.elements.vxnMin.valueAsNumber) !== trade.vxnMin
      || form.elements.temperatureBand.value !== trade.temperatureBand;
    return {trade, profiles, investmentUnits, activeProfile, tradeEdited};
  };
}
