"""Read PBOC monetary operation releases. Monetary amounts are in RMB 100 million."""
import calendar
import json
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html import unescape
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import Request, urlopen

ROOT = "https://www.pbc.gov.cn"
BASE = ROOT + "/zhengcehuobisi/125207/125213/"
INDEX = {
    "monthly": BASE + "5727710/index.html",
    "repo": BASE + "125431/5492845/index.html",
    "mlf": BASE + "125437/125446/125873/index.html",
    "daily": BASE + "125431/125475/index.html",
    "psl": BASE + "125437/2161446/2161457/index.html",
    "quarter": ROOT + "/zhengcehuobisi/125207/125227/125957/index.html",
}
STRUCT = BASE + "125437/4634692/4634700/index.html"
ARCHIVE = Path(__file__).resolve().parents[1] / "data" / "宏观流动性" / "cn-tools-history.json"
CNDATE = r"(\d{4})年(\d{1,2})月(\d{1,2})日"
DAY = timedelta(days=1)
NOTE_MED = "已核验的1年期MLF与3至12个月买断式逆回购，分别按合同期限归类；不含结构性工具和国库现金管理。"
NOTE_SHORT = "月度逆回购净投放扣除已核验买断式逆回购净投放。含隔夜、7天等短期逆回购。"
SPECS = {  # source, update frequency, interpretation
    "L03-01": ("monthly", "monthly", NOTE_MED),
    "L03-02": ("monthly", "monthly", "月表未列出PSL及其他结构性工具逐笔合同期限，无法识别超过1年的净投放额。"),
    "L03-03": ("monthly", "monthly", NOTE_SHORT + "另计央行披露的短期常备借贷便利（SLF）。"),
    "L04-02": ("monthly", "event", "央行月表的准备金投放金额，日期为报告月末。横线代表无单列数值。"),
    "L04-03": ("monthly", "monthly", "直接取央行月表中MLF净投放。"),
    "L04-04": ("repo", "monthly", "优先使用月表单列数据；合并披露后，按固定数量招标金额减当月到期本金计算。"),
    "L04-05": ("monthly", "monthly", "央行月表中国债买卖净投放。"),
    "L04-06": ("monthly", "monthly", NOTE_SHORT),
    "L05-01": ("monthly", "monthly", "优先采用央行工具月表或PSL公告披露的净投放；早期未单列净额的月份按连续月末余额之差计算。负值为净归还。"),
    "L05-02": ("psl", "monthly", "以央行公布的月末PSL余额为基准，连续累加随后各月官方净投放；遇缺月停止推算。"),
    "L05-03": ("quarter", "quarterly", "执行报告披露银行贷款签约或累计发放金额，尚未取得央行股票回购增持再贷款单项期末余额。"),
    "L05-04": ("quarter", "quarterly", "仅取央行单列期末余额。后续报告的授信额度、银行累计放款和多工具合计均属其他口径。"),
    "L05-05": ("quarter", "quarterly", "取全国支农支小再贷款期末余额。历史分列时加总两项，保留原文披露精度。"),
    "L06-03": ("repo", "daily", "已发起的固定量买断式逆回购与1年期MLF未来90日预计到期本金。依据央行招标期限并按节假日顺延。"),
    "L06-06": ("daily", "daily", "已操作的短期逆回购未来90日预计到期本金。按中标量及固定量招标公告计算，遇节假日顺延。"),
}


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=6) as response:
        return response.read()


def plain(markup):
    return re.sub(r"\s+", "", unescape(re.sub(r"<[^>]+>", "", markup))).replace("\u3000", "")


def latest_index(url):
    html = fetch(url).decode("utf-8-sig")
    entries = []
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", html, re.S | re.I):
        anchor = re.search(r'<a\b[^>]*href="([^"]+)"[^>]*istitle="true"[^>]*>(.*?)</a>', row, re.S | re.I)
        stamp = re.search(r'>(\d{4}-\d{2}-\d{2})</span>', row)
        if anchor and stamp:
            entries.append((urljoin(url, anchor[1]), plain(anchor[2]), stamp[1]))
    if not entries:
        raise ValueError("栏目未返回带发布日期的公告")
    nxt = re.search(r'tagname="(/[^"]+)"[^>]*>下一页</a>', html)
    return entries, urljoin(url, nxt[1]) if nxt else None


def month_end(y, m):
    return date(y, m, calendar.monthrange(y, m)[1])


def cn_date(match):
    return date(*map(int, match.groups()[:3]))


def rows(body):
    return [[plain(cell) for cell in re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.S | re.I)]
            for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', body, re.S | re.I)]


def article(url):
    text = fetch(url).decode("utf-8-sig")
    body = re.search(r'<div\b[^>]*id="zoom"[^>]*>(.*?)</div>', text, re.S | re.I)
    if not body:
        raise ValueError("公告正文无法识别")
    return body[1]


def monthly_data(title, body):
    ym = re.match(r'(\d{4})年(\d+)月中央银行各项工具', title)
    table = rows(body)
    if not ym or "单位：亿元" not in plain(body) or table[0][-3:] != ["投放", "回笼", "净投放"]:
        raise ValueError("月表标题、单位或列头已变化")
    result = {}
    for row in table[1:]:
        if len(row) not in (4, 5):
            continue
        key = row[-4]
        values = [int(v.replace(",", "")) if re.fullmatch(r"[-+]?\d[\d,]*", v) else None for v in row[-3:]]
        if all(v is not None for v in values) and values[0] - values[1] != values[2]:
            raise ValueError("投放与回笼未能勾稽")
        result[key] = values
    if not any("MLF" in k for k in result):
        raise ValueError("月表缺少MLF行")
    return {"date": month_end(*map(int, ym.groups())).isoformat(), "rows": result}


def operation_data(kind, body):
    text = plain(body)
    if kind == "daily" and "央行票据" in text and "逆回购" not in text:
        return {"deals": []}
    when = re.search(CNDATE, text)
    if not when:
        # Pre-June 2025 buyout releases give a monthly total without individual dates.
        if kind == "repo" and "买断式逆回购操作情况" in text and re.match(r"(为保持.{0,20}，)?\d{4}年\d+月中国人民银行", text):
            return {"deals": []}
        raise ValueError("未识别操作日期")
    start = cn_date(when)
    deals = []

    def add(label, amount, due, term):
        if label == "short":
            year, zero_month = divmod(start.year * 12 + start.month - 1 + 3, 12)
            month = zero_month + 1
            medium_start = date(year, month, min(start.day, calendar.monthrange(year, month)[1]))
            if due >= medium_start:
                raise ValueError("新逆回购期限达到3个月，须核对分类后纳入")
        deals.append({"kind": label, "date": start.isoformat(), "due": due.isoformat(),
                      "value": int(amount), "term": term})

    if kind == "mlf":
        quantity = re.search(r"开展(?:了)?(\d+)亿元(?:中期借贷便利|MLF)操作", text)
        if not quantity or not re.search(r"期限(?:为)?1年", text):
            raise ValueError("未取得MLF固定操作量或1年期限")
        due = date(start.year + 1, start.month, min(start.day, calendar.monthrange(start.year + 1, start.month)[1]))
        add("mlf", quantity[1], due, "1年")
    elif "买断式逆回购" in text:
        parts = re.findall(r"(\d+)个月[（(](\d+)天[）)](\d+)亿元", text)
        if not parts:
            qty = re.search(r"开展(?:了)?(\d+)亿元买断式逆回购", text)
            term = re.search(r"(\d+)个月[（(](\d+)天[）)]", text)
            if not qty or not term:
                raise ValueError("未取得买断式操作量与期限")
            parts = [(term[1], term[2], qty[1])]
        explicit = re.search(r"到期日为" + CNDATE, text)
        for months, days, amount in parts:
            due = start + timedelta(days=int(days))
            if explicit and due != cn_date(explicit):
                raise ValueError("买断式操作到期日与合同天数不符")
            add("buyout", amount, due, months + "个月")
    elif kind == "daily":
        for row in rows(body):
            if row and re.fullmatch(r"隔夜|\d+天(?:期)?", row[0]) and re.fullmatch(r"[\d,]+亿元?", row[-1]):
                term = row[0]
                days = 1 if term == "隔夜" else int(re.search(r"\d+", term)[0])
                add("short", re.sub(r"\D", "", row[-1]), start + timedelta(days=days), term)
        for quantity, term in re.findall(r"同时[，,]开展了([\d,]+)亿元(隔夜|\d+天期)逆回购", text):
            days = 1 if term == "隔夜" else int(re.search(r"\d+", term)[0])
            if not any(deal["due"] == (start + timedelta(days=days)).isoformat() for deal in deals):
                add("short", quantity.replace(",", ""), start + timedelta(days=days), term)
        if not deals:
            if "未开展" not in text and "不开展" not in text:
                raise ValueError("逐日交易公告未取得分期限中标量")
    else:
        short = re.search(r"开展(?:了)?(\d+)亿元(\d+)天期逆回购", text)
        if not short:
            raise ValueError("逆回购招标公告工具或期限发生变化")
        add("short", short[1], start + timedelta(days=int(short[2])), short[2] + "天")
    return {"deals": deals}


def quarterly_data(title, body, url):
    if not re.search(r"第[一二三四]季度", title):
        raise ValueError("季报标题无法识别")
    year, q = re.search(r"(\d{4})年第([一二三四])季度", title).groups()
    month = ("一二三四".index(q) + 1) * 3
    doc = re.search(r'href="([^"]+\.pdf)"', body, re.I)
    if not doc:
        raise ValueError("季报未附可读PDF")
    from pypdf import PdfReader
    docurl = urljoin(url, doc[1])
    pdf = PdfReader(BytesIO(fetch(docurl)))
    report = "".join(re.sub(r"\s+", "", page.extract_text() or "") for page in pdf.pages[:36])
    period = str(month) + r"月末" if month != 12 else rf"(?:{year}年末|12月末)"
    names = {"L05-03": "股票回购增持再贷款", "L05-04": "科技创新和技术改造再贷款", "L05-05": "支农支小再贷款"}
    vals = {}
    for key, name in names.items():
        pattern = period + r"[，,](?:全国)?" + name + r"余额(?:为)?([\d.]+)(万亿元|亿元)"
        m = re.search(pattern, report)
        if m:
            vals[key] = round(float(m[1]) * (10000 if m[2] == "万亿元" else 1))
    split = re.search(period + r"[，,]全国支农再贷款余额(?:为)?([\d.]+)(万亿元|亿元)[、，]支小再贷款余额(?:为)?([\d.]+)(万亿元|亿元)", report)
    if split:
        vals["L05-05"] = round(float(split[1]) * (10000 if split[2] == "万亿元" else 1) + float(split[3]) * (10000 if split[4] == "万亿元" else 1))
    return {"date": month_end(int(year), month).isoformat(), "values": vals, "pdf": docurl}


def psl_observation(title, body):
    text = plain(body)
    months = re.findall(r"(\d{4})年(\d+)月", title)
    balance = re.search(r"(?:抵押补充贷款|PSL)余额(?:与上月持平，)?(?:仍?为)?([\d.]+)亿元", text)
    if not months or not balance:
        raise ValueError("PSL余额未单列")
    # The first release spans April 2014 to May 2015 and reports one ending balance.
    record = {"date": month_end(*map(int, months[-1])).isoformat(), "value": float(balance[1])}
    flow = re.search(r"(净归还|净新增|净增加|净减少|净发放|净收回)(?:抵押补充贷款|PSL)(?:共)?([\d.]+)亿元", text)
    if flow and len(months) == 1:
        record["net"] = float(flow[2]) * (-1 if flow[1] in ("净归还", "净减少", "净收回") else 1)
    return record


def parse(kind, info):
    url, title, published = info
    body = article(url)
    if kind == "monthly":
        record = monthly_data(title, body)
    elif kind == "quarter":
        record = quarterly_data(title, body, url)
    elif kind == "psl":
        record = psl_observation(title, body)
    else:
        record = operation_data(kind, body)
    return dict(record, url=url, published=published)


def update(kind, known, as_of):
    url = INDEX[kind]
    records = {record["url"]: record for record in known}
    windows = {"daily": 100, "repo": 620, "mlf": 620, "quarter": 750, "psl": 1100, "monthly": 730}
    cutoff = (as_of - timedelta(days=windows[kind])).isoformat()
    pending = []
    for _ in range(8):
        entries, url = latest_index(url)
        for link, title, published in entries:
            if link in records or not cutoff <= published <= as_of.isoformat():
                continue
            if kind == "quarter" and not re.search("第[一二三四]季度中国货币政策执行报告", title):
                continue
            if kind == "repo" and "招标公告" not in title:
                continue
            if kind == "mlf" and "招标公告" not in title:
                continue
            pending.append((link, title, published))
        if not url or min(item[2] for item in entries) <= cutoff:
            break
    else:
        raise ValueError(f"栏目8页未覆盖{cutoff}以来的全部公告")
    errors = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for item, future in [(item, pool.submit(parse, kind, item)) for item in pending]:
            try:
                records[item[0]] = future.result()
            except Exception as exc:
                errors.append(item[2] + " " + str(exc))
    return sorted(records.values(), key=lambda r: r["published"]), "；".join(errors[:3])


def business_day(day, calendars):
    policy = calendars.get(str(day.year))
    if not policy:
        raise ValueError(f"{day.year}年节假日安排尚未核验")
    key = day.isoformat()[5:]
    if key in policy["open"]:
        return True
    return day.weekday() < 5 and not any(first <= key <= last for first, last in policy["closed"])


def due_date(deal, calendars):
    day = date.fromisoformat(deal["due"])
    while not business_day(day, calendars):
        day += DAY
    return day


def calculate(data, as_of, errors):
    cutoff = as_of.isoformat()
    records = {k: [r for r in data.get(k, []) if r["published"] <= cutoff] for k in INDEX}
    result = {
        key: {"unit": "亿元", "source": "中国人民银行", "url": INDEX[kind], "frequency": freq, "note": note, "points": []}
        for key, (kind, freq, note) in SPECS.items()
    }
    result["L03-01"]["displayName"] = "中期净投放（MLF及买断式逆回购）"
    result["L03-03"]["displayName"] = "短期净投放（逆回购及SLF）"
    result["L06-03"]["displayName"] = "MLF及买断式逆回购到期（未来90天）"
    result["L06-06"]["displayName"] = "短期逆回购到期（未来90天）"
    for key, qualifier in {"L03-01": "仅含已核验工具", "L03-03": "仅含已核验工具",
                           "L06-03": "预计到期", "L06-06": "预计到期"}.items():
        result[key]["qualifier"] = qualifier
    result["L03-02"]["error"] = result["L03-02"]["note"]
    result["L05-03"]["error"] = result["L05-03"]["note"]

    def add(key, stamp, value, url):
        if value is not None:
            result[key]["points"].append({"date": stamp, "value": value})
            result[key]["url"] = url

    # All three feeds refer to different auction methods. Some daily bulletins also
    # repeat tenders, so de-duplicate matching operations across feeds only.
    deals = []
    seen = set()
    for kind in ("repo", "daily", "mlf"):
        for row in records[kind]:
            for item in row["deals"]:
                ident = (item["kind"], item["date"], item["due"], item["value"])
                if ident not in seen and item["date"] <= cutoff:
                    deals.append(dict(item, url=row["url"]))
                    seen.add(ident)
    audit_end = data["verifiedThrough"]
    cal = data["settlementCalendar"]
    # The published combined bucket also includes short repos. Only decompose
    # it after we have the full lookback for gross buyouts and maturities.
    net_by_month = defaultdict(int)
    unknown_tenor = set()
    for deal in deals:
        if deal["kind"] != "buyout":
            continue
        issue = deal["date"][:7]
        net_by_month[issue] += deal["value"]
        try:
            due = due_date(deal, cal).isoformat()[:7]
        except ValueError:
            due = None
        if due:
            net_by_month[due] -= deal["value"]
        if not re.fullmatch(r"(?:[3-9]|1[0-2])个月", deal["term"]):
            unknown_tenor.update((issue, due))

    psl_balance = {r["date"]: (r["value"], r["url"]) for r in records["psl"]}
    psl_net = {}
    for row in records["psl"]:
        stamp = row["date"]
        previous = (date.fromisoformat(stamp).replace(day=1) - DAY).isoformat()
        if "net" in row:
            psl_net[stamp] = (row["net"], row["url"])
        elif previous in psl_balance:
            psl_net[stamp] = (round(row["value"] - psl_balance[previous][0], 6), row["url"])
    for row in sorted(records["monthly"], key=lambda r: r["date"]):
        stamp, values, url = row["date"], row["rows"], row["url"]
        month = stamp[:7]

        def value(name, index=2):
            return values.get(name, [None, None, None])[index]

        mlf = value("中期借贷便利（MLF）")
        psl = value("抵押补充贷款（PSL）")
        add("L04-03", stamp, mlf, url)
        if psl is not None:
            psl_net[stamp] = (psl, url)
        add("L04-02", stamp, value("调整法定存款准备金率", 0), url)
        add("L04-05", stamp, value("公开市场国债买卖"), url)
        prev = (date.fromisoformat(stamp).replace(day=1) - DAY).isoformat()
        if stamp not in psl_balance and prev in psl_balance and psl is not None:
            psl_balance[stamp] = (psl_balance[prev][0] + psl, url)
        buyout = value("买断式逆回购")
        short = value("短期逆回购")
        # Outside the packaged archive, the rolling tender query covers 620 days.
        # Reserve a full year of prior issuance for contracts in the medium bucket.
        window_start = as_of - timedelta(days=620 - 366)
        covered = stamp <= audit_end or date.fromisoformat(stamp).replace(day=1) >= window_start
        if buyout is None and covered and month >= "2025-12" and str(date.fromisoformat(stamp).year) in cal and (not errors.get("repo") or stamp <= audit_end):
            if "其他期限逆回购" in values and any(d["date"][:7] == month and d["kind"] == "buyout" for d in deals):
                buyout = net_by_month[month]
                repo_values = [v[-1] for key, v in values.items() if "逆回购" in key]
                if all(v is not None for v in repo_values):
                    short = sum(repo_values) - buyout
        add("L04-04", stamp, buyout, url if value("买断式逆回购") is not None else INDEX["repo"])
        add("L04-06", stamp, short, url)
        # Full expiry detail starts in June 2025; the longest buyout was six months.
        if month >= "2025-12" and month not in unknown_tenor and mlf is not None and buyout is not None:
            if any(d["kind"] == "mlf" and d["date"][:7] == month for d in deals):
                add("L03-01", stamp, mlf + buyout, url)
        slf = value("常备借贷便利（SLF）")
        if slf is not None and short is not None:
            add("L03-03", stamp, slf + short, url)
    for stamp, (value, url) in sorted(psl_net.items()):
        add("L05-01", stamp, value, url)
    for stamp, (value, url) in sorted(psl_balance.items()):
        add("L05-02", stamp, value, url)
    if result["L05-02"]["points"] and result["L05-02"]["points"][-1]["date"] not in {r["date"] for r in records["psl"]}:
        result["L05-02"]["qualifier"] = "余额推算"
    quarters = records["quarter"] + [r for r in data["structuralTables"] if r["published"] <= cutoff]
    for row in sorted(quarters, key=lambda r: r["date"]):
        for key, val in row["values"].items():
            add(key, row["date"], val, row.get("pdf", row["url"]))
            result[key].pop("error", None)

    for key, kinds, feeds in [("L06-03", {"mlf", "buyout"}, ["mlf", "repo"]),
                              ("L06-06", {"short"}, ["daily", "repo"])]:
        try:
            end = as_of + timedelta(days=90)
            for year in range(as_of.year, end.year + 1):
                if str(year) not in cal:
                    raise ValueError(f"{year}年节假日安排尚未核验")
            if any(errors.get(feed) for feed in feeds) and cutoff > audit_end:
                raise ValueError("公告刷新不完整，无法核实当前到期合计")
            if not records[feeds[0]]:
                raise ValueError("缺少该日期以前的操作公告")
            lookbacks = {"mlf": 366, "repo": 366 if key == "L06-03" else 90, "daily": 90}
            for feed in feeds:
                earliest = min((r["published"] for r in records[feed]), default=cutoff)
                if (as_of - date.fromisoformat(earliest)).days < lookbacks[feed]:
                    raise ValueError("逐笔操作公告未覆盖全部尚未到期的合同")
            if any(not records[f] or (as_of - date.fromisoformat(max(r["published"] for r in records[f]))).days > 62 for f in feeds):
                raise ValueError("近两个月未取得完整操作公告，暂不计算到期合计")
            if key == "L06-06":
                last_day = as_of
                while not business_day(last_day, cal):
                    last_day -= DAY
                if not any(d["kind"] == "short" and d["date"] == last_day.isoformat() for d in deals):
                    raise ValueError("最近交易日的短期逆回购成交公告尚未取得")
            schedule = defaultdict(int)
            for deal in deals:
                if deal["kind"] in kinds and deal["value"] and deal["due"] >= (as_of - timedelta(days=15)).isoformat():
                    if deal["due"] > end.isoformat():
                        continue
                    due = due_date(deal, cal)
                    if as_of < due <= end:
                        schedule[due.isoformat()] += deal["value"]
            result[key]["maturitySchedule"] = [{"date": d, "value": v} for d, v in sorted(schedule.items())]
            add(key, cutoff, sum(schedule.values()), INDEX[feeds[-1]] if key == "L06-03" else INDEX["daily"])
        except ValueError as exc:
            result[key]["error"] = str(exc)

    for key, (feed, _, _) in SPECS.items():
        item = result[key]
        affected = {feed}
        if key in ("L03-01", "L03-03", "L04-06", "L04-04"):
            affected.update(("monthly", "repo"))
        if key == "L05-02":
            affected.add("monthly")
        failures = [errors[f] for f in sorted(affected) if errors.get(f)]
        if failures:
            item["error"] = "央行公告读取不完整：" + "；".join(failures)
        if not item["points"] and not item.get("error"):
            item["error"] = "截至观测日，尚未取得该口径的已披露数值"
    return result


def collect(as_of):
    data = json.loads(ARCHIVE.read_text(encoding="utf-8"))
    errors = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {k: pool.submit(update, k, data[k], as_of) for k in INDEX}
        for k, job in jobs.items():
            try:
                data[k], errors[k] = job.result()
            except Exception as exc:
                errors[k] = str(exc)
    return calculate(data, as_of, errors)
