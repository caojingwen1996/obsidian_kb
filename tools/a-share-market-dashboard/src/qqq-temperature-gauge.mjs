import { DIVIDEND_TEMPERATURE_BANDS } from './dividend-temperature.mjs';

function gaugePoint(position, radius) {
  const angle = Math.PI * (1 - position);
  return [(112 + radius * Math.cos(angle)).toFixed(2), (102 - radius * Math.sin(angle)).toFixed(2)];
}

export function renderQqqGaugeDial(position, startLabel, endLabel) {
  const arcs = DIVIDEND_TEMPERATURE_BANDS.map(({color},i) => {
    const start = gaugePoint(i / 5 + (i ? 0.01 : 0), 87);
    const end = gaugePoint((i + 1) / 5 - (i === 4 ? 0 : 0.01), 87);
    return `<path class="qqq-gauge-${color}" d="M${start} A87 87 0 0 1 ${end}" />`;
  }).join('');
  let needle = '';
  if (Number.isFinite(position)) {
    const [x,y] = gaugePoint(position, 68);
    needle = `<line x1="112" y1="102" x2="${x}" y2="${y}" /><circle cx="112" cy="102" r="7"/>`;
  }
  return `<svg viewBox="0 0 224 134" aria-hidden="true" focusable="false" class="qqq-gauge-dial">
      <g class="qqq-gauge-arcs">${arcs}</g><g class="qqq-gauge-needle">${needle}</g>
      <text x="25" y="130">${startLabel}</text><text x="199" y="130">${endLabel}</text></svg>`;
}

// Each color occupies one fifth of the dial, including when the user edits the cutoffs.
export function qqqTemperaturePosition(score, bandIndex, cuts) {
  if (!Number.isFinite(score) || !DIVIDEND_TEMPERATURE_BANDS[bandIndex]) return null;
  const edges = [1, ...cuts, 5];
  const span = edges[bandIndex + 1] - edges[bandIndex];
  const within = span > 0 ? (score - edges[bandIndex]) / span : 1;
  return (bandIndex + Math.max(0, Math.min(1, within))) / 5;
}

export function renderQqqTemperatureGauge(score, bandIndex, cuts) {
  const position = qqqTemperaturePosition(score, bandIndex, cuts);
  const ready = position !== null;
  const band = DIVIDEND_TEMPERATURE_BANDS[bandIndex];
  const reading = ready ? score.toFixed(2) + ' · ' + band.name : '数据待齐';
  return `${renderQqqGaugeDial(position, '1', '5')}
    <strong class="qqq-gauge-value${ready ? ' qqq-gauge-' + band.color : ''}">${reading}</strong>`;
}
