from pathlib import Path
import json
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import mcp_server
from tushare_calendar import get_economic_calendar
from tushare_client import DATASETS, TushareClient, TushareClientError, validate_params


def event(day="2026-11-10", **values):
    return {"date": day, "time": "09:30", "currency": "USD", "country": "美国",
            "event": "就业", "value": None, "pre_value": "0", "fore_value": "19.5K", **values}


class CalendarTests(unittest.TestCase):
    def test_daily_slicing_filters_sorting_and_revisions(self):
        client = Mock()
        original = event()
        revised = event(value="20K")
        client.call_frame.side_effect = [[revised, original, original], [event("2026-11-11")]]
        result = get_economic_calendar(client, start_date="20261110", end_date="2026-11-11",
                                       country="美国", currency="USD", event="*就业*", use_cache=False, limit=2)
        self.assertEqual(client.call_frame.call_count, 2)
        self.assertEqual(client.call_frame.call_args.kwargs,
                         {"date": "20261111", "country": "美国", "currency": "USD", "event": "*就业*", "use_cache": False})
        self.assertEqual(result["total_row_count"], 3)
        self.assertEqual(result["duplicate_count"], 1)
        self.assertEqual(result["rows"], [revised, original])
        self.assertTrue(result["truncated"])
        self.assertIsNone(result["timezone"])

    def test_cap_is_detected_before_dedup_and_display_limit(self):
        client = Mock()
        client.call_frame.return_value = [event()] * 100
        result = get_economic_calendar(client, date="20261110", limit=1)
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["capped_dates"], ["2026-11-10"])
        self.assertTrue(result["possible_upstream_truncation"])
        self.assertFalse(result["truncated"])

    def test_empty_is_not_zero(self):
        client = Mock()
        client.call_frame.return_value = []
        result = get_economic_calendar(client, date="20261110")
        self.assertEqual(result["status"], "empty")
        self.assertEqual(result["rows"], [])

    def test_invalid_parameters_fail_before_network(self):
        client = Mock()
        cases = [{}, {"date": ""}, {"date": "20260230"}, {"start_date": "20261110"},
                 {"date": "20261110", "end_date": "20261110"},
                 {"start_date": "20261111", "end_date": "20261110"},
                 {"start_date": "20260101", "end_date": "20260201"},
                 {"date": "20261110", "limit": True}, {"date": "20261110", "limit": 0},
                 {"date": "20261110", "use_cache": "false"}, {"date": "20261110", "country": " "}]
        for kwargs in cases:
            with self.subTest(kwargs=kwargs), self.assertRaises(TushareClientError):
                get_economic_calendar(client, **kwargs)
        client.call_frame.assert_not_called()

    def test_failed_day_and_wrong_day_do_not_produce_success(self):
        client = Mock()
        client.call_frame.side_effect = [[event()], TushareClientError("tushare-permission", "denied")]
        with self.assertRaises(TushareClientError):
            get_economic_calendar(client, start_date="20261110", end_date="20261111")
        client.call_frame.side_effect = None
        client.call_frame.return_value = [event("2026-11-09")]
        with self.assertRaises(TushareClientError):
            get_economic_calendar(client, date="20261110")

    def test_registered_client_normalizes_dates_and_reuses_cache(self):
        pro = Mock()
        pro.eco_cal.return_value.to_dict.return_value = [event("20261110")]
        with tempfile.TemporaryDirectory() as temp, patch("tushare_client.CACHE_DIR", Path(temp)):
            client = TushareClient(pro=pro, retries=0, rate_limiter=Mock())
            first = get_economic_calendar(client, date="2026-11-10", use_cache=False)
            second = get_economic_calendar(client, date="20261110")
            self.assertEqual(first["rows"], second["rows"])
            self.assertEqual(first["rows"][0]["date"], "2026-11-10")
            pro.eco_cal.assert_called_once_with(date="20261110", fields=",".join(DATASETS["eco_cal"]["fields"]))
        with self.assertRaises(TushareClientError):
            validate_params("eco_cal", {"fields": "token"})

    def test_mcp_dispatch_and_errors(self):
        request = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                   "params": {"name": "get_economic_calendar", "arguments": {"date": "20261110"}}}
        with patch("mcp_server.TushareClient") as client:
            client.return_value.call_frame.return_value = [event()]
            result = mcp_server.handle(request)["result"]
            self.assertFalse(result["isError"])
            self.assertEqual(result["structuredContent"]["row_count"], 1)
            request["params"]["arguments"]["unknown"] = True
            self.assertTrue(mcp_server.handle(request)["result"]["isError"])

    def test_schema_snapshot_matches_live_registration(self):
        snapshot = json.loads((Path(__file__).resolve().parents[1] / "docs/api-schema.json").read_text(encoding="utf-8"))
        self.assertEqual(snapshot["mcp_tools"], mcp_server.tools())
        self.assertEqual(snapshot["version"], mcp_server.SERVER_VERSION)


if __name__ == "__main__":
    unittest.main()
