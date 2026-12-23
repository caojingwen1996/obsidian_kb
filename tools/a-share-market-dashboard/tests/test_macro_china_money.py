from datetime import date
from unittest import TestCase
from unittest.mock import patch

from scripts import macro_china_money as money
from bs4 import BeautifulSoup


def sheet(rows):
    html = '<table>' + ''.join('<tr>' + ''.join(f'<td>{value}</td>' for value in row) + '</tr>'
                              for row in rows) + '</table>'
    return BeautifulSoup(html, 'html.parser')


class MacroChinaMoneyTests(TestCase):
    def test_official_balance_sheet_preserves_empty_month_and_correct_row(self):
        soup = sheet([
            ['单位：亿元人民币'], ['项目 Item', '2024.01', '2024.02', '2024.03'],
            ['总资产 Total Assets', '240000', '242000', ''],
            ['储备货币 Reserve Money', '100000', '', '102000'],
            ['不计入储备货币的金融性公司存款', '4509.01', '15', '10'],
            ['政府存款 Deposits of Government', '20000', '0.00', '-'],
        ])
        data = money._parse_table(soup, 2024, money.BALANCE)
        self.assertEqual(list(data['L01-05'].values()), [10.0, 10.2])
        self.assertEqual(data['L06-05'][date(2024, 2, 29)], 0)
        self.assertEqual(money._changes(data['L01-05']), {})

    def test_revised_m1_history_uses_pbc_2025_appendix(self):
        soup = sheet([
            ['单位：亿元人民币'], ['项目 Item', '2025.01', '2025.02'],
            ['货币和准货币（M2）', '3185247.18', '3205173.24'],
            ['', '货币（M1）', '1124457.45', '1094370.01'],
            ['', '', '2024.01', '2024.02'], ['', '余额（亿元）', '1120120', '1093158'],
            ['', '同比增速', '3.3%', '2.6%'],
        ])
        parsed = money._parse_table(soup, 2025, money.SUPPLY)
        self.assertEqual(parsed['L01-07'][date(2024, 1, 31)], 112.012)
        self.assertEqual(parsed['L01-07'][date(2025, 1, 31)], 112.445745)
        self.assertEqual(parsed['L02-04'][date(2024, 1, 31)], 3.3)
        old = sheet([['单位：亿元人民币'], ['项目 Item', '2024.01'],
                     ['货币和准货币（M2）', '2976300'], ['货币（M1）', '694197.88']])
        self.assertNotIn('L01-07', money._parse_table(old, 2024, money.SUPPLY))

    def test_as_of_date_gap_and_partial_provider_failure(self):
        months = {date(2025, 12, 31): 39.920483, date(2026, 1, 31): 39.525508,
                  date(2026, 3, 31): 40.8}
        documents = [(2026, money.BALANCE, 'https://www.pbc.gov.cn/sheet.htm',
                      {'L01-05': months}, None)]
        with patch.object(money, '_year_indexes', return_value={2026: 'index'}), \
             patch.object(money, '_annual_tables', return_value=documents), \
             patch.object(money, '_published_growth', side_effect=OSError):
            data = money.collect(date(2026, 3, 20))
        self.assertEqual(data['L02-05']['points'], [{'date': '2026-01-31', 'value': -0.394975}])
        self.assertEqual(len(data['L01-05']['points']), 2)
        self.assertIn('error', data['L02-02'])
        self.assertNotIn('error', data['L01-05'])
