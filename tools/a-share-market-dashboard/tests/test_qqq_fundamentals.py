import unittest
from datetime import date
from unittest.mock import Mock

from scripts.update_qqq_fundamentals import buffett_observation, pe_percentile, real_yield_observation


class FundamentalInputsTest(unittest.TestCase):
    def test_latest_ten_year_real_rate_uses_actual_yield_field_and_observation_date(self):
        client = Mock()
        client.call_frame.return_value = [{'date':'20261201','y10':2.88}, {'date':'20261202','y10':2.91}]
        result = real_yield_observation(client, date(2026,12,3))
        self.assertEqual((result['date'],result['value']), ('2026-12-02',2.91))
        self.assertEqual(client.call_frame.call_args.args[0],'us_trycr')

    def test_percentile_uses_each_prior_month_once_and_excludes_current_month(self):
        rows = {}
        for i in range(120):
            year, offset = divmod(i, 12)
            rows[date(2016+year, offset+1, 1)] = 5000
            rows[date(2016+year, offset+1, 15)] = i+1
        rows[date(2026, 1, 2)] = 60
        self.assertEqual(pe_percentile(rows)['value'], 50)
        del rows[date(2016, 1, 1)], rows[date(2016, 1, 15)]
        with self.assertRaises(ValueError):
            pe_percentile(rows)

    def test_log_trend_uses_prior_quarters_and_converts_units(self):
        equity, gdp = {}, {}
        for i in range(41):
            quarter = date(2015+i//4, 1+i%4*3, 1)
            gdp[quarter] = 20000
            equity[quarter] = 20000000 * (1.01 ** i)
        equity[quarter] *= 1.25
        result = buffett_observation(equity, gdp)
        self.assertAlmostEqual(result['value'], 25)
        self.assertEqual(result['date'], '2025-03-31')
        del gdp[date(2017, 1, 1)]
        with self.assertRaises(ValueError):
            buffett_observation(equity, gdp)
