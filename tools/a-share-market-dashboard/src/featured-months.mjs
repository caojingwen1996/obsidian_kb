export function featuredMonthCounts(groups) {
  const counts = new Map();
  for (const group of groups) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(group.date)) continue;
    const month = group.date.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + group.count);
  }
  return counts;
}

export function renderFeaturedMonthCalendar(counts, year, selected, availableYears) {
  const years = availableYears ?? [...new Set([...counts.keys()].map(month => Number(month.slice(0,4))))].sort((a,b)=>a-b);
  return `<div class="featured-month-heading"><h3>文章日历</h3><div class="featured-year-controls"><button type="button" data-featured-year-step="-1" aria-label="上一年" ${year<=years[0]?'disabled':''}>‹</button><label><select data-featured-year aria-label="文章年份">${years.map(value=>`<option value="${value}" ${value===year?'selected':''}>${value}年</option>`).join('')}</select></label><button type="button" data-featured-year-step="1" aria-label="下一年" ${year>=years.at(-1)?'disabled':''}>›</button></div></div>
  <div class="featured-month-grid" aria-label="选择文章月份">${Array.from({length:12},(_,i)=>{
    const key=`${year}-${String(i+1).padStart(2,'0')}`,count=counts.get(key)??0;
    return `<button type="button" data-featured-month="${key}" aria-pressed="${key===selected}" aria-label="${year}年${i+1}月，${count}篇已归档文章"><strong>${i+1}月</strong><span>${count ? `${count}篇` : '暂无'}</span></button>`;
  }).join('')}</div>`;
}

export function initFeaturedMonths(container, onChange) {
  const root = container.querySelector('[data-featured-calendar]');
  if (!root) return null;
  const counts = new Map();
  let months=[], years=[], authorCounts=new Map(), year;
  const panels = [...container.querySelectorAll('[data-featured-author-panel]')];
  const selectMonth = month => {
    container.dataset.featuredMonth = month;
    panels.forEach(panel => { panel.dataset.featuredMonth = month; });
  };
  const render = () => {
    root.hidden=!months.length;
    if(root.hidden)return;
    const activeCounts = authorCounts.get(panels.find(panel => !panel.hidden)) ?? new Map();
    root.innerHTML=renderFeaturedMonthCalendar(activeCounts,year,container.dataset.featuredMonth,years);
  };
  const reload = () => {
    const groups = panel => [...panel.querySelectorAll('[data-featured-date]')].map(day=>({
      date:day.dataset.featuredDate,count:day.querySelectorAll('[data-featured-original]').length,
    }));
    counts.clear();
    featuredMonthCounts(groups(container)).forEach((value,key)=>counts.set(key,value));
    months=[...counts.keys()].sort();
    const selected=container.dataset.featuredMonth || months.at(-1);
    years=[...new Set([...months,selected].filter(Boolean).map(month=>Number(month.slice(0,4))))].sort((a,b)=>a-b);
    authorCounts=new Map(panels.map(panel=>[panel,featuredMonthCounts(groups(panel))]));
    if(selected){selectMonth(selected);year=Number(selected.slice(0,4));}
    render();
  };
  const selectYear = next => {
    year=next;
    selectMonth(months.filter(month=>month.startsWith(`${year}-`)).at(-1) || `${year}-01`);
    render();onChange();
  };
  root.addEventListener('click',event=>{
    const month=event.target.closest('button[data-featured-month]');
    const step=event.target.closest('[data-featured-year-step]');
    if(month){
      selectMonth(month.dataset.featuredMonth);
      root.querySelectorAll('[data-featured-month]').forEach(button=>button.setAttribute('aria-pressed',String(button===month)));
      onChange();
    } else if(step){
      const next=years[years.indexOf(year)+Number(step.dataset.featuredYearStep)];
      if(next!==undefined){selectYear(next);root.querySelector(`[data-featured-year-step="${step.dataset.featuredYearStep}"]`)?.focus();}
    }
  });
  root.addEventListener('change',event=>{if(event.target.matches('[data-featured-year]')){selectYear(Number(event.target.value));root.querySelector('[data-featured-year]').focus();}});
  reload();
  return { counts, refresh: render, reload };
}
