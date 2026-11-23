"""Economic calendar access shared by Python and MCP callers."""

from datetime import datetime, timedelta, timezone
import json

from tushare_client import TushareClient, TushareClientError, tushare_date, validate_params


def get_economic_calendar(client=None, *, date=None, start_date=None, end_date=None,
                          country=None, currency=None, event=None, use_cache=True, limit=None):
    """Query at most 31 days, retaining revisions and flagging possible upstream caps."""
    if type(use_cache) is not bool or (limit is not None and
            (type(limit) is not int or not 1 <= limit <= 10000)):
        raise TushareClientError("tushare-params", "invalid use_cache or limit")
    if date is not None:
        if start_date is not None or end_date is not None or not date:
            raise TushareClientError("tushare-params", "use date or a complete date range")
        start_date = end_date = date
    if not start_date or not end_date:
        raise TushareClientError("tushare-params", "date or start_date and end_date are required")
    start = datetime.strptime(tushare_date(start_date), "%Y%m%d").date()
    end = datetime.strptime(tushare_date(end_date), "%Y%m%d").date()
    if not 0 <= (end - start).days < 31:
        raise TushareClientError("tushare-params", "calendar range must contain 1 to 31 days")
    filters = {k: v for k, v in {"country": country, "currency": currency, "event": event}.items()
               if v is not None}
    validate_params("eco_cal", filters)
    client = client or TushareClient()
    rows, seen, queries, capped = [], set(), [], []
    duplicate_count = 0
    day = start
    while day <= end:
        batch = client.call_frame("eco_cal", date=day.strftime("%Y%m%d"),
                                  use_cache=use_cache, **filters)
        queries.append({"date": day.isoformat(), "row_count": len(batch)})
        if len(batch) >= 100:
            capped.append(day.isoformat())
        for row in batch:
            if row.get("date") != day.isoformat():
                raise TushareClientError("tushare-data", "calendar response date does not match request")
            # No stable event ID exists; only exact copies can safely be removed.
            key = json.dumps(row, sort_keys=True, ensure_ascii=False)
            if key in seen:
                duplicate_count += 1
                continue
            seen.add(key)
            rows.append(row)
        day += timedelta(days=1)
    rows.sort(key=lambda r: tuple(str(r.get(k) or "") for k in ("date", "time", "country", "event")))
    visible = rows[:limit] if limit is not None else rows
    return {
        "provider": "Tushare", "dataset": "eco_cal",
        "status": "partial" if capped else "ok" if rows else "empty",
        "requested_start": start.isoformat(), "requested_end": end.isoformat(), "filters": filters,
        "served_at": datetime.now(timezone.utc).isoformat(), "timezone": None,
        "rows": visible, "row_count": len(visible), "total_row_count": len(rows),
        "truncated": len(visible) < len(rows), "possible_upstream_truncation": bool(capped),
        "capped_dates": capped, "queries": queries, "duplicate_count": duplicate_count,
        "coverage_note": "Daily queries; 100 or more rows may be capped. No completeness guarantee. "
                         "Exact duplicates removed; differing revisions retained. Timezone unverified. "
                         "Values retain upstream strings, units and nulls; served_at is response time.",
    }


def calendar_tool():
    return {
        "name": "get_economic_calendar",
        "description": "全球财经日历，日期或最多31天区间逐日查询；单日100条标记可能截断。保留今值、前值、预测值原文及修订，时区未核验。",
        "inputSchema": {
            "type": "object",
            "properties": {
                **{key: {"type": "string", "minLength": 1, "description": "YYYYMMDD或YYYY-MM-DD"}
                   for key in ("date", "start_date", "end_date")},
                "country": {"type": "string", "minLength": 1, "description": "国家，如中国、美国"},
                "currency": {"type": "string", "minLength": 1, "description": "货币代码，如USD"},
                "event": {"type": "string", "minLength": 1, "description": "事件名，支持上游通配符，如*非农*"},
                "use_cache": {"type": "boolean", "default": True},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10000},
            },
            "oneOf": [
                {"required": ["date"], "not": {"anyOf": [{"required": ["start_date"]}, {"required": ["end_date"]}]}},
                {"required": ["start_date", "end_date"], "not": {"required": ["date"]}},
            ],
            "additionalProperties": False,
        },
    }
