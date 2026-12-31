"""Observation only. Never pass this snapshot to scoring or historical simulations."""
from datetime import date
from math import fsum, isfinite
from pathlib import Path
from threading import Lock

if __package__:
    from .dividend_basket_yield import load_basket_inputs
    from .dividend_daily import atomic_json, read_json
else:
    from dividend_basket_yield import load_basket_inputs
    from dividend_daily import atomic_json, read_json

FILENAME = '515450成分股增长.json'
_LOCK = Lock()


def periods(day):
    # Use a common quarter after the disclosure window, never mix early filers with laggards.
    asof = date.fromisoformat(day)
    year, month = asof.year, asof.month
    quarter = (f'{year}-09-30' if month >= 11 else f'{year}-06-30' if month >= 9
               else f'{year}-03-31' if month >= 5 else f'{year-1}-09-30')
    return quarter, year - (1 if month >= 9 else 2)


def number(v):
    return type(v) in (float, int) and isfinite(v)


def profit(rows, period, day):
    filings = {}
    for row in rows:
        announced = row.get('f_ann_date') or row.get('ann_date')
        if row.get('end_date') == period and announced and announced <= day and str(row.get('report_type')) == '1':
            filings.setdefault(announced, set()).add(row.get('n_income_attr_p'))
    values = filings[max(filings)] if filings else set()
    return next(iter(values)) if len(values) == 1 else None


def dividend(rows, year, day):
    payments = {}
    for row in rows:
        period = row.get('end_date') or ''
        if not period.startswith(f'{year}-') or row.get('div_proc') != '实施':
            continue
        ex = row.get('ex_date')
        amount = row.get('cash_div_tax')
        if not ex or ex > day or (row.get('imp_ann_date') or '') > day or not number(amount) or amount < 0:
            return None
        key = (period, ex)
        if key in payments and payments[key] != amount:
            return None
        payments[key] = amount
    return fsum(payments.values()) if payments else None


def summarize(rows, key):
    total = fsum(r['value'] for r in rows)
    valid = [r for r in rows if all(number(v) for v in r[key]) and r[key][0] > 0]
    covered = fsum(r['value'] for r in valid)
    impact = [(r['code'], r['value'] / covered * (r[key][1] / r[key][0] - 1) * 100)
              for r in valid]
    rate = fsum(points for _, points in impact)
    leader = max(impact, key=lambda item: abs(item[1]), default=None)
    return {'leader': {'code': leader[0], 'points': round(leader[1], 4)} if leader else None,
            'value': round(rate, 4) if covered >= total * .9 else None,
            'count': len(valid), 'coverage': 100 * covered / total}


def collect(day, fetch_text, client):
    quarter, _ = periods(day)
    prior = str(int(quarter[:4])-1) + quarter[4:]
    quantities, daily, source, _ = load_basket_inputs(day, fetch_text, client)
    return evaluate(day, quantities, daily, source, lambda code: statements(client, code, prior))


def statements(client, code, start):
    income = client.call('income', ts_code=code, start_date=start, report_type='1',
                         fields='ts_code,end_date,ann_date,f_ann_date,report_type,n_income_attr_p')
    payout = client.call('dividend', ts_code=code,
                         fields='ts_code,end_date,div_proc,cash_div_tax,ex_date,imp_ann_date')
    return income, payout


def evaluate(day, quantities, daily, source, lookup):
    quarter, year = periods(day)
    prior = str(int(quarter[:4])-1) + quarter[4:]
    prices = {}
    for item in daily:
        code = item.get('ts_code')
        if item.get('trade_date') != day or not quantities.get(code):
            continue
        close = item.get('close')
        if code in prices or not number(close) or close <= 0:
            raise ValueError('成分股收盘价重复或无效')
        prices[code] = close
    if len(prices) != sum(v > 0 for v in quantities.values()):
        raise ValueError('成分股缺少同日收盘价')
    rows = []
    for code, price in prices.items():
        income, payout = lookup(code)
        if any(r.get('ts_code') != code for r in income + payout):
            raise ValueError('成分股财报代码不一致')
        rows.append({'code': code, 'value': price * quantities[code],
                     'profit': [profit(income, p, day) for p in (prior, quarter)],
                     'dividend': [dividend(payout, y, day) for y in (year-1, year)]})
    return {'instrumentId': '515450', 'date': day, 'source': source, 'quarter': quarter, 'year': year,
            'positive': len(rows), 'listed': len(quantities), 'profit': summarize(rows, 'profit'),
            'dividend': summarize(rows, 'dividend')}


def snapshot(directory, day, fetch_text, force=False, client=None):
    from tushare_client import TushareClient
    path = directory / FILENAME
    with _LOCK:
        try:
            saved = read_json(path, {})
        except ValueError:
            saved = {}
        if (not isinstance(saved, dict) or saved.get('instrumentId') != '515450'
                or not isinstance(saved.get('date'), str)
                or not all(isinstance(saved.get(k), dict) for k in ('profit', 'dividend'))):
            saved = {}
        if not force and saved.get('date') == day and all(
                number(saved[k].get('value')) for k in ('profit', 'dividend')):
            return {**saved, "history": merge_history(directory, [saved])}
        if client is None:
            client = TushareClient(extra_env_paths=(Path(__file__).resolve().parents[1] / '.env',),
                                   cache_ttl_seconds=300 if force else 86400, retries=1)
        result = collect(day, fetch_text, client)
        if day >= saved.get('date', '') and (not saved or all(result[k]['value'] is not None for k in ('profit','dividend'))):
            atomic_json(path, result)
        return {**result, "history": merge_history(directory, [result])}


HISTORY_FILENAME = '515450成分股增长历史.json'


def merge_history(directory, points):
    path = directory / HISTORY_FILENAME
    stored = read_json(path, [])
    by_date = {p['date']: p for p in stored}
    for point in points:
        key = point['date']
        if key in by_date and 'error' in point:
            continue
        by_date[key] = point
    history = [by_date[d] for d in sorted(by_date)]
    if history != stored:
        atomic_json(path, history)
    return history
