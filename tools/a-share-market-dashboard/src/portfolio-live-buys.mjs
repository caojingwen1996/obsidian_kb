import { cnTradingDay } from './cn-trading-calendar.mjs';
import { nasdaqTradingDay } from './nasdaq-trading-calendar.mjs';

const portfolioDayMs = 86_400_000;
const portfolioDateAt = stamp => new Date(stamp).toISOString().slice(0, 10);
const portfolioDateStamp = date => Date.parse(date + 'T00:00:00Z');
const portfolioShanghaiClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});

export const portfolioDailyStrategy = '日定投';
export const portfolioManualStrategy = '温度计';
// Older investment accounts identified their two live-buy modes by strategy name.
export function portfolioBuyMode(strategy) {
  if (strategy.buyMode) return strategy.buyMode;
  if (strategy.name === portfolioDailyStrategy) return 'daily';
  if (strategy.name === portfolioManualStrategy) return 'manual';
  return 'simulated';
}

export const portfolioHoldingKey = item => item.code ? 'code:' + item.code.toUpperCase() : 'name:' + item.name;
export const emptyPortfolioLiveBuys = () => ({ manual: [], dailyPlans: [] });

function portfolioClock(now) {
  const parts = Object.fromEntries(portfolioShanghaiClock.formatToParts(now).map(part => [part.type, part.value]));
  return { date: parts.year + '-' + parts.month + '-' + parts.day, hour: Number(parts.hour) };
}

export function portfolioPurchaseDate(now = new Date()) {
  return portfolioClock(now).date;
}

export function withPortfolioDailyPlan(book, allocations, now = new Date()) {
  const from = portfolioDateAt(portfolioDateStamp(portfolioPurchaseDate(now)) + portfolioDayMs);
  const earlier = book.dailyPlans.filter(plan => plan.from < from);
  const previous = earlier.at(-1)?.allocations ?? [];
  if (JSON.stringify(previous) !== JSON.stringify(allocations)) earlier.push({ from, allocations });
  return { ...book, dailyPlans: earlier };
}

/** Daily entries are reproduced from dated snapshots, including days when the dashboard was closed. */
export function portfolioPurchaseRows(book, first, now = new Date()) {
  const { date, hour } = portfolioClock(now);
  const dueThrough = portfolioDateStamp(date) - (hour < 15 ? portfolioDayMs : 0);
  const manual = book.manual.filter(row => row.date >= first && row.date <= date)
    .map(row => ({ ...row, source: 'manual' }));
  const rows = [...manual];
  let unknownDate;
  for (const [i, plan] of book.dailyPlans.entries()) {
    if (!plan.allocations.length) continue;
    const start = Math.max(portfolioDateStamp(first), portfolioDateStamp(plan.from));
    const next = book.dailyPlans[i + 1];
    const end = next ? Math.min(dueThrough, portfolioDateStamp(next.from) - portfolioDayMs) : dueThrough;
    for (let stamp = start; stamp <= end; stamp += portfolioDayMs) {
      const date = portfolioDateAt(stamp);
      const open = cnTradingDay(date);
      if (open === null) unknownDate ??= date;
      if (open !== true) continue;
      for (const item of plan.allocations) rows.push({ ...item, date, strategy: portfolioDailyStrategy, source: 'daily' });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return { rows, unknownDate };
}

function portfolioLookback(date, months) {
  const target = new Date(portfolioDateStamp(date));
  const dayOfMonth = target.getUTCDate();
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() - months);
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(last, dayOfMonth));
  return target.toISOString().slice(0, 10);
}

function portfolioIndexGap(previous, next) {
  for (let time = portfolioDateStamp(previous) + portfolioDayMs; time < portfolioDateStamp(next); time += portfolioDayMs) {
    if (nasdaqTradingDay(portfolioDateAt(time)) !== false) return true;
  }
  return false;
}

export function initPortfolioBuyChart(panel, indexHistory, money, strategyLabel = row => row.strategy) {
  const within = id => panel.querySelector('#' + id);
  const canvas = within('portfolioBuyCanvas');
  const markers = within('portfolioBuyMarkers');
  const table = within('portfolioBuyLedger');
  const rangeButtons = [...panel.querySelectorAll('[data-buy-range]')];
  const modeButtons = [...panel.querySelectorAll('[data-buy-mode]')];
  const chartNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 });
  let book = emptyPortfolioLiveBuys(), mode = 'index', range = '3', selected = '';
  let rows = [], grouped = new Map(), first, today, quotes = [], lastClock = '';

  function select(date) {
    selected = date;
    const caption = within('portfolioBuySelection');
    caption.replaceChildren();
    const group = grouped.get(date);
    if (!group) {
      caption.hidden = true;
      return;
    }
    caption.hidden = false;
    const heading = document.createElement('strong');
    heading.textContent = date + ' · 买入 ' + money(group.amount);
    caption.append(heading);
    for (const row of group.rows) {
      const detail = document.createElement('span');
      detail.textContent = strategyLabel(row) + ' · ' + row.name + ' · ' + money(row.amount);
      caption.append(detail);
    }
    for (const marker of markers.children) marker.setAttribute('aria-pressed', String(marker.dataset.date === date));
    for (const row of table.rows) row.classList.toggle('is-buy-day', row.dataset.date === date);
  }

  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const cumulative = mode === 'cumulative';
    const from = portfolioDateStamp(first), to = Math.max(portfolioDateStamp(today), from + portfolioDayMs);
    const left = 48, right = width - 18, top = 27, bottom = height - 24;
    const x = date => left + (right - left) * (portfolioDateStamp(date) - from) / (to - from);
    const observed = quotes.filter(quote => quote.date >= first);
    const closes = new Map(observed.map(quote => [quote.date, quote.close]));
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    const values = observed.map(quote => quote.close);
    const floor = cumulative || !values.length ? 0 : Math.floor(Math.min(...values) / 1000) * 1000;
    const ceiling = cumulative ? Math.max(1, total) : Math.max(floor + 1, Math.ceil(Math.max(...values) / 1000) * 1000);
    const y = value => bottom - (bottom - top) * (value - floor) / (ceiling - floor);
    ctx.font = '11px -apple-system, sans-serif';
    ctx.fillStyle = '#536776';
    const hasScale = cumulative || values.length > 0;
    if (hasScale) ctx.fillText(cumulative ? '累计买入 / 万元' : '指数 / 点', 4, 13);
    for (const fraction of hasScale ? [0, .25, .5, .75, 1] : [0]) {
      const value = floor + fraction * (ceiling - floor);
      const level = y(value);
      if (hasScale) ctx.fillText(cumulative ? chartNumber.format(value / 10000) : String(Math.round(value)), 2, level + 3);
      ctx.strokeStyle = '#dce5ed';
      ctx.beginPath();
      ctx.moveTo(left, level);
      ctx.lineTo(right, level);
      ctx.stroke();
    }
    const count = Math.min(width < 460 ? 4 : 6, (to - from) / portfolioDayMs);
    for (let i = 0; i <= count; i++) {
      const date = portfolioDateAt(from + Math.round((to - from) / portfolioDayMs * i / count) * portfolioDayMs);
      ctx.textAlign = ['left', 'center', 'right'][i === 0 ? 0 : i === count ? 2 : 1];
      ctx.fillText(date.slice(5), x(date), height - 5);
    }
    ctx.strokeStyle = '#3b79b5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (cumulative) ctx.moveTo(left, bottom);
    else observed.forEach((quote, i) => {
      if (i === 0 || quote.gap) ctx.moveTo(x(quote.date), y(quote.close));
      else ctx.lineTo(x(quote.date), y(quote.close));
    });
    let running = 0;
    const focusDate = panel.getRootNode().activeElement?.dataset.date;
    markers.replaceChildren();
    for (const [date, group] of grouped) {
      const px = x(date);
      if (cumulative) ctx.lineTo(px, y(running));
      running += group.amount;
      const close = closes.get(date);
      const py = cumulative ? y(running) : close === undefined ? bottom : y(close);
      if (cumulative) ctx.lineTo(px, py);
      const button = document.createElement('button');
      button.className = 'portfolio-buy-marker';
      button.type = 'button';
      button.dataset.date = date;
      button.style.left = px + 'px';
      button.style.top = py + 'px';
      button.setAttribute('aria-label', date + ' 买入 ' + money(group.amount));
      button.title = date + ' · ' + money(group.amount);
      button.addEventListener('click', () => select(date));
      markers.append(button);
      if (date === focusDate) button.focus({ preventScroll: true });
    }
    if (cumulative) ctx.lineTo(right, y(running));
    ctx.stroke();
    select(grouped.has(selected) ? selected : [...grouped.keys()].at(-1) ?? '');
  }

  function update(next = book, now = new Date()) {
    book = next;
    if (panel.hidden) return;
    const clock = portfolioClock(now);
    today = clock.date;
    lastClock = today + ':' + (clock.hour >= 15);
    const fallback = portfolioLookback(today, 3);
    const earliest = [...book.manual.map(row => row.date), ...book.dailyPlans.map(plan => plan.from)]
      .filter(date => date <= today).sort()[0];
    first = range === 'all' ? earliest ?? fallback : portfolioLookback(today, Number(range));
    if (first === today) first = portfolioDateAt(portfolioDateStamp(today) - portfolioDayMs);
    const { rows: visible, unknownDate } = portfolioPurchaseRows(book, first, now);
    rows = visible;
    grouped = new Map();
    for (const row of rows) {
      if (!grouped.has(row.date)) grouped.set(row.date, { amount: 0, rows: [] });
      const group = grouped.get(row.date);
      group.amount += row.amount;
      group.rows.push(row);
    }
    const byDate = new Map();
    for (const quote of indexHistory()) {
      if (typeof quote?.date === 'string' && quote.date >= first && quote.date <= today &&
          Number.isFinite(quote.close) && quote.close > 0 && nasdaqTradingDay(quote.date) !== false) {
        byDate.set(quote.date, quote);
      }
    }
    quotes = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map((quote, i, all) => ({ ...quote, gap: i > 0 && portfolioIndexGap(all[i - 1].date, quote.date) }));
    within('portfolioBuyLegend').textContent = mode === 'index' ? '纳指100收盘' : '区间累计买入';
    within('portfolioBuyTotal').textContent = '区间累计买入 ' + money(rows.reduce((sum, row) => sum + row.amount, 0));
    within('portfolioBuyCount').textContent = rows.length + ' 笔';
    const notes = [];
    if (mode === 'index') {
      if (!quotes.length) notes.push('区间暂无纳指100收盘数据。');
      else notes.push('指数收盘截至 ' + quotes.at(-1).date + '。');
      if (quotes.some(quote => quote.gap)) notes.push('缺少收盘数据的区间已断线。');
      if ([...grouped.keys()].some(date => !byDate.has(date))) notes.push('无同日指数收盘的买入标在日期轴上。');
    }
    if (unknownDate) notes.push('沪深交易日历缺少 ' + unknownDate + ' 起的交易日，补齐后自动补记。');
    within('portfolioBuyStatus').textContent = notes.join('');
    within('portfolioBuyEmpty').hidden = Boolean(rows.length);
    table.replaceChildren();
    for (const record of [...rows].reverse()) {
      const row = table.insertRow();
      row.dataset.date = record.date;
      const date = document.createElement('button');
      date.type = 'button';
      date.className = 'strategy-action portfolio-buy-date';
      date.textContent = record.date;
      date.addEventListener('click', () => select(record.date));
      row.insertCell().append(date);
      if (record.time) {
        const time = document.createElement('small');
        time.textContent = record.time;
        date.parentElement.append(time);
      }
      const strategy = row.insertCell();
      strategy.textContent = strategyLabel(record);
      const source = document.createElement('small');
      source.textContent = record.source === 'daily' ? '按设置自动记录' : '手工登记';
      strategy.append(source);
      row.insertCell().textContent = record.name;
      row.insertCell().textContent = chartNumber.format(record.amount / 10000);
    }
    rangeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.buyRange === range)));
    modeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.buyMode === mode)));
    draw();
  }

  modeButtons.forEach(button => button.addEventListener('click', () => { mode = button.dataset.buyMode; update(); }));
  rangeButtons.forEach(button => button.addEventListener('click', () => { range = button.dataset.buyRange; update(); }));
  new ResizeObserver(draw).observe(canvas.parentElement);
  return {
    update,
    refresh() {
      const now = new Date();
      const clock = portfolioClock(now);
      if (lastClock !== clock.date + ':' + (clock.hour >= 15)) update(book, now);
    },
    focusDate(date) {
      if (date < first) range = 'all';
      selected = date;
    },
  };
}
