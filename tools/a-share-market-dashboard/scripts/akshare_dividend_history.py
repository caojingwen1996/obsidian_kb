"""Fixed CSI 000922 daily closes via bounded AKShare workers and isolated cache."""
from copy import deepcopy
from datetime import datetime, time, timedelta
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from tempfile import NamedTemporaryFile
from threading import Lock
from time import monotonic
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
SHANGHAI = ZoneInfo("Asia/Shanghai")
SOURCES = {"tencent": ("腾讯财经", "https://gu.qq.com/sh000922/zs"),
           "sina": ("新浪财经", "https://finance.sina.com.cn/realstock/company/sh000922/nc.shtml")}


def validate_prices(rows, now):
    if not isinstance(rows, list) or not rows:
        raise ValueError("未返回指数日线")
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("日线记录无效")
        day, close = row.get("date"), row.get("close")
        try:
            parsed = datetime.strptime(day, "%Y-%m-%d").date()
        except (TypeError, ValueError):
            raise ValueError("日线日期无效") from None
        if day != parsed.isoformat() or parsed.weekday() >= 5:
            raise ValueError("日线包含非交易日期")
        if parsed > now.date() or (parsed == now.date() and now.time() < time(15, 15)):
            continue
        if isinstance(close, bool) or not isinstance(close, (int, float)) or not math.isfinite(close) or close <= 0:
            raise ValueError("日线收盘价无效")
        if day in result and result[day] != close:
            raise ValueError("同日收盘价冲突")
        result[day] = close
    if not result:
        raise ValueError("没有已收盘的指数日线")
    return [{"date": day, "close": result[day]} for day in sorted(result)]


def fetch_akshare_prices(provider):
    if provider not in SOURCES:
        raise ValueError("不支持的行情来源")
    executable = ROOT / ".venv-akshare" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    python = os.environ.get("AKSHARE_PYTHON") or (str(executable) if executable.exists() else sys.executable)
    try:
        response = subprocess.run([python, str(Path(__file__).resolve()), "--worker", provider],
                                  capture_output=True, text=True, encoding="utf-8", timeout=25, check=True)
        return json.loads(response.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        raise RuntimeError(f"AKShare · {SOURCES[provider][0]}读取失败或超时") from None


def write_cache(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, suffix=".tmp", delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(payload, handle, ensure_ascii=False, allow_nan=False)
            handle.write("\n")
        os.replace(temporary, path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


class AKShareDividendHistory:
    def __init__(self, path, loader=None, clock=None):
        self.path = Path(path)
        self.loader = loader or fetch_akshare_prices
        self.clock = clock or (lambda: datetime.now(SHANGHAI))
        self.lock, self.expires, self.latest = Lock(), 0.0, None

    def _saved(self, now):
        try:
            payload = json.loads(self.path.read_text(encoding="utf-8"))
            if payload.get("schemaVersion") != 1 or payload.get("instrumentId") != "000922" or payload.get("provider") != "akshare" or payload.get("sourceKey") not in SOURCES:
                return None
            payload["data"] = validate_prices(payload["data"], now)
            payload["lastDate"] = payload["data"][-1]["date"]
            return payload
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return None

    def query(self, force=False):
        with self.lock:
            now = self.clock().astimezone(SHANGHAI)
            if not force and self.latest and monotonic() < self.expires:
                return deepcopy({**self.latest, "cacheHit": True})
            previous = self._saved(now)
            if not force and previous and self.latest is None:
                try:
                    age = (now - datetime.fromisoformat(previous["fetchedAt"])).total_seconds()
                    if 0 <= age < 600:
                        self.latest, self.expires = previous, monotonic() + 600-age
                        return deepcopy({**previous, "cacheHit": True})
                except (KeyError, ValueError, TypeError):
                    pass
            errors = []
            for provider in SOURCES:
                try:
                    rows = validate_prices(self.loader(provider), now)
                    if previous and (rows[-1]["date"] < previous["lastDate"] or len(rows) < min(len(previous["data"]), 1000)):
                        raise ValueError("返回日线较已有缓存倒退或历史不足")
                    payload = {"schemaVersion": 1, "instrumentId": "000922", "symbol": "sh000922", "provider": "akshare",
                               "sourceKey": provider, "source": "AKShare · " + SOURCES[provider][0], "sourceUrl": SOURCES[provider][1],
                               "status": "updated", "cacheHit": False, "fetchedAt": now.isoformat(), "lastAttemptAt": now.isoformat(),
                               "firstDate": rows[0]["date"], "lastDate": rows[-1]["date"], "data": rows,
                               "message": "日线读取成功；收盘日期以实际返回为准。", "warnings": errors.copy()}
                except Exception:
                    errors.append(f"{SOURCES[provider][0]}读取或校验失败")
                    continue
                try:
                    write_cache(self.path, payload)
                except OSError:
                    payload["warnings"].append("日线已读取，但本地缓存保存失败")
                self.latest, self.expires = payload, monotonic()+600
                return deepcopy(payload)
            payload = {**(previous or {"schemaVersion": 1, "instrumentId": "000922", "provider": "akshare", "data": [], "lastDate": None}),
                       "status": "cached" if previous else "missing", "cacheHit": bool(previous), "lastAttemptAt": now.isoformat(),
                       "message": "行情更新失败，保留上次成功日线。" if previous else "AKShare日线暂不可用，请稍后重试。", "warnings": errors}
            self.latest, self.expires = payload, monotonic()+30
            return deepcopy(payload)


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "--worker" or sys.argv[2] not in SOURCES:
        raise SystemExit(2)
    try:
        import contextlib
        import akshare as ak
        provider = sys.argv[2]
        with contextlib.redirect_stdout(sys.stderr):
            if provider == "tencent":
                function = getattr(ak, "index_zh_daily_tx", None) or getattr(ak, "stock_zh_index_daily_tx")
                now = datetime.now(SHANGHAI)
                frame = function(symbol="sh000922", start_date=(now-timedelta(days=6*366)).strftime("%Y%m%d"), end_date=now.strftime("%Y%m%d"))
            else:
                function = getattr(ak, "index_zh_daily_sina", None) or getattr(ak, "stock_zh_index_daily")
                frame = function(symbol="sh000922")
        frame = frame[["date", "close"]].copy()
        frame["date"] = frame["date"].astype(str)
        print(frame.to_json(orient="records", force_ascii=False))
    except Exception:
        raise SystemExit(1)
