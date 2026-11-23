from copy import deepcopy
from datetime import datetime, timedelta
import importlib
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import zipfile

from scripts.dividend_metrics import DividendMetrics, collect_metrics, validate_metrics, METRICS_ZONE
from scripts.local_proxy import dividend_strategy_store, read_dividend_backtest_data, read_dividend_task_monitor, create_server
from tests.dividend_fixture import seed_dividend_vault


class MetricsTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.dashboard, self.directory = seed_dividend_vault(self.root)
        self.store = dividend_strategy_store()
        self.scoring = importlib.import_module(self.store.__package__ + '.scoring')
        self.settings = self.root / self.store.SETTINGS_RELATIVE_PATH
        config = self.scoring.load_default_strategy()
        config['thresholds']['A'] = 66
        self.store.save_settings(config, 0, self.settings)
        (self.directory / '评分记录.json').write_text(json.dumps({'schemaVersion': 1, 'records': [], 'tradingDates': []}), encoding='utf-8')
        self.now = datetime(2026, 1, 7, 9, tzinfo=METRICS_ZONE)
        self.metrics = {'instrumentId': '000922', 'dividendYield': 4.24, 'bondYield': 1.5755, 'indexDate': '2026-01-06', 'bondDate': '2026-01-07'}
        self.calls = 0
        def load():
            self.calls += 1
            return deepcopy(self.metrics)
        self.service = DividendMetrics(self.root, self.store, self.scoring, read_dividend_backtest_data, loader=load, clock=lambda: self.now)

    def files(self):
        return {name: (self.directory / name).read_bytes() for name in ['中证红利每日信号.xlsx', '评分记录.json', '最新信号.md']}

    def test_append_preserves_history_and_native_package_and_dates(self):
        before = self.files()
        old_rows = read_dividend_backtest_data(self.root)['rows']
        state = self.service.refresh()
        data = read_dividend_backtest_data(self.root)
        self.assertEqual(data['rows'][:-1], old_rows)
        row = dict(zip(data['rows'][0], data['rows'][-1]))
        self.assertEqual(row['run_date__record_date'], '2026-01-07')
        self.assertEqual(row['bond_date__china_10y_yield_date'], '2026-01-07')
        self.assertEqual(float(row['bond_10y_yield']), 1.5755)
        self.assertIsNone(row['ytd_return'])
        payload = json.loads(self.files()['评分记录.json'])
        self.assertIn('日期未对齐', payload['latest']['quality'])
        self.assertEqual(state['status'], 'success')
        with zipfile.ZipFile(BytesIO(before['中证红利每日信号.xlsx'])) as first, zipfile.ZipFile(self.directory / '中证红利每日信号.xlsx') as second:
            self.assertEqual(first.read('native-preserved.bin'), second.read('native-preserved.bin'))
            self.assertIn('A1:AE6', second.read('xl/worksheets/sheet1.xml').decode())
        backup = next((self.directory / '备份/面板双指标').iterdir())
        self.assertEqual((backup / '中证红利每日信号.xlsx').read_bytes(), before['中证红利每日信号.xlsx'])

    def test_repeat_same_day_updates_once_and_cache_avoids_network(self):
        self.service.refresh(); count = len(read_dividend_backtest_data(self.root)['rows'])
        self.assertTrue(self.service.refresh()['cacheHit']); self.assertEqual(self.calls, 1)
        self.now += timedelta(seconds=4); self.metrics['bondYield'] = 1.6
        self.service.refresh(force=True)
        self.assertEqual(len(read_dividend_backtest_data(self.root)['rows']), count)
        self.now += timedelta(seconds=4); before = self.files()
        self.assertTrue(self.service.refresh(force=True)['unchanged'])
        self.assertEqual(before, self.files())

    def test_new_day_keeps_previous_day_and_uses_new_record_date(self):
        self.service.refresh(); self.now += timedelta(days=1)
        self.service.refresh()
        rows = read_dividend_backtest_data(self.root)['rows']
        self.assertEqual(rows[-2][0], '2026-01-07'); self.assertEqual(rows[-1][0], '2026-01-08')

    def test_missing_or_invalid_metrics_leave_files_unchanged(self):
        for field, value in [('dividendYield', None), ('bondYield', 0), ('bondYield', float('nan')), ('indexDate', '2027-01-01'), ('instrumentId', '515450')]:
            before, original = self.files(), deepcopy(self.metrics)
            self.metrics[field] = value
            with self.assertRaises((ValueError, TypeError)):
                self.service.refresh(force=True)
            self.assertEqual(before, self.files()); self.metrics = original

    def test_failed_source_and_older_dates_leave_files_unchanged(self):
        self.service.refresh(); self.now += timedelta(minutes=20); before = self.files()
        self.metrics['bondDate'] = '2026-01-05'
        with self.assertRaisesRegex(ValueError, '早于'):
            self.service.refresh()
        self.assertEqual(before, self.files())
        self.service.loader = lambda: (_ for _ in ()).throw(RuntimeError('source unavailable'))
        with self.assertRaisesRegex(RuntimeError, 'unavailable'):
            self.service.refresh(force=True)
        self.assertEqual(self.service.status()['status'], 'failed'); self.assertEqual(before, self.files())

    def test_commit_failure_rolls_back_all_files(self):
        before = self.files()
        import scripts.dividend_recalculation as commits
        replace = commits.os.replace
        def fail(source, target):
            if Path(target).name == '评分记录.json' and str(source).endswith('.tmp'):
                raise OSError('write blocked')
            return replace(source, target)
        with patch.object(commits.os, 'replace', side_effect=fail):
            with self.assertRaisesRegex(OSError, 'write blocked'):
                self.service.refresh()
        self.assertEqual(before, self.files())

    def test_concurrent_refresh_serializes_to_one_collection(self):
        states, errors = [], []
        def run():
            try: states.append(self.service.refresh())
            except Exception as error: errors.append(error)
        threads = [Thread(target=run) for _ in range(2)]
        for thread in threads: thread.start()
        for thread in threads: thread.join()
        self.assertEqual(errors, []); self.assertEqual(len(states), 2); self.assertEqual(self.calls, 1)

    def test_exact_akshare_columns_and_independent_latest_dates(self):
        import pandas as pd
        class Ak:
            def stock_zh_index_value_csindex(self, symbol):
                return pd.DataFrame({'日期': ['2026-01-05', '2026-01-06'], '指数代码': ['000922'] * 2, '股息率2': [4.3, 4.24]})
            def bond_zh_us_rate(self, start_date):
                return pd.DataFrame({'日期': ['2026-01-06', '2026-01-07'], '中国国债收益率10年': [1.5892, 1.5755]})
        self.assertEqual(collect_metrics('2026-01-07', Ak()), self.metrics)
        class Wrong(Ak):
            def stock_zh_index_value_csindex(self, symbol):
                return pd.DataFrame({'日期': ['2026-01-06'], '股息率1': [9]})
        with self.assertRaisesRegex(ValueError, '股息率2'):
            collect_metrics('2026-01-07', Wrong())

    def test_refresh_api_requires_same_origin_and_fixed_body(self):
        server = create_server(port=0, dashboard_path=self.dashboard, dividend_metrics_loader=lambda: self.metrics)
        thread = Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            base = f'http://127.0.0.1:{server.server_address[1]}'
            def post(body, origin=base):
                request = Request(base + '/api/dividend-metrics/refresh', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'Origin': origin})
                with urlopen(request, timeout=5) as response: return json.load(response)
            with self.assertRaises(HTTPError) as error: post({'force': True}, 'https://example.com')
            self.assertEqual(error.exception.code, 403)
            with self.assertRaises(HTTPError) as error: post({'force': 'yes'})
            self.assertEqual(error.exception.code, 400)
            result = post({'force': True})
            self.assertEqual(result['metrics']['status'], 'success')
            self.assertEqual(result['view']['payload']['latest']['input']['bondYield'], 1.5755)
        finally:
            server.shutdown(); server.server_close(); thread.join()

    def test_monitor_labels_paused_only_when_automation_is_actually_paused(self):
        config = self.root / 'codex/automations/automation/automation.toml'
        config.parent.mkdir(parents=True)
        module = importlib.import_module(self.store.__package__ + '.run_monitor')
        fixture = {'current': {'status': 'overdue'}, 'schedule': {'time': '09:00'}, 'history': []}
        with patch.dict(os.environ, {'CODEX_HOME': str(self.root / 'codex')}), patch.object(module, 'monitor_payload', side_effect=lambda *args: deepcopy(fixture)):
            config.write_text('status = "PAUSED"\n', encoding='utf-8')
            result = read_dividend_task_monitor(self.root)
            self.assertEqual(result['current']['status'], 'paused')
            self.assertEqual(result['schedule']['mode'], 'panel')
            config.write_text('status = "ACTIVE"\n', encoding='utf-8')
            self.assertEqual(read_dividend_task_monitor(self.root)['current']['status'], 'overdue')


if __name__ == '__main__': unittest.main()
