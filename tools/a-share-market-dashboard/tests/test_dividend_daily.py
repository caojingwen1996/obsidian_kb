from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import Mock, patch
from urllib.request import urlopen

from scripts.dividend_basket_yield import BASKET_YIELD_FILENAME, read_saved_basket_yield
from scripts.dividend_daily import bounded_step, execute_step, run_daily, RELATIVE, ZONE, node_json
from scripts.local_proxy import create_server, read_dividend_dashboard, read_dividend_task_monitor
from scripts.dividend_daily import atomic_json
from tests.dividend_fixture import seed_dividend_vault


class DailyTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.now = datetime(2026, 11, 20, 9, tzinfo=ZONE)
        self.basket = {'instrumentId': '515450', 'date': '2026-11-19', 'value': 4.5, 'listedCount': 50,
                       'positiveCount': 49, 'source': '上海证券交易所'}
        self.step = Mock(side_effect=lambda name, *args, **kwargs: {'status': 'success', **self.basket} if name == 'basketYield'
                         else {'status': 'success', 'priceThrough': '2026-11-19'})
        self.node = Mock(side_effect=lambda args: {'trading': True} if args[0] == '--calendar' else {'priceThrough': '2026-11-19', 'signals': [], 'incomplete': False})

    @patch('scripts.dividend_daily.sleep')
    @patch('scripts.dividend_daily.subprocess.run')
    def test_wake_dns_retry_recovers_without_repeating_other_steps(self, run, sleep):
        failure = Mock(returncode=1, stderr='AKShare采集失败（URLError）：[Errno 8] nodename nor servname provided, or not known')
        success = Mock(returncode=0, stdout='{"status":"success","priceThrough":"2026-11-19"}')
        run.side_effect = [failure, success, success, success, success]
        result = run_daily(self.root, now=self.now, scheduled=True, node=self.node)
        self.assertEqual(result['status'], 'success')
        self.assertEqual(result['steps']['metrics']['dnsRetries'], 1)
        self.assertEqual([call.args[0][3] for call in run.call_args_list], ['metrics','metrics','prices','index','basketYield'])
        sleep.assert_called_once_with(5)

    @patch('scripts.dividend_daily.sleep')
    @patch('scripts.dividend_daily.subprocess.run')
    def test_dns_retries_are_bounded_and_other_failures_do_not_retry(self, run, sleep):
        run.return_value = Mock(returncode=1, stderr='Temporary failure in name resolution')
        with self.assertRaisesRegex(RuntimeError, 'name resolution'):
            bounded_step('metrics', self.root, self.now.isoformat())
        self.assertEqual(run.call_count, 4)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [5, 15, 45])
        run.reset_mock()
        sleep.reset_mock()
        run.return_value = Mock(returncode=1, stderr='Tushare API call failed')
        result = run_daily(self.root, now=self.now, scheduled=True, node=self.node)
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(run.call_count, 3)
        sleep.assert_not_called()
        self.assertIn('Tushare API call failed', result['error'])

    @patch('scripts.dividend_daily.sleep')
    @patch('scripts.dividend_daily.subprocess.run')
    def test_dns_backoff_shares_original_step_deadline(self, run, sleep):
        run.return_value = Mock(returncode=1, stderr='getaddrinfo failed')
        with patch('scripts.dividend_daily.monotonic', side_effect=[0, 0, 160, 165, 170]):
            with self.assertRaisesRegex(RuntimeError, 'getaddrinfo failed'):
                bounded_step('metrics', self.root, self.now.isoformat())
        self.assertEqual([call.kwargs['timeout'] for call in run.call_args_list], [180, 15])
        sleep.assert_called_once_with(5)

    def test_success_without_server_or_browser_and_same_day_no_repeat(self):
        result = run_daily(self.root, now=self.now, step=self.step, node=self.node)
        self.assertEqual(result['status'], 'success')
        self.assertEqual(self.step.call_count, 4)
        self.step.assert_called_with('basketYield', self.root, self.now.isoformat(timespec='seconds'), close_date='2026-11-19')
        self.assertTrue((self.root / RELATIVE / '策略信号.json').exists())
        self.assertTrue(run_daily(self.root, now=self.now, step=self.step, node=self.node)['alreadyRun'])
        self.assertEqual(self.step.call_count, 4)

    def test_updates_after_a_same_day_success_from_before_basket_was_added(self):
        atomic_json(self.root / RELATIVE / '状态.json', {'runDate': '2026-11-20', 'status': 'success', 'steps': {}})
        result = run_daily(self.root, now=self.now, scheduled=True, step=self.step, node=self.node)
        self.assertEqual(result['steps']['basketYield']['date'], '2026-11-19')

    def test_basket_step_persists_valid_result_and_preserves_it_when_provider_fails(self):
        stamp = self.now.isoformat(timespec='seconds')
        path = self.root / RELATIVE / BASKET_YIELD_FILENAME
        with patch('scripts.dividend_basket_yield.load_dividend_basket_yield', return_value=self.basket) as loader:
            result = execute_step('basketYield', self.root, stamp, close_date=self.basket['date'])
            self.assertEqual(result['value'], 4.5)
            loader.assert_called_once()
            self.assertEqual(loader.call_args.args[0], self.basket['date'])
            saved = read_saved_basket_yield(path, self.basket['date'])
            self.assertEqual(saved['value'], 4.5)
            self.assertIsNone(read_saved_basket_yield(path, '2026-11-20'))
            loader.side_effect = ValueError('个股数据缺失')
            with self.assertRaisesRegex(ValueError, '个股数据缺失'):
                execute_step('basketYield', self.root, stamp, close_date='2026-11-20')
            self.assertEqual(read_saved_basket_yield(path, self.basket['date']), saved)

    def test_basket_failure_keeps_other_daily_outputs(self):
        def step(name, *args, **kwargs):
            if name == 'basketYield':
                raise TimeoutError('股息率更新超时')
            return {'status': 'success', 'priceThrough': '2026-11-19'}
        result = run_daily(self.root, now=self.now, step=step, node=self.node)
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(result['steps']['basketYield']['date'], '2026-11-19')
        self.assertIn('股息率更新超时', result['error'])
        self.assertEqual(result['steps']['signals']['status'], 'success')

    def test_closed_day_and_before_nine_do_not_collect(self):
        early = self.now.replace(hour=8)
        self.assertEqual(run_daily(self.root, now=early, scheduled=True, step=self.step, node=self.node)['status'], 'pending')
        self.node.side_effect = lambda _: {'trading': False}
        self.assertEqual(run_daily(self.root, now=self.now, step=self.step, node=self.node)['status'], 'skipped')
        self.step.assert_not_called()

    def test_unknown_calendar_fails_instead_of_assuming_weekday_open(self):
        self.node.side_effect = ValueError('交易日历未覆盖')
        result = run_daily(self.root, now=self.now, step=self.step, node=self.node)
        self.assertEqual(result['status'], 'failed')
        self.assertIn('交易日历未覆盖', result['error'])
        self.step.assert_not_called()

    def test_price_failure_preserves_previous_signals_and_records_partial(self):
        path = self.root / RELATIVE / '策略信号.json'
        path.parent.mkdir(parents=True)
        path.write_text('{"old": true}', encoding='utf-8')
        def step(name, *_):
            if name == 'prices':
                raise TimeoutError('价格超时')
            return {'status': 'success'}
        collect = Mock(side_effect=step)
        result = run_daily(self.root, now=self.now, step=collect, node=self.node)
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(json.loads(path.read_text(encoding='utf-8')), {'old': True})
        self.assertIn('价格超时', result['error'])
        self.assertEqual(result['steps']['basketYield']['status'], 'failed')
        self.assertFalse(any(args[0] == 'basketYield' for args, _ in collect.call_args_list))

    def test_metric_failure_does_not_prevent_price_and_signal_updates(self):
        def step(name, *args, **kwargs):
            if name == 'metrics':
                raise ValueError('股息率2缺失')
            return {'status': 'success', 'priceThrough': '2026-11-19'}
        result = run_daily(self.root, now=self.now, step=step, node=self.node)
        self.assertEqual(result['steps']['signals']['status'], 'success')
        self.assertEqual(result['status'], 'partial')

    def test_actual_calendar_holiday_weekend_and_workday(self):
        for day, expected in [('2026-10-01', False), ('2026-11-21', False), ('2026-11-20', True)]:
            self.assertEqual(node_json(['--calendar', day])['trading'], expected)
        self.assertEqual(node_json(['--calendar', '2026-11-23'])['previousTradingDay'], '2026-11-20')
        self.assertEqual(node_json(['--calendar', '2026-10-08'])['previousTradingDay'], '2026-09-30')
        with self.assertRaisesRegex(RuntimeError, '交易日历尚未覆盖'):
            node_json(['--calendar', '2035-11-20'])

    def test_snapshot_reads_external_file_changes_without_provider_calls(self):
        dashboard, directory = seed_dividend_vault(self.root)
        path = self.root / 'tools/a-share-market-dashboard/data/红利信号/南方红利低波50ETF.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        for price in [1.2, 1.3]:
            path.write_text(json.dumps({'instrumentId': '515450', 'priceBasis': 'qfq', 'daily': [{'date': '2026-11-19', 'close': price}]}), encoding='utf-8')
            self.assertEqual(read_dividend_dashboard(self.root)['etf']['daily'][0]['close'], price)

    def test_basket_route_prefers_same_day_snapshot_and_preserves_manual_refresh(self):
        artifact = self.root / 'tools/a-share-market-dashboard/a-share-market-dashboard.html'
        atomic_json(self.root / RELATIVE / BASKET_YIELD_FILENAME, {**self.basket, 'schemaVersion': 1})
        with create_server(port=0, dashboard_path=artifact) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f'http://127.0.0.1:{server.server_address[1]}/api/dividend-basket-yield?date='

            def read(query):
                with urlopen(base + query, timeout=3) as response:
                    return json.load(response)

            try:
                with patch('scripts.local_proxy.load_dividend_basket_yield') as loader:
                    loader.side_effect = lambda day, _: {**self.basket, 'value': 4.7, 'date': day}
                    self.assertEqual(read('2026-11-19')['value'], 4.5)
                    loader.assert_not_called()
                    self.assertEqual(read('2026-11-19&refresh=1')['value'], 4.7)
                    self.assertEqual(read('2026-11-20')['date'], '2026-11-20')
                    self.assertEqual(loader.call_count, 2)
            finally:
                server.shutdown()
                thread.join(timeout=3)

    def test_monitor_uses_new_program_steps_and_preserves_old_receipts(self):
        seed_dividend_vault(self.root)
        result = run_daily(self.root, now=self.now, step=self.step, node=self.node)
        atomic_json(self.root / RELATIVE / '配置.json', {'enabled': True})
        atomic_json(self.root / RELATIVE / BASKET_YIELD_FILENAME, {**self.basket, 'schemaVersion': 1})
        payload = read_dividend_task_monitor(self.root)
        self.assertEqual(payload['schedule']['mode'], 'program')
        self.assertEqual(payload['schedule']['time'], '09:00')
        self.assertEqual(payload['current']['runDate'], result['runDate'])
        self.assertEqual(len(payload['validation']['checks']), 5)
        self.assertTrue(all(item['ok'] for item in payload['validation']['checks']))
        output = next(item for item in payload['validation']['artifacts'] if item['name'] == BASKET_YIELD_FILENAME)
        self.assertTrue(output['ok'])
        self.assertIn('2026-11-19', output['message'])
        self.assertEqual(len(payload['history']), 1)


if __name__ == '__main__':
    unittest.main()
