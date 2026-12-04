"""Read only the dated CSI300 free-float market cap shown on Lixinger's webpage."""
from datetime import date, datetime, timedelta, timezone
from math import isfinite
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import subprocess

PAGE_URL = 'https://www.lixinger.com/equity/index/detail/sh/000300/300/fundamental/valuation/pe-ttm'
CANONICAL_URL = 'https://www.lixinger.com/analytics/index/detail/sh/000300/300/fundamental/valuation/primary'
ROOT = Path(__file__).resolve().parents[1]


class WebReadError(ValueError):
    pass


def read_page():
    node = shutil.which('node')
    if not node:
        raise WebReadError('browser_unavailable')
    try:
        result = subprocess.run([node, str(ROOT / 'scripts' / 'lixinger_web.mjs')],
                                cwd=ROOT, capture_output=True, text=True, timeout=35)
        payload = json.loads(result.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise WebReadError('browser_read_failed') from None
    if result.returncode or payload.get('error'):
        raise WebReadError(payload.get('error', 'browser_read_failed'))
    if payload.get('url') not in (PAGE_URL, CANONICAL_URL) or not isinstance(payload.get('text'), str):
        raise WebReadError('unexpected_page')
    return payload


def parse_cap(payload, today):
    text = payload.get('text') if isinstance(payload, dict) else payload
    quote = payload.get('quote') if isinstance(payload, dict) else None
    if not isinstance(text, str) or not re.search(r'沪深\s*300\s*[（(]\s*000300(?:\.sh)?\s*[)）]', text, re.I):
        raise WebReadError('invalid_index')
    values = re.findall(r'自由流通市值\s*([\d,]+(?:\.\d+)?)\s*(万亿元|亿元|万元|元)', text)
    dates = re.findall(r'最后更新于\s*[:：]\s*(\d{4}-\d{2}-\d{2})', text)
    if len(set(values)) != 1 or len(set(dates)) > 1:
        raise WebReadError('missing_or_ambiguous_metric')
    number, unit = values[0]
    scale = {'万亿元': 1e12, '亿元': 1e8, '万元': 1e4, '元': 1}[unit]
    value = float(number.replace(',', '')) * scale
    approximate = True
    if isinstance(payload, dict):
        if not isinstance(quote, dict) or quote.get('stockCode') != '000300' or quote.get('name') != '沪深300':
            raise WebReadError('invalid_quote_identity')
        stamp = datetime.fromisoformat(str(quote.get('date', '')).replace('Z', '+00:00'))
        if stamp.tzinfo is None:
            raise WebReadError('missing_date_timezone')
        day = stamp.astimezone(timezone(timedelta(hours=8))).date()
        raw = quote.get('ecmc')
        if not isinstance(raw, (int, float)) or isinstance(raw, bool) or not isfinite(raw) or raw <= 0:
            raise WebReadError('invalid_cap')
        # Verify that the data loaded by the page rounds to its visible label.
        digits = len(number.split('.')[1]) if '.' in number else 0
        if abs(raw - value) > scale * 10**(-digits) / 2 + 1:
            raise WebReadError('display_quote_mismatch')
        if dates and date.fromisoformat(dates[0]) != day:
            raise WebReadError('display_date_mismatch')
        value, approximate = raw, False
    else:
        if len(set(dates)) != 1:
            raise WebReadError('missing_source_date')
        day = date.fromisoformat(dates[0])
    if day > today:
        raise WebReadError('future_page_date')
    if not 0 < value < float('inf'):
        raise WebReadError('invalid_cap')
    return {'date': day.isoformat(), 'value': value, 'approximate': approximate,
            'source': '理杏仁网页 · 自由流通市值', 'sourceUrl': CANONICAL_URL if quote else PAGE_URL,
            'displayValue': number + unit,
            'evidence': '沪深300（000300.sh）；页面自由流通市值' + number + unit + '；数据日期：' + day.isoformat(),
            'pageTextSha256': sha256(text.encode('utf-8')).hexdigest()}
