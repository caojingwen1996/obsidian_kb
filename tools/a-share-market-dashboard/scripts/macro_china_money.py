"""Chinese monthly monetary aggregates and the monetary authority balance sheet."""

from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import math
from pathlib import Path
import re
from urllib.parse import urljoin
from urllib.request import Request, urlopen

try:
    from .shared_market_data import TushareClient
except ImportError:
    from shared_market_data import TushareClient

from bs4 import BeautifulSoup

PBC = 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/index.html'
TUSHARE = 'https://tushare.pro/document/2?doc_id=242'
BALANCE = '货币当局资产负债表'
SUPPLY = '货币供应量'
# Row labels refer to the PBC's original tables. Amounts there are in RMB 100m.
LABELS = {'总资产': 'L01-06', '储备货币': 'L01-05', '政府存款': 'L06-05',
          '货币和准货币(M2)': 'L01-03', '货币(M1)': 'L01-07'}
M1_NOTE = '2025年1月启用新M1口径，2024年月值采用人行公布的可比口径回溯数。'


def _html(url):
    with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=9) as response:
        content = response.read(3_000_001)
    if len(content) > 3_000_000:
        raise ValueError('人行数据表超出大小限制')
    for encoding in ('utf-8-sig', 'gb18030'):
        try:
            return BeautifulSoup(content.decode(encoding), 'html.parser')
        except UnicodeDecodeError:
            continue
    raise ValueError('人行数据表编码无法识别')


def _month(value):
    match = re.fullmatch(r'(\d{4})[.]?(0[1-9]|1[0-2])', str(value).strip())
    if match:
        year, month = map(int, match.groups())
        return date(year, month, monthrange(year, month)[1])


def _number(value):
    try:
        number = float(str(value).strip().rstrip('%').replace(',', ''))
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _parse_table(soup, year, table):
    rows = [[cell.get_text(' ', strip=True) for cell in row.find_all('td', recursive=False)]
            for row in soup.find_all('tr')]
    if '亿元' not in soup.get_text(strip=True):
        raise ValueError('人行表格单位未识别')
    result, months = {}, []
    for cells in rows:
        first = next((cell for cell in cells if cell), '')
        if first.startswith('项目') or _month(first):
            dates = [_month(cell) for cell in cells]
            if not any(dates):
                continue
            # Month columns in these annual tables start at January in order.
            dates = [day for day in dates if day]
            if any(day.year != dates[0].year or day.month != i for i, day in enumerate(dates, 1)):
                raise ValueError('人行表格月份不连续')
            months = dates
            continue
        if not months:
            continue
        for i, cell in enumerate(cells):
            label = re.sub(r'\s+', '', cell).replace('（', '(').replace('）', ')')
            if not label:
                continue
            if months[0].year == year:
                key = next((key for name, key in LABELS.items() if label.startswith(name)), None)
            elif table == SUPPLY and year == 2025 and months[0].year == 2024:
                key = {'余额(亿元)': 'L01-07', '同比增速': 'L02-04'}.get(label)
            else:
                key = None
            if key and (key != 'L01-07' or months[0].year >= 2025 or year == 2025):
                target = result.setdefault(key, {})
                for day, value in zip(months, cells[i + 1:]):
                    n = _number(value)
                    if n is not None:
                        target[day] = n if key == 'L02-04' else round(n / 10000, 6)
            break
    required = ('L01-05', 'L01-06', 'L06-05') if table == BALANCE else ('L01-03',)
    if any(not result.get(key) for key in required):
        raise ValueError(f'人行《{table}》缺少预期行或数值')
    return result


def _year_indexes(as_of):
    result, year = {}, None
    for link in _html(PBC).find_all('a', href=True):
        label = link.get_text(strip=True)
        match = re.fullmatch(r'(\d{4})年统计数据', label)
        if match:
            year = int(match[1])
        elif year and as_of.year - 3 <= year <= as_of.year and label == '货币统计概览':
            result[year] = urljoin(PBC, link['href'])
    if not result:
        raise ValueError('未找到人行货币统计概览年表')
    return result


def _annual_tables(pair):
    year, index_url = pair
    documents = []
    try:
        index = _html(index_url)
    except (OSError, ValueError) as exc:
        return [(year, table, index_url, {}, type(exc).__name__) for table in (BALANCE, SUPPLY)]
    for table in (BALANCE, SUPPLY):
        url = index_url
        try:
            row = next((tr for tr in index.find_all('tr')
                        if tr.get_text(strip=True).startswith(table) and tr.find('a', href=True)), None)
            link = row.find('a', string=re.compile(r'^\s*htm\s*$', re.I)) if row else None
            if not link:
                raise ValueError('未找到统计表附件')
            url = urljoin(index_url, link['href'])
            documents.append((year, table, url, _parse_table(_html(url), year, table), None))
        except (OSError, ValueError) as exc:
            documents.append((year, table, url, {}, type(exc).__name__))
    return documents


def _published_growth(as_of):
    client = TushareClient(extra_env_paths=(Path(__file__).resolve().parents[1] / '.env',))
    frame = client.pro().cn_m(start_m=f'{as_of.year - 3}01', end_m=as_of.strftime('%Y%m'),
                              fields='month,m1_yoy,m2_yoy')
    values = {'L02-02': {}, 'L02-04': {}}
    for row in frame.to_dict('records'):
        day = _month(row['month'])
        if day is None:
            continue
        for code, field in (('L02-02', 'm2_yoy'), ('L02-04', 'm1_yoy')):
            v = _number(row.get(field))
            # Some 2024 cn_m rows still use the old M1 definition.
            if v is not None and (code != 'L02-04' or day.year >= 2025):
                values[code][day] = v
    if not any(values.values()):
        raise ValueError('接口未返回有效同比数据')
    return values


def _changes(levels):
    changes = {}
    for day, value in levels.items():
        previous = day.replace(day=1) - timedelta(days=1)
        if previous in levels:
            changes[day] = round(value - levels[previous], 6)
    return changes


def collect(as_of: date) -> dict:
    """Return observations by reference month end, using the latest published vintage."""
    series = {}
    for key in (*LABELS.values(), 'L02-02', 'L02-04', 'L02-05'):
        growth = key in ('L02-02', 'L02-04')
        table = SUPPLY if key in ('L01-03', 'L01-07') else BALANCE
        series[key] = {'unit': '%' if growth else '万亿元', 'frequency': 'monthly',
                       'source': '中国人民银行 / Tushare cn_m' if growth else '中国人民银行 · ' + table,
                       'url': TUSHARE if growth else PBC, 'points': {}, 'note': '观测日期为统计月末。'}
    for key in ('L01-07', 'L02-04'):
        series[key]['note'] += M1_NOTE
    series['L02-05']['note'] += '本月末储备货币余额减上月末余额。'
    with ThreadPoolExecutor(max_workers=5) as pool:
        growth = pool.submit(_published_growth, as_of)
        try:
            indexes = _year_indexes(as_of)
            for documents in pool.map(_annual_tables, sorted(indexes.items())):
                for year, table, url, values, error in documents:
                    if error:
                        affected = ('L01-05', 'L01-06', 'L02-05', 'L06-05') if table == BALANCE else ('L01-03', 'L01-07')
                        for key in affected:
                            series[key]['error'] = f'{year}年人行《{table}》读取失败（{error}）'
                    for key, points in values.items():
                        series[key]['points'].update(points)
                        series[key]['url'] = url
        except (OSError, ValueError) as exc:
            for key, item in series.items():
                if key not in ('L02-02', 'L02-04'):
                    item['error'] = f'人行统计目录读取失败（{type(exc).__name__}）'
        try:
            for key, points in growth.result().items():
                series[key]['points'].update(points)
                if points:
                    series[key]['url'] = TUSHARE
        except Exception as exc:
            # Do not surface provider exception text. It can include request credentials.
            for key in ('L02-02', 'L02-04'):
                series[key]['error'] = f'Tushare同比读取失败（{type(exc).__name__}）'
    reserve = series['L01-05']
    series['L02-05'].update(points=_changes(reserve['points']), url=reserve['url'])
    for item in series.values():
        item['points'] = [{'date': day.isoformat(), 'value': value}
                          for day, value in sorted(item['points'].items()) if day <= as_of]
        if not item['points']:
            item.setdefault('error', '该观测日之前没有已公布的可比数据')
    return series
