import json
import unittest
from datetime import date

from scripts.macro_us import collect_discount_window, collect_fred, collect_rmp, completed_repo_days, treasury_maturities


class MacroUSTests(unittest.TestCase):
    def test_rmp_uses_only_published_plan_amounts_and_explicit_zero(self):
        html = '''<table class="nyfed-table" id="pagination-table"><tbody>
        <tr><td>12/14/2026 -<br>1/14/2027</td><td>Approximately $12.4 billion in reinvestment purchases
        and an additional approximately $10 billion in reserve management purchases.</td></tr>
        <tr><td>11/16/2026 -<br>12/11/2026</td><td>Approximately $14.0 billion in reinvestment purchases
        and no reserve management purchases.</td></tr></tbody></table>'''
        previous = {'date': '2026-11-16', 'periodEnd': '2026-12-11', 'value': 0}
        current = {'date': '2026-12-14', 'periodEnd': '2027-01-14', 'value': 10}
        self.assertEqual(collect_rmp(date(2026, 12, 13), lambda _: html)['L04-08']['points'], [previous])
        result = collect_rmp(date(2026, 12, 14), lambda _: html)['L04-08']
        self.assertEqual(result['points'], [previous, current])
        self.assertEqual(result['unit'], '十亿美元')
        ambiguous = html.replace('no reserve management purchases', 'combined purchases')
        result = collect_rmp(date(2026, 12, 14), lambda _: ambiguous)['L04-08']
        self.assertEqual(result['points'], [])
        self.assertIn('error', result)

    def test_discount_window_converts_fred_millions_to_billions(self):
        history = '<td>WLCFLPCL</td><div id="extra-rows">\n#2026-12-09|   8859\n#2026-12-16| 9000\n</div>'
        csv_data = 'observation_date,WLCFLPCL\n2026-12-09,8859\n'
        for fetch in (lambda _: history, lambda url: csv_data if 'fredgraph.csv' in url else '<html/>'):
            result = collect_discount_window(date(2026, 12, 14), fetch)['L04-09']
            self.assertEqual(result['points'], [{'date': '2026-12-09', 'value': 8.859}])

    def test_reserve_change_skips_gaps_future_and_blanks(self):
        data = 'observation_date,WRESBAL\n2026-11-04,3400000\n2026-11-11,.\n2026-11-18,3300000\n2026-11-25,3299000\n2026-12-02,3280000\n'
        result = collect_fred('WRESBAL', date(2026, 11, 25), lambda url: data)
        self.assertEqual(result['L01-01']['points'][-1], {'date': '2026-11-25', 'value': 3299})
        self.assertEqual(result['L02-01']['points'], [{'date': '2026-11-25', 'value': -1}])

    def test_yoy_compares_same_calendar_month_across_leap_year(self):
        data = 'DATE,M2SL\n2023-02-01,100\n2023-04-01,100\n2024-02-01,105\n2024-03-01,120\n2024-04-01,123\n'
        result = collect_fred('M2SL', date(2024, 4, 2), lambda url: data)
        self.assertEqual(result['L02-03']['points'], [{'date': '2024-02-29', 'value': 5}])
        self.assertEqual(result['L01-04']['points'][-1]['date'], '2024-03-31')

    def test_repo_counts_each_final_operation_only_once_and_waits_for_both(self):
        base = dict(auctionStatus='Results', operationType='Repo', operationMethod='Full Allotment',
                    term='Overnight', operationDate='2026-12-04', operationId='1', closeTime='08:30',
                    note='', totalAmtAccepted=1000000)
        second = dict(base, operationId='2', closeTime='13:45', totalAmtAccepted=0)
        rows = [base, second, dict(base), dict(base, operationId='3', note='Small Value Exercise'),
                dict(base, operationId='4', operationType='Reverse Repo'),
                dict(base, operationDate='2026-12-07')]
        self.assertEqual(completed_repo_days(rows, date(2026, 12, 7)), [{'date': '2026-12-04', 'value': .001}])
        self.assertEqual(completed_repo_days([dict(base, totalAmtAccepted=0), second], date(2026, 12, 7))[0]['value'], 0)

    def test_maturity_window_is_snapshot_relative_and_validates_coverage(self):
        snapshot = dict(asOfDate='2026-09-03', tips='4000000000', frn='0', bills='6000000000', notesbonds='2000000000')
        dates = ['2026-09-03', '2026-12-02', '2026-12-02', '2026-12-03']
        rows = [dict(asOfDate=snapshot['asOfDate'], cusip=str(i), maturityDate=due, parValue='3000000000')
                for i, due in enumerate(dates)]
        value, schedule = treasury_maturities(snapshot, lambda url: json.dumps({'soma': {'holdings': rows}}))
        self.assertEqual(value, {'date': '2026-09-03', 'value': 6.0})
        self.assertEqual(schedule, [{'date': '2026-12-02', 'value': 6.0}])
        with self.assertRaises(ValueError):
            treasury_maturities(snapshot, lambda url: json.dumps({'soma': {'holdings': rows[:-1]}}))

    def test_invalid_fred_shape_leaves_related_metrics_unavailable(self):
        rows = collect_fred('M2SL', date(2026, 12, 7), lambda url: '<html/>')
        for row in rows.values():
            self.assertIn('error', row)
            self.assertEqual(row['points'], [])
