"""Panel-owned AKShare metrics, committed to the existing workbook and score files."""
from copy import deepcopy
from datetime import datetime, timedelta
from io import BytesIO
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from uuid import uuid4
from xml.sax.saxutils import escape
import zipfile
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

try:
    from .dividend_recalculation import column_name, commit_files, json_bytes, patch_workbook
except ImportError:
    from dividend_recalculation import column_name, commit_files, json_bytes, patch_workbook

METRICS_ZONE = ZoneInfo('Asia/Shanghai')
METRICS_DIRECTORY = Path('sources/automations/中证红利信号')
METRICS_SOURCES = '面板AKShare直连：中证指数 stock_zh_index_value_csindex(000922, 股息率2)；东方财富 bond_zh_us_rate(中国国债收益率10年)'


def validate_metrics(payload, today):
    if not isinstance(payload, dict) or payload.get('instrumentId') != '000922':
        raise ValueError('股息率标的必须为000922')
    for field, date_key, positive in [('dividendYield', 'indexDate', False), ('bondYield', 'bondDate', True)]:
        value, day = payload.get(field), payload.get(date_key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0 or (positive and value == 0):
            raise ValueError(f'{field}数据缺失或无效')
        if not isinstance(day, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day) or datetime.fromisoformat(day).date().isoformat() != day or day > today:
            raise ValueError(f'{date_key}日期无效或晚于今天')
    return payload


def collect_metrics(today=None, ak=None):
    """No substitute column is accepted for the explicitly requested 股息率2."""
    from concurrent.futures import ThreadPoolExecutor
    import pandas as pd
    if ak is None:
        import akshare as ak
    today = today or datetime.now(METRICS_ZONE).date().isoformat()
    def latest(frame, value_column):
        if frame.empty or '日期' not in frame or value_column not in frame:
            raise ValueError(f'AKShare缺少日期或{value_column}字段')
        dates = pd.to_datetime(frame['日期'], errors='coerce')
        eligible = frame.assign(_day=dates).loc[dates.notna() & (dates <= pd.Timestamp(today))].sort_values('_day')
        if eligible.empty:
            raise ValueError(f'{value_column}没有不晚于今天的数据')
        row = eligible.iloc[-1]
        value = float(row[value_column])
        if not math.isfinite(value):
            raise ValueError(f'{value_column}最新日期数据缺失')
        return value, row['_day'].date().isoformat()
    def index():
        frame = ak.stock_zh_index_value_csindex(symbol='000922')
        if '指数代码' in frame and any(str(code).split('.')[0].zfill(6) != '000922' for code in frame['指数代码']):
            raise ValueError('AKShare返回的指数代码不一致')
        return latest(frame, '股息率2')
    def bond():
        start = (datetime.fromisoformat(today) - timedelta(days=14)).strftime('%Y%m%d')
        return latest(ak.bond_zh_us_rate(start_date=start), '中国国债收益率10年')
    with ThreadPoolExecutor(max_workers=2) as pool:
        i, b = pool.submit(index), pool.submit(bond)
        dividend_yield, index_date = i.result()
        bond_yield, bond_date = b.result()
    return validate_metrics({'instrumentId': '000922', 'dividendYield': dividend_yield, 'bondYield': bond_yield,
                             'indexDate': index_date, 'bondDate': bond_date}, today)


def fetch_metrics_worker(root):
    python = Path(root) / '.work/zzhl-dividend-signal/.venv' / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if not python.is_file():
        raise RuntimeError('中证红利专用Python环境缺失，未更新Excel')
    try:
        result = subprocess.run([str(python), str(Path(__file__).resolve()), '--collect'], capture_output=True,
                                encoding='utf-8', timeout=45, check=False, env={**os.environ, 'TZ': 'Asia/Shanghai'})
    except subprocess.TimeoutExpired:
        raise RuntimeError('AKShare采集超过45秒，旧记录已保留') from None
    try:
        payload = json.loads(result.stdout)
    except (ValueError, TypeError):
        raise RuntimeError('专用Python采集失败，请检查AKShare、pandas、xlrd依赖') from None
    if result.returncode or payload.get('error'):
        raise RuntimeError(payload.get('error') or 'AKShare采集失败')
    return payload


def metrics_workbook(original, data, updates, run_date, version):
    """Preserve the native XLSX package; update a matching row or append one row."""
    headers, rows = data['rows'][0], data['rows'][2:]
    required = set(updates)
    if not required.issubset(headers):
        raise ValueError('现有Excel缺少双指标或评分字段，未改写工作簿')
    matched = [pos for pos, values in enumerate(rows, 2) if dict(zip(headers, values)).get('run_date__record_date') == run_date
               and dict(zip(headers, values)).get('strategy_version') == version]
    if len(matched) > 1:
        raise ValueError('Excel当天当前策略存在重复行，请先核对')
    if matched:
        row = data['rowNumbers'][matched[0]]
        old = dict(zip(headers, data['rows'][matched[0]]))
        if old.get('index_date__index_valuation_date') != updates['index_date__index_valuation_date']:
            updates = {**updates, **{key: None for key in ('ytd_return', 'ytd_max_drawdown') if key in headers}}
        return patch_workbook(original, {f'{column_name(headers.index(key) + 1)}{row}': value for key, value in updates.items()})
    row = max(data['rowNumbers']) + 1
    with zipfile.ZipFile(BytesIO(original)) as archive:
        xml = archive.read('xl/worksheets/sheet1.xml').decode('utf-8')
        template = re.findall(r'<row\b[^>]*\br="\d+"[^>]*>.*?</row>', xml, re.S)[-1]
        styles = {re.match(r'[A-Z]+', address)[0]: style for address, style in re.findall(r'<c\b[^>]*\br="([A-Z]+\d+)"[^>]*\bs="(\d+)"', template)}
        cells = []
        for index, header in enumerate(headers, 1):
            col, value = column_name(index), updates.get(header)
            style = f' s="{styles[col]}"' if col in styles else ''
            head = f'<c r="{col}{row}"{style}'
            cells.append(head + '/>' if value is None else head + ' t="inlineStr"><is><t xml:space="preserve">' + escape(value) + '</t></is></c>' if isinstance(value, str) else head + f' t="n"><v>{value}</v></c>')
        xml = xml.replace('</sheetData>', f'<row r="{row}">' + ''.join(cells) + '</row></sheetData>', 1)
        xml = re.sub(r'(<dimension\b[^>]*\bref="[^":]+:[A-Z]+)\d+("[^>]*/>)', rf'\g<1>{row}\2', xml, count=1)
        xml = re.sub(r'(<autoFilter\b[^>]*\bref="[^":]+:[A-Z]+)\d+("[^>]*/>)', rf'\g<1>{row}\2', xml, count=1)
        out = BytesIO()
        with zipfile.ZipFile(out, 'w') as target:
            for member in archive.infolist():
                target.writestr(member, xml.encode('utf-8') if member.filename == 'xl/worksheets/sheet1.xml' else archive.read(member.filename))
        return out.getvalue()


def prepare_metrics(data, originals, metrics, strategy, scoring, now):
    previous = json.loads(originals['评分记录.json'])
    if previous.get('schemaVersion') != 1 or not isinstance(previous.get('records'), list):
        raise ValueError('原评分记录格式无效，未覆盖原文件')
    today, stamp = now.date().isoformat(), now.isoformat(timespec='seconds')
    validate_metrics(metrics, today)
    old = previous.get('latest', {})
    for field, key in [('indexDate', 'index'), ('bondDate', 'bond')]:
        if metrics[field] < (old.get('dates', {}).get(key) or ''):
            raise ValueError(f'{field}早于已保存数据，拒绝用旧值覆盖')
    inputs = {'dividendYield': metrics['dividendYield'], 'bondYield': metrics['bondYield']}
    dates = {'index': metrics['indexDate'], 'bond': metrics['bondDate']}
    result = scoring.score_input(inputs, strategy, dates, kind='daily')
    raw = {'run_date': today, 'run_time': now.strftime('%H:%M:%S'), 'index_date': dates['index'], 'bond_date': dates['bond'],
           'akshare_dividend_yield_2': inputs['dividendYield'], 'bond_10y_yield': inputs['bondYield'],
           'spread': inputs['dividendYield'] - inputs['bondYield'], 'source_note': METRICS_SOURCES + '；各取最新可得日期；本次仅采集两项指标'}
    result.update(recordDate=today, raw=raw, collectedAt=stamp, trigger='dashboard', strategySnapshot=deepcopy(strategy))
    records = [record for record in previous['records'] if not (record.get('dates', {}).get('index') == dates['index'] and record.get('strategyVersion') == strategy['version'])]
    records.append(result)
    records.sort(key=lambda record: (record.get('dates', {}).get('index', ''), record.get('recordDate', '')))
    calendar = sorted(set(previous.get('tradingDates', [])) | {point['date'] for point in data['indexPoints']})
    result['confirmation'] = scoring.confirm_records(records, calendar, strategy.get('confirmationDays', 1))
    payload = {'schemaVersion': 1, 'strategy': strategy, 'latest': result, 'records': records, 'tradingDates': calendar}
    grade = result['grade']
    updates = {'run_date__record_date': today, 'index_date__index_valuation_date': dates['index'], 'bond_date__china_10y_yield_date': dates['bond'],
               'akshare_dividend_yield_2': inputs['dividendYield'], 'bond_10y_yield': inputs['bondYield'], 'spread': raw['spread'],
               'headline_signal': f"{grade} · {result['label']}", 'strategy_version': strategy['version'],
               'composite_score': result['score'], 'composite_grade': grade, 'score_lower': result['lower'], 'score_upper': result['upper'],
               'score_quality': '；'.join(result['quality']), 'confirmation_status': result['confirmation']['message']}
    for key, signal_key in [('absolute', 'absolute_signal'), ('ratio', 'spread_signal')]:
        component = result['components'][key]
        updates.update({signal_key: scoring.grade_for_score(component['score'], strategy), key + '_score': component['score'], key + '_contribution': component['contribution']})
    markdown = f'''# 中证红利最新股息率信号

- 运行时间：{today} {raw['run_time']}
- 更新方式：面板直接采集AKShare，已同步现有Excel
- 指数估值日期：{dates['index']}
- 10年国债收益率日期：{dates['bond']}
- 中证红利股息率口径：{inputs['dividendYield']}%
- 中国10年国债收益率：{inputs['bondYield']}%
- 指数股息率口径 - 10年国债收益率：{raw['spread']:.4f}%
- 绝对股息率触发：{updates['absolute_signal']}
- 相对债券收益率触发：{updates['spread_signal']}
- 综合结论：{grade} · {result['label']}
- 策略版本：{strategy['version']}
- 综合分：{result['score']:.4f}
- 数据质量：{'；'.join(result['quality'])}
- 连续确认：{result['confirmation']['message']}

## 来源与更新范围

- {METRICS_SOURCES}。
- 两项分别保留实际来源日期；数据日期可能早于采集日，缺项不填零。
- 当前仅采集股息率2与10年国债收益率。指数涨跌幅、年度收益及最大回撤不由本次采集更新；历史文件保留。
- 只有综合A级产生原评分体系买入提示；515450加仓计划另按RSI和下轨规则提示，买卖仍需手动确认。
'''
    return {'中证红利每日信号.xlsx': metrics_workbook(originals['中证红利每日信号.xlsx'], data, updates, today, strategy['version']),
            '评分记录.json': json_bytes(payload), '最新信号.md': markdown.encode('utf-8')}


def verify_metrics_workbook(content, headers, today, version, metrics):
    ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    with zipfile.ZipFile(BytesIO(content)) as archive:
        if archive.testzip():
            raise ValueError('Excel文件完整性检查失败')
        strings = [''.join(node.itertext()) for node in ET.fromstring(archive.read('xl/sharedStrings.xml'))] if 'xl/sharedStrings.xml' in archive.namelist() else []
        sheet = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
        current = []
        for row in sheet.findall('m:sheetData/m:row', ns):
            values = {}
            for cell in row.findall('m:c', ns):
                inline, value = cell.find('m:is', ns), cell.find('m:v', ns)
                text = ''.join(inline.itertext()) if inline is not None else value.text if value is not None else None
                col = re.match(r'[A-Z]+', cell.attrib['r'])[0]
                values[col] = strings[int(text)] if cell.get('t') == 's' else text
            record = {header: values.get(column_name(i + 1)) for i, header in enumerate(headers)}
            if record.get('run_date__record_date') == today and record.get('strategy_version') == version:
                current.append(record)
        if len(current) != 1:
            raise ValueError('Excel当天当前策略记录不唯一')
        row = current[0]
        if float(row['akshare_dividend_yield_2']) != metrics['dividendYield'] or float(row['bond_10y_yield']) != metrics['bondYield'] or row['index_date__index_valuation_date'] != metrics['indexDate'] or row['bond_date__china_10y_yield_date'] != metrics['bondDate']:
            raise ValueError('Excel数值或来源日期核验不一致')


class DividendMetrics:
    def __init__(self, root, store, scoring, read_data, loader=None, clock=None):
        self.root, self.store, self.scoring, self.read_data = Path(root), store, scoring, read_data
        self.loader = loader or (lambda: fetch_metrics_worker(self.root))
        self.clock = clock or (lambda: datetime.now(METRICS_ZONE))
        self.directory = self.root / METRICS_DIRECTORY
        self.status_path = self.directory / '面板采集状态.json'
        self.settings = self.root / store.SETTINGS_RELATIVE_PATH

    def status(self):
        try:
            return json.loads(self.status_path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return None

    def fingerprint(self):
        paths = [self.directory / name for name in ('中证红利每日信号.xlsx', '评分记录.json', '最新信号.md')] + [self.settings]
        return {path.name: [path.stat().st_mtime_ns, path.stat().st_size] if path.exists() else None for path in paths}

    def _status(self, status):
        temporary = self.status_path.with_name('.面板采集状态.' + uuid4().hex + '.tmp')
        try:
            temporary.write_bytes(json_bytes(status)); os.replace(temporary, self.status_path)
        finally:
            temporary.unlink(missing_ok=True)

    def refresh(self, force=False):
        with self.store.settings_lock(self.settings):
            now = self.clock().astimezone(METRICS_ZONE)
            last = self.status()
            if last and last.get('status') == 'success':
                age = (now - datetime.fromisoformat(last['checkedAt'])).total_seconds()
                if 0 <= age < (3 if force else 900) and last.get('recordDate') == now.date().isoformat() and last.get('files') == self.fingerprint():
                    return {**last, 'cacheHit': True}
            status = {'mode': 'panel', 'status': 'running', 'startedAt': now.isoformat(), 'recordDate': now.date().isoformat()}
            self._status(status)
            try:
                # Fix the file/strategy snapshot before network access; reject conflicting edits.
                settings_original = self.settings.read_bytes()
                strategy = self.store.read_settings(self.settings)['strategy']
                names = ['中证红利每日信号.xlsx', '评分记录.json', '最新信号.md']
                originals = {name: (self.directory / name).read_bytes() for name in names}
                data = self.read_data(self.root)
                metrics = self.loader()
                output = prepare_metrics(data, originals, metrics, strategy, self.scoring, now)
                unchanged = json.loads(originals['评分记录.json']).get('latest', {})
                same = unchanged.get('recordDate') == now.date().isoformat() and unchanged.get('strategyVersion') == strategy['version'] and unchanged.get('input') == {'dividendYield': metrics['dividendYield'], 'bondYield': metrics['bondYield']} and unchanged.get('dates') == {'index': metrics['indexDate'], 'bond': metrics['bondDate']}
                verify_metrics_workbook(output['中证红利每日信号.xlsx'], data['rows'][0], now.date().isoformat(), strategy['version'], metrics)
                if same:
                    try:
                        verify_metrics_workbook(originals['中证红利每日信号.xlsx'], data['rows'][0], now.date().isoformat(), strategy['version'], metrics)
                    except (ValueError, TypeError):
                        same = False
                for name, content in originals.items():
                    if (self.directory / name).read_bytes() != content:
                        raise ValueError('采集期间文件发生变化，未覆盖，请重试')
                if self.settings.read_bytes() != settings_original:
                    raise ValueError('采集期间策略参数发生变化，请重试')
                if not same:
                    backup = self.directory / '备份' / '面板双指标' / (now.strftime('%Y%m%d-%H%M%S-') + uuid4().hex[:8])
                    commit_files({self.directory / name: value for name, value in output.items()},
                                 {self.directory / name: value for name, value in originals.items()}, backup)
                verify_metrics_workbook((self.directory / '中证红利每日信号.xlsx').read_bytes(), data['rows'][0], now.date().isoformat(), strategy['version'], metrics)
                status.update(status='success', checkedAt=self.clock().isoformat(), metrics=metrics,
                              writtenFiles=[] if same else names, unchanged=same, files=self.fingerprint(), message='已核对现有Excel，数值未变化' if same else '已保存到现有Excel')
                self._status(status)
                return status
            except Exception as error:
                status.update(status='failed', checkedAt=self.clock().isoformat(), error=str(error))
                self._status(status)
                raise


if __name__ == '__main__' and sys.argv[1:] == ['--collect']:
    from contextlib import redirect_stdout
    import socket
    socket.setdefaulttimeout(12)
    try:
        with redirect_stdout(sys.stderr):
            collected = collect_metrics()
        print(json.dumps(collected, ensure_ascii=False, allow_nan=False))
    except Exception as exc:
        # Exception class and short message are enough; never print request headers or credentials.
        message = str(exc).split('https://')[0].split('http://')[0][:220]
        print(json.dumps({'error': f'AKShare采集失败（{type(exc).__name__}）：{message}'}, ensure_ascii=False))
        sys.exit(1)
