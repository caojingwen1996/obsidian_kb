function percentage(value, signed = false) {
  if (!Number.isFinite(value)) return '—';
  return (signed && value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

export function renderDividendConstituents(snapshot, escapeHtml) {
  const stocks = snapshot.groups.flatMap(group => group.industries.flatMap(item => item.stocks));
  if (snapshot.indexCode !== 'SPCLLHCP.SPI' || stocks.length !== 50 ||
      new Set(stocks.map(s => s.code)).size !== 50 ||
      stocks.some(s => !/^\d{6}$/.test(s.code) || !Number.isFinite(s.weight) || s.weight <= 0) ||
      Math.abs(stocks.reduce((sum, s) => sum + s.weight, 0) - 100) > .01) {
    throw new Error('515450 分类快照的证券代码或指数权重异常');
  }

  function stockRow({code, name, weight, yieldTTM, profitCurrent, profitPrior}) {
    const growth = Number.isFinite(profitCurrent) && Number.isFinite(profitPrior) && profitPrior > 0
      ? (profitCurrent / profitPrior - 1) * 100 : null;
    return `<tr>
      <th scope="row">${escapeHtml(name)} <small>${code}</small></th>
      <td>${percentage(weight)}</td><td>${percentage(yieldTTM)}</td><td>${percentage(growth, true)}</td>
    </tr>`;
  }

  function industryRows({industry, risk, stocks}) {
    return `<tbody>
      <tr><th colspan="4" scope="rowgroup">${escapeHtml(industry)}<span>${escapeHtml(risk)}</span></th></tr>
      ${stocks.map(stockRow).join('\n')}
    </tbody>`;
  }

  return snapshot.groups.map(({title, question, industries}) => {
    const count = industries.reduce((n, industry) => n + industry.stocks.length, 0);
    return `<details>
      <summary><b>${escapeHtml(title)}</b><span>${count} 只</span><span>${escapeHtml(question)}</span></summary>
      <table class="dt-stocks" aria-label="${escapeHtml(title)}逐股数据">
        <thead><tr><th scope="col">标的</th><th scope="col">指数权重</th><th scope="col">股息率</th><th scope="col">利润增长</th></tr></thead>
        ${industries.map(industryRows).join('\n')}
      </table>
    </details>`;
  }).join('\n');
}
