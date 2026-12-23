import { chartReadoutAttributes } from './chart-readout.mjs';
import { calendarEscape } from './event-calendar.mjs';
import { qqqReboundPrice, replayNdxEnhancement, ndxEnhancementMetrics, ndxEnhancementCoreRows, ndxSellLabel, renderNdxEnhancementComparison, ndxEnhancementOrderUnits, ndxEnhancementAmountText, offsetPriceRsiMonths, priceRsiAnnualRanges, priceRsiAllRangeLabel } from './dividend-price-rsi.mjs';

const ndxDrawdownMinimum = 15;
const ndxDrawdownColors = ['#57789d','#556c89','#816d56','#488175','#a06f64','#7a678f'];
const ndxDrawdownNumber = new Intl.NumberFormat('zh-CN');
const ndxDrawdownPrice = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const ndxDrawdownPercent = (rate,decimals = 2) => (rate < 0 ? '−' : '') + (100 * Math.abs(rate)).toFixed(decimals) + '%';
const ndxDrawdownAt = (point,peak) => Math.min(0,point.close / peak.close - 1);

export function ndxDrawdownRounds(points,signalsByDate,sellRule) {
  if (points.length < 2) return [];
  // 先按完整行情成交，再按买入日归属轮次。移动止盈可能在收复前高后才成交。
  const recovery = sellRule?.type === 'recovery' ? sellRule.recovery : null;
  const lots = sellRule ? replayNdxEnhancement(points,sellRule,{signalsByDate}).rounds : [];
  const indexByDate = new Map(points.map((point,index)=>[point.date,index]));
  const closedByBuy = new Map();
  for (const lot of lots) {
    if (!lot.closed) continue;
    const index = indexByDate.get(lot.closed);
    for (const order of lot.orders) {
      closedByBuy.set(order.date,{index,proceeds:order.units * (lot.proceeds / lot.principal)});
    }
  }
  const rounds = [];
  let start = 0, bottom = 0;
  const finish = (end,recovered) => {
    const peak = points[start];
    if (points[bottom].close > peak.close * (1 - ndxDrawdownMinimum / 100)) return;
    const days = points.slice(start,end + 1);
    const buys = [];
    let minimum = days.at(-1);
    for (let day = days.length - 1; day > 0; day--) {
      const point = days[day];
      if (point.close <= minimum.close) minimum = point;
      const signal = signalsByDate ? signalsByDate[point.date] : point;
      if (signal?.tradeSignal) {
        buys.push({day,point:signal,tiers:signal.tradeSignal.buys ?? [{label:'RSI 组合条件'}],after:ndxDrawdownAt(minimum,point)});
      }
    }
    buys.reverse();
    const salesByDate = new Map();
    // 回放先卖后买。只有此前所有买入都已卖出，下一笔才从 1 开始。
    let lastClose = -1, number = 0;
    for (const buy of buys) {
      if (start + buy.day >= lastClose) number = 0;
      buy.number = ++number;
      const closed = closedByBuy.get(buy.point.date);
      lastClose = Math.max(lastClose,closed?.index ?? Infinity);
      if (!closed) continue;
      const {index,proceeds} = closed;
      const sale = salesByDate.get(index) ?? {day:index - start,point:points[index],buys:[],proceeds:0};
      sale.buys.push(buy);
      sale.proceeds += proceeds;
      salesByDate.set(index,sale);
    }
    const sales = [...salesByDate.values()].sort((a,b)=>a.day - b.day);
    rounds.push({peak,days,bottom:bottom - start,recovered,buys,sales,recovery,sellRule});
  };
  for (let day = 1; day < points.length; day++) {
    if (points[day].close >= points[start].close) {
      finish(day,true);
      start = bottom = day;
    } else if (points[day].close < points[bottom].close) {
      bottom = day;
    }
  }
  if (start < points.length - 1) finish(points.length - 1,false);
  return rounds;
}

function ndxDrawdownBuyLabel(buy) {
  return buy.tiers.map(tier=>tier.label).join('、');
}

function ndxDrawdownSaleLabel(sale) {
  return `买入编号 ${sale.buys.map(buy=>buy.number).join('、')}`;
}

function ndxDrawdownLevel(buy) {
  return calendarEscape(buy.tiers.at(-1).key ?? '');
}

function ndxDrawdownBadge(buy) {
  return `<span class="ndx-drawdown-buy-number" data-buy-level="${ndxDrawdownLevel(buy)}" aria-hidden="true">${buy.number}</span>`;
}

function ndxDrawdownMetrics({days,buys,sellRule},unitYuan,plan) {
  // 仅使用每个策略完整历史中已成交的信号，跳过前高日和仍被锁定的候选买点。
  const signals = plan ? plan.signalsByDate : Object.fromEntries(buys.map(({point})=>[point.date,point]));
  const points = days.map(({date,close},day)=>({date,close,tradeSignal:day ? signals?.[date]?.tradeSignal : undefined}));
  return ndxEnhancementMetrics(replayNdxEnhancement(points,plan ? plan.sellRule : sellRule),unitYuan);
}

export function ndxDrawdownComparison(round,plans,unitYuan,selectedName) {
  return plans.map(plan=>({
    name:plan.name,rule:ndxSellLabel(plan.sellRule,plan.name),selected:plan.name === selectedName,
    metrics:ndxDrawdownMetrics(round,unitYuan,plan),
  }));
}

function renderNdxDrawdownCore(metrics) {
  const rows = ndxEnhancementCoreRows.map(([label,unit,key,format])=>
    `<div><dt>${label} <small>${unit}</small></dt><dd>${metrics[key] == null ? '—' : format(metrics[key])}</dd></div>`
  ).join('');
  return `<h4>本轮核心指标</h4><dl class="ndx-drawdown-core">${rows}</dl>`;
}

export function renderNdxDrawdownDetail(round,unitYuan,metrics = ndxDrawdownMetrics(round,unitYuan)) {
  const {peak,days,bottom,recovered,buys,sales} = round;
  const low = days[bottom], end = days.at(-1);
  const depth = ndxDrawdownPercent(ndxDrawdownAt(low,peak));
  // 稳定排序保留同日先卖后买的回放顺序，编号重置不影响时间顺序。
  const rows = [...sales,...buys].sort((a,b)=>a.day - b.day).map(trade=>{
    const {point,day} = trade;
    const sale = 'proceeds' in trade;
    const kind = sale ? 'sell' : 'buy';
    const action = sale ? '卖出' : '买入';
    const badges = sale ? trade.buys.map(ndxDrawdownBadge).join('') : ndxDrawdownBadge(trade);
    const units = sale ? '' : `${ndxEnhancementOrderUnits(point.tradeSignal)} 份`;
    const label = sale ? ndxDrawdownSaleLabel(trade) : calendarEscape(ndxDrawdownBuyLabel(trade));
    const description = sale ? `卖出，对应${label}` : `买入编号 ${trade.number}，${units}，${label}`;
    const content = `<span class="ndx-drawdown-action">${action}${badges}${units}</span><time datetime="${point.date}">${point.date}</time>`;
    const inCurve = day < days.length;
    const link = inCurve
      ? `<button type="button" data-ndx-drawdown-${kind}="${day}" aria-label="定位 ${point.date} ${description}">${content}</button>`
      : `<span role="img" aria-label="${point.date} ${description}">${content}</span>`;
    const details = sale
      ? `收回本金<small>${ndxEnhancementAmountText(trade.proceeds,unitYuan)}</small>`
      : `${label}<small>再跌 ${ndxDrawdownPercent(trade.after)}</small>`;
    return `<tr data-trade-kind="${kind}">
      <th scope="row">${link}</th>
      <td>${ndxDrawdownPrice.format(point.close)}<small>${inCurve ? ndxDrawdownPercent(ndxDrawdownAt(point,peak)) : '收复后'}</small></td>
      <td>${details}</td>
    </tr>`;
  }).join('');
  return `<header class="ndx-drawdown-detail-head">
      <h4><time datetime="${peak.date}">${peak.date}</time> <small>前高</small></h4>
      <span class="ndx-drawdown-state${recovered ? '' : ' is-open'}">${recovered ? '已收复' : '尚未收复'}</span>
      <p>${ndxDrawdownPrice.format(peak.close)} 点 <span aria-hidden="true">→</span> ${end.date} ${recovered ? '收复' : '样本截止'}</p>
    </header>
    <dl class="ndx-drawdown-metrics">
      <div><dt>最大回撤</dt><dd class="ndx-drawdown-depth">${depth}</dd><small>${low.date} 谷底</small></div>
      <div><dt>买入 / 卖出</dt><dd>${buys.length}<small> 笔</small> / ${sales.length}<small> 次</small></dd></div>
      <div><dt>前高至谷底</dt><dd>${ndxDrawdownNumber.format(bottom)} 日</dd></div>
      <div><dt>${recovered ? '谷底至收复' : '谷底至样本截止'}</dt><dd>${ndxDrawdownNumber.format(days.length - 1 - bottom)} 日</dd></div>
    </dl>
    ${renderNdxDrawdownCore(metrics)}
    <h4>交易记录</h4>
    ${rows ? `<div class="ndx-drawdown-records">
      <table class="ndx-drawdown-trades" aria-label="本轮交易记录">
        <thead><tr><th scope="col">交易 / 日期</th><th scope="col">点位 / 回撤</th><th scope="col">交易明细</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>` : '<p class="ndx-drawdown-empty">本轮未触发增强买入。</p>'}`;
}

export function ndxDrawdownPeriodDays(round,months) {
  if (!months) return round.days;
  const end = offsetPriceRsiMonths(Date.parse(round.peak.date),months);
  const endDate = new Date(end).toISOString().slice(0,10);
  const next = round.days.findIndex(point=>point.date > endDate);
  return next < 0 ? round.days : round.days.slice(0,next);
}

export function renderNdxDrawdownChart(series,selected,{width,otherBuys,pin,unitYuan}) {
  const tight = width < 480, height = tight ? 300 : 380;
  const left = 48, right = width - 18, top = 24, bottom = height - 46;
  const duration = Math.max(1,...series.map(({days})=>days.length - 1));
  let low = 0;
  for (const {round,days} of series) {
    for (const point of days) low = Math.min(low,ndxDrawdownAt(point,round.peak));
  }
  const tickStep = low < -.4 ? 10 : 5;
  const magnitude = Math.max(tickStep,Math.ceil(-100 * low / tickStep) * tickStep);
  const x = day => left + day / duration * (right - left);
  const y = rate => top - rate * 100 / magnitude * (bottom - top);
  const xy = (day,rate) => [x(day).toFixed(1),y(rate).toFixed(1)];
  const grid = Array.from({length:magnitude / tickStep + 1},(_,i) => {
    const rate = -i * tickStep / 100, row = y(rate);
    return `<line class="ndx-drawdown-grid${i ? '' : ' is-zero'}" x1="${left}" x2="${right}" y1="${row}" y2="${row}"/>
      <text x="${left - 7}" y="${row + 4}" text-anchor="end">${ndxDrawdownPercent(rate,0)}</text>`;
  }).join('');
  const approximateStep = duration / (tight ? 3 : 5);
  const tickUnit = approximateStep >= 500 ? 250 : approximateStep >= 50 ? 25 : approximateStep >= 10 ? 5 : 1;
  const tickStepDays = Math.max(1,Math.round(approximateStep / tickUnit) * tickUnit);
  const tickDays = [0];
  for (let day = tickStepDays; day < duration - .6 * tickStepDays; day += tickStepDays) tickDays.push(day);
  tickDays.push(duration);
  const timeAxis = tickDays.map(day=>`<text x="${x(day)}" y="${bottom + 19}" text-anchor="middle">${ndxDrawdownNumber.format(day)}</text>`).join('');
  const lines = series.map(({round,days}) => {
    const d = days.map((point,day)=>`${day && !point.gap ? 'L' : 'M'}${xy(day,ndxDrawdownAt(point,round.peak)).join(',')}`).join('');
    return `<path class="ndx-drawdown-line${round === selected ? ' is-selected' : ''}" data-ndx-drawdown-round="${round.peak.date}" style="--ndx-round-color:${round.color}" d="${d}"/>`;
  }).join('');
  const dot = (round,buy,day,cx,cy)=>{
    const active = round === selected;
    return `<g class="ndx-drawdown-dot${active && day === pin ? ' is-pinned' : ''}" data-buy-level="${ndxDrawdownLevel(buy)}"
      ${active ? `data-chart-readout-index="${day}"` : `data-ndx-drawdown-round="${round.peak.date}"`}>
      <circle cx="${cx}" cy="${cy}" r="${active ? 9 : 3.5}"/>
      ${active ? `<text x="${cx}" y="${Number(cy) + 3.5}" text-anchor="middle">${buy.number}</text>` : ''}
    </g>`;
  };
  const window = series.find(({round})=>round === selected).days;
  const buys = new Map(selected.buys.map(buy=>[buy.day,buy]));
  const sales = new Map(selected.sales.map(sale=>[sale.day,sale]));
  const occupied = [];
  const tradeDots = (day,point,orders)=>{
    const cx = x(day), cy = y(ndxDrawdownAt(point,selected.peak));
    // 同日多笔共用成交点。密集处只错开编号，用引线指回实际点位。
    const span = (orders.length - 1) * 18;
    const first = Math.max(left,Math.min(cx - span / 2,right - span));
    const offsets = span ? [[0,-20],[0,20],[0,-40],[0,40]]
      : [[0,0],[-18,0],[18,0],[0,-18],[0,18],[-18,-18],[18,-18],[-18,18],[18,18],[-36,0],[36,0],[0,-36],[0,36]];
    const [dx,dy] = offsets.find(([dx,dy])=>{
      const start = first + dx, end = start + span, row = cy + dy;
      return start >= left && end <= right && row >= top && row <= bottom &&
        occupied.every(box=>row <= box.y - 17 || row >= box.y + 17 || end <= box.left - 17 || start >= box.right + 17);
    }) ?? offsets[0];
    const start = first + dx, row = cy + dy;
    occupied.push({left:start,right:start + span,y:row});
    const leader = dx || dy ? `<line class="ndx-drawdown-leader" x1="${cx}" y1="${cy}" x2="${cx + dx}" y2="${row}"/>` : '';
    return leader + orders.map((buy,i)=>dot(selected,buy,day,start + i * 18,row)).join('');
  };
  const dots = series.map(({round,days}) => {
    if (round !== selected && !otherBuys) return '';
    return round.buys.map(buy=>{
      const {day,point} = buy;
      if (day >= days.length) return '';
      return round === selected ? tradeDots(day,point,[buy])
        : dot(round,buy,day,...xy(day,ndxDrawdownAt(point,round.peak)));
    }).join('');
  }).join('');
  const markers = selected.sales.filter(sale=>sale.day < window.length).map(({day,point,buys})=>
    `<g class="ndx-drawdown-sell${day === pin ? ' is-pinned' : ''}" data-chart-readout-index="${day}">${tradeDots(day,point,buys)}</g>`
  ).join('');
  let runningLow = selected.peak.close;
  const readouts = window.map((point,day) => {
    const rate = ndxDrawdownAt(point,selected.peak);
    const signal = buys.get(day);
    const labels = [`${point.date} · 第 ${ndxDrawdownNumber.format(day)} 日`,
      `${ndxDrawdownPrice.format(point.close)} 点 · 回撤 ${ndxDrawdownPercent(rate)}`];
    runningLow = Math.min(runningLow,point.close);
    if (selected.recovery && runningLow < selected.peak.close) {
      const rebound = (point.close - runningLow) / (selected.peak.close - runningLow);
      const target = qqqReboundPrice(runningLow,selected.peak.close,selected.recovery / 100);
      labels.push(`本轮低点 ${ndxDrawdownPrice.format(runningLow)} · 反弹 ${ndxDrawdownPercent(rebound)}`,
        `${selected.recovery}% 反弹位 ${ndxDrawdownPrice.format(target)} 点`);
    }
    if (signal) {
      const units = ndxEnhancementOrderUnits(signal.point.tradeSignal);
      labels.push(`买入编号 ${signal.number} · ${ndxDrawdownBuyLabel(signal)}`,
        `本笔买入 ${units} 份 · ${ndxEnhancementAmountText(units,unitYuan)}`,`此后再跌 ${ndxDrawdownPercent(signal.after)}`);
    }
    const sale = sales.get(day);
    if (sale) {
      labels.push(`卖出 · 对应${ndxDrawdownSaleLabel(sale)}`);
      if (sale.buys.length === 1) labels.push(`买入日 ${sale.buys[0].point.date}`);
      labels.push(`收回本金 ${ndxEnhancementAmountText(sale.proceeds,unitYuan)}`);
    }
    return {x:x(day),y:y(rate),label:labels.join('\n')};
  });
  const milestone = (day,label) => {
    if (day >= window.length) return '';
    const position = x(day), level = y(ndxDrawdownAt(selected.days[day],selected.peak));
    const alignRight = position > right - (tight ? 100 : 135);
    return `<g class="ndx-drawdown-milestone">
      <circle cx="${position}" cy="${level}" r="3.5"/>
      <text x="${position + (alignRight ? -8 : 8)}" y="${level - 8}" text-anchor="${alignRight ? 'end' : 'start'}">${label}</text>
    </g>`;
  };
  const landmarks = milestone(selected.bottom,'谷底 ' + ndxDrawdownPercent(ndxDrawdownAt(selected.days[selected.bottom],selected.peak),1))
    + (selected.recovered ? milestone(selected.days.length - 1,'收复前高') : '');
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img"
    aria-label="${selected.peak.date} 前高的回撤轨迹，左右方向键查看每日回撤" data-readout-theme="enhancement"
    data-readout-focus-index="${pin ?? 0}" ${chartReadoutAttributes(readouts,top,bottom)}>
    ${grid}${timeAxis}<text x="${(left + right) / 2}" y="${height - 6}" text-anchor="middle">自前高起的交易日数</text>
    ${lines}${landmarks}${dots}${markers}
  </svg>`;
}

export function initNdxEnhancementDrawdown(root) {
  const get = name=>root.querySelector(`[data-ndx-drawdown-${name}]`);
  const profile = get('profile'), status = get('status'), content = get('content'), notes = get('notes');
  const plot = get('plot'), detail = get('detail'), roundsBox = get('rounds'), windowLabel = get('window');
  const count = get('count'), only = get('only'), otherBuys = get('other-buys'), legend = get('legend');
  const periods = get('periods');
  const comparison = get('comparison'), caption = get('caption'), amountLabel = get('amount'), table = get('table');
  periods.innerHTML = [...priceRsiAnnualRanges,[0,priceRsiAllRangeLabel]].map(([months,label])=>
    `<button type="button" data-ndx-drawdown-period="${months}" aria-pressed="${months === 0}">${label}</button>`).join('');
  const periodButtons = [...periods.children];
  const win = root.ownerDocument.defaultView;
  let rounds = [], plans = [], selected, pin, period = 0, previousWidth = 0, unitYuan;
  const paintPlot = () => {
    const width = plot.clientWidth;
    if (!selected || !width) return;
    previousWidth = width;
    const visible = only.checked ? [selected] : [...rounds.filter(round=>round !== selected),selected];
    const series = visible.map(round=>({round,days:ndxDrawdownPeriodDays(round,period)}));
    plot.innerHTML = renderNdxDrawdownChart(series,selected,{width,otherBuys:otherBuys.checked,pin,unitYuan});
    const selectedDays = series.at(-1).days;
    const length = selected.days.length - 1;
    const fullLabel = `本轮共 ${ndxDrawdownNumber.format(length)} 个交易日`;
    windowLabel.textContent = selectedDays.length < selected.days.length
      ? `当前显示 ${selectedDays[0].date} — ${selectedDays.at(-1).date} · ${fullLabel}`
      : fullLabel;
  };
  const paintPeriod = () => {
    for (const button of periodButtons) button.setAttribute('aria-pressed',String(Number(button.dataset.ndxDrawdownPeriod) === period));
  };
  const choose = round => {
    selected = round;
    pin = undefined;
    for (const button of roundsBox.children) button.setAttribute('aria-pressed',String(button.dataset.ndxDrawdownRound === round.peak.date));
    const columns = ndxDrawdownComparison(round,plans,unitYuan,profile.value);
    detail.innerHTML = renderNdxDrawdownDetail(round,unitYuan,columns.find(column=>column.selected)?.metrics);
    if (columns.length) {
      caption.textContent = `${round.peak.date} 至 ${round.days.at(-1).date}${round.recovered ? ' 收复' : ' 样本截止'}`;
      amountLabel.textContent = `每份 ${ndxDrawdownNumber.format(unitYuan)} 元 · ${columns.length} 个增强策略`;
      table.innerHTML = renderNdxEnhancementComparison(columns,{coreOnly:true});
    }
    legend.querySelector('.ndx-drawdown-sale-key')?.remove();
    if (round.sales.some(sale=>sale.day < round.days.length)) {
      legend.insertAdjacentHTML('beforeend','<span class="ndx-drawdown-sale-key"><i data-buy-level="drawdown-3" aria-hidden="true"></i>卖出（对应买入编号）</span>');
    }
    paintPlot();
  };
  new win.ResizeObserver(() => {
    if (plot.clientWidth !== previousWidth) paintPlot();
  }).observe(plot);
  root.addEventListener('click',event => {
    const roundButton = event.target.closest('[data-ndx-drawdown-round]');
    const scopeButton = event.target.closest('[data-ndx-drawdown-period]');
    const tradeButton = event.target.closest('[data-ndx-drawdown-buy],[data-ndx-drawdown-sell]');
    if (roundButton) {
      const round = rounds.find(item=>item.peak.date === roundButton.dataset.ndxDrawdownRound);
      if (round && round !== selected) {
        const fromPlot = plot.contains(roundButton);
        choose(round);
        if (fromPlot) plot.firstElementChild.focus({preventScroll:true});
      }
    } else if (scopeButton) {
      period = Number(scopeButton.dataset.ndxDrawdownPeriod);
      if (pin >= ndxDrawdownPeriodDays(selected,period).length) pin = undefined;
      paintPeriod();
      paintPlot();
    } else if (tradeButton) {
      pin = Number(tradeButton.dataset.ndxDrawdownBuy ?? tradeButton.dataset.ndxDrawdownSell);
      if (pin >= ndxDrawdownPeriodDays(selected,period).length) {
        period = 0;
        paintPeriod();
      }
      paintPlot();
      const chart = plot.firstElementChild;
      plot.scrollIntoView({block:'nearest',behavior:'instant'});
      win.requestAnimationFrame(() => {
        if (chart?.isConnected) chart.focus({preventScroll:true});
      });
    }
  });
  only.addEventListener('change',() => {
    otherBuys.disabled = only.checked;
    paintPlot();
  });
  otherBuys.addEventListener('change',paintPlot);
  const render = (points,{levels = [],signalsByDate,sellRule} = {},message) => {
    const previousDate = selected?.peak.date;
    rounds = ndxDrawdownRounds(points,signalsByDate,sellRule).map((round,i)=>({...round,color:ndxDrawdownColors[i % ndxDrawdownColors.length]}));
    const available = rounds.length > 0;
    status.hidden = available;
    content.hidden = !available;
    notes.hidden = !available;
    comparison.hidden = !available || !plans.length;
    if (comparison.hidden) {
      caption.textContent = amountLabel.textContent = '';
      table.replaceChildren();
    }
    if (!available) {
      selected = undefined;
      plot.replaceChildren();
      status.textContent = message ?? (points.length ? '历史行情中暂无达到 15% 的回撤轮次。' : '暂无纳指收盘数据。');
      return;
    }
    count.textContent = `${rounds.length} 轮 · ≥15%`;
    legend.innerHTML = levels.map(({key,label})=>`<span><i data-buy-level="${calendarEscape(key)}" aria-hidden="true"></i>${calendarEscape(label)}</span>`).join('');
    roundsBox.innerHTML = rounds.map(round=>`<button type="button" data-ndx-drawdown-round="${round.peak.date}"
      style="--ndx-round-color:${round.color}"><i aria-hidden="true"></i>${round.peak.date}</button>`).join('');
    choose(rounds.find(round=>round.peak.date === previousDate) ?? rounds.at(-1));
  };
  let chosenName;
  return (points,strategies,{message,unitYuan:amount} = {}) => {
    plans = strategies;
    unitYuan = amount;
    const chosen = plans.find(plan=>plan.name === chosenName);
    if (!chosen) chosenName = undefined;
    const current = chosen ?? plans.find(plan=>plan.selected) ?? plans[0];
    profile.replaceChildren(...plans.map(({name})=>new win.Option(name,name)));
    profile.closest('label').hidden = !current;
    if (current) profile.value = current.name;
    profile.onchange = () => {
      chosenName = profile.value;
      render(points,plans[profile.selectedIndex]);
    };
    render(points,current,message);
  };
}
