from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import macro_liquidity as macro

NOW = datetime.fromisoformat("2026-12-08T10:00:00+08:00")
ITEM = {"id": "L01-03", "name": "中国广义货币M2余额", "source": "中国人民银行", "url": "https://www.pbc.gov.cn"}
OBS = {"unit": "亿元", "frequency": "monthly", "points": [{"date": "2026-10-31", "value": 0}]}


class MacroLiquidityTest(unittest.TestCase):
    def test_catalog_tracks_reference(self):
        self.assertEqual([sum(row["id"].startswith(f"L0{i}-") for row in macro.catalog())
                          for i in range(1, 7)], [7, 5, 3, 9, 5, 6])

    def test_retained_plan_keeps_operation_end_date(self):
        point = {"date": "2026-11-16", "periodEnd": "2026-12-11", "value": 0}
        item = dict(ITEM, id="L04-08")
        old = macro.assemble([item], {item["id"]: {"points": [point]}}, {}, NOW)
        result = macro.assemble([item], {}, old, NOW)["rows"][0]
        self.assertEqual(result["points"], [point])
        self.assertIn("error", result)
        self.assertEqual(macro.clean_points([dict(point, periodEnd="2026-11-15")], NOW.date()), [])

    def test_keep_zero_exclude_invalid_and_future(self):
        points = OBS["points"] + [{"date": "2026-12-09", "value": 1}, {"date": "2026-11-30", "value": None},
                                 {"date": "bad", "value": 2}, {"date": "2026-11-30", "value": float("nan")}]
        self.assertEqual(macro.clean_points(points, NOW.date()), OBS["points"])

    def test_failed_or_older_refresh_keeps_previous_date_and_units(self):
        old = macro.assemble([ITEM], {ITEM["id"]: OBS}, {}, NOW)
        for new in ({"error": "源站未响应"}, {"unit": "万亿元", "points": [{"date": "2025-10-31", "value": 1}]}):
            row = macro.assemble([ITEM], {ITEM["id"]: new}, old, NOW)["rows"][0]
            self.assertEqual(row["unit"], "亿元")
            self.assertEqual(row["points"], OBS["points"])
            self.assertTrue(row["error"])

    def test_one_day_publication_accumulates_consistent_history(self):
        series = dict(OBS, source="央行公告")
        old = macro.assemble([ITEM], {ITEM["id"]: series}, {}, NOW)
        series["points"] = [{"date": "2026-11-30", "value": 1}]
        new = macro.assemble([ITEM], {ITEM["id"]: series}, old, NOW)
        self.assertEqual([p["value"] for p in new["rows"][0]["points"]], [0, 1])
        series["unit"] = "万亿元"
        changed = macro.assemble([ITEM], {ITEM["id"]: series}, old, NOW)
        self.assertEqual(changed["rows"][0]["points"], series["points"])

    def test_failure_without_snapshot_and_recovery(self):
        snapshot = macro.assemble([ITEM], {}, {}, NOW)
        self.assertEqual(snapshot["rows"][0]["points"], [])
        self.assertTrue(snapshot["rows"][0]["error"])
        fresh = macro.assemble([ITEM], {ITEM["id"]: OBS}, snapshot, NOW)
        self.assertNotIn("error", fresh["rows"][0])

    def test_maturity_schedule_must_match_window_and_total(self):
        latest = {"date": "2026-10-01", "value": 4}
        valid = [{"date": "2026-12-30", "value": 4}]
        self.assertTrue(macro.verified_maturities(valid, latest))
        self.assertFalse(macro.verified_maturities([dict(valid[0], date="2026-12-31")], latest))
        self.assertFalse(macro.verified_maturities([dict(valid[0], value=3)], latest))
        self.assertTrue(macro.verified_maturities([], dict(latest, value=0)))

    def test_persistence_and_same_day_cache(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "new" / "observations.json"
            with patch.object(macro, "SNAPSHOT", path), patch.object(macro, "catalog", return_value=[ITEM]), \
                 patch.object(macro, "collect_adapter", return_value={ITEM["id"]: OBS}) as adapter:
                snapshot = macro.read_observations(True)
                self.assertEqual(snapshot, macro.read_snapshot(path))
                self.assertEqual(snapshot, macro.read_observations(False))
                self.assertEqual(adapter.call_count, len(macro.ADAPTERS))
                macro.read_observations(True)
                self.assertEqual(adapter.call_count, len(macro.ADAPTERS) * 2)

    def test_new_catalog_indicator_refreshes_existing_same_day_snapshot(self):
        new_item = dict(ITEM, id="L04-08")
        with TemporaryDirectory() as temp:
            path = Path(temp) / "observations.json"
            with patch.object(macro, "SNAPSHOT", path), patch.object(macro, "catalog", return_value=[ITEM]) as catalog, \
                 patch.object(macro, "collect_adapter", return_value={ITEM["id"]: OBS}) as adapter:
                macro.read_observations()
                catalog.return_value = [ITEM, new_item]
                adapter.return_value = {ITEM["id"]: OBS, new_item["id"]: dict(OBS, frequency="operation")}
                updated = macro.read_observations()
                self.assertEqual([row["id"] for row in updated["rows"]], [ITEM["id"], new_item["id"]])
                self.assertEqual(adapter.call_count, len(macro.ADAPTERS) * 2)
