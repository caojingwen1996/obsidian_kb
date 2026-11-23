from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock

from scripts.dividend_daily import run_daily, RELATIVE, ZONE, node_json
from scripts.local_proxy import read_dividend_dashboard, read_dividend_task_monitor
from scripts.dividend_daily import atomic_json
from tests.dividend_fixture import seed_dividend_vault


class DailyTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.now = datetime(2026, 11, 20, 9, tzinfo=ZONE)
        self.step = Mock(return_value={'status': 'success', 'priceThrough': '2026-11-19'})
        self.node = Mock(side_effect=lambda args: {'trading': True} if args[0] == '--calendar' else {'priceThrough': '2026-11-19', 'signals': [], 'incomplete': False})

    def test_success_without_server_or_browser_and_same_day_no_repeat(self):
        result = run_daily(self.root, now=self.now, step=self.step, node=self.node)
        self.assertEqual(result['status'], 'success')
        self.assertEqual(self.step.call_count, 3)
        self.assertTrue((self.root / RELATIVE / '策略信号.json').exists())
        self.assertTrue(run_daily(self.root, now=self.now, step=self.step, node=self.node)['alreadyRun'])
        self.assertEqual(self.step.call_count, 3)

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
        result = run_daily(self.root, now=self.now, step=step, node=self.node)
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(json.loads(path.read_text(encoding='utf-8')), {'old': True})
        self.assertIn('价格超时', result['error'])

    def test_metric_failure_does_not_prevent_price_and_signal_updates(self):
        def step(name, *_):
            if name == 'metrics':
                raise ValueError('股息率2缺失')
            return {'status': 'success'}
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

    def test_monitor_uses_new_program_steps_and_preserves_old_receipts(self):
        seed_dividend_vault(self.root)
        result = run_daily(self.root, now=self.now, step=self.step, node=self.node)
        atomic_json(self.root / RELATIVE / '配置.json', {'enabled': True})
        payload = read_dividend_task_monitor(self.root)
        self.assertEqual(payload['schedule']['mode'], 'program')
        self.assertEqual(payload['schedule']['time'], '09:00')
        self.assertEqual(payload['current']['runDate'], result['runDate'])
        self.assertEqual(len(payload['validation']['checks']), 4)
        self.assertTrue(all(item['ok'] for item in payload['validation']['checks']))
        self.assertEqual(len(payload['history']), 1)


if __name__ == '__main__':
    unittest.main()
