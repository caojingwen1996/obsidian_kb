"""Bounded, credential-safe dashboard adapter for the shared calendar service."""
from calendar import monthrange
from datetime import date
from pathlib import Path
from threading import Lock
from time import monotonic, time, sleep
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
_LOCK = Lock()
_CACHE = {}


class CalendarRateLimiter:
    """Persist the account's 20/min calendar budget across worker invocations.

    The parent adapter lock serializes workers, including both dashboard ports.
    """
    def __init__(self, path=None):
        self.path = Path(path or ROOT.parent / 'tushare-data' / '.cache' / 'dashboard-calendar-rate.json')

    def wait(self):
        try:
            calls = json.loads(self.path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            calls = []
        calls = [t for t in (calls if isinstance(calls, list) else []) if isinstance(t, (int, float)) and time() - 61 < t <= time()]
        if len(calls) >= 20:
            sleep(max(0, 61 - (time() - calls[-20])))
        calls = [t for t in calls if time() - 61 < t]
        calls.append(time())
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(calls), encoding='utf-8')


def calendar_bounds(month):
    if not isinstance(month, str) or not re.fullmatch(r'\d{4}-\d{2}', month):
        raise ValueError('invalid month')
    year, number = map(int, month.split('-'))
    start = date(year, number, 1)
    return start.isoformat(), date(year, number, monthrange(year, number)[1]).isoformat()


def economic_calendar(month, country=None):
    calendar_bounds(month)
    if country is not None and (not isinstance(country, str) or not country.strip() or len(country) > 40):
        raise ValueError('invalid country')
    key = (month, country)
    with _LOCK:
        cached = _CACHE.get(key)
        if cached and monotonic() - cached[0] < 300:
            return {**cached[1], 'cache_hit': True}
        try:
            run = subprocess.run([sys.executable, str(Path(__file__).resolve()), month, country or ''],
                                 capture_output=True, text=True, timeout=150, check=True)
            result = json.loads(run.stdout)
            if not isinstance(result, dict) or result.get('dataset') != 'eco_cal' or not isinstance(result.get('rows'), list):
                raise ValueError('invalid upstream payload')
        except (subprocess.SubprocessError, ValueError, OSError):
            raise RuntimeError('财经日历读取失败，请稍后重试；原有本地事项仍可查看。') from None
        if len(_CACHE) >= 6:
            _CACHE.pop(next(iter(_CACHE)))
        _CACHE[key] = (monotonic(), result)
        return {**result, 'cache_hit': False}


def main():
    sys.path.insert(0, str(ROOT.parent / 'tushare-data' / 'scripts'))
    from tushare_client import TushareClient
    from tushare_calendar import get_economic_calendar
    start, end = calendar_bounds(sys.argv[1])
    client = TushareClient(extra_env_paths=[ROOT / '.env'], retries=0,
                           rate_limiter=CalendarRateLimiter())
    result = get_economic_calendar(client, start_date=start, end_date=end,
                                   country=sys.argv[2] or None)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Calendar query failed', file=sys.stderr)
        sys.exit(1)
