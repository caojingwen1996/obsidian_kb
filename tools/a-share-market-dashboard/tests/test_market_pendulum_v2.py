import json
import subprocess
import unittest
from decimal import Decimal as D
from threading import Thread
from urllib.request import urlopen
from unittest.mock import patch

from scripts import local_proxy, market_pendulum_v2 as v2


class V2AnnualFeatures(unittest.TestCase):
    def test_ndx_eps_pairs_latest_common_daily_values_only(self):
        payload = {
            'updated': '2026-12-23',
            'current': {'trailing': 22.24, 'forwardOwn': 18.11},
            'forward': [{'date': '2026-12-23', 'value': 30}],
            'trailing': [{'date': '2026-12-23', 'value': 22.24}, {'date': '2026-12-22', 'value': 22.43}],
            'forwardOwn': [{'date': '2026-12-22', 'value': 18.11, 'basis': 'dl-blended-fy1fy2'}],
        }
        through = v2.date(2026, 12, 23)
        result = v2.ndx_eps_estimate(payload, through)
        self.assertEqual(result['date'], '2026-12-22')
        self.assertEqual(result['trailingDate'], '2026-12-23')
        self.assertEqual(result['growth'], '23.854224')
        with self.assertRaises(ValueError):
            v2.ndx_eps_estimate(payload, v2.date(2026, 12, 21))
        for change in [{'value': 0}, {'value': -4}, {'basis': 'other'}, {'date': '2026-12-20'}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                v2.ndx_eps_estimate({**payload, 'forwardOwn': [{**payload['forwardOwn'][0], **change}]}, through)

    def test_ndx_eps_failure_or_regression_retains_last_reference_without_annual_rows(self):
        prior = {'ndxEpsEstimate': {'date': '2026-12-22', 'growth': '23.854224'}}
        for update in (None, {'date': '2026-12-21'}):
            snapshot = {'observations': []}
            v2.attach_ndx_eps(snapshot, prior, update)
            self.assertEqual(snapshot['ndxEpsEstimate'], prior['ndxEpsEstimate'])
            self.assertIn('刷新失败', snapshot['ndxEpsError'])
            self.assertEqual(snapshot['observations'], [])

    def test_ndx_eps_retries_timeout_once(self):
        timeout = subprocess.CalledProcessError(28, 'curl')
        with patch.object(v2.old, 'fetch', side_effect=[timeout, timeout]) as fetch:
            with self.assertRaises(subprocess.CalledProcessError):
                v2.fetch_ndx_eps()
            self.assertEqual(fetch.call_count, 2)

    def test_trend_uses_ten_prior_years_without_future_data(self):
        self.assertEqual(v2.rounded(v2.deviation([D(2)**k for k in range(10)] + [D(1536)])), '50.000000')
        with self.assertRaises(ValueError):
            v2.deviation([D(1)] * 10)
        series = {'GDP': {f'{y}-10-01': D(1) for y in range(1974, 1986)},
                  'cap': {y: 10**9 for y in range(1974, 1986)}}
        series['cap'][1984] *= 2
        before = list(v2.annual_features(series, 1984))
        self.assertEqual(before[0]['value'], '100.000000')
        series['cap'][1985] *= 5
        self.assertEqual(list(v2.annual_features(series, 1985))[0], before[0])

    def test_q4_forecasts_and_december_actuals(self):
        survey = {('CPI', 2025, 4): [D(3), D('2.75')], ('UNEMP', 2025, 4): [None, D(4)],
                  ('RGDP', 2025, 4): [D(100), D(103)], ('CPROF', 2025, 4): [D(-1), D(1)],
                  ('RGDP', 2026, 4): [D(100), D(106)], ('RCONSUM', 2025, 3): [D(10), D(15)]}
        series = {'SPF': survey, 'CPIAUCSL': {'2024-12-01': D(200), '2025-12-01': D(204)}}
        values = {r['indicatorId']: r for r in v2.annual_features(series, 2025)}
        self.assertEqual(values['R01-A06']['value'], '2.000000')
        self.assertEqual(values['E01-A06']['value'], '2.750000')
        self.assertEqual(values['E01-A02']['value'], '4.000000')
        self.assertEqual(values['E01-A01']['value'], '3.000000')
        self.assertEqual(values['E01-A01']['forecastTarget'], '2026')
        self.assertIsNone(values['E01-A07']['value'])
        self.assertNotIn('E01-A03', values)
        self.assertEqual(v2.rounded('-0.0000005'), '-0.000001')

    def test_common_trading_day_raw_pe_and_treasury_units(self):
        series = {'PE': {'2025-12-31': D(27), '2025-12-24': D(25)}, 'DGS10': {'2025-12-24': D('3.50')},
                  'DFII10': {'2025-12-23': D(2)}}
        values = {r['indicatorId']: r for r in v2.annual_features(series, 2025)}
        self.assertNotIn('R02-A03', values)
        self.assertEqual(values['E02-A01']['value'], '27.000000')
        self.assertEqual(values['E02-A02']['value'], '0.500000')
        self.assertEqual(values['E02-A02']['sourcePeriod'], '2025-12-24')
        self.assertEqual(values['E02-A02']['unit'], 'PERCENTAGE_POINT')

    def test_versions_are_append_only_and_idempotent(self):
        f = {'year': 2025, 'indicatorId': 'E01-A01', 'value': '1'}
        a = v2.merge([], [f], '2026-01-01T06:00:00Z')
        self.assertEqual(a, v2.merge(a, [f], '2026-01-02T06:00:00Z'))
        b = v2.merge(a, [dict(f, value='2')], '2026-01-03T06:00:00Z')
        self.assertEqual(b[0], a[0])
        self.assertEqual(b[1]['revision'], 2)

    def test_distinct_refresh_endpoint(self):
        with local_proxy.create_server(port=0) as server, patch.object(local_proxy, 'read_market_pendulum', return_value={'ok': True}) as reader:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with urlopen(f'http://127.0.0.1:{server.server_port}/api/market-pendulum-v2?refresh=1', timeout=3) as response:
                    self.assertTrue(json.load(response)['ok'])
                reader.assert_called_once_with(True, v2=True)
            finally:
                server.shutdown()
