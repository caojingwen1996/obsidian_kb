import { calculateDividendPriceRsi } from './dividend-price-rsi.mjs';

export const DIVIDEND_PLAN_KEY = 'a-share-market-dashboard:515450-plan:v1';
export const DIVIDEND_PLAN_QUOTA = 10;
export const DIVIDEND_PLAN_REASONS = Object.freeze({ rsi30: '周线 RSI(6) 下穿30', rsi25: '周线 RSI(6) 下穿25', lower: '触及周线下轨', sell80: '月线 RSI(6) 动态上穿80' });

export function dividendPlanToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function dpValidDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

// Chart categories keep only the deepest crossing. Recheck both buy thresholds so
// a 30 → 19 week buys five, while a 24 → 19 week introduces no extra RSI buy tier.
export function dividendPlanSignals(data) {
  const grouped = new Map();
  const add = (event, side, reason, quantity) => {
    const id = `515450:${side}:${event.date}`;
    const signal = grouped.get(id) ?? { id, date: event.date, side, quantity: 0, reasons: [], evidence: [] };
    if (!signal.reasons.includes(reason)) {
      signal.reasons.push(reason);
      signal.evidence.push({ reason, close: event.close, rsi: event.rsi ?? null, previousRsi: event.previousRsi ?? null, lower: event.lower ?? null,
        ...(event.confirmation === 'daily-close' ? { confirmation: event.confirmation, previousDate: event.previousDate } : {}) });
    }
    signal.quantity = Math.max(signal.quantity, quantity);
    grouped.set(id, signal);
  };
  for (const signal of data.signals ?? []) {
    if (signal.timeframe === 'week' && signal.direction === 'down') {
      if (signal.previousRsi > 25 && signal.rsi <= 25) add(signal, 'buy', 'rsi25', 5);
      else if (signal.previousRsi > 30 && signal.rsi <= 30) add(signal, 'buy', 'rsi30', 1);
    }
    if (signal.timeframe === 'month' && signal.direction === 'up' && signal.threshold === 80) add(signal, 'sell', 'sell80', 1);
  }
  for (const touch of data.lowerBandTouches ?? []) add(touch, 'buy', 'lower', 1);
  return [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date) || a.side.localeCompare(b.side));
}

export function calculateDividendPlanSignals(history, options = {}) {
  const data = calculateDividendPriceRsi(history, options);
  return { signals: dividendPlanSignals(data), priceThrough: data.priceThrough, weeklyThrough: data.weeklyThrough,
    monthlyThrough: data.monthlyDynamicThrough, readiness: data.signalReadiness,
    incomplete: data.incompleteHistory || data.lowerBandIncomplete || data.monthlyDynamicIncomplete };
}

export function parseDividendPlanLedger(raw) {
  if (raw === null) return { version: 1, instrument: '515450', entries: [] };
  let ledger;
  try { ledger = JSON.parse(raw); } catch { throw new Error('记录文件无法解析，原记录已保留。请导出备份后检查。'); }
  if (ledger?.version !== 1 || ledger.instrument !== '515450' || !Array.isArray(ledger.entries)) throw new Error('记录格式或版本不支持，未覆盖原记录。');
  const ids = new Set(), confirmed = new Set();
  let totalUnits = 0;
  for (const entry of ledger.entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)
      || !['buy', 'sell'].includes(entry.side) || !dpValidDate(entry.signalDate)
      || entry.signalId !== `515450:${entry.side}:${entry.signalDate}`
      || !['confirmed', 'skipped', 'deferred'].includes(entry.status)
      || !Array.isArray(entry.reasons) || !entry.reasons.length || entry.reasons.some(reason => !Object.hasOwn(DIVIDEND_PLAN_REASONS, reason))
      || (entry.side === 'sell' ? entry.reasons.some(reason => reason !== 'sell80') : entry.reasons.includes('sell80'))
      || !Number.isFinite(Date.parse(entry.recordedAt))) throw new Error('记录字段无效或重复，未覆盖原记录。');
    if (confirmed.has(entry.signalId)) throw new Error('同一信号存在重复处理记录，未覆盖原记录。');
    if (entry.status === 'confirmed') {
      if (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1
        || !dpValidDate(entry.executionDate) || entry.executionDate < entry.signalDate
        || entry.executionDate > dividendPlanToday(new Date(entry.recordedAt))) throw new Error('成交日期或份数无效，未覆盖原记录。');
      totalUnits += entry.quantity;
      if (!Number.isSafeInteger(totalUnits)) throw new Error('累计份数超出可精确记录的范围。');
      confirmed.add(entry.signalId);
    } else if (entry.quantity !== 0 || entry.executionDate !== null) throw new Error('未确认记录不能包含成交份数。');
    ids.add(entry.id);
  }
  return ledger;
}

export function dividendPlanLatest(ledger) {
  return new Map(ledger.entries.map(entry => [entry.signalId, entry]));
}

export function dividendPlanTotals(ledger, year, through = `${year}-12-31`) {
  const years = new Map();
  const get = value => {
    if (!years.has(value)) years.set(value, { bought: 0, sold: 0, allocatedSales: 0 });
    return years.get(value);
  };
  const excess = row => Math.max(0, row.bought - DIVIDEND_PLAN_QUOTA - row.allocatedSales);
  const records = ledger.entries.filter(entry => entry.status === 'confirmed' && entry.executionDate <= through)
    .sort((a, b) => a.executionDate.localeCompare(b.executionDate) || a.recordedAt.localeCompare(b.recordedAt));
  let carryIn = 0;
  for (const entry of records) {
    const tradeYear = entry.executionDate.slice(0, 4), row = get(tradeYear);
    if (entry.side === 'buy') row.bought += entry.quantity;
    else {
      row.sold += entry.quantity;
      let remaining = entry.quantity;
      // Sales first clear the oldest outstanding excess; unused sale credit stays
      // in its own year, preserving the approved annual bought − 10 − sold rule.
      for (const [, bucket] of [...years].sort(([a], [b]) => a.localeCompare(b))) {
        const taken = Math.min(remaining, excess(bucket));
        bucket.allocatedSales += taken;
        remaining -= taken;
      }
      row.allocatedSales += remaining;
    }
    if (tradeYear < String(year)) carryIn = [...years.values()].reduce((sum, bucket) => sum + excess(bucket), 0);
  }
  const annual = get(String(year));
  return { bought: annual.bought, sold: annual.sold, remaining: Math.max(0, DIVIDEND_PLAN_QUOTA - annual.bought), carryIn,
    outstanding: [...years.values()].reduce((sum, bucket) => sum + excess(bucket), 0),
    buckets: Object.fromEntries([...years].map(([key, row]) => [key, excess(row)])) };
}

export function appendDividendPlanEntry(ledger, signal, { status, quantity, executionDate, now = new Date(), id } = {}) {
  if (dividendPlanLatest(ledger).get(signal.id)?.status === 'confirmed') throw new Error('这条信号已经确认，不能重复记账。');
  if (!['confirmed', 'skipped', 'deferred'].includes(status)) throw new Error('请选择有效的处理方式。');
  if (status === 'confirmed' && (!Number.isSafeInteger(quantity) || quantity < 1)) throw new Error('实际份数须为正整数，且在可精确记录的范围内。');
  if (status === 'confirmed' && (!dpValidDate(executionDate) || executionDate < signal.date || executionDate > dividendPlanToday(now))) throw new Error('成交日期须在信号触发日至今天之间。');
  const entry = { id: id ?? globalThis.crypto.randomUUID(), signalId: signal.id, signalDate: signal.date, side: signal.side,
    reasons: [...signal.reasons], evidence: signal.evidence ?? [], status, quantity: status === 'confirmed' ? quantity : 0,
    executionDate: status === 'confirmed' ? executionDate : null, recordedAt: now.toISOString() };
  return parseDividendPlanLedger(JSON.stringify({ ...ledger, entries: [...ledger.entries, entry] }));
}

export function saveDividendPlanLedger(storage, expectedRaw, ledger) {
  if (storage.getItem(DIVIDEND_PLAN_KEY) !== expectedRaw) throw new Error('记录已在另一页面更新，请重新读取记录后再确认。');
  const raw = JSON.stringify(ledger);
  storage.setItem(DIVIDEND_PLAN_KEY, raw);
  if (storage.getItem(DIVIDEND_PLAN_KEY) !== raw) throw new Error('保存结果未通过核对，请重新读取记录。');
  return raw;
}
