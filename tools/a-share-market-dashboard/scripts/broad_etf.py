"""Fixed reference basket: daily share change valued at traded VWAP."""
from datetime import datetime, timedelta, timezone
import json
from math import isfinite, fsum
from pathlib import Path
from threading import Lock
import time

try:
    from .shared_market_data import CN, market_data
except ImportError:
    from shared_market_data import CN, market_data
from tushare_etf_flow import estimate_day, by_code, positive

# Fixed user-supplied reference basket, not a rolling size ranking.
BASKET = (
    ('588000.SH', '华夏科创50ETF', '科创50'),
    ('159915.SZ', '易方达创业板ETF', '创业板'),
    ('588080.SH', '易方达科创50ETF', '科创50'),
    ('159949.SZ', '华安创业板50ETF', '创业板50'),
    ('510300.SH', '华泰柏瑞沪深300ETF', '沪深300'),
    ('510310.SH', '易方达沪深300ETF', '沪深300'),
    ('510330.SH', '华夏沪深300ETF', '沪深300'),
    ('159919.SZ', '嘉实沪深300ETF', '沪深300'),
    ('510500.SH', '南方中证500ETF', '中证500'),
    ('563360.SH', '华泰柏瑞中证A500ETF', '中证A500'),
    ('159352.SZ', '南方中证A500ETF', '中证A500'),
    ('159361.SZ', '易方达中证A500ETF', '中证A500'),
    ('159338.SZ', '国泰中证A500ETF', '中证A500'),
    ('512050.SH', '华夏中证A500ETF', '中证A500'),
    ('512100.SH', '南方中证1000ETF', '中证1000'),
    ('159845.SZ', '华夏中证1000ETF', '中证1000'),
    ('560010.SH', '广发中证1000ETF', '中证1000'),
    ('510050.SH', '华夏上证50ETF', '上证50'),
)
BASIS = 'reference18_share_change_vwap_v1'
ASSETS_BASIS = 'reference18_shares_unit_nav_assets_v1'
SOURCE = 'Tushare · fund_share + fund_daily；fund_nav核验折算异常'
REASONS = {'missing_share': '缺少相邻交易日份额', 'missing_nav_or_adjustment': '缺少净值或复权核验',
           'corporate_action_review': '分红／折算待核验', 'missing_price': '缺少当日成交均价',
           'invalid_price': '成交均价与当日高低价不符', 'ineligible': '上市信息缺失或当日不适用'}
CUMULATIVE_START = '2026-11-19'
CUMULATIVE_TARGET_YI = 4000
CUMULATIVE_BASIS = 'reference18_since_20261119_target4000_v1'
_LOCK = Lock()


def basket_day(day, previous, funds, shares, prior_shares, navs, prior_navs, quotes):
    codes = {item[0] for item in BASKET}
    checked = estimate_day(day, previous, [f for f in funds if f['ts_code'] in codes],
                           shares, prior_shares, navs, prior_navs)
    valid = {f['ts_code']: f for f in checked['funds']}
    excluded = {f['ts_code']: f['reason'] for f in checked['excluded']}
    current, prior = by_code(shares, day, 'trade_date'), by_code(prior_shares, previous, 'trade_date')
    current_navs = by_code(navs, day, 'nav_date')
    fund_info = {f['ts_code']: f for f in funds}
    rows = []
    for code, name, group in BASKET:
        quantity = positive(current.get(code, {}).get('fd_share'), zero=True)
        old_quantity = positive(prior.get(code, {}).get('fd_share'), zero=True)
        unit_nav = positive(current_navs.get(code, {}).get('unit_nav'))
        info = fund_info.get(code, {})
        listed, delisted = info.get('list_date'), info.get('delist_date')
        asset_reason = ('上市信息缺失或当日不适用' if not listed or listed > day or (delisted and delisted <= day)
                        else '缺少当日份额' if quantity is None
                        else '缺少当日单位净值' if unit_nav is None else '')
        assets_yi = quantity * unit_nav / 10000 if not asset_reason else None
        quote = quotes.get((code, day), {})
        amount, volume = positive(quote.get('amount')), positive(quote.get('vol'))
        # fund_daily: thousand CNY / lots of 100 shares => CNY per share.
        average = amount * 10 / volume if amount and volume else None
        low, high = positive(quote.get('low')), positive(quote.get('high'))
        reason = excluded.get(code, 'ineligible') if code not in valid else None
        if reason is None and average is None:
            reason = 'missing_price'
        if reason is None and (low is None or high is None or not low - .002 <= average <= high + .002):
            reason = 'invalid_price'
        delta = quantity - old_quantity if quantity is not None and old_quantity is not None else None
        rows.append({'code': code, 'name': name, 'group': group,
                     'sharesYi': quantity / 10000 if quantity is not None else None,
                     'previousSharesYi': old_quantity / 10000 if old_quantity is not None else None,
                     'changeYi': delta / 10000 if delta is not None else None,
                     'average': average, 'value': delta * average / 10000 if reason is None else None,
                     'reason': REASONS.get(reason, ''),
                     'unitNav': unit_nav, 'assetsYi': assets_yi, 'assetsReason': asset_reason})
    values = [r['value'] for r in rows if r['value'] is not None]
    complete = len(values) == len(BASKET)
    groups = []
    for group in dict.fromkeys(r['group'] for r in rows):
        members = [r for r in rows if r['group'] == group]
        amounts = [r['value'] for r in members if r['value'] is not None]
        groups.append({'name': group, 'value': sum(amounts) if len(amounts) == len(members) else None,
                       'received': len(amounts), 'expected': len(members)})
    asset_values = [r['assetsYi'] for r in rows if r['assetsYi'] is not None]
    assets = {'basis': ASSETS_BASIS, 'value': fsum(asset_values) if len(asset_values) == len(BASKET) else None,
              'received': len(asset_values), 'expected': len(BASKET), 'complete': len(asset_values) == len(BASKET)}
    return {'date': day, 'previousDate': previous, 'assets': assets, 'value': sum(values) if complete else None,
            'partialValue': sum(values) if values else None, 'complete': complete,
            'received': len(values), 'expected': len(BASKET), 'funds': rows, 'groups': groups}


def collect_basket(client, start, end, force=False):
    calendars = []
    for exchange in ('SSE', 'SZSE'):
        rows = client.call('trade_cal', exchange=exchange, start_date=start, end_date=end, use_cache=not force)
        calendars.append({r['cal_date']: r['pretrade_date'] for r in rows if r.get('is_open') == 1})
    if not calendars[0] or calendars[0] != calendars[1]:
        raise ValueError('invalid_calendar')
    for day, previous in calendars[0].items():
        if not start <= day <= end or not previous or previous >= day:
            raise ValueError('invalid_calendar_date')
    funds = client.call('fund_basic', use_cache=True)
    quotes = {}
    for code, _, _ in BASKET:
        try:
            rows = client.history('fund_daily', start, end, ts_code=code, use_cache=not force)
            for row in rows:
                if row.get('ts_code') != code or not start <= row['trade_date'] <= end:
                    raise ValueError('invalid_quote_identity')
                key = (code, row['trade_date'])
                if key in quotes:
                    raise ValueError('duplicate_quote')
                quotes[key] = row
        except Exception:
            # One unavailable ETF must not discard the other 17 observations.
            quotes = {key: value for key, value in quotes.items() if key[0] != code}
    snapshots = {}
    def snapshot(day):
        if day not in snapshots:
            shares = []
            for market in ('SH', 'SZ'):
                batch = client.call('fund_share', trade_date=day, market=market, use_cache=not force)
                if len(batch) >= 2000:
                    raise ValueError('share_response_truncated')
                shares.extend(batch)
            navs = client.call('fund_nav', nav_date=day, use_cache=not force)
            snapshots[day] = shares, navs
        return snapshots[day]
    result = []
    for day, previous in sorted(calendars[0].items()):
        shares, navs = snapshot(day)
        prior, old_navs = snapshot(previous)
        result.append(basket_day(day, previous, funds, shares, prior, navs, old_navs, quotes))
    return result


def update_cumulative(snapshot, end):
    """Keep signed daily totals independently of the rolling 260-day detail window."""
    history = snapshot.get('cumulativePoints', []) if snapshot.get('cumulativeBasis') == CUMULATIVE_BASIS else []
    rows = {p['date']: p for p in history}
    for p in snapshot.get('points', []):
        if CUMULATIVE_START <= p['date'] <= end:
            rows[p['date']] = {key: p.get(key) for key in
                              ('date', 'previousDate', 'value', 'complete', 'received', 'expected')}
    points = sorted((p for p in rows.values() if CUMULATIVE_START <= p['date'] <= end), key=lambda p: p['date'])
    reason = ''
    if not points or points[0]['date'] != CUMULATIVE_START:
        reason = '缺少2026-11-19起点数据，累计待补齐。'
    elif any(p.get('complete') is not True or p.get('received') != 18 or p.get('expected') != 18
             or not isinstance(p.get('value'), (int, float)) or isinstance(p['value'], bool)
             or not isfinite(p['value']) for p in points):
        reason = '区间内存在不完整的18只ETF合计，累计待补齐。'
    elif any(p.get('previousDate') != prior['date'] for prior, p in zip(points, points[1:])):
        reason = '区间内缺少交易日数据，累计待补齐。'
    total = fsum(p['value'] for p in points) if not reason else None
    snapshot.update(cumulativeBasis=CUMULATIVE_BASIS, cumulativePoints=points,
                    cumulative={'startDate': CUMULATIVE_START, 'throughDate': points[-1]['date'] if points else None,
                                'targetYi': CUMULATIVE_TARGET_YI, 'netInflowYi': total,
                                'ratioPct': total / CUMULATIVE_TARGET_YI * 100 if total is not None else None,
                                'complete': not reason, 'days': len(points), 'reason': reason})


def broad_etf_snapshot(cache_dir, force=False, today=None, client=None):
    with _LOCK:
        path = Path(cache_dir) / 'broad-etf' / 'series.json'
        cached = {'basis': BASIS, 'source': SOURCE, 'unit': '亿元', 'points': [], 'status': 'missing'}
        try:
            saved = json.loads(path.read_text(encoding='utf-8'))
            if saved.get('basis') == BASIS:
                cached = saved
        except (OSError, ValueError):
            pass
        end = ((today or datetime.now(CN).date()) - timedelta(days=1)).isoformat()
        update_cumulative(cached, end)
        ttl = 3600 if cached.get('status') == 'ok' else 60
        if not force and cached.get('assetsBasis') == ASSETS_BASIS and cached.get('requestedEnd') == end and time.time() - cached.get('lastAttemptEpoch', 0) < ttl:
            return {**cached, 'cached': True}
        try:
            start = (datetime.fromisoformat(end).date() - timedelta(days=7)).isoformat()
            points = collect_basket(client or market_data().client, start, end, force)
            if not any(p['received'] for p in points):
                raise ValueError('no_usable_observations')
            history = {p['date']: p for p in cached['points']}
            history.update({p['date']: p for p in points})
            cached.update(points=sorted(history.values(), key=lambda p:p['date'])[-260:], assetsBasis=ASSETS_BASIS,
                          status='ok' if points[-1]['complete'] else 'partial', error='',
                          fetchedAt=datetime.now(timezone.utc).isoformat(), cached=False)
        except Exception as error:
            cached.update(status='stale' if cached['points'] else 'missing',
                          error=f'头部宽基ETF读取失败（{type(error).__name__}）；请稍后刷新。', cached=bool(cached['points']))
        update_cumulative(cached, end)
        cached.update(lastAttemptEpoch=time.time(), requestedEnd=end)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix('.tmp')
        temporary.write_text(json.dumps(cached, ensure_ascii=False, allow_nan=False), encoding='utf-8')
        temporary.replace(path)
        return cached
