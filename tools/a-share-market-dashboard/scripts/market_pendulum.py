"""Annual US sentiment inputs. Keep vintages append-only, including raw composite legs."""
import io
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'data/市场总览/market-pendulum.json'
NY = ZoneInfo('America/New_York')
FIRST_OBSERVATION_YEAR = 1999 - 15  # First displayed year needs the preceding 15 years.
URLS = {
    'cape': 'https://shillerdata.com/',
    'erp': 'https://pages.stern.nyu.edu/adamodar/New_Home_Page/datafile/histimpl.html',
    'BAA': 'https://fred.stlouisfed.org/data/BAA.txt',
    'AAA': 'https://fred.stlouisfed.org/data/AAA.txt',
    'household': 'https://fred.stlouisfed.org/data/BOGZ1FL153064486Q.txt',
    'debit': 'https://www.finra.org/sites/default/files/2021-03/margin-statistics.xlsx',
    'cap': 'https://api.worldbank.org/v2/country/USA/indicator/CM.MKT.LCAP.CD?format=json&per_page=100',
    'ipo': 'https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf',
}
# Ordered components define both the operation and source lineage.
FIELDS = [
    ('P01', 'Shiller · CAPE', 'MULTIPLE', '-12', ('cape',)),
    ('P02', 'Damodaran · Implied ERP (FCFE)', 'PERCENT', '', ('erp',)),
    ('P03', 'FRED · BAA − AAA', 'PERCENTAGE_POINT', '-12', ('BAA', 'AAA')),
    ('P04', 'FRED · BOGZ1FL153064486Q', 'PERCENT', '-Q4', ('household',)),
    ('P05', 'FINRA · Debit Balances / 世界银行 · CM.MKT.LCAP.CD (USA)', 'PERCENT', '-12', ('debit', 'cap')),
    ('P06', 'Jay Ritter · IPO Statistics, Table 9 · EPS < 0', 'PERCENT', '', ('ipo',)),
]


def fetch(url):
    return subprocess.run(['curl', '-q', '--fail', '--location', '--silent', '--proto', '=https',
                           '--max-time', '25', '--max-filesize', '16000000', url],
                          check=True, capture_output=True, timeout=30).stdout


def parse_cape(raw):
    import xlrd
    sheet = xlrd.open_workbook(file_contents=raw).sheet_by_name('Data')
    header = next(i for i in range(20) if 'CAPE' in sheet.row_values(i) and sheet.cell_value(i, 0) == 'Date')
    col = sheet.row_values(header).index('CAPE')
    # Shiller's last row can use a single day's close. Require a later monthly row.
    last_year = max(int(v) for v in sheet.col_values(0, header+1) if isinstance(v, float))
    return {int(row[0]): str(row[col]) for row in (sheet.row_values(i) for i in range(header+1, sheet.nrows))
            if isinstance(row[0], float) and row[0] < last_year and str(row[0]).endswith('.12') and isinstance(row[col], float)}


def parse_erp(raw):
    from bs4 import BeautifulSoup
    rows = [[' '.join(c.get_text(' ', strip=True).split()) for c in row.select('td,th')]
            for row in BeautifulSoup(raw, 'html.parser').select('table tr')]
    col = next(row.index('Implied ERP (FCFE)') for row in rows if 'Implied ERP (FCFE)' in row)
    return {int(r[0]): r[col][:-1] for r in rows if len(r) > col and re.fullmatch(r'\d{4}', r[0]) and r[col].endswith('%')}


def parse_fred(raw, code):
    text = raw.decode('utf8')
    if f'<td>{code}</td>' not in text or '<td>Percent</td>' not in text:
        raise ValueError('FRED series or unit changed')
    # FRED serves a pipe-separated block for long series and a table for shorter ones.
    rows = re.findall(r'(\d{4})-(\d{2})-01(?:\||</th>\s*<td[^>]*>)\s*(-?\d+(?:\.\d+)?)', text)
    month = '10' if code == 'BOGZ1FL153064486Q' else '12'
    return {int(year): value for year, m, value in rows if m == month}


def parse_debit(raw):
    import openpyxl
    book = openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
    try:
        rows = iter(book.active.values)
        col = next(rows).index("Debit Balances in Customers' Securities Margin Accounts")
        return {int(row[0][:4]): str(row[col]) for row in rows
                if re.fullmatch(r'\d{4}-12', str(row[0])) and row[col] is not None}
    finally:
        book.close()


def parse_cap(raw):
    _, rows = json.loads(raw, parse_float=Decimal)
    return {int(r['date']): str(r['value']) for r in rows if r['countryiso3code'] == 'USA'
            and r['indicator']['id'] == 'CM.MKT.LCAP.CD' and r['value'] is not None}


def ipo_rows(pages):
    for text in pages:
        if re.search(r'^\s*Table 9\b', text) and 'Fraction of IPOs with Negative Earnings' in text:
            # Even after New Year an old PDF can still contain the previous year's interim row.
            edition = re.search(r'Table 9\s*\(updated [^)]+?([12]\d{3})\)', text)
            if not edition:
                raise ValueError('Table 9 edition missing')
            table = next(pages)
            if not re.search(r'Tech Stocks\s+IPOs with EPS\s*<\s*0', table):
                raise ValueError('Table 9 columns changed')
            # The following lines must be single calendar years, never aggregate ranges or YTD.
            return {int(y): v for y, v in re.findall(
                r'^\s*(\d{4})[ \t]+[\d, \t]+[ \t]+[\d.]+%[ \t]+([\d.]+)%[ \t]+-?[\d.]+%[ \t]+-?[\d.]+%[ \t]*$', table, re.M) if int(y) < int(edition[1])}
    raise ValueError('Ritter Table 9 missing')


def parse_ipo(raw):
    sys.path.append(str(ROOT / 'vendor/python'))
    from pypdf import PdfReader
    return ipo_rows(page.extract_text(extraction_mode='layout') for page in PdfReader(io.BytesIO(raw)).pages)


def read_series(name):
    url = URLS[name]
    raw = fetch(url)
    if name == 'cape':
        from bs4 import BeautifulSoup
        link = next(a['href'] for a in BeautifulSoup(raw, 'html.parser').select('a[href]')
                    if urlsplit(a['href']).path.endswith('/ie_data.xls'))
        url = urljoin(url, link)
        if urlsplit(url).hostname != 'img1.wsimg.com':
            raise ValueError('Unexpected Shiller file host')
        raw = fetch(url)
        return parse_cape(raw)
    if name in ('BAA', 'AAA', 'household'):
        return parse_fred(raw, 'BOGZ1FL153064486Q' if name == 'household' else name)
    return {'erp': parse_erp, 'debit': parse_debit, 'cap': parse_cap, 'ipo': parse_ipo}[name](raw)


def standard_value(indicator, parts):
    values = [Decimal(p['value']) for p in parts]
    if not all(v.is_finite() for v in values):
        raise ValueError('Non-finite observation')
    if indicator == 'P03':
        value = values[0] - values[1]
    elif indicator == 'P05':
        if values[0] < 0 or values[1] <= 0:
            raise ValueError('Invalid margin components')
        value = values[0] * 100000000 / values[1]
    else:
        value = values[0]
    return format(value.quantize(Decimal('0.00000001'), rounding=ROUND_HALF_UP), 'f')


def update_snapshot(old, series, now, errors):
    stamp = now.isoformat(timespec='milliseconds')
    end = now.astimezone(NY).year - 1
    observations = list(old.get('observations', []))
    latest = {(r['indicatorId'], r['year']): r for r in observations}
    for indicator, source, unit, suffix, keys in FIELDS:
        if any(k not in series for k in keys):
            continue
        for year in range(FIRST_OBSERVATION_YEAR, end+1):
            prev = latest.get((indicator, year))
            prior = {p['key']: p for p in prev['components']} if prev else {}
            parts = []
            for k in keys:
                value = series[k].get(year)
                if value is None:
                    continue
                part = prior.get(k)
                if not part or part['value'] != value:
                    part = dict(key=k, value=value, availableAt=stamp, sourceRef=URLS[k],
                                unit={'debit': 'MILLION_USD', 'cap': 'USD', 'cape': 'MULTIPLE'}.get(k, 'PERCENT'),
                                sourcePeriod=str(year) + ('' if k == 'cap' else suffix))
                parts.append(part)
            if len(parts) != len(keys):
                if prev:
                    errors.append(f'{indicator} {year} 来源缺行，保留缓存')
                continue
            if prev and prev['components'] == parts:
                continue
            try:
                value = standard_value(indicator, parts)
            except (ValueError, ArithmeticError):
                value = None
            observations.append(dict(indicatorId=indicator, year=year, value=value, unit=unit,
                source=source, sourcePeriod=str(year)+suffix, availableAt=stamp, availabilityBasis='FIRST_SEEN',
                revision=prev['revision']+1 if prev else 1, sourceRef=' | '.join(URLS[k] for k in keys),
                components=parts, revisionReason='来源修订' if prev else '首次采集'))
    return dict(checkedAt=stamp, observations=observations, errors=errors)


def refresh():
    old = json.loads(TARGET.read_text(encoding='utf8')) if TARGET.exists() else {}
    series, errors = {}, []
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {k: pool.submit(read_series, k) for k in URLS}
        for key, job in jobs.items():
            try:
                values = job.result()
                if not values:
                    raise ValueError('Missing annual rows')
                series[key] = values
            except Exception as exc:
                errors.append(f'{key} 采集失败（{type(exc).__name__}）')
    result = update_snapshot(old, series, datetime.now(timezone.utc), errors)
    if not result['observations']:
        raise ValueError('No observations available')
    with NamedTemporaryFile('w', encoding='utf8', dir=TARGET.parent, delete=False) as temp:
        json.dump(result, temp, ensure_ascii=False, indent=2)
        temp.write('\n')
    os.replace(temp.name, TARGET)
    print(len(result['observations']), 'observations', errors)


if __name__ == '__main__':
    refresh()
