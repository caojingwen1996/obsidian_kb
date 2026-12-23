import json
import unittest
from datetime import date
from unittest.mock import patch

from scripts import macro_china_tools as tools


class MacroChinaToolsTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(tools.ARCHIVE.read_text(encoding="utf-8"))
        self.as_of = date(2026, 12, 8)

    def test_official_monthly_tables_and_term_ledger(self):
        report = tools.calculate(self.data, self.as_of, {})
        self.assertEqual(len(report), 15)
        expected = {"L04-03": -2000, "L04-04": -3000, "L04-05": 1500, "L04-06": -1655,
                    "L03-01": -5000, "L03-03": -1653, "L05-01": 1045, "L05-02": 7296}
        for key, val in expected.items():
            self.assertEqual(report[key]["points"][-1], {"date": "2026-11-30", "value": val})
        self.assertEqual(report["L04-02"]["points"], [{"date": "2025-05-31", "value": 10000}])
        self.assertFalse(report["L03-02"]["points"])
        self.assertFalse(report["L05-03"]["points"])
        self.assertEqual(report["L05-02"]["qualifier"], "余额推算")

    def test_psl_history_prefers_reported_flow_and_respects_missing_months(self):
        report = tools.calculate(self.data, self.as_of, {})
        balances = {p["date"]: p["value"] for p in report["L05-02"]["points"]}
        flows = {p["date"]: p["value"] for p in report["L05-01"]["points"]}
        self.assertEqual(min(balances), "2015-05-31")
        self.assertNotIn("2015-05-31", flows)
        self.assertEqual(flows["2015-06-30"], balances["2015-06-30"] - balances["2015-05-31"])
        self.assertEqual(flows["2024-04-30"], -3432)
        self.assertNotEqual(flows["2024-04-30"], balances["2024-04-30"] - balances["2024-03-31"])
        self.data["psl"] = [r for r in self.data["psl"] if r["date"] != "2015-05-31"]
        missing = tools.calculate(self.data, self.as_of, {})
        self.assertNotIn("2015-06-30", {p["date"] for p in missing["L05-01"]["points"]})

    def test_stock_is_not_projected_across_a_missing_month_or_release(self):
        late = tools.calculate(self.data, date(2026, 12, 1), {})
        self.assertEqual(late["L04-03"]["points"][-1]["date"], "2026-10-31")
        self.data["monthly"] = [r for r in self.data["monthly"] if r["date"] != "2026-09-30"]
        report = tools.calculate(self.data, self.as_of, {})
        self.assertEqual(report["L05-02"]["points"][-1]["date"], "2026-08-31")

    def test_forward_maturities_use_only_known_deals_and_have_no_double_counting(self):
        report = tools.calculate(self.data, self.as_of, {})
        expected = {"L06-03": 72000, "L06-06": 1855}
        for key, total in expected.items():
            self.assertEqual(report[key]["points"], [{"date": "2026-12-08", "value": total}])
            self.assertEqual(sum(x["value"] for x in report[key]["maturitySchedule"]), total)
        self.assertEqual(report["L06-06"]["maturitySchedule"], [{"date": "2026-12-09", "value": 1855}])
        self.data["settlementCalendar"].pop("2027")
        missing = tools.calculate(self.data, self.as_of, {})
        self.assertFalse(missing["L06-03"]["points"])
        self.assertIn("2027年", missing["L06-03"]["error"])

    def test_parser_includes_both_the_award_table_and_additional_overnight_operation(self):
        article = ("2026年10月28日<table><tr><td>7天</td><td>1510亿元</td><td>1510亿元</td></tr></table>"
                   "同时，开展了10000亿元隔夜逆回购操作。")
        deals = tools.operation_data("daily", article)["deals"]
        self.assertEqual([r["value"] for r in deals], [1510, 10000])
        self.assertEqual([r["due"] for r in deals], ["2026-11-04", "2026-10-29"])

    def test_uncovered_history_stops_at_page_limit(self):
        listing = ([("https://www.pbc.gov.cn/example", "示例", "2026-12-08")], "https://www.pbc.gov.cn/next")
        with patch.object(tools, "latest_index", return_value=listing):
            with self.assertRaisesRegex(ValueError, "8页未覆盖"):
                tools.update("daily", [], self.as_of)

    def test_incomplete_feeds_cannot_become_current_forecasts(self):
        report = tools.calculate(self.data, date(2026, 12, 9), {"repo": "读取失败"})
        for key in ("L06-03", "L06-06"):
            self.assertFalse(report[key]["points"])
            self.assertIn("error", report[key])


if __name__ == "__main__":
    unittest.main()
