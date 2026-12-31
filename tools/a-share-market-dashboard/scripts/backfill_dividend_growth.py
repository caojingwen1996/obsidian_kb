"""Backfill 515450 at observable dates. Run --baskets with Playwright, then --calculate."""
import argparse
from functools import lru_cache
from pathlib import Path
import re
import sys

if __package__:
    from . import dividend_growth as growth
    from .dividend_daily import atomic_json, read_json
else:
    import dividend_growth as growth
    from dividend_daily import atomic_json, read_json

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / '红利信号'
BASKETS = DATA / '515450历史申赎清单.json'
FUND_URL = 'https://www.nffund.com/new/personal-financing/detail.html?tab=redemption-list&fundCode=515450'


def observation_days(daily):
    days = sorted({r['date'] for r in daily})
    if not days:
        raise ValueError('缺少 ETF 交易日')
    result = {days[0], days[-1]}
    for a, b in zip(days, days[1:]):
        if a[:7] != b[:7]:
            result.add(a)
        if growth.periods(a) != growth.periods(b):
            result.add(b)
    return sorted(result)


def parse_basket(record, day):
    if (record.get('TradingDay') != day.replace('-', '') or record.get('etfCode') != 'ETFBONUS'
            or '515450' not in record.get('url', '') or '红利低波50' not in record.get('fundName', '')):
        raise ValueError('日期或基金代码不匹配')
    pairs = [(r['stockCode'].strip(), str(r['stockQuality']).strip()) for r in record['list']]
    if not 0 < len(pairs) <= 50 or len(dict(pairs)) != len(pairs) or len(pairs) != int(record['recordNum']) or not all(
            re.fullmatch(r'\d{6}', k) and v.isdigit() for k,v in pairs):
        raise ValueError('证券数量或股数无效')
    return {k:int(v) for k,v in pairs}


def download(days, executable):
    from playwright.sync_api import sync_playwright
    archive = read_json(BASKETS, {'source': FUND_URL, 'baskets': {}})
    missing = [day for day in days if day not in archive['baskets']]
    if not missing:
        return
    if executable and ('Google Chrome.app' in str(Path(executable).resolve())
                       or Path(executable).name not in ('chrome-headless-shell', 'Chromium', 'Google Chrome for Testing')):
        raise ValueError('仅支持独立 Chromium 或 Chrome for Testing')
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=executable)
        try:
            page = browser.new_page()
            page.goto(FUND_URL, wait_until='domcontentloaded', timeout=30000)
            page.locator('#redemption-list-date').wait_for()
            for i,day in enumerate(missing):
                try:
                    data = page.evaluate("""async day => {
                      const response = await fetch('/nfwebApi/trade/subAndRedempList', {
                        method:'POST', body:new URLSearchParams({fundCode:'515450',queryDate:day}),
                        signal:AbortSignal.timeout(20000)});
                      if (!response.ok) throw Error('清单读取失败');
                      return (await response.json()).data;
                    }""", day)
                    archive['baskets'][day] = parse_basket(data or {}, day)
                    atomic_json(BASKETS, archive)
                except Exception as exc:
                    print(day, type(exc).__name__, '清单未取得', flush=True)
                if not i % 10:
                    print(day, len(archive['baskets']), flush=True)
                page.wait_for_timeout(300)
        finally:
            browser.close()
    gaps = set(days) - set(archive['baskets'])
    if gaps:
        raise ValueError('缺失清单 ' + ', '.join(sorted(gaps)))


def calculate(days):
    sys.path.insert(0, str(ROOT.parent / 'tushare-data' / 'scripts'))
    from tushare_client import TushareClient, a_share_ts_code
    baskets = read_json(BASKETS)['baskets']
    client = TushareClient(extra_env_paths=(ROOT / '.env',), cache_ttl_seconds=86400 * 7)

    @lru_cache(maxsize=None)
    def lookup(code):
        return growth.statements(client, code, '2018-01-01')

    points = []
    for day in days:
        if day not in baskets:
            raise ValueError(f'{day} 未取得申赎清单')
        quantities = {a_share_ts_code(k): v for k,v in baskets[day].items()}
        if not 0 < len(quantities) <= 50 or not any(quantities.values()):
            raise ValueError(f'{day} 清单不完整')
        daily = client.call('daily_basic', trade_date=day, fields='ts_code,trade_date,close,dv_ttm')
        missing = {k for k,v in quantities.items() if v} - {r['ts_code'] for r in daily}
        if missing:
            print(day, '缺少收盘价', sorted(missing), flush=True)
            points.append({'date':day, 'error':'缺少同日收盘价'})
            continue
        point = growth.evaluate(day, quantities, daily, '南方基金', lookup)
        points.append(point)
        if len(points) % 10 == 1 or any(point[k]['coverage'] < 90 for k in ('profit','dividend')):
            print(day, len(points), lookup.cache_info().currsize,
                  [(point[k]['value'],round(point[k]['coverage'],2)) for k in ('profit','dividend')], flush=True)
    growth.merge_history(DATA, points)
    print('共',len(points),'个观测日')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--baskets', action='store_true')
    modes.add_argument('--calculate', action='store_true')
    parser.add_argument('--chromium')
    args = parser.parse_args()
    days = observation_days(read_json(DATA / '南方红利低波50ETF.json')['daily'])
    print(len(days), days[0], days[-1], flush=True)
    if args.baskets:
        download(days, args.chromium)
    else:
        calculate(days)


if __name__ == '__main__':
    main()
