from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.company_cds import parse_softbank, oracle_series
from scripts.liquidity_data import load_series
from scripts.liquidity_signals import build_report

TODAY = date(2026, 11, 25)
JSCC = '''Markit JSCC Settlement Prices
2026/11/24
[Single Name]
Name Coupon(bps) Maturity Price(％) Spread(bps) Spread Change(bps)
SoftBank Corp. 100 12/20/2031 99.0 120.00 -1.00
SoftBank Group Corp. 100 12/20/2031 84.6823 474.99 +2.95 (+0.62%)
'''


def softbank():
    return {**parse_softbank(JSCC, TODAY), 'sourceUrl': 'https://www.jpx.co.jp/jscc/example.pdf'}


def trade_payload():
    return {'meta': {'schema': 1, 'instrument': 'oracle', 'ticker': 'ORCL', 'units': 'basis points',
                    'tape_through': '2026-11-24', 'source': 'five-year USD senior CDS trades',
                    'field_coverage': {'reported_bp': {'as_of': '2026-11-24', 'latest_bp': 365, 'observations': 2}}},
            'rows': [{'date': '2026-11-23', 'reported_bp': 317, 'reported_n': 1},
                     {'date': '2026-11-20', 'reported_bp': None, 'reported_n': 0, 'model_upper_bp': 328},
                     {'date': '2026-11-24', 'reported_bp': 365, 'reported_n': 3}]}


class CompanyCDSTests(unittest.TestCase):
    def test_softbank_uses_group_spread_not_price_or_telco(self):
        result = softbank()
        self.assertEqual(result['points'], [{'date': '2026-11-24', 'value': 474.99}])
        self.assertEqual(result['reportedChangeBp'], 2.95)
        self.assertEqual(result['maturity'], '2031-12-20')

    def test_softbank_rejects_wrong_tenor_headers_future_and_duplicate(self):
        for text in (JSCC.replace('2031', '2028'), JSCC.replace('Spread(bps)', 'Price'),
                     JSCC.replace('2026/11/24', '2026/11/26'), JSCC + JSCC.splitlines()[-1]):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_softbank(text, TODAY)

    def test_oracle_only_reported_trades_not_modeled_spreads(self):
        result = oracle_series(lambda _: json.dumps(trade_payload()), TODAY)
        self.assertEqual([p['value'] for p in result['points']], [317, 365])
        self.assertEqual(result['tradeCounts']['2026-11-24'], 3)
        self.assertIn('非日终报价', result['basis'])

    def test_oracle_rejects_other_entity_unit_empty_counts_and_coverage(self):
        for field, value in [('instrument', 'softbank'), ('units', '%'), ('ticker', 'OTHER')]:
            payload = trade_payload(); payload['meta'][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                oracle_series(lambda _: json.dumps(payload), TODAY)
        for value in (0, True, None):
            payload = trade_payload(); payload['rows'][-1]['reported_n'] = value
            with self.subTest(count=value), self.assertRaises(ValueError):
                oracle_series(lambda _: json.dumps(payload), TODAY)
        payload = trade_payload(); payload['meta']['field_coverage']['reported_bp']['latest_bp'] = 100
        with self.assertRaises(ValueError):
            oracle_series(lambda _: json.dumps(payload), TODAY)

    def test_cache_accumulates_softbank_but_replaces_oracle_corrections(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            old = softbank(); old['points'] = [{'date': '2026-11-23', 'value': 472.04}]
            load_series('cds_SOFTBANK', [lambda: old], root, True, TODAY)
            latest = load_series('cds_SOFTBANK', [softbank], root, True, TODAY)
            self.assertEqual(len(latest['points']), 2)
            self.assertFalse(latest['cached'])
            repeated = load_series('cds_SOFTBANK', [softbank], root, True, TODAY)
            self.assertEqual(repeated['points'], latest['points'])
            failed = load_series('cds_SOFTBANK', [lambda: old], root, True, TODAY)
            self.assertEqual(failed['status'], 'stale')
            self.assertEqual(failed['points'][-1]['date'], '2026-11-24')
            payload = trade_payload()
            adapter = lambda: oracle_series(lambda _: json.dumps(payload), TODAY)
            load_series('cds_ORACLE', [adapter], root, True, TODAY)
            payload['rows'] = payload['rows'][1:]
            payload['meta']['field_coverage']['reported_bp']['observations'] = 1
            corrected = load_series('cds_ORACLE', [adapter], root, True, TODAY)
            self.assertEqual(len(corrected['points']), 1)  # retracted prior trade stays removed

    def test_failure_keeps_value_date_but_removes_current_direction(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            load_series('cds_SOFTBANK', [softbank], root, True, TODAY)
            def fail(): raise TimeoutError('private response must not escape')
            cached = load_series('cds_SOFTBANK', [fail], root, True, TODAY)
            self.assertNotIn('private', cached['error'])
            metric = next(m for m in build_report({'cds_SOFTBANK': cached}, TODAY)['metrics'] if m['id'] == 'softbank_cds')
            self.assertEqual((metric['value'], metric['date'], metric['status']), (474.99, '2026-11-24', 'stale'))
            self.assertIsNone(metric['direction'])

    def test_bp_comparisons_and_no_score_impact(self):
        data = {'cds_SOFTBANK': softbank(), 'cds_ORACLE': oracle_series(lambda _: json.dumps(trade_payload()), TODAY)}
        report = build_report(data, TODAY)
        self.assertEqual(report['markets'], build_report({}, TODAY)['markets'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['softbank_cds']['changeBp'], 2.95)
        self.assertEqual(metrics['oracle_cds']['changeBp'], 48)
        self.assertEqual(metrics['oracle_cds']['tradeCount'], 3)
        self.assertEqual(metrics['oracle_cds']['comparisons'][0]['fromDate'], '2026-11-23')
        self.assertTrue(metrics['oracle_cds']['reference'])
        self.assertIsNone(metrics['oracle_cds']['score'])


if __name__ == '__main__':
    unittest.main()
