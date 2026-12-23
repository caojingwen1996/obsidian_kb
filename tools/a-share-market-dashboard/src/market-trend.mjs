export function bindMarketTrend(root, getData, renderChart, readPoint) {
  const plot = root.querySelector('.mc-plot');
  const periodReturn = root.querySelector('[data-mc-return]');
  let rows, chart, cursor, selection, width, drag, pinned, range = 'all', manual;

  function inspect(i) {
    const row = rows[i];
    cursor.setAttribute('transform',`translate(${chart.x(row.day)} 0)`);
    cursor.children[1].setAttribute('cy',chart.y(row.close));
    plot.setAttribute('aria-valuenow',i);
    readPoint({row,rows,chart,cursor,pinned});
  }
  function draw() {
    const data = getData();
    width = plot.clientWidth;
    if (!data || width < 100) return;
    drag = null;
    rows = data.points;
    const cycle = data.cycles?.find(c=>c.start === range);
    if (cycle) rows = rows.filter(r=>r.date >= cycle.start && r.date <= cycle.period.at(-1).date);
    else if (range === 'custom') rows = rows.filter(r=>r.date >= manual[0] && r.date <= manual[1]);
    else if (Number(range)) {
      const start = new Date(rows.at(-1).date);
      start.setUTCFullYear(start.getUTCFullYear()-Number(range));
      rows = rows.filter(r=>r.day >= start.getTime()/86400000);
    } else range = 'all';
    if (rows.length < 2) { range = 'all'; rows = data.points; }
    root.querySelectorAll('[data-range],[data-cycle]').forEach(button =>
      button.setAttribute('aria-pressed',String((button.dataset.range ?? button.dataset.cycle) === range)));
    root.querySelector('.mc-period').textContent = rows[0].date+' 至 '+rows.at(-1).date;
    const gain = rows.at(-1).close/rows[0].close-1;
    periodReturn.textContent = (gain > 0 ? '+' : '') + (gain * 100).toFixed(1) + '%';
    periodReturn.classList.toggle('mc-cut', gain > 0);
    periodReturn.classList.toggle('mc-hike', gain < 0);
    chart = renderChart(rows,width);
    plot.innerHTML = chart.svg;
    plot.setAttribute('aria-valuemax',rows.length-1);
    cursor = plot.querySelector('[data-cursor]');
    selection = plot.querySelector('[data-selection]');
    const index = rows.findIndex(r=>r.date === pinned);
    if (index < 0) pinned = null;
    inspect(index < 0 ? rows.length-1 : index);
  }
  new ResizeObserver(() => {
    if (plot.clientWidth !== width) draw();
  }).observe(plot);
  root.addEventListener('click',event => {
    const button = event.target.closest('[data-range],[data-cycle]');
    if (!button || !getData()) return;
    range = button.dataset.range ?? button.dataset.cycle;
    pinned = null;
    draw();
    if (button.dataset.cycle) plot.scrollIntoView({block:'nearest'});
  });
  function nearest(event) {
    const px = event.clientX - plot.getBoundingClientRect().left;
    let a = 0, b = rows.length-1;
    while (b-a > 1) {
      const mid = (a+b) >> 1;
      if (chart.x(rows[mid].day) < px) a = mid;
      else b = mid;
    }
    return px-chart.x(rows[a].day) <= chart.x(rows[b].day)-px ? a : b;
  }
  plot.addEventListener('pointerdown',event => {
    if (!event.isPrimary || event.button !== 0 || !chart) return;
    plot.setPointerCapture(event.pointerId);
    drag = {index:nearest(event),x:event.clientX,pinned};
  });
  plot.addEventListener('pointermove',event => {
    if (!chart || !event.isPrimary || (!drag && pinned)) return;
    const i = nearest(event);
    if (drag) {
      if (Math.abs(event.clientX-drag.x) < 10) return;
      pinned = null;
      const a = chart.x(rows[drag.index].day), b = chart.x(rows[i].day);
      selection.setAttribute('x',Math.min(a,b));
      selection.setAttribute('width',Math.abs(b-a));
    }
    inspect(i);
  });
  plot.addEventListener('pointerup',event => {
    if (!event.isPrimary || !drag) return;
    const i = nearest(event);
    const start = drag;
    drag = null;
    selection.setAttribute('width',0);
    if (Math.abs(event.clientX-start.x) >= 10 && start.index !== i) {
      manual = [rows[start.index].date,rows[i].date].sort();
      range = 'custom';
      pinned = null;
      draw();
    } else {
      pinned = start.pinned === rows[i].date ? null : rows[i].date;
      inspect(i);
    }
  });
  function restore() {
    const i = rows.findIndex(r=>r.date === pinned);
    inspect(i < 0 ? rows.length-1 : i);
  }
  plot.addEventListener('pointercancel',() => {
    if (!drag) return;
    pinned = drag.pinned;
    drag = null;
    selection.setAttribute('width',0);
    restore();
  });
  plot.addEventListener('pointerleave',() => { if (chart && !drag && !pinned) inspect(rows.length-1); });
  plot.addEventListener('keydown',event => {
    if (!chart) return;
    const i = Number(plot.getAttribute('aria-valuenow'));
    const next = {Home:0,End:rows.length-1,ArrowLeft:i-1,ArrowRight:i+1,ArrowDown:i-1,ArrowUp:i+1};
    if (event.key === 'Escape') { pinned = null; restore(); return; }
    if (!Object.hasOwn(next,event.key)) return;
    event.preventDefault();
    const target = Math.max(0,Math.min(rows.length-1,next[event.key]));
    pinned = rows[target].date;
    inspect(target);
  });
  return draw;
}
