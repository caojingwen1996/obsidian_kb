"""Dated single-name CDS spreads; never interpret settlement prices as spreads."""

from datetime import date, datetime
from io import BytesIO
import math
import json
import re
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

JSCC_URL = 'https://www.jpx.co.jp/jscc/toukei_cds.html'
ORACLE_URL = 'https://charts.allofthesewords.com/oracle-cds-data.json'
ORACLE_PAGE = 'https://charts.allofthesewords.com/oracle-cds.html'
COMPANY_SPECS = {
    'cds_SOFTBANK': ('JSCC · Markit 日终', JSCC_URL),
    'cds_ORACLE': ('All of These Words · DTCC成交整理', ORACLE_PAGE),
}


def request_pdf(url):
    if urlsplit(url).hostname != 'www.jpx.co.jp' or urlsplit(url).scheme != 'https':
        raise ValueError('invalid_jscc_document_url')
    with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=8) as response:
        content = response.read(8_000_001)
    if len(content) > 8_000_000 or not content.startswith(b'%PDF-'):
        raise ValueError('invalid_jscc_pdf')
    return content


def parse_softbank(text, today=None):
    today = today or date.today()
    if 'Markit JSCC Settlement Prices' not in text or 'Spread(bps)' not in text or '[Single Name]' not in text:
        raise ValueError('invalid_jscc_headers')
    observed = re.search(r'\b(\d{4}/\d{2}/\d{2})\b', text)
    day = datetime.strptime(observed[1], '%Y/%m/%d').date() if observed else None
    if day is None or day > today:
        raise ValueError('invalid_jscc_date')
    rows = re.findall(r'SoftBank Group Corp\.\s+(\d+)\s+(\d{2}/\d{2}/\d{4})\s+([\d.]+)\s+([\d.]+)\s+([+−-]?[\d.]+)', text.split('[Single Name]', 1)[1])
    eligible = []
    for coupon, maturity, price, spread, change in rows:
        maturity = datetime.strptime(maturity, '%m/%d/%Y').date()
        value, change = float(spread), float(change.replace('−', '-'))
        if 4.4 <= (maturity - day).days / 365.25 <= 5.6 and value > 0 and math.isfinite(value) and math.isfinite(change):
            eligible.append((maturity, value, change))
    if len(eligible) != 1:
        raise ValueError('ambiguous_or_missing_softbank_5y')
    maturity, value, change = eligible[0]
    return {'unit': 'bp', 'points': [{'date': day.isoformat(), 'value': value}],
            'basis': 'JSCC 日终清算利差 · 5年附近合约', 'entity': 'SoftBank Group Corp.',
            'maturity': maturity.isoformat(), 'reportedChangeBp': change,
            'reportedChangeDate': day.isoformat(), 'source': COMPANY_SPECS['cds_SOFTBANK'][0]}


def softbank_series(fetch, fetch_pdf=request_pdf, today=None):
    # Discover the dated document from the official index, rather than guessing a business date.
    links = re.findall(r'href=["\']([^"\']*Settlement_Prices_(\d{8})\.pdf)["\']', fetch(JSCC_URL))
    if not links:
        raise ValueError('missing_jscc_document')
    href, file_day = max(links, key=lambda item: item[1])
    url = urljoin(JSCC_URL, href)
    from pypdf import PdfReader
    reader = PdfReader(BytesIO(fetch_pdf(url)))
    result = parse_softbank('\n'.join(page.extract_text() or '' for page in reader.pages), today)
    if result['points'][-1]['date'].replace('-', '') != file_day:
        raise ValueError('jscc_document_date_mismatch')
    return {**result, 'sourceUrl': url, 'indexUrl': JSCC_URL}


def oracle_series(fetch, today=None):
    payload = json.loads(fetch(ORACLE_URL))
    meta = payload['meta']
    if (meta.get('schema') != 1 or meta.get('instrument') != 'oracle'
            or meta.get('ticker') != 'ORCL' or meta.get('units') != 'basis points'
            or 'five-year USD senior CDS trades' not in meta.get('source', '')):
        raise ValueError('invalid_oracle_trade_series')
    today = today or date.today()
    tape_day = date.fromisoformat(meta['tape_through'])
    if tape_day > today:
        raise ValueError('future_oracle_tape')
    points, counts = [], {}
    for row in payload['rows']:
        # Null spreads are gaps, even when a modeled spread or coupon is present.
        raw = row.get('reported_bp')
        if raw is None:
            continue
        day = date.fromisoformat(row['date'])
        value, count = float(raw), row.get('reported_n')
        if (isinstance(raw, bool) or not math.isfinite(value) or value <= 0
                or type(count) is not int or count < 1 or day > tape_day):
            raise ValueError('invalid_oracle_reported_trade')
        if day.isoformat() in counts:
            raise ValueError('duplicate_oracle_trade_date')
        points.append({'date': day.isoformat(), 'value': value})
        counts[day.isoformat()] = count
    points.sort(key=lambda point: point['date'])
    coverage = meta.get('field_coverage', {}).get('reported_bp', {})
    if (not points or coverage.get('as_of') != points[-1]['date']
            or coverage.get('latest_bp') != points[-1]['value']
            or coverage.get('observations') != len(points)):
        raise ValueError('inconsistent_oracle_trade_coverage')
    return {'unit': 'bp', 'points': points, 'source': COMPANY_SPECS['cds_ORACLE'][0],
            'sourceUrl': ORACLE_PAGE, 'indexUrl': 'https://pddata.dtcc.com/ppd/',
            'entity': 'Oracle Corporation', 'basis': '5Y USD · 成交利差日中位数（非日终报价）',
            'tradeCounts': counts, 'tapeThrough': tape_day.isoformat(),
            'upstreamCheckedAt': meta.get('checked_utc'), 'upstreamUrl': ORACLE_URL}


def company_adapters(fetch, today=None):
    return {'cds_SOFTBANK': [lambda: softbank_series(fetch, today=today)],
            'cds_ORACLE': [lambda: oracle_series(fetch, today)]}
