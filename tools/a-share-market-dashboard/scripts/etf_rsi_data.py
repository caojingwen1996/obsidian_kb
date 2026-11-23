"""Fixed ETF histories for the monthly RSI page, using shared adjusted prices."""
from datetime import datetime
from pathlib import Path
import json
import os
import tempfile

try:
    from .shared_market_data import market_data, closed_cn_date, iso_day, CN
except ImportError:
    from shared_market_data import market_data, closed_cn_date, iso_day, CN

ETF_RSI_CODES = {"159915": "159915.SZ", "510500": "510500.SH"}
DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "指标与信号"


def etf_rsi_history(code, *, api=None, now=None, data_dir=DATA_DIR):
    if code not in ETF_RSI_CODES:
        raise ValueError("unsupported ETF code")
    now = now or datetime.now(CN)
    end = closed_cn_date(now).isoformat()
    path = Path(data_dir) / f"{code}.json"
    try:
        cached = json.loads(path.read_text(encoding="utf-8"))
        if cached.get("requestedEnd") == end and cached.get("code") == code and cached.get("daily"):
            return cached
    except (OSError, ValueError):
        pass
    result = (api or market_data()).query("get_fund_daily", ts_code=ETF_RSI_CODES[code],
        start_date="2010-01-01", end_date=end, adjustment="qfq")
    daily = [{"date": iso_day(row["trade_date"]), "close": row["close"]} for row in result["rows"]]
    if len({row["date"][:7] for row in daily}) < 7:
        raise ValueError("ETF history has fewer than seven monthly closes")
    payload = {"code": code, "daily": daily, "adjustment": "qfq", "requestedEnd": end,
        "updatedAt": now.isoformat(), "source": "Tushare fund_daily + fund_adj",
        "sourceUrl": "https://tushare.pro/document/2?doc_id=127", "anchorDate": result.get("anchor_date")}
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
    return payload
