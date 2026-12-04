"""Same-day ETF asset scale (shares x unit NAV) / CSI300 free-float market cap read from the webpage."""
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from threading import Lock
import time
from math import isfinite
try:
    from .broad_etf import BASIS as FLOW_BASIS, ASSETS_BASIS
    from .lixinger_web import read_page, parse_cap, PAGE_URL
except ImportError:
    from broad_etf import BASIS as FLOW_BASIS, ASSETS_BASIS
    from lixinger_web import read_page, parse_cap, PAGE_URL

BASIS = 'reference18_assets_csi300_web_free_float_v1'
CAP_BASIS = 'lixinger_web_csi300_free_float_cny_v1'
SEED = Path(__file__).resolve().parents[1] / 'data' / '资金面日报' / 'etf-ratio' / 'denominator-seed.json'
_LOCK = Lock()


def read_json(path, basis):
    try:
        result=json.loads(Path(path).read_text(encoding='utf-8'))
        if result.get('basis') == basis and isinstance(result.get('points'), list):
            return result
    except (OSError, ValueError, AttributeError):
        pass
    return {'basis':basis,'points':[]}


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)


def pair_ratios(flow, caps, end):
    by_date={p['date']:p for p in caps if p['date']<=end and finite(p.get('value')) and p['value']>0}
    points=[]
    seen=set()
    for p in sorted(flow.get('points',[]),key=lambda p:p['date']):
        day=date.fromisoformat(p['date']).isoformat()
        if day>end:continue
        if day in seen:raise ValueError('duplicate_flow_date')
        seen.add(day)
        assets=p.get('assets', {})
        valid=(flow.get('basis')==FLOW_BASIS and assets.get('basis')==ASSETS_BASIS and assets.get('complete') is True
               and assets.get('received')==18 and assets.get('expected')==18 and finite(assets.get('value')) and assets['value']>=0)
        cap=by_date.get(day)
        value=assets['value']*1e8/cap['value']*100 if valid and cap else None
        points.append({'date':day,'value':value,'assetsYi':assets.get('value') if valid else None,
                       'assetsReceived':assets.get('received',0), 'assetsExpected':18,
                       'capYi':cap['value']/1e8 if cap else None,
                       'approximate':bool(cap and cap.get('approximate')),
                       'source':cap.get('source') if cap else None,
                       'sourceUrl':cap.get('sourceUrl') if cap else None,
                       'reason':'18只ETF总资产数据不完整' if not valid else '缺少同日自由流通市值' if not cap else ''})
    return points


def ratio_snapshot(cache_dir, force=False, today=None, reader=None, seed_path=SEED):
    with _LOCK:
        today = today or datetime.now(timezone(timedelta(hours=8))).date()
        end = (today - timedelta(days=1)).isoformat()
        flow = read_json(Path(cache_dir) / 'broad-etf' / 'series.json', FLOW_BASIS)
        path = Path(cache_dir) / 'broad-etf-ratio' / 'denominator-web.json'
        saved = read_json(path, CAP_BASIS)
        # This source-only seed is a previously verified webpage observation, never float_mv.
        seed = read_json(seed_path, 'lixinger_csi300_ecmc_cny_v1')
        caps = {p['date']: p for p in seed['points'] if p.get('approximate') is True and p.get('sourceUrl') == PAGE_URL}
        caps.update({p['date']: p for p in saved['points']})
        days = [p['date'] for p in flow['points'] if p['date'] <= end]
        state, error = 'missing', '暂无ETF总资产数据，等待分子更新。'
        if days:
            ttl = 3600 if saved.get('status') == 'ok' else 60
            cached = (saved.get('cutoff') == end and saved.get('numeratorLatest') == max(days)
                      and time.time() - saved.get('lastAttemptEpoch', 0) < ttl)
            if force or not cached:
                try:
                    incoming = parse_cap((reader or read_page)(), today)
                    incoming['fetchedAt'] = datetime.now(timezone.utc).isoformat()
                    caps[incoming['date']] = incoming
                    saved.update(status='ok', fetchedAt=incoming['fetchedAt'],
                                 pageDate=incoming['date'], error='')
                except Exception as exc:
                    message = ('理杏仁网页需要会员登录；当前保留已保存的网页观测。'
                               if str(exc) == 'login_required' else
                               '理杏仁网页读取失败；当前保留已保存的网页观测，请稍后刷新。')
                    saved.update(status='stale', error=message)
                saved.update(lastAttemptEpoch=time.time(), cutoff=end, numeratorLatest=max(days))
            state, error = saved.get('status', 'missing'), saved.get('error', '')
        saved.update(points=sorted(caps.values(), key=lambda p: p['date'])[-600:])
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix('.tmp')
        temporary.write_text(json.dumps(saved, ensure_ascii=False, allow_nan=False), encoding='utf-8')
        temporary.replace(path)
        points = pair_ratios(flow, saved['points'], end)
        count = sum(p['value'] is not None for p in points)
        stale = flow.get('status') == 'stale' or state == 'stale'
        if flow.get('status') == 'stale':
            error += ' ETF数据刷新失败，分子沿用原日期旧数据。'
        if count < len(points):
            error += f' 尚有{len(points)-count}个交易日缺少完整总资产或同日自由流通市值，相关比率留空。'
        return {'basis': BASIS, 'points': points, 'unit': '%',
                'status': 'stale' if stale else 'ok' if count and count == len(points) and state == 'ok' else 'partial' if count else 'missing',
                'error': error.strip(), 'denominatorStatus': state, 'pairedCount': count, 'expectedCount': len(points),
                'fetchedAt': saved.get('fetchedAt'), 'pageDate': saved.get('pageDate'),
                'numeratorFetchedAt': flow.get('fetchedAt'),
                'source': '分子：Tushare 18只ETF当日份额×单位净值（基金规模）；分母：理杏仁网页沪深300自由流通市值',
                'sourceUrl': PAGE_URL, 'cutoff': end}
