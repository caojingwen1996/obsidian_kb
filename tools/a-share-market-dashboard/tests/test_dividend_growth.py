import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.request import urlopen
from urllib.error import HTTPError

from scripts import backfill_dividend_growth as backfill, dividend_growth as growth, local_proxy


class GrowthTests(TestCase):
    def test_observations_cover_month_end_and_reporting_switch(self):
        days = ['2026-03-02','2026-03-03','2026-03-31','2026-04-01','2026-04-30','2026-05-06','2026-05-07']
        self.assertEqual(backfill.observation_days([{'date':d} for d in reversed(days)]),
                         [days[i] for i in (0,2,4,5,6)])

    def test_historical_pcf_checks_day_code_and_count(self):
        day = '2026-05-06'
        row = dict(stockCode='000001', stockQuality='200')
        data = dict(TradingDay='20260506', etfCode='ETFBONUS', url='515450', fundName='红利低波50',
                    recordNum=1, list=[row])
        self.assertEqual(backfill.parse_basket(data, day), {'000001':200})
        for change in [dict(TradingDay='20260507'), dict(url='510300'), dict(recordNum=2),
                       dict(recordNum=2, list=[row,row]), dict(recordNum=0, list=[])]:
            with self.assertRaises(ValueError):
                backfill.parse_basket(dict(data, **change), day)

    def test_history_merges_by_date_without_erasing_valid_data_on_failure(self):
        with TemporaryDirectory() as folder:
            directory = Path(folder)
            a, b = dict(date='2026-05-06'), dict(date='2026-05-07')
            growth.merge_history(directory, [b, a, b])
            update = dict(b, positive=49)
            merged = growth.merge_history(directory, [dict(a, error='缺价'), update])
            self.assertEqual(merged, [a, update])
            self.assertEqual(growth.merge_history(directory, []), merged)

    def test_common_period_after_reporting_window(self):
        for day, expected in [('2026-04-30', ('2025-09-30', 2024)), ('2026-05-01', ('2026-03-31', 2024)),
                              ('2026-09-01', ('2026-06-30', 2025)), ('2026-11-01', ('2026-09-30', 2025))]:
            self.assertEqual(growth.periods(day), expected)

    def test_consolidated_only_no_future_restatement(self):
        row = dict(end_date='2026-09-30', report_type='1', f_ann_date='2026-10-22', n_income_attr_p=50)
        filings = [row, row, dict(row, n_income_attr_p=60, f_ann_date='2026-12-01'),
                   dict(row, report_type='2', n_income_attr_p=80)]
        self.assertEqual(growth.profit(filings, row['end_date'], '2026-11-30'), 50)
        self.assertIsNone(growth.profit(filings, row['end_date'], '2026-10-01'))
        self.assertIsNone(growth.profit([row, dict(row, n_income_attr_p=0)], row['end_date'], '2026-11-30'))

    def test_dividend_combines_interim_and_final_once(self):
        row = dict(div_proc='实施', end_date='2025-06-30', ex_date='2025-08-10', cash_div_tax=.2)
        final = dict(row, end_date='2025-12-31', ex_date='2026-05-01', cash_div_tax=.8)
        payments = [row, row, final, dict(row, div_proc='预案', cash_div_tax=10)]
        self.assertEqual(growth.dividend(payments, 2025, '2026-10-01'), 1)
        self.assertIsNone(growth.dividend(payments, 2025, '2026-04-30'))
        self.assertIsNone(growth.dividend(payments, 2024, '2026-10-01'))

    def test_weighted_yoy_coverage_and_losses(self):
        rows = [dict(code='a', value=60, profit=[10, 15]), dict(code='b', value=30, profit=[2, -1]),
                dict(code='c', value=10, profit=[0, 10])]
        result = growth.summarize(rows, 'profit')
        self.assertEqual((result['count'], result['coverage'], result['value']), (2, 90, -16.6667))
        self.assertEqual(result['leader'], {'code':'b', 'points':-50})
        rows[1]['profit'][1] = None
        self.assertIsNone(growth.summarize(rows, 'profit')['value'])
        rows[0]['profit'][0] = -5
        self.assertIsNone(growth.summarize(rows, 'profit')['leader'])

    @patch.object(growth, 'load_basket_inputs')
    def test_snapshot_cache_and_failure(self, basket):
        day = '2026-12-31'
        basket.return_value = ({'a': 1, 'b': 0}, [dict(ts_code='a', trade_date=day, close=20)], '清单', '')
        client = Mock()
        client.call.side_effect = [[dict(ts_code='a', report_type='1', end_date=f'{y}-09-30',
                                         ann_date=f'{y}-10-01', n_income_attr_p=v) for y,v in [(2025,100),(2026,90)]],
                                   [dict(ts_code='a', div_proc='实施', end_date=f'{y}-12-31',
                                         ex_date=f'{y+1}-05-01', cash_div_tax=v) for y,v in [(2024,1),(2025,1.2)]]]
        with TemporaryDirectory() as folder:
            result = growth.snapshot(Path(folder), day, None, client=client)
            self.assertEqual((result['positive'], result['profit']['value'],result['dividend']['value']), (1,-10,20))
            self.assertEqual(client.call.call_count, 2)
            basket.side_effect = ValueError('missing')
            with self.assertRaises(ValueError):
                growth.snapshot(Path(folder), day, None, force=True, client=client)
            self.assertEqual(growth.snapshot(Path(folder), day, None, client=client), result)

    @patch.object(growth, 'snapshot')
    def test_endpoint_validates_date_and_propagates_refresh(self, snapshot):
        snapshot.return_value = {'instrumentId': '515450'}
        server = local_proxy.create_server(port=0)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            url = f'http://127.0.0.1:{server.server_port}/api/dividend-growth?date='
            with self.assertRaises(HTTPError) as error:
                urlopen(url+'2099-01-01')
            self.assertEqual(error.exception.code, 400)
            snapshot.assert_not_called()
            with urlopen(url+'2025-01-01&refresh=1') as response:
                self.assertEqual(json.load(response), snapshot.return_value)
            self.assertTrue(snapshot.call_args.args[3])
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
