import { default as investmentFileSnapshot } from '../data/qqq-daily-investment.json' with { type:'json' };

export let investmentConfig = investmentFileSnapshot;
export let qqqInvestmentUnitsByBand = investmentConfig.defaults.units;
export let qqqDefaultAmounts = investmentConfig.defaults.amounts;
let investmentRevision;
let configBusy = false;
const settingsUrl = '/api/qqq-daily-investment';

function acceptInvestmentFile({revision,config}) {
  investmentRevision = revision;
  investmentConfig = config;
  qqqInvestmentUnitsByBand = config.defaults.units;
  qqqDefaultAmounts = config.defaults.amounts;
}

async function requestInvestmentFile(options) {
  const response = await fetch(settingsUrl,{cache:'no-store',...options});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '策略文件读取失败');
  if (!data.revision || data.config?.version !== 1) throw new Error('策略文件格式无效');
  return data;
}

export async function reloadInvestmentFile() {
  if (location.protocol === 'file:') return false;
  if (configBusy) throw new Error('正在读写策略文件，请稍后重试。');
  configBusy = true;
  const editor = document.getElementById('qqq-daily-investment');
  editor?.setAttribute('aria-busy','true');
  try {
    const data = await requestInvestmentFile();
    const changed = data.revision !== investmentRevision;
    acceptInvestmentFile(data);
    return changed;
  } finally {
    configBusy = false;
    editor?.removeAttribute('aria-busy');
  }
}

export async function editInvestmentFile(edit) {
  if (!investmentRevision) throw new Error('请通过「启动面板」打开本地服务后再保存。');
  if (configBusy) throw new Error('正在读写策略文件，请稍后重试。');
  configBusy = true;
  const editor = document.getElementById('qqq-daily-investment');
  editor?.setAttribute('aria-busy','true');
  try {
    const config = structuredClone(investmentConfig);
    edit(config);
    acceptInvestmentFile(await requestInvestmentFile({method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({revision:investmentRevision,config})}));
  } finally {
    configBusy = false;
    editor?.removeAttribute('aria-busy');
  }
}

export async function loadInvestmentFile(win) {
  await reloadInvestmentFile();
  if (!investmentRevision || investmentConfig.initialized) return;
  const storage = win.localStorage;
  const prefix = 'a-share-market-dashboard:';
  const read = key => JSON.parse(storage.getItem(prefix+key));
  const profilePrefix = prefix+'qqq-investment-profile:v1:';
  const profiles = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key.startsWith(profilePrefix)) profiles.push({name:key.slice(profilePrefix.length),units:JSON.parse(storage.getItem(key))});
  }
  const current = read('qqq-daily-investment:v1') ?? read('qqq-strategy-details:v1')?.investmentUnits;
  const amounts = read('ndx-returns-amounts:v1');
  const funding = storage.getItem(prefix+'ndx-returns-funding:v1');
  const rebalance = storage.getItem(prefix+'ndx-returns-rebalance:v1');
  if (!current && !profiles.length && !amounts && !funding && !rebalance) return;
  await editInvestmentFile(config => {
    const existingNames = new Set(config.profiles.map(p=>p.name));
    config.profiles.push(...profiles.filter(p=>!existingNames.has(p.name)));
    if (current && config.active && !config.active.name && !config.active.units && !config.active.useBaseline) {
      const name = profiles.find(p=>p.name === current.profileName)?.name || '';
      config.active = current.active === false ? null : {name,useBaseline:current.useBaseline === true,
        units:name ? null : Object.fromEntries(Object.keys(config.defaults.units).map(k=>[k,current[k]]))};
    }
    if (amounts && !config.amounts) {
      config.amounts = {unitYuan:amounts.unitYuan,reserveYuan:amounts.reserveYuan};
      if (!config.holdings && amounts.coreYuan != null && amounts.livingYuan != null) config.holdings = {coreYuan:amounts.coreYuan,livingYuan:amounts.livingYuan};
    }
    if (funding) config.funding = funding;
    if (!config.rebalanceNames.length && rebalance && rebalance !== 'off') {
      const state = rebalance === 'on' ? {enabled:true} : JSON.parse(rebalance);
      if (state.enabled) config.rebalanceNames = (state.names ?? profiles.filter(p=>
        /^冷区(?:5|五)倍(?:温(?:区)?[+-]?\d+(?:\.\d+)?)?(?:定投)?(?:策略)?$/.test(p.name.normalize('NFKC').replace(/\s+/g,''))).map(p=>p.name))
        .filter(n=>n === '' || profiles.some(p=>p.name === n));
    }
  });
}
