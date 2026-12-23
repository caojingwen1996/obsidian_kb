"""US liquidity observations published by FRED and the New York Fed Markets API."""

import calendar
import csv
import json
import math
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from decimal import Decimal
from io import StringIO
from urllib.parse import urlencode

try:
    from .liquidity_data import request_text
except ImportError:
    from liquidity_data import request_text


NYFED = 'https://markets.newyorkfed.org/api'
BILLION = Decimal('1000000000')
SOMA_SUMMARY = NYFED + '/soma/summary.json'
TREASURY_HOLDINGS = NYFED + '/soma/tsy/get/asof/{}.json'
REPO_RESULTS = NYFED + '/rp/results/search.json'
SOMA_SITE = 'https://www.newyorkfed.org/data-and-statistics/data-visualization/system-open-market-account-portfolio'
REPO_SITE = 'https://www.newyorkfed.org/markets/desk-operations/repo'
RMP_SITE = ('https://www.newyorkfed.org/markets/domestic-market-operations/monetary-policy-implementation/'
            'treasury-securities/treasury-securities-operational-details')
RMP_START = date(2025, 12, 12)
DISCOUNT_SERIES = 'WLCFLPCL'
# The full-allotment standing overnight repo operations began December 11, 2025.
FULL_ALLOTMENT_START = date(2025, 12, 11)
FRED = {
    'WRESBAL': ('L01-01', 'weekly', .001, '截至周三的一周平均准备金，未季调。'),
    'WALCL': ('L01-02', 'weekly', .001, '美联储合并资产负债表总资产，周三余额，未季调。'),
    'M2SL': ('L01-04', 'monthly', 1, '季调月度 M2；日期表示观测月末。'),
    'WDTGAL': ('L06-01', 'weekly', .001, '美国财政部一般账户在美联储的周三余额，未季调。'),
    'RRPONTSYD': ('L06-02', 'daily', 1, '纽约联储隔夜逆回购操作国债成交规模，按操作日公布。'),
    DISCOUNT_SERIES: ('L04-09', 'weekly', .001, '美联储 H.4.1 贴现窗口初级信贷周三余额，未季调。'),
}


def observation(frequency, note, source, url, unit='十亿美元', **fields):
    return dict(frequency=frequency, note=note, source=source, url=url, unit=unit, points=[], **fields)


def source_failure(error):
    if isinstance(error, (KeyError, TypeError, ValueError, ArithmeticError)):
        return '来源返回的字段或数据不完整，无法核实本次观测'
    return '本次未能读取官方接口（' + type(error).__name__ + '）'


def point(day, value):
    return {'date': day.isoformat(), 'value': round(float(value), 9)}


def fred_points(symbol, as_of, fetch):
    start = as_of - timedelta(days=1500)
    query = urlencode({'id': symbol, 'cosd': start.isoformat(), 'coed': as_of.isoformat()})
    rows = csv.DictReader(StringIO(fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?' + query)))
    if symbol not in (rows.fieldnames or []):
        raise ValueError('missing FRED series column')
    _, frequency, scale, _ = FRED[symbol]
    values = {}
    for row in rows:
        if row[symbol] in ('.', '', None):
            continue
        day = date.fromisoformat(row.get('observation_date') or row['DATE'])
        if frequency == 'monthly':
            day = day.replace(day=calendar.monthrange(day.year, day.month)[1])
        value = float(row[symbol]) * scale
        if start <= day <= as_of and math.isfinite(value):
            values[day] = value
    return values


def comparable(values, yearly=False):
    result = []
    for day, value in sorted(values.items()):
        if yearly:
            prior = date(day.year - 1, day.month, calendar.monthrange(day.year - 1, day.month)[1])
            if prior in values and values[prior] != 0:
                result.append(point(day, 100 * (value / values[prior] - 1)))
        else:
            prior = day - timedelta(days=7)
            if prior in values:
                result.append(point(day, value - values[prior]))
    return result


def collect_fred(symbol, as_of, fetch):
    key, frequency, _, note = FRED[symbol]
    source, url = 'FRED · ' + symbol, 'https://fred.stlouisfed.org/series/' + symbol
    result = {key: observation(frequency, note, source, url)}
    derived = {'WRESBAL': 'L02-01', 'M2SL': 'L02-03'}.get(symbol)
    if derived:
        yearly = symbol == 'M2SL'
        result[derived] = observation(frequency, '季调 M2 相对上年同月的增长率。' if yearly else '本周平均准备金减去上一周平均准备金，相隔七日。',
                                      source, url, '%' if yearly else '十亿美元')
    try:
        values = fred_points(symbol, as_of, fetch)
        result[key]['points'] = [point(day, value) for day, value in sorted(values.items())][-36:]
        if derived:
            result[derived]['points'] = comparable(values, yearly)[-36:]
            if not result[derived]['points']:
                result[derived]['error'] = '缺少同口径对照期，无法计算'
        if not values:
            result[key]['error'] = 'FRED 未返回截至观测日的数值'
    except Exception as error:
        for item in result.values():
            item['error'] = source_failure(error)
    return result


def completed_repo_days(operations, as_of):
    days = defaultdict(dict)
    for row in operations:
        if (row['auctionStatus'] != 'Results' or row['operationType'] != 'Repo' or
                row['operationMethod'] != 'Full Allotment' or row['term'] != 'Overnight'):
            continue
        label = (row.get('note') or '').lower()
        if any(term in label for term in ('small value', 'small-value', 'test', 'exercise', 'contingency')):
            continue
        day = date.fromisoformat(row['operationDate'])
        if not FULL_ALLOTMENT_START <= day <= as_of:
            continue
        accepted = Decimal(str(row['totalAmtAccepted']))
        if not accepted.is_finite() or accepted < 0:
            raise ValueError('invalid repo operation amount')
        days[day][row['operationId']] = (row['closeTime'], accepted)
    points = []
    for day, operations in sorted(days.items()):
        sessions = {close < '12:00' for close, _ in operations.values()}
        if len(operations) == 2 and len(sessions) == 2:
            points.append(point(day, sum(amt for _, amt in operations.values()) / BILLION))
    return points


def collect_repo(as_of, fetch):
    result = observation('daily', '全额配给常备隔夜回购的两场实际成交额合计（自 2025-12-11 起）；等待当日两场均发布。',
                         '纽约联储 · 常备隔夜回购操作结果', REPO_SITE)
    try:
        query = urlencode(dict(startDate=max(FULL_ALLOTMENT_START, as_of - timedelta(days=100)).isoformat(),
                               endDate=as_of.isoformat(), operationTypes='Repo', method='allotment', term='overnight'))
        rows = json.loads(fetch(REPO_RESULTS + '?' + query))['repo']['operations'] if as_of >= FULL_ALLOTMENT_START else []
        result['points'] = completed_repo_days(rows, as_of)[-36:]
        if not result['points']:
            result['error'] = '未取得所选期间完整的全额配给常备回购操作日'
    except Exception as error:
        result['error'] = source_failure(error)
    return {'L04-07': result}


def rmp_plan_points(html, as_of):
    table = re.search(r'<table\b[^>]*\bid="pagination-table"[^>]*>(.*?)</table>', html, re.I | re.S)
    if not table:
        raise ValueError('missing NY Fed operations table')
    periods = {}
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', table[1], re.I | re.S):
        cells = re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.I | re.S)
        if len(cells) < 2:
            continue
        period, plan = (' '.join(re.sub(r'<[^>]*>', ' ', cell).split()).lower() for cell in cells[:2])
        dates = re.fullmatch(r'(\d{1,2}/\d{1,2}/\d{4})\s*[-–—]\s*(\d{1,2}/\d{1,2}/\d{4})', period)
        if not dates:
            continue
        start, end = (datetime.strptime(value, '%m/%d/%Y').date() for value in dates.groups())
        if not RMP_START <= start <= as_of:
            continue
        amount = re.search(r'\$([\d,]+(?:\.\d+)?)\s+billion\s+in\s+reserve management purchases\b', plan)
        zero = re.search(r'\bno reserve management purchases\b', plan)
        if end < start or start in periods or (not amount and not zero):
            raise ValueError('unverified RMP operation period or planned amount')
        value = Decimal(amount[1].replace(',', '')) if amount else 0
        periods[start] = {**point(start, value), 'periodEnd': end.isoformat()}
    return [periods[day] for day in sorted(periods)]


def collect_rmp(as_of, fetch):
    result = observation('operation', '按纽约联储公告的操作期记录独立披露的 RMP 计划额，排除再投资。'
                         '公开成交结果合并两类国债购买，无法单列 RMP 实际成交额。公告明确无 RMP 时记为 0。',
                         '纽约联储 · 国债操作计划', RMP_SITE)
    try:
        result['points'] = rmp_plan_points(fetch(RMP_SITE), as_of)
        if not result['points']:
            result['error'] = '未取得截至观测日的 RMP 计划'
    except Exception as error:
        result['error'] = source_failure(error)
    return {'L04-08': result}


def collect_discount_window(as_of, fetch):
    # FRED's dated CSV endpoint intermittently times out; its series history contains the same observations.
    key, frequency, scale, note = FRED[DISCOUNT_SERIES]
    url = 'https://fred.stlouisfed.org/series/' + DISCOUNT_SERIES
    result = observation(frequency, note, 'FRED · ' + DISCOUNT_SERIES, url)
    try:
        html = fetch('https://fred.stlouisfed.org/data/' + DISCOUNT_SERIES)
        rows = re.search(r'<div\b[^>]*\bid="extra-rows"[^>]*>(.*?)</div>', html, re.I | re.S)
        if not rows or f'<td>{DISCOUNT_SERIES}</td>' not in html:
            raise ValueError('missing FRED series history')
        values = {date.fromisoformat(day): int(amount) for day, amount in
                  re.findall(r'^\s*#(\d{4}-\d{2}-\d{2})\|[ \t]*(\d+)[ \t]*$', rows[1], re.M)}
        result['points'] = [point(day, value * scale) for day, value in sorted(values.items()) if day <= as_of][-36:]
        if not result['points']:
            raise ValueError('missing FRED observations')
        return {key: result}
    except Exception:
        return collect_fred(DISCOUNT_SERIES, as_of, fetch)


def treasury_maturities(snapshot, fetch):
    day = date.fromisoformat(snapshot['asOfDate'])
    holdings = json.loads(fetch(TREASURY_HOLDINGS.format(day)))['soma']['holdings']
    expected = sum(Decimal(snapshot[key] or '0') for key in ('tips', 'frn', 'notesbonds', 'bills'))
    seen = set()
    total = Decimal(0)
    maturities = defaultdict(Decimal)
    for holding in holdings:
        if holding['asOfDate'] != day.isoformat() or holding['cusip'] in seen:
            raise ValueError('holdings date or CUSIP inconsistent')
        seen.add(holding['cusip'])
        maturity = date.fromisoformat(holding['maturityDate'])
        par = Decimal(holding['parValue'])
        if not par.is_finite() or par < 0:
            raise ValueError('invalid par value')
        total += par
        if day < maturity <= day + timedelta(days=90):
            maturities[maturity] += par
    if not holdings or abs(expected - total) > 1:
        raise ValueError('Treasury CUSIP par sum differs from SOMA aggregate')
    schedule = [point(due, amount / BILLION) for due, amount in sorted(maturities.items())]
    return point(day, sum(maturities.values(), Decimal(0)) / BILLION), schedule


def collect_soma(as_of, fetch):
    change = observation('weekly', '本期 SOMA 全组合持仓总额减去七日前同口径总额，涵盖国债、机构债及机构抵押贷款支持证券。',
                         '纽约联储 · SOMA 组合汇总', SOMA_SITE)
    maturity = observation('weekly', '以各期持仓日为起点，合计翌日起 90 个自然日内到期美债的面值本金。未计通胀补偿、机构债、MBS 和再投资。',
                           '纽约联储 · SOMA 美债逐券持仓', SOMA_SITE, displayName='SOMA美债到期本金（未来90天）')
    result = {'L04-01': change, 'L06-04': maturity}
    try:
        rows = json.loads(fetch(SOMA_SUMMARY))['soma']['summary']
        rows = sorted((row for row in rows if row['asOfDate'] <= as_of.isoformat()), key=lambda row: row['asOfDate'])[-37:]
        if not rows:
            raise ValueError('no SOMA holdings for period')
        totals = {date.fromisoformat(row['asOfDate']): Decimal(row['total']) / BILLION for row in rows}
        change['points'] = comparable(totals)[-36:]
        if not change['points']:
            change['error'] = '缺少前一周的 SOMA 组合汇总'
    except Exception as error:
        change['error'] = maturity['error'] = source_failure(error)
        return result
    # Fetch a short weekly history from actual security-level holdings for each vintage.
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [(row, pool.submit(treasury_maturities, row, fetch)) for row in rows[-8:]]
        for row, future in futures:
            try:
                value, schedule = future.result()
                maturity['points'].append(value)
                maturity['maturitySchedule'] = schedule
                maturity['url'] = TREASURY_HOLDINGS.format(row['asOfDate'])
            except Exception as error:
                if row is rows[-1] or not maturity['points']:
                    maturity['error'] = source_failure(error)
            else:
                maturity.pop('error', None)
    return result


def collect(as_of, fetch=request_text):
    """Collect independently failing series and trim observations to the requested date."""
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(collect_fred, symbol, as_of, fetch) for symbol in FRED if symbol != DISCOUNT_SERIES]
        collectors = (collect_repo, collect_soma, collect_rmp, collect_discount_window)
        futures.extend(pool.submit(collector, as_of, fetch) for collector in collectors)
        return {key: metric for future in futures for key, metric in future.result().items()}
