from pathlib import Path
import sys
import unittest


SCRIPT_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.append(str(SCRIPT_DIR))

from mcp_server import handle
from mcp_server import get_central_huijin_holding
from mcp_server import get_market_margin
from mcp_server import get_shareholder_count
from mcp_server import get_usd_jpy_exchange_rate
from mcp_server import get_us_dollar_index
from mcp_server import get_us_treasury_yield
from tushare_client import (
    TushareClientError,
    a_share_ts_code,
    normalize_date,
    validate_params,
)


class TushareClientTests(unittest.TestCase):
    def test_a_share_code_normalization(self):
        self.assertEqual(a_share_ts_code("600150"), "600150.SH")
        self.assertEqual(a_share_ts_code("000001"), "000001.SZ")
        self.assertEqual(a_share_ts_code("600150.SH"), "600150.SH")

    def test_date_normalization(self):
        self.assertEqual(normalize_date("20260729"), "2026-07-29")
        self.assertEqual(normalize_date("2026-07-29"), "2026-07-29")

    def test_daily_basic_param_validation(self):
        params = validate_params("daily_basic", {"ts_code": "600150", "trade_date": "2026-07-29"})
        self.assertEqual(params["ts_code"], "600150.SH")
        self.assertEqual(params["trade_date"], "20260729")

    def test_stock_daily_param_validation(self):
        params = validate_params("daily", {"ts_code": "000001", "start_date": "2026-07-01"})
        self.assertEqual(params["ts_code"], "000001.SZ")
        self.assertEqual(params["start_date"], "20260701")

    def test_daily_basic_requires_code(self):
        with self.assertRaises(TushareClientError):
            validate_params("daily_basic", {})

    def test_daily_basic_allows_market_query_for_one_trade_date(self):
        params = validate_params("daily_basic", {"trade_date": "2026-12-15"})
        self.assertNotIn("ts_code", params)
        self.assertEqual(params["trade_date"], "20261215")
        with self.assertRaises(TushareClientError):
            validate_params("daily_basic", {"start_date": "2026-12-14", "end_date": "2026-12-15"})

    def test_moneyflow_param_validation(self):
        params = validate_params("moneyflow", {"ts_code": "600879", "start_date": "2026-07-01"})
        self.assertEqual(params["ts_code"], "600879.SH")
        self.assertEqual(params["start_date"], "20260701")

    def test_margin_detail_param_validation(self):
        params = validate_params("margin_detail", {"ts_code": "000001.SZ", "trade_date": "2026-07-29"})
        self.assertEqual(params["ts_code"], "000001.SZ")
        self.assertEqual(params["trade_date"], "20260729")

    def test_market_margin_param_validation_without_code(self):
        params = validate_params("margin", {"trade_date": "2026-07-29"})
        self.assertEqual(params["trade_date"], "20260729")
        self.assertNotIn("ts_code", params)

    def test_us_treasury_yield_param_validation(self):
        params = validate_params("us_tycr", {"start_date": "2026-07-01", "fields": ["date", "y10"]})
        self.assertEqual(params["start_date"], "20260701")
        self.assertEqual(params["fields"], "date,y10")

    def test_us_dollar_index_param_validation(self):
        params = validate_params("fx_daily", {"start_date": "2026-07-01"})
        self.assertEqual(params["ts_code"], "USDOLLAR.FXCM")
        self.assertEqual(params["start_date"], "20260701")
        self.assertEqual(params["fields"], "ts_code,trade_date,bid_close")
        with self.assertRaises(TushareClientError):
            validate_params("fx_daily", {"ts_code": "600000"})

    def test_usd_jpy_param_validation(self):
        params = validate_params("fx_daily", {"ts_code": "USDJPY.FXCM", "start_date": "2026-07-01"})
        self.assertEqual(params["ts_code"], "USDJPY.FXCM")
        self.assertEqual(params["start_date"], "20260701")

    def test_top10_holder_param_validation(self):
        params = validate_params("top10_holders", {"ts_code": "600150", "period": "2025-12-31"})
        self.assertEqual(params["ts_code"], "600150.SH")
        self.assertEqual(params["period"], "20251231")

    def test_top10_float_holder_param_validation(self):
        params = validate_params("top10_floatholders", {"ts_code": "000001", "start_date": "2026-01-01"})
        self.assertEqual(params["ts_code"], "000001.SZ")
        self.assertEqual(params["start_date"], "20260101")

    def test_shareholder_count_param_validation(self):
        params = validate_params(
            "stk_holdernumber",
            {
                "ts_code": "600150",
                "enddate": "2026-06-30",
                "start_date": "2026-01-01",
                "end_date": "2026-07-31",
            },
        )
        self.assertEqual(params["ts_code"], "600150.SH")
        self.assertEqual(params["enddate"], "20260630")
        self.assertEqual(params["start_date"], "20260101")
        self.assertEqual(params["end_date"], "20260731")


class McpServerTests(unittest.TestCase):
    def test_initialize_response(self):
        response = handle({"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(response["result"]["serverInfo"]["name"], "tushare-data")

    def test_tools_list_contains_daily_basic(self):
        response = handle({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        names = [tool["name"] for tool in response["result"]["tools"]]
        self.assertEqual(names, [
            "get_stock_basic",
            "get_stock_daily",
            "get_stock_valuation",
            "get_stock_moneyflow",
            "get_margin_detail",
            "get_market_margin",
            "get_us_treasury_yield",
            "get_us_dollar_index",
            "get_usd_jpy_exchange_rate",
            "get_financial_statements",
            "get_dividend_history",
            "get_shareholder_count",
            "check_central_huijin_holding",
            "get_index_constituents",
            "get_southbound_flow",
            "get_etf_flow_estimate",
            "get_fund_daily",
            "get_market_turnover",
            "get_market_margin_history",
            "get_market_margin_ratio",
            "get_fund_adjustments",
            "get_index_daily",
            "get_index_valuation",
            "get_global_index_daily",
            "get_shibor",
            "get_us_treasury_curve",
            "get_fx_daily",
            "get_economic_calendar",
        ])

    def test_shareholder_count_calculates_changes_by_distinct_period(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                self.dataset = dataset
                self.params = params
                return [
                    {"ts_code": "600150.SH", "ann_date": "2026-04-30", "end_date": "2026-03-31", "holder_num": 10000},
                    {"ts_code": "600150.SH", "ann_date": "2026-07-20", "end_date": "2026-06-30", "holder_num": 9100},
                    {"ts_code": "600150.SH", "ann_date": "2026-03-30", "end_date": "2025-12-31", "holder_num": 8000},
                    {"ts_code": "600150.SH", "ann_date": "2026-07-30", "end_date": "2026-06-30", "holder_num": 9000},
                ]

        payload = get_shareholder_count(FakeClient(), {"ts_code": "600150", "limit": 2})

        self.assertEqual(payload["total_period_count"], 3)
        self.assertEqual(payload["row_count"], 2)
        self.assertEqual(payload["latest"]["end_date"], "2026-06-30")
        self.assertEqual(payload["latest"]["ann_date"], "2026-07-30")
        self.assertEqual(payload["latest"]["holder_num"], 9000)
        self.assertEqual(payload["latest"]["previous_holder_num"], 10000)
        self.assertEqual(payload["latest"]["holder_num_change"], -1000)
        self.assertEqual(payload["latest"]["holder_num_change_pct"], -10.0)
        self.assertEqual(payload["latest"]["change_direction"], "减少")
        self.assertEqual(payload["rows"][1]["holder_num_change"], 2000)
        self.assertEqual(payload["rows"][1]["holder_num_change_pct"], 25.0)
        self.assertEqual(payload["rows"][1]["change_direction"], "增加")

    def test_central_huijin_holding_detects_latest_disclosed_match(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                if dataset == "top10_holders":
                    return [
                        {"ts_code": "600150.SH", "end_date": "2025-12-31", "holder_name": "中央汇金资产管理有限责任公司", "hold_amount": 1000, "hold_ratio": 1.2},
                        {"ts_code": "600150.SH", "end_date": "2025-12-31", "holder_name": "其他股东", "hold_amount": 900, "hold_ratio": 1.0},
                    ]
                if dataset == "top10_floatholders":
                    return [
                        {"ts_code": "600150.SH", "end_date": "2025-12-31", "holder_name": "香港中央结算有限公司", "hold_amount": 800, "hold_ratio": 0.9},
                    ]
                raise AssertionError(dataset)

        payload = get_central_huijin_holding(FakeClient(), {"ts_code": "600150"})
        self.assertTrue(payload["is_central_huijin_holding"])
        self.assertEqual(payload["selected_report_period"], "2025-12-31")
        self.assertEqual(payload["match_count"], 1)
        self.assertEqual(payload["matches"][0]["holder_name"], "中央汇金资产管理有限责任公司")
        self.assertEqual(payload["matches"][0]["source_dataset"], "top10_holders")

    def test_central_huijin_holding_defaults_to_latest_period_only(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                if dataset == "top10_holders":
                    return [
                        {"ts_code": "600150.SH", "end_date": "2025-09-30", "holder_name": "中央汇金投资有限责任公司"},
                        {"ts_code": "600150.SH", "end_date": "2025-12-31", "holder_name": "其他股东"},
                    ]
                if dataset == "top10_floatholders":
                    return []
                raise AssertionError(dataset)

        latest_payload = get_central_huijin_holding(FakeClient(), {"ts_code": "600150"})
        self.assertFalse(latest_payload["is_central_huijin_holding"])
        self.assertEqual(latest_payload["selected_report_period"], "2025-12-31")

        history_payload = get_central_huijin_holding(FakeClient(), {"ts_code": "600150", "latest_only": False})
        self.assertTrue(history_payload["is_central_huijin_holding"])
        self.assertIsNone(history_payload["selected_report_period"])

    def test_central_huijin_holding_requires_a_holder_scope(self):
        with self.assertRaises(TushareClientError):
            get_central_huijin_holding(
                object(),
                {"ts_code": "600150", "include_top_holders": False, "include_float_holders": False},
            )

    def test_market_margin_summary_uses_full_rows_when_limited(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                assert dataset == "margin"
                return [
                    {"trade_date": "2026-07-29", "exchange_id": "SSE", "rzye": 10, "rzmre": 2, "rzche": 1, "rqye": 3, "rqmcl": 4, "rzrqye": 13},
                    {"trade_date": "2026-07-29", "exchange_id": "SZSE", "rzye": "20", "rzmre": 5, "rzche": 6, "rqye": 7, "rqmcl": 8, "rzrqye": 27},
                ]

        payload = get_market_margin(FakeClient(), {"trade_date": "2026-07-29", "limit": 1})
        self.assertEqual(payload["row_count"], 1)
        self.assertEqual(payload["summary"], [{
            "trade_date": "2026-07-29",
            "rzye": 30.0,
            "rzmre": 7.0,
            "rzche": 7.0,
            "rqye": 10.0,
            "rqmcl": 12.0,
            "rzrqye": 40.0,
        }])

    def test_us_treasury_yield_returns_latest_y10(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                assert dataset == "us_tycr"
                self.params = params
                return [
                    {"date": "2026-07-29", "y10": "4.48", "y30": "4.91"},
                    {"date": "2026-07-30", "y10": 4.51, "y30": "4.93"},
                    {"date": "2026-07-31", "y10": None},
                ]

        payload = get_us_treasury_yield(FakeClient(), {"start_date": "2026-07-01", "limit": 1})
        self.assertEqual(payload["row_count"], 1)
        self.assertEqual(payload["rows"], [{"date": "2026-07-29", "y10": 4.48}])
        self.assertEqual(payload["latest"], {"date": "2026-07-30", "y10": 4.51})

    def test_us_dollar_index_returns_latest_close(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                assert dataset == "fx_daily"
                self.params = params
                return [
                    {"trade_date": "2026-07-29", "bid_close": "99.8"},
                    {"trade_date": "2026-07-30", "bid_close": 100.2},
                    {"trade_date": "2026-07-31", "bid_close": None},
                ]

        payload = get_us_dollar_index(FakeClient(), {"limit": 1})
        self.assertEqual(payload["row_count"], 1)
        self.assertEqual(payload["rows"], [{"trade_date": "2026-07-29", "close": 99.8}])
        self.assertEqual(payload["latest"], {"trade_date": "2026-07-30", "close": 100.2})

    def test_usd_jpy_exchange_rate_flags_yen_depreciation_risk(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                assert dataset == "fx_daily"
                self.params = params
                return [
                    {"trade_date": "2026-07-29", "bid_close": "159.8"},
                    {"trade_date": "2026-07-30", "bid_close": 160.2},
                ]

        payload = get_usd_jpy_exchange_rate(FakeClient(), {"limit": 1})
        self.assertEqual(payload["symbol"], "USDJPY.FXCM")
        self.assertEqual(payload["latest"], {"trade_date": "2026-07-30", "close": 160.2})
        self.assertEqual(payload["rows"], [{"trade_date": "2026-07-29", "close": 159.8}])
        self.assertEqual(payload["risk_level"], "high")
        self.assertTrue(payload["is_yen_depreciation_risk"])

    def test_usd_jpy_exchange_rate_keeps_normal_below_threshold(self):
        class FakeClient:
            def call_frame(self, dataset, use_cache=True, **params):
                assert dataset == "fx_daily"
                return [{"trade_date": "2026-07-30", "bid_close": 159.8}]

        payload = get_usd_jpy_exchange_rate(FakeClient(), {})
        self.assertEqual(payload["risk_level"], "normal")
        self.assertFalse(payload["is_yen_depreciation_risk"])


if __name__ == "__main__":
    unittest.main()
