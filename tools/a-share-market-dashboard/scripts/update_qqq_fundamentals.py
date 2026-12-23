"""Refresh sourced QQQ fundamental observations for the dashboard and its offline build."""
import csv
import io
import json
import math
import os
import re
from datetime import date, timedelta
from pathlib import Path
from statistics import mean
from tempfile import NamedTemporaryFile

from threading import Lock
from time import time

try:
    from .shared_market_data import TushareClient, TushareClientError, iso_day
    from .liquidity_data import request_text, fred_series
except ImportError:
    from shared_market_data import TushareClient, TushareClientError, iso_day
    from liquidity_data import request_text, fred_series

_refresh_lock = Lock()

DATA = Path(__file__).resolve().parents[1] / 'data'
TARGET = DATA / '市场总览' / 'qqq-fundamentals.json'
NASDAQ = 'https://www.nasdaq.com/articles/global-indexes/beyond-the-headlines-of-20-percent-drawdown'
EQUITY = 'BOGZ1LM883164115Q'
PE_URL = 'https://stock.dollarliquidity.com/en/ndx-forward-pe'


def quarterly(series):
    csv_text = request_text('https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + series)
    return {date.fromisoformat(row['observation_date']): float(row[series])
            for row in csv.DictReader(io.StringIO(csv_text)) if row[series] not in ('', '.')}


def buffett_ratios(equity, gdp):
    return {quarter: (equity[quarter] / 1000) / gdp[quarter]
            for quarter in sorted(equity.keys() & gdp.keys())
            if all(math.isfinite(value) and value > 0 for value in (equity[quarter], gdp[quarter]))}


def buffett_quarter_end(quarter):
    return (quarter + timedelta(days=95)).replace(day=1) - timedelta(days=1)


def buffett_history(equity, gdp):
    return [{'date': buffett_quarter_end(quarter).isoformat(), 'value': round(ratio * 100, 4)}
            for quarter, ratio in buffett_ratios(equity, gdp).items()
            if quarter >= date(2007, 10, 1)]


def buffett_observation(equity, gdp):
    by_quarter = buffett_ratios(equity, gdp)
    quarters = list(by_quarter)[-41:]
    serial = [q.year * 4 + (q.month - 1) // 3 for q in quarters]
    if len(quarters) != 41 or serial[-1] - serial[0] != 40:
        raise ValueError('缺少连续的 41 个季度')
    ratios = [by_quarter[q] for q in quarters]
    logs = [math.log(r) for r in ratios[:-1]]
    center = (len(logs) - 1) / 2
    slope = sum((i-center)*v for i,v in enumerate(logs)) / sum((i-center)**2 for i in range(len(logs)))
    trend = math.exp(mean(logs) + slope * (len(logs) - center))
    return {'value': (ratios[-1]/trend-1)*100, 'date': buffett_quarter_end(quarters[-1]).isoformat(),
            'source': '美联储 Z.1 / BEA GDP（FRED）',
            'detail': f'上市股权市值 / GDP 为 {ratios[-1]*100:.2f}%，前40季对数趋势外推为 {trend*100:.2f}%。'}


def forward_pe_points(html):
    # Read the publisher's chart series, excluding other embedded page data.
    for script in re.findall(r'self\.__next_f\.push\((\[1,.*?\])\)</script>', html):
        payload = json.loads(script)[1]
        for match in re.finditer(r'"data":(?=\[\{"date":)', payload):
            rows, end = json.JSONDecoder().raw_decode(payload[match.end():])
            if not payload[match.end()+end:].startswith(',"unit":"×"'):
                continue
            points = {}
            for row in rows:
                day = date.fromisoformat(row['date'])
                value = float(row['value'])
                if day <= date.today() and math.isfinite(value) and value > 0:
                    points[day] = value
            if points:
                return dict(sorted(points.items()))
    raise ValueError('未取得可核验的 NDX 远期 PE 序列')


def pe_percentile(points):
    latest = max(points)
    month = latest.year * 12 + latest.month
    monthly = {}
    for day, value in sorted(points.items()):
        index = day.year * 12 + day.month
        if month - 120 <= index < month:
            monthly[index] = value
    if len(monthly) != 120:
        raise ValueError('远期 PE 的十年参考窗口不足120个月')
    value = points[latest]
    rank = sum(x <= value for x in monthly.values()) / len(monthly) * 100
    return {'value':rank, 'date':latest.isoformat(), 'source':'Dollar Liquidity · 历史图表估算',
            'url':PE_URL, 'detail':f'最新远期 PE {value:.2f} 倍。以之前120个完整月份各自最后一条可见观测作参考。'}


def real_yield_observation(client=None, today=None):
    today = today or date.today()
    client = client or TushareClient(extra_env_paths=(DATA.parent / '.env',))
    try:
        rows = client.call_frame('us_trycr', start_date=(today-timedelta(days=21)).strftime('%Y%m%d'),
                                 end_date=today.strftime('%Y%m%d'), fields='date,y10')
    except TushareClientError:
        rows = []
    points = [(iso_day(r['date']), float(r['y10'])) for r in rows
              if r.get('y10') is not None and math.isfinite(float(r['y10']))]
    if points:
        day, value = max(points)
        return {'value':value, 'date':day, 'source':'Tushare · 美国国债实际收益率曲线',
                'url':'https://tushare.pro/document/2?doc_id=220'}
    points, source, url = fred_series('DFII10')
    if not points:
        raise ValueError('缺少美国10年期实际收益率')
    return {**points[-1], 'source':source, 'url':url}


def update_snapshot():
    points = forward_pe_points(request_text(PE_URL))
    treasury = json.loads((DATA / '资金面日报/cache/us_DGS10.json').read_text(encoding='utf-8'))
    yields = {date.fromisoformat(p['date']): p['value'] for p in treasury['points']}
    matched = max(points.keys() & yields.keys())
    observations = {'peRank':pe_percentile(points)}
    observations['spread'] = {'value':100/points[matched]-yields[matched], 'date':matched.isoformat(),
        'source':'Dollar Liquidity / ' + treasury['source'], 'url':PE_URL,
        'detail':f'远期 PE {points[matched]:.2f} 倍，同日美国10年期国债收益率 {yields[matched]:.2f}%。'}
    observations['actualGrowth'] = {'value':44.5, 'date':'2026-09-30', 'source':'Nasdaq Global Indexes · 2026年10月月报',
        'url':'https://www.nasdaq.com/articles/global-indexes/monthly-scorecard-october-2026',
        'note':'截至10月30日已披露业绩',
        'detail':'2026年第三季度指数 EPS 的同比增速。截至10月30日的财报季阶段值，报告同期一致预期为43.2%。'}
    observations['realYield'] = real_yield_observation()
    observations['revision'] = {'value':2.6,'date':'2026-11-26','source':'Nasdaq 指数研究报告',
        'url':NASDAQ, 'detail':'2027 财年 EPS 一致预期较 2026-10-06 上修 2.6%，观测日期为报告发布日期。'}
    observations['growth'] = {'value':43,'date':'2026-11-26','source':'Nasdaq 引述 Bloomberg 一致预期',
        'url':NASDAQ, 'detail':'报告披露的未来一年盈利增速，日期采用报告发布日期。'}
    equity, gdp = quarterly(EQUITY), quarterly('GDP')
    observations['buffett'] = buffett_observation(equity, gdp)
    observations['buffettHistory'] = buffett_history(equity, gdp)
    points, source, url = fred_series('BAMLH0A0HYM2')
    if not points:
        raise ValueError('FRED 未返回高收益债 OAS')
    observations['oas'] = {**points[-1], 'source':source, 'url':url}
    with NamedTemporaryFile('w', dir=TARGET.parent, encoding='utf-8', delete=False) as output:
        json.dump(observations, output, ensure_ascii=False, indent=2, allow_nan=False)
        output.write('\n')
    os.replace(output.name, TARGET)
    return observations


def read_qqq_fundamentals():
    with _refresh_lock:
        if TARGET.is_file() and time() - TARGET.stat().st_mtime < 3600:
            snapshot = json.loads(TARGET.read_text(encoding='utf-8'))
            if 'actualGrowth' in snapshot and 'realYield' in snapshot:
                return snapshot
        return update_snapshot()


if __name__ == '__main__':
    update_snapshot()
