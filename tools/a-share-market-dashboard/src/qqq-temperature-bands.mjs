import { DIVIDEND_TEMPERATURE_BANDS, dividendTemperatureBand } from './dividend-temperature.mjs';

export function initQqqBandSliders(bandScale, prefix, fundamental = false) {
  bandScale.innerHTML = DIVIDEND_TEMPERATURE_BANDS.map(({name,color},i) => {
    const tick = i === 4 ? '5' : `<span data-band-value="${i}"></span>`;
    return `<div class="ndx-band-column"><strong class="ndx-band-score"></strong><span class="ndx-band-block dt-segment-${color}">${name}</span>
      <div class="ndx-band-ticks">${i === 0 ? '<span class="ndx-band-start">1</span>' : ''}<span class="ndx-band-end">${tick}</span></div><span class="visually-hidden" id="${prefix}-band-hint-${i}"></span></div>`;
  }).join('') + DIVIDEND_TEMPERATURE_BANDS.slice(0,4).map((_,i) =>
    `<input class="ndx-band-slider" type="range" name="band${i}" min="1" max="5" step="0.1" aria-label="${DIVIDEND_TEMPERATURE_BANDS[i].name}区上限" aria-describedby="${prefix}-band-hint-${i}">`).join('');
  const columns = [...bandScale.querySelectorAll('.ndx-band-column')];
  const sliders = [...bandScale.querySelectorAll('.ndx-band-slider')];

  // Each band reserves a little room on narrow screens so adjacent handles stay reachable.
  function bandLength(fraction, reservedBands) {
    return `calc(${fraction * 100}% + ${reservedBands - 5 * fraction} * var(--ndx-band-room))`;
  }
  function updateBandScale(cuts = sliders.map(input => input.valueAsNumber)) {
    const edges = [1,...cuts,5];
    bandScale.style.gridTemplateColumns = columns.map((_,i) => bandLength((edges[i+1] - edges[i])/4, 1)).join(' ');
    // Preserve fractional boundaries saved with the numeric editor.
    const precision = cuts.map(value => (String(value).split('.')[1] || '').length);
    const decimals = fundamental ? Math.min(14, Math.max(1,...precision)) : 1;
    const step = 10 ** -decimals;
    sliders.forEach((input,i) => {
      const min = Math.min(cuts[i],Number((edges[i]+step).toFixed(decimals)));
      const max = Math.max(cuts[i],Number((edges[i+2]-(fundamental && i===3 ? 0 : step)).toFixed(decimals)));
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = cuts[i];
      // Native range thumbs travel between the two padded ends of their track.
      input.style.left = `calc(${bandLength((min-1)/4,i+1)} - var(--ndx-thumb) / 2)`;
      input.style.width = `calc(${bandLength((max-min)/4,0)} + var(--ndx-thumb))`;
      const label = fundamental ? String(cuts[i]) : cuts[i].toFixed(1);
      input.setAttribute('aria-valuetext', label + ' 分');
      columns[i].querySelector('[data-band-value]').textContent = label;
    });
    columns.forEach((column,i) => {
      const scores = [1,2,3,4,5].filter(score => (fundamental ? cuts.filter(cut => score >= cut).length : dividendTemperatureBand(score,cuts)) === i);
      const scoreLabel = scores.length > 1 ? scores[0] + '–' + scores.at(-1) : scores[0];
      column.querySelector('.ndx-band-score').textContent = scoreLabel ? scoreLabel + '分' : '';
      const lowerOp = !fundamental && (i === 2 || i === 3) ? '<' : '≤';
      const upperOp = (fundamental ? i < 4 : i === 0 || i === 3) ? '<' : '≤';
      const range = `${edges[i]} ${lowerOp} 分数 ${upperOp} ${edges[i+1]}`;
      column.querySelector('.ndx-band-block').title = range;
      column.querySelector('.visually-hidden').textContent = range;
    });
  }
  return {sliders, updateBandScale};
}
