import test from 'node:test';
import assert from 'node:assert/strict';
import { annualDrawdownInterval, renderDividendAnnualPerformance } from '../src/app.mjs';
const makeRow = closes => {
  const daily = closes.map((close,i)=>({date:`2026-01-${String(i+5).padStart(2,'0')}`,close}));
  return {year:2026,startDate:daily[0].date,endDate:daily.at(-1).date,annualReturn:(closes.at(-1)/closes[0]-1)*100,maxDrawdown:-25,daily};
};
test('drawdown dates identify a prior peak and later trough, not year boundaries or unordered extrema',()=>{
  const row=makeRow([80,100,120,90,130]);
  assert.deepEqual(annualDrawdownInterval(row,row.daily),{peakDate:'2026-01-07',troughDate:'2026-01-08',maxDrawdown:-25});
  for(const namespace of ['dividend','nasdaq','spdividend']) {
    const html=renderDividendAnnualPerformance({rows:[row]},{namespace,mode:'year',metric:'drawdown'});
    assert.match(html,/>年度最大回撤<\/button>/);
    assert.match(html,/高点 <time>2026-01-07<\/time><br>低点 <time>2026-01-08<\/time>/);
    assert.match(html,/高点 2026-01-07 → 低点 2026-01-08/);
    assert.doesNotMatch(html,/<time>2026-01-05<\/time>/);
    const returns=renderDividendAnnualPerformance({rows:[row]},{namespace,mode:'year'});
    assert.match(returns,/<time>2026-01-05<\/time> 至 <time>2026-01-09<\/time>/);
  }
});
test('ties choose first peak and first worst trough; later larger loss replaces both dates',()=>{
  const row=makeRow([120,120,90,120,90]);
  assert.equal(annualDrawdownInterval(row,row.daily).peakDate,'2026-01-05');
  assert.equal(annualDrawdownInterval(row,row.daily).troughDate,'2026-01-07');
  const larger=makeRow([120,90,160,100,170]);larger.maxDrawdown=-37.5;
  assert.deepEqual(annualDrawdownInterval(larger,larger.daily),{peakDate:'2026-01-07',troughDate:'2026-01-08',maxDrawdown:-37.5});
});
test('incomplete or inconsistent history cannot supply drawdown dates; zero has no fabricated interval',()=>{
  const row=makeRow([100,120,90,100]);
  assert.equal(annualDrawdownInterval(row,row.daily.slice(1)),null);
  assert.equal(annualDrawdownInterval({...row,maxDrawdown:-20},row.daily),null);
  assert.equal(annualDrawdownInterval({...row,maxDrawdown:null},row.daily),null);
  const zero=makeRow([100,110,120]);zero.maxDrawdown=0;
  assert.deepEqual(annualDrawdownInterval(zero,zero.daily),{peakDate:null,troughDate:null,maxDrawdown:0});
  assert.match(renderDividendAnnualPerformance({rows:[zero]},{mode:'year',metric:'drawdown'}),/年内无回撤/);
  assert.match(renderDividendAnnualPerformance({rows:[{...row,daily:[]}]},{mode:'year',metric:'drawdown'}),/回撤日期待核验/);
});
