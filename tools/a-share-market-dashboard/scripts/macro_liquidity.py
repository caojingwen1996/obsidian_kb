"""Read and refresh the observations in the financial risk wiki's liquidity catalog."""
import importlib
import json
import math
import os
import re
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from threading import Lock

ROOT = Path(__file__).resolve().parents[1]
TABLE = ROOT.parents[1] / "wiki_financial_risk/03-研究对象/D-金融市场与基础设施/影响因子-宏观流动性指标观测表.md"
SNAPSHOT = ROOT / "data/宏观流动性/observations.json"
ADAPTERS = ("macro_us", "macro_china_money", "macro_china_tools")
LOCK = Lock()
SHANGHAI = timezone(timedelta(hours=8))


def catalog():
    rows = []
    for line in TABLE.read_text(encoding="utf-8").splitlines():
        if not re.match(r"^\| L\d{2}-\d{2} \|", line):
            continue
        indicator, name, dimension, priority, _, purpose, sources = (
            cell.strip() for cell in line.strip("|").split("|")
        )
        source, url = re.search(r"\[([^\]]+)\]\((https?://[^)]+)\)", sources).groups()
        rows.append(dict(id=indicator, name=name, dimension=dimension, priority=priority.strip("*"),
                         purpose=purpose, source=source, url=url.split("?utm_")[0]))
    if not rows or len({row["id"] for row in rows}) != len(rows):
        raise ValueError("观测表缺少有效指标或编号重复")
    return rows


def clean_points(points, as_of):
    valid = {}
    for point in points or []:
        try:
            day, value = date.fromisoformat(point["date"]), point["value"]
            end = date.fromisoformat(point["periodEnd"]) if "periodEnd" in point else None
        except (ValueError, KeyError, TypeError):
            continue
        if day <= as_of and (end is None or end >= day) and type(value) in (int, float) and math.isfinite(value):
            item = {"date": day.isoformat(), "value": value}
            if end is not None:
                item["periodEnd"] = end.isoformat()
            valid[day] = item
    return [valid[day] for day in sorted(valid)]


def verified_maturities(schedule, latest):
    start = date.fromisoformat(latest["date"])
    end = start + timedelta(days=90)
    try:
        if not all(start < date.fromisoformat(item["date"]) <= end and
                   type(item["value"]) in (int, float) and math.isfinite(item["value"]) and
                   item["value"] >= 0 for item in schedule):
            return False
        return math.isclose(sum(item["value"] for item in schedule), latest["value"], abs_tol=1e-6)
    except (TypeError, KeyError, ValueError):
        return False


def assemble(items, results, previous, now):
    old_rows = {row["id"]: row for row in previous.get("rows", [])}
    rows = []
    for item in items:
        key = item["id"]
        result = results.get(key) or {}
        prior = old_rows.get(key, {})
        points = clean_points(result.get("points"), now.date())
        old_points = clean_points(prior.get("points"), now.date())
        row = {**item, "referenceUrl": item["url"], "unit": "", "frequency": "", "note": ""}
        retained = old_points and (not points or old_points[-1]["date"] > points[-1]["date"])
        if retained:
            data = prior
            points = old_points
        else:
            data = result
            identity = ("unit", "frequency", "source", "displayName")
            if points and all(prior.get(field) == result.get(field) for field in identity):
                earlier = [point for point in old_points if point["date"] < points[0]["date"]]
                points = earlier + points
        for field in ("unit", "frequency", "note", "source", "url", "displayName", "qualifier"):
            if data.get(field):
                row[field] = data[field]
        if retained:
            row["error"] = result.get("error") or "本次未取得同等或更新的观测期，保留上次记录"
        elif result.get("error") or not points:
            row["error"] = result.get("error") or "数据源未返回可核实的观测值"
        if "maturitySchedule" in data and points:
            schedule = data["maturitySchedule"]
            if isinstance(schedule, list) and verified_maturities(schedule, points[-1]):
                row["maturitySchedule"] = schedule
            else:
                row["error"] = row.get("error") or "到期日明细与观测总额未核对一致"
        row["points"] = points if key in ("L05-01", "L05-02") else points[-36:]
        rows.append(row)
    return {"schemaVersion": 1, "checkedAt": now.isoformat(timespec="seconds"), "rows": rows}


def collect_adapter(name, as_of):
    try:
        module = importlib.import_module("." + name, __package__) if __package__ else importlib.import_module(name)
        return module.collect(as_of)
    except Exception as error:
        # Keep independent sources available. Do not log URLs or credential-bearing exceptions.
        print(f"宏观流动性 {name}: {type(error).__name__}", flush=True)
        return {}


def read_snapshot(path):
    try:
        with path.open(encoding="utf-8") as stream:
            snapshot = json.load(stream)
        if snapshot.get("schemaVersion") == 1 and isinstance(snapshot.get("rows"), list):
            return snapshot
    except (FileNotFoundError, ValueError, AttributeError):
        pass
    return {}


def save_snapshot(path, snapshot):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump(snapshot, stream, ensure_ascii=False, allow_nan=False, indent=2)
            stream.write("\n")
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def read_observations(refresh=False):
    with LOCK:
        previous = read_snapshot(SNAPSHOT)
        now = datetime.now(SHANGHAI)
        items = catalog()
        if (not refresh and previous.get("checkedAt", "")[:10] == now.date().isoformat()
                and {row['id'] for row in previous.get('rows', [])} == {row['id'] for row in items}):
            return previous
        with ThreadPoolExecutor(max_workers=len(ADAPTERS)) as pool:
            batches = pool.map(collect_adapter, ADAPTERS, [now.date()] * len(ADAPTERS))
            results = {key: value for batch in batches for key, value in batch.items()}
        snapshot = assemble(items, results, previous, now)
        save_snapshot(SNAPSHOT, snapshot)
        return snapshot


if __name__ == "__main__":
    data = read_observations(refresh=True)
    print(f"{sum(bool(item['points']) for item in data['rows'])}/{len(data['rows'])} 项有观测值 · {data['checkedAt']}")
