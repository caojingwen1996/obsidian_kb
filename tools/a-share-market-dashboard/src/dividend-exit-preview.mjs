// Chart-only candidates. Formal strategy signals and executions keep their own rules.
export function calculateDividendExitPreview(series) {
  const events = [];
  let cycle = null, previous = null;
  for (const point of series) {
    if (!point.adjacent || !Number.isFinite(point.rsi)) {
      // A gap breaks confirmation evidence, never the requirement to cool below70.
      if (cycle) cycle.interrupted = true;
      previous = null;
    }
    if (!Number.isFinite(point.rsi)) continue;
    if (cycle && point.rsi < 70) cycle.cooled = true;
    const crossed = previous && previous.rsi < 80 && point.rsi >= 80;
    if (crossed && (!cycle || (cycle.confirmed || cycle.interrupted) && cycle.cooled)) {
      cycle = { watchDate: point.date, watchRsi: point.rsi, confirmed: false, cooled: false };
      events.push({ ...point, ...cycle, type: 'monthly-watch', category: 'watch-80',
        timeframe: 'month', direction: 'up', threshold: 80, confirmation: 'daily-close',
        previousDate: previous.date, previousRsi: previous.rsi });
    }
    if (cycle && !cycle.confirmed && !cycle.interrupted && point.rsi < 80) {
      events.push({ ...point, type: 'monthly-exit-preview', category: 'exit-80',
        timeframe: 'month', direction: 'up', threshold: 80, confirmation: 'daily-close',
        previousDate: previous.date, previousRsi: previous.rsi,
        watchDate: cycle.watchDate, watchRsi: cycle.watchRsi });
      cycle.confirmed = true;
    }
    previous = point;
  }
  return events;
}
