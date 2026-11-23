"""Compare signal dates on saved prices, not portfolio returns or executable fills."""
import csv
import hashlib
import json
import math
from decimal import Decimal, localcontext
from pathlib import Path
from statistics import mean

BASE = Path(__file__).resolve().parent
source = BASE / 'price-snapshot.json'
reference = json.loads((BASE / 'input.json').read_text(encoding='utf-8'))
payload = json.loads(source.read_text(encoding='utf-8'))
rows = payload['daily']
calendar = json.loads((BASE / 'calendar.json').read_text(encoding='utf-8'))
assert hashlib.sha256(source.read_bytes()).hexdigest() == reference['sha256']
assert len({r['date'] for r in rows}) == len(rows)
assert rows == sorted(rows, key=lambda r: r['date'])
assert all(math.isfinite(r['close']) and r['close'] > 0 for r in rows)
assert {r['date'] for r in rows} == {d for d in calendar if rows[0]['date'] <= d <= rows[-1]['date']}


def rsi(values):
    if len(values) < 7:
        return None
    zero = values[0] * 0
    gain = loss = zero
    for i in range(1, len(values)):
        change = values[i] - values[i - 1]
        if i <= 6:
            gain += max(change, zero) / 6
            loss += max(-change, zero) / 6
        else:
            gain = (gain * 5 + max(change, zero)) / 6
            loss = (loss * 5 + max(-change, zero)) / 6
    return 50 if gain == loss == 0 else 100 if loss == 0 else 100 - 100 / (1 + gain / loss)


completed, completed_decimal = [], []
month = None
error = 0.0
with localcontext() as context:
    context.prec = 40
    for i, row in enumerate(rows):
        key = row['date'][:7]
        if month is not None and key != month:
            completed.append(rows[i - 1]['close'])
            completed_decimal.append(Decimal(str(rows[i - 1]['close'])))
        month = key
        row['rsi'] = rsi(completed + [row['close']])
        exact = rsi(completed_decimal + [Decimal(str(row['close']))])
        if exact is not None:
            error = max(error, abs(row['rsi'] - float(exact)))
assert error < 1e-10

crosses = [i for i, row in enumerate(rows) if i and rows[i - 1]['rsi'] is not None
           and rows[i - 1]['rsi'] < 80 <= row['rsi']]
assert [rows[i]['date'] for i in crosses] == [s['date'] for s in reference['chartSignals']]
for i, expected in zip(crosses, reference['chartSignals']):
    assert abs(rows[i]['rsi'] - expected['rsi']) < 1e-10
    assert abs(rows[i - 1]['rsi'] - expected['previousRsi']) < 1e-10
    assert rows[i]['close'] == expected['close']

# A fixed 63-session window prevents assigning an arbitrarily distant exit to a signal.
HORIZON = 63
RULES = ('below80', 'two_below80', 'trailing3')


def compare(start):
    origin = rows[start]
    peak = origin
    streak = 0
    found = {}
    for j in range(start + 1, min(start + HORIZON + 1, len(rows))):
        current = rows[j]
        if current['close'] > peak['close']:
            peak = current
        streak = streak + 1 if current['rsi'] < 80 else 0
        conditions = (current['rsi'] < 80, streak >= 2, current['close'] <= peak['close'] * .97)
        for name, trigger in zip(RULES, conditions):
            if not trigger or name in found:
                continue
            end = start + HORIZON
            forward = rows[j + 1:end + 1] if end < len(rows) else []
            found[name] = dict(rule=name, origin_date=origin['date'], origin_close=origin['close'],
                               date=current['date'], close=current['close'], rsi=current['rsi'],
                               wait_sessions=j - start, versus_origin=current['close'] / origin['close'] - 1,
                               peak_date=peak['date'], peak_close=peak['close'],
                               giveback=current['close'] / peak['close'] - 1,
                               remaining_upside=max([0.0] + [p['close'] / current['close'] - 1 for p in forward]),
                               remaining_downside=min([0.0] + [p['close'] / current['close'] - 1 for p in forward]),
                               window_end=rows[min(end, len(rows) - 1)]['date'])
    return found


comparisons = {rows[i]['date']: compare(i) for i in crosses}
assert all(set(result) == set(RULES) for result in comparisons.values()), 'Untriggered cases need explicit censoring'

# Illustrative hysteresis: only the first up-cross counts until RSI falls strictly below 70.
# This is a candidate reset convention, not an optimized or validated parameter.
episodes = []
active = None
cross_set = set(crosses)
for i, row in enumerate(rows):
    if row['rsi'] is None:
        continue
    if active is not None and row['rsi'] < 70:
        active['reset_date'] = row['date']
        active = None
    if i in cross_set and active is None:
        active = dict(origin_date=row['date'], origin_close=row['close'], reset_date=None)
        episodes.append(active)
for n, episode in enumerate(episodes):
    for result in comparisons[episode['origin_date']].values():
        # Cooling below 70 separates new up-crosses; it does not cancel an armed exit.
        assert n + 1 == len(episodes) or result['date'] < episodes[n + 1]['origin_date']


def aggregate(dates):
    answer = {}
    for name in RULES:
        values = [comparisons[d][name] for d in dates]
        answer[name] = dict(samples=len(values), higher=sum(v['versus_origin'] > 0 for v in values),
                            mean_versus_origin=mean(v['versus_origin'] for v in values),
                            mean_wait_sessions=mean(v['wait_sessions'] for v in values),
                            mean_giveback=mean(v['giveback'] for v in values),
                            worst_giveback=min(v['giveback'] for v in values))
    return answer


summary = dict(source=reference, start=rows[0]['date'], end=rows[-1]['date'], rows=len(rows),
               decimal_max_error=error, horizon_sessions=HORIZON, cross_count=len(crosses),
               episodes=episodes, episode_comparison={e['origin_date']: comparisons[e['origin_date']] for e in episodes},
               all_crosses=aggregate(list(comparisons)), first_cross_per_episode=aggregate([e['origin_date'] for e in episodes]))
(BASE / 'results.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
flat = [v for result in comparisons.values() for v in result.values()]
with (BASE / 'comparison.csv').open('w', encoding='utf-8-sig', newline='') as handle:
    writer = csv.DictWriter(handle, fieldnames=list(flat[0]))
    writer.writeheader()
    writer.writerows(flat)
with (BASE / 'daily-monthly-rsi.csv').open('w', encoding='utf-8-sig', newline='') as handle:
    writer = csv.DictWriter(handle, fieldnames=['date', 'close', 'rsi'])
    writer.writeheader()
    writer.writerows(rows)
print(json.dumps({k: v for k, v in summary.items() if k not in ('source', 'episode_comparison')}, indent=2))
