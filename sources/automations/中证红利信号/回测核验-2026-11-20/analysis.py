import calendar
import csv
import hashlib
import json
import math
from datetime import date
from pathlib import Path
from statistics import mean, median

ROOT = Path('/Users/cjw/dev/Obsidian/wiki')
OUT = ROOT / 'sources/automations/中证红利信号/回测核验-2026-11-20'
source = OUT / '515450-price-snapshot.json'
payload = json.loads(source.read_text(encoding='utf-8'))
reference = json.loads((OUT / 'verification-input.json').read_text(encoding='utf-8'))
trade_dates = json.loads((OUT / 'calendar.json').read_text(encoding='utf-8'))
rows = payload['daily']
assert hashlib.sha256(source.read_bytes()).hexdigest() == reference['sha256']
assert len({r['date'] for r in rows}) == len(rows)
assert rows == sorted(rows, key=lambda r: r['date'])
assert all(math.isfinite(r['close']) and r['close'] > 0 for r in rows)
expected = {d for d in trade_dates if rows[0]['date'] <= d <= rows[-1]['date']}
assert {r['date'] for r in rows} == expected, 'Saved daily prices do not match calendar'

ends = {}
for d in trade_dates:
    ends[d[:7]] = d
monthly = {}
for r in rows:
    monthly[r['date'][:7]] = dict(r)
bars = [r for key, r in monthly.items() if r['date'] == ends[key]]
for r in bars:
    r['rsi'] = None
gain = loss = 0.0
for i in range(1, len(bars)):
    delta = bars[i]['close'] - bars[i-1]['close']
    if i <= 6:
        gain += max(delta, 0) / 6
        loss += max(-delta, 0) / 6
    else:
        gain = (gain * 5 + max(delta, 0)) / 6
        loss = (loss * 5 + max(-delta, 0)) / 6
    if i >= 6:
        bars[i]['rsi'] = 50 if gain == loss == 0 else 100 if loss == 0 else 100 - 100 / (1 + gain / loss)

crosses = [dict(b, previousRsi=bars[i-1]['rsi']) for i,b in enumerate(bars)
           if i and bars[i-1]['rsi'] is not None and bars[i-1]['rsi'] < 80 <= b['rsi']]
assert [b['date'] for b in crosses] == [s['date'] for s in reference['chartSignals']]
assert all(abs(b['rsi'] - s['rsi']) < 1e-10 for b,s in zip(crosses, reference['chartSignals']))

def daydiff(start, end):
    return (date.fromisoformat(end) - date.fromisoformat(start)).days

def window_stats(bar, months):
    year, month = map(int, bar['date'][:7].split('-'))
    ordinal = year * 12 + month - 1 + months
    key = f'{ordinal//12:04d}-{ordinal%12+1:02d}'
    end = ends.get(key)
    if end is None or end > rows[-1]['date']:
        return None
    points = [r for r in rows if bar['date'] <= r['date'] <= end]
    anchor = points[0]
    peak = anchor
    max_dd = 0.0
    dd_peak = dd_trough = anchor
    below_runs, run = [], []
    for r in points:
        if r['close'] > peak['close']:
            peak = r
        dd = r['close'] / peak['close'] - 1
        if dd < max_dd:
            max_dd, dd_peak, dd_trough = dd, peak, r
        if r['close'] < anchor['close']:
            run.append(r)
        elif run:
            below_runs.append(run)
            run = []
    if run:
        below_runs.append(run)
    longest = max(below_runs, key=len, default=[])
    # Recovery is bounded to the fixed forward window, never to unlimited future data.
    recover = next((r for r in points if r['date'] > dd_trough['date'] and r['close'] >= dd_peak['close']), None)
    highest = max(points, key=lambda r:r['close'])
    lowest = min(points, key=lambda r:r['close'])
    return {
        'end': end, 'return': points[-1]['close']/anchor['close']-1,
        'min_from_signal': lowest['close']/anchor['close']-1,
        'min_date':lowest['date'], 'max_drawdown':max_dd,
        'peak_date':dd_peak['date'], 'trough_date':dd_trough['date'],
        'peak_to_trough_days':daydiff(dd_peak['date'], dd_trough['date']),
        'recovered_date':recover['date'] if recover else None,
        'peak_to_recovery_days':daydiff(dd_peak['date'],recover['date']) if recover else None,
        'longest_below_signal_sessions':len(longest),
        'below_start':longest[0]['date'] if longest else None,
        'below_end':longest[-1]['date'] if longest else None,
        'max_gain_from_signal':highest['close']/anchor['close']-1,
        'highest_date':highest['date'],
    }

events = [{**b,'windows':{str(n):window_stats(b,n) for n in [1,3,6,12]}} for b in crosses]
for event in events:
    six, twelve = event['windows']['6'], event['windows']['12']
    peak_price = next(r['close'] for r in rows if r['date'] == six['peak_date'])
    recovery = next((r for r in rows if six['trough_date'] < r['date'] <= twelve['end']
                     and r['close'] >= peak_price), None)
    event['six_month_drawdown_recovery_within_12m'] = {
        'recovery_date':recovery['date'] if recovery else None,
        'days_from_peak':daydiff(six['peak_date'],recovery['date']) if recovery else None,
    }
    for stats in event['windows'].values():
        points = [r['close'] for r in rows if event['date'] <= r['date'] <= stats['end']]
        brute_dd = min(points[j]/points[i]-1 for i in range(len(points)) for j in range(i,len(points)))
        assert abs(brute_dd-stats['max_drawdown']) < 1e-12
groups = {'cross80': crosses, 'above80': [b for b in bars if b['rsi'] is not None and b['rsi'] > 80],
          'at_or_below80':[b for b in bars if b['rsi'] is not None and b['rsi'] <= 80]}
comparison = {}
for name, sample in groups.items():
    comparison[name] = {}
    for n in [1,3,6]:
        w = [stats for b in sample if (stats := window_stats(b,n)) is not None]
        comparison[name][n] = {'n':len(w), 'negative_return_n':sum(s['return']<0 for s in w),
                              'mean_return':mean(s['return'] for s in w), 'median_return':median(s['return'] for s in w),
                              'mean_max_drawdown':mean(s['max_drawdown'] for s in w),
                              'drawdown_5pct_n':sum(s['max_drawdown']<=-.05 for s in w),
                              'below_signal_20sessions_n':sum(s['longest_below_signal_sessions']>=20 for s in w)}

output = {'data_from':rows[0]['date'],'data_through':rows[-1]['date'],
          'last_complete_month':bars[-1]['date'], 'daily_n':len(rows),'months_n':len(bars),
          'rsi_months_n':sum(b['rsi'] is not None for b in bars),
          'source_sha256':reference['sha256'], 'independent_rsi_matches_chart':True,
          'trading_dates_complete':True,'events':events,'comparison':comparison}
(OUT/'results.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
with (OUT/'event-windows.csv').open('w',encoding='utf-8-sig',newline='') as f:
    flat = [{'signal_date':event['date'],'rsi':event['rsi'],'previous_rsi':event['previousRsi'],
             'horizon_months':n,**stats} for event in events for n,stats in event['windows'].items() if stats]
    writer=csv.DictWriter(f,fieldnames=list(flat[0]));writer.writeheader();writer.writerows(flat)
with (OUT/'monthly-rsi.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=['date','close','rsi']);writer.writeheader();writer.writerows(bars)
print(json.dumps(output,ensure_ascii=False,indent=2))
