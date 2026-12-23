import {
  INDEX_IDS,
  SOURCES,
  buildTreasuryUrl,
  buildLocalProxyUrl,
  fetchJson,
  isLocalProxyLocation,
  loadCsindexPerformance,
  loadIndexHistory,
  loadMarginHistory,
  loadMarketSnapshot,
  loadTreasuryHistory,
  loadUsDollarIndexHistory,
  loadUsdJpyHistory,
  loadUsTreasury10yHistory,
  parseTreasuryYield,
} from './adapters.mjs';

export const CACHE_PREFIX = 'a-share-dashboard:';

export function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); },
  };
}

function cacheKey(id) {
  return `${CACHE_PREFIX}${id}`;
}

function readCache(storage, id) {
  try {
    const value = storage?.getItem(cacheKey(id));
    if (!value) return null;
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && 'data' in parsed ? parsed : null;
  } catch {
    return null;
  }
}

function errorMessage(provider, error) {
  return `${provider}: ${error instanceof Error ? error.message : String(error)}`;
}

function withTimeout(promise, timeoutMs, label) {
  const timeout = Number(timeoutMs);
  if (!Number.isFinite(timeout) || timeout <= 0) return promise;
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeout}ms`)), timeout);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export async function loadDomain({
  id,
  providers = [],
  validate = data => data !== null && data !== undefined,
  storage = globalThis.localStorage,
  now = Date.now,
  maxAgeMs = 24 * 60 * 60 * 1000,
  providerTimeoutMs = 65_000,
}) {
  const errors = [];
  for (const provider of providers) {
    try {
      const loadPromise = Promise.resolve().then(() => provider.load());
      const data = await withTimeout(loadPromise, provider.timeoutMs ?? providerTimeoutMs, provider.name);
      if (!validate(data)) throw new Error('validation failed');
      const fetchedAt = now();
      const dataAt = provider.dataAt?.(data) ?? fetchedAt;
      const envelope = { data, source: provider.name, savedAt: fetchedAt, dataAt };
      storage?.setItem(cacheKey(id), JSON.stringify(envelope));
      return { id, ...envelope, fetchedAt, status: 'latest', errors };
    } catch (error) {
      errors.push(errorMessage(provider.name, error));
    }
  }

  const cached = readCache(storage, id);
  if (!cached) {
    return { id, data: null, source: null, dataAt: null, fetchedAt: now(), status: 'missing', errors };
  }
  const referenceTime = Number(cached.dataAt ?? cached.savedAt);
  const expired = !Number.isFinite(referenceTime) || now() - referenceTime > maxAgeMs;
  return {
    id,
    ...cached,
    fetchedAt: now(),
    status: expired ? 'expired' : 'snapshot',
    errors,
  };
}

export async function refreshDomains(definitions, options = {}) {
  if (!definitions.length) return {};
  const { concurrency = definitions.length, onProgress, ...loadOptions } = options;
  const workerCount = Math.max(1, Math.min(definitions.length, Number(concurrency) || definitions.length));
  const entries = new Array(definitions.length);
  let nextIndex = 0;
  let completed = 0;
  const worker = async () => {
    while (nextIndex < definitions.length) {
      const index = nextIndex;
      nextIndex += 1;
      const definition = definitions[index];
      const result = await loadDomain({ ...definition, ...loadOptions });
      entries[index] = [definition.id, result];
      completed += 1;
      onProgress?.({ id: definition.id, result, completed, total: definitions.length });
    }
  };
  await Promise.all(Array.from({ length: workerCount }, worker));
  return Object.fromEntries(entries);
}

function exampleDates(count) {
  const dates = [];
  const cursor = new Date('2015-12-01T00:00:00Z');
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function exampleIndex(dates, base, drift, phase) {
  return dates.map((date, index) => ({
    date,
    close: Number((base + index * drift + Math.sin(index / 47 + phase) * base * 0.09 + Math.sin(index / 213) * base * 0.06).toFixed(2)),
  }));
}

function exampleEnvelope(data, source = '内置示例数据') {
  const dataAt = Date.parse('2026-06-16T07:00:00Z');
  return { data, source, savedAt: dataAt, dataAt, fetchedAt: dataAt, status: 'example' };
}

export function createExampleSnapshot() {
  const dates = exampleDates(2750);
  const valuationDates = dates.slice(-1500);
  const ttmPeHistory = valuationDates.map((_, index) => Number((12.8 + Math.sin(index / 73) * 2.6 + Math.sin(index / 211) * 1.3).toFixed(4)));
  const forwardPeHistory = valuationDates.map((_, index) => Number((11.9 + Math.sin(index / 79 + 0.4) * 2.1 + Math.sin(index / 229) * 1.1).toFixed(4)));
  const treasury = valuationDates.map((date, index) => ({
    date,
    value: Number((2.55 - index * 0.00055 + Math.sin(index / 97) * 0.22).toFixed(4)),
  }));
  const usTreasury10y = valuationDates.map((date, index) => ({
    date,
    value: Number((4.22 + Math.sin(index / 67) * 0.22 + Math.sin(index / 197) * 0.14).toFixed(4)),
  }));
  const usDollarIndex = valuationDates.map((date, index) => ({
    date,
    value: Number((98.8 + Math.sin(index / 71) * 1.9 + Math.sin(index / 191) * 0.9).toFixed(4)),
  }));
  const usdJpy = valuationDates.map((date, index) => ({
    date,
    value: Number((148.5 + Math.sin(index / 61) * 6.5 + Math.sin(index / 173) * 3.2).toFixed(4)),
  }));
  const turnover = valuationDates.map((date, index) => ({
    date,
    value: Math.round(720_000_000_000 + Math.sin(index / 31) * 180_000_000_000 + index * 115_000_000),
  }));
  const margin = valuationDates.map((date, index) => ({
    date,
    value: Math.round(1_350_000_000_000 + index * 250_000_000 + Math.sin(index / 57) * 55_000_000_000),
  }));
  const csi300Stats = valuationDates.map((date, index) => ({
    date,
    close: 3500,
    ttmPe: ttmPeHistory[index],
  }));

  return {
    mode: 'example',
    generatedAt: '2026-06-16T07:00:00.000Z',
    domains: {
      shanghaiHistory: exampleEnvelope(exampleIndex(dates, 2800, 0.24, 0)),
      csi300History: exampleEnvelope(exampleIndex(dates, 3500, 0.16, 1.1)),
      csiAllHistory: exampleEnvelope(exampleIndex(dates, 4300, 0.19, 2.2)),
      csi300Stats: exampleEnvelope(csi300Stats),
      forwardPe: exampleEnvelope(forwardPeHistory.map((value, index) => ({ date: valuationDates[index], value }))),
      treasury: exampleEnvelope(treasury),
      usTreasury10y: exampleEnvelope(usTreasury10y),
      usDollarIndex: exampleEnvelope(usDollarIndex),
      usdJpy: exampleEnvelope(usdJpy),
      turnoverHistory: exampleEnvelope(turnover),
      margin: exampleEnvelope(margin),
      market: exampleEnvelope({
        advancers: 1680,
        decliners: 2860,
        unchanged: 138,
        limitUp: 43,
        limitDown: 18,
        turnover: turnover.at(-1).value,
        universe: 4678,
      }),
    },
  };
}

export const EXAMPLE_SNAPSHOT = createExampleSnapshot();

function lastPointTime(points) {
  const date = Array.isArray(points) ? points.at(-1)?.date : null;
  const timestamp = date ? Date.parse(`${date}T07:00:00+08:00`) : NaN;
  return Number.isFinite(timestamp) ? timestamp : Date.now();
}

function compactDate(date) {
  return date.toISOString().slice(0, 10).replaceAll('-', '');
}

export function createDefaultDomainDefinitions(nowDate = new Date(), location = globalThis.location) {
  const start = new Date(nowDate);
  start.setUTCFullYear(start.getUTCFullYear() - 12);
  const startDate = compactDate(start);
  const endDate = compactDate(nowDate);
  const localProxy = isLocalProxyLocation(location);
  const sourceName = name => `${name}${localProxy ? '（本地代理）' : ''}`;
  const historyDefinition = (id, secid, providerName, csiCode = null) => ({
    id,
    providers: [
      {
        name: sourceName(localProxy ? 'Tushare index_daily via tushare-data' : providerName),
        load: () => loadIndexHistory(secid, 3000),
        dataAt: lastPointTime,
      },
      ...(!localProxy && csiCode ? [{
        name: sourceName(`${SOURCES.csindex.name} ${csiCode}`),
        load: async () => (await loadCsindexPerformance(startDate, endDate, csiCode))
          .map(({ date, close }) => ({ date, close })),
        dataAt: lastPointTime,
      }] : []),
    ],
    validate: data => Array.isArray(data) && data.length >= 250,
    maxAgeMs: 36 * 60 * 60 * 1000,
  });

  return [
    historyDefinition('shanghaiHistory', INDEX_IDS.shanghai, SOURCES.eastmoneyKline.name),
    historyDefinition('csi300History', INDEX_IDS.csi300, SOURCES.eastmoneyKline.name, '000300'),
    historyDefinition('csiAllHistory', INDEX_IDS.csiAll, SOURCES.eastmoneyKline.name, '000985'),
    {
      id: 'csi300Stats',
      providers: [{ name: sourceName(SOURCES.csindex.name), load: () => loadCsindexPerformance(startDate, endDate), dataAt: lastPointTime }],
      validate: data => Array.isArray(data) && data.some(point => Number.isFinite(point.ttmPe)),
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'turnoverHistory',
      providers: [{
        name: sourceName(`${SOURCES.csindex.name} 中证全指`),
        load: async () => (await loadCsindexPerformance(startDate, endDate, '000985'))
          .flatMap(point => Number.isFinite(point.turnover) ? [{ date: point.date, value: point.turnover }] : []),
        dataAt: lastPointTime,
      }],
      validate: data => Array.isArray(data) && data.length >= 250,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'forwardPe',
      providers: [],
      validate: data => Array.isArray(data) && data.some(point => Number.isFinite(point.value)),
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'treasury',
      providers: localProxy
        ? [{ name: sourceName(SOURCES.eastmoneyTreasury.name), load: loadTreasuryHistory, dataAt: lastPointTime }]
        : [
          { name: `${SOURCES.eastmoneyTreasury.name} JSONP`, load: loadTreasuryHistory, dataAt: lastPointTime },
          { name: `${SOURCES.eastmoneyTreasury.name} Fetch`, load: async () => parseTreasuryYield(await fetchJson(buildTreasuryUrl())), dataAt: lastPointTime },
        ],
      validate: data => Array.isArray(data) && data.length >= 20,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'damodaranErp',
      providers: localProxy ? [{name:'Damodaran · Trailing 12 month cash yield',
        load: () => fetchJson(buildLocalProxyUrl('/api/damodaran-erp')),
        dataAt: row => Date.parse(row.date + 'T00:00:00Z'),
      }] : [],
      validate: row => row?.basis === 'trailing-12-month-cash-yield' && Number.isFinite(row.value)
        && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date <= nowDate.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),
      maxAgeMs: 40 * 24 * 60 * 60 * 1000,
    },
    {
      id: 'fedPolicyTarget',
      providers: localProxy ? [{name:'美联储 · 联邦基金利率目标区间',
        load: () => fetchJson(buildLocalProxyUrl('/api/fed-policy-target')),
        dataAt: data => Date.parse(data.asOf + 'T00:00:00Z'),
      }] : [],
      validate: data => /^\d{4}-\d{2}-\d{2}$/.test(data?.asOf) && Array.isArray(data.rows) && data.rows.length > 0
        && data.rows.every((row, index) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date <= data.asOf
          && (!index || row.date > data.rows[index - 1].date) && Number.isFinite(row.lower)
          && Number.isFinite(row.upper) && row.lower <= row.upper),
      maxAgeMs: 36 * 60 * 60 * 1000,
    },
    {
      id: 'usTreasury10y',
      providers: localProxy
        ? [{ name: sourceName(SOURCES.tushareUsTreasury.name), load: loadUsTreasury10yHistory, dataAt: lastPointTime }]
        : [],
      validate: data => Array.isArray(data) && data.length >= 1,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'usDollarIndex',
      providers: localProxy
        ? [{ name: sourceName(SOURCES.tushareUsDollarIndex.name), load: loadUsDollarIndexHistory, dataAt: lastPointTime }]
        : [],
      validate: data => Array.isArray(data) && data.length >= 1,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'usdJpy',
      providers: localProxy
        ? [{ name: sourceName(SOURCES.tushareUsdJpy.name), load: loadUsdJpyHistory, dataAt: lastPointTime }]
        : [],
      validate: data => Array.isArray(data) && data.length >= 1,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
    {
      id: 'market',
      providers: [{
        name: sourceName(localProxy ? '全市场行情（东方财富 / 新浪备援）' : SOURCES.eastmoneyMarket.name),
        load: loadMarketSnapshot,
      }],
      validate: data => Number.isFinite(data?.universe) && data.universe > 1000,
      maxAgeMs: 10 * 60 * 1000,
    },
    {
      id: 'margin',
      providers: [{ name: sourceName(SOURCES.tushareMargin.name), load: loadMarginHistory, dataAt: lastPointTime }],
      validate: data => Array.isArray(data) && data.length >= 20,
      maxAgeMs: 72 * 60 * 60 * 1000,
    },
  ];
}
