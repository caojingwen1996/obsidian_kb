"""Estimate the 515450 basket's TTM yield using its dated creation/redemption list."""
import json
from math import fsum, isfinite
from pathlib import Path
import re
import xml.etree.ElementTree as ET


SSE_PCF_PAGE = "https://www.sse.com.cn/disclosure/fund/etflist/detail.shtml?fundid=515450"
SSE_PCF_URL = "https://query.sse.com.cn/etfDownload/downloadETF2Bulletin.do?fundCode=515450"
SINA_PCF_URL = "https://money.finance.sina.com.cn/fund/go.php/vAkFundInfo_JJSGSHCFGXX/q/515450.phtml"
CONSTITUENT_COUNT = 50
BASKET_YIELD_FILENAME = "515450加权股息率.json"


def read_saved_basket_yield(path, day):
    try:
        result = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    if (isinstance(result, dict) and result.get("schemaVersion") == 1
            and result.get("instrumentId") == "515450" and result.get("date") == day
            and type(result.get("value")) in (int, float) and isfinite(result["value"]) and result["value"] >= 0
            and result.get("listedCount") == CONSTITUENT_COUNT
            and type(result.get("positiveCount")) is int and 0 < result["positiveCount"] <= CONSTITUENT_COUNT
            and isinstance(result.get("source"), str) and result["source"]):
        return result
    return None


def parse_sse_pcf(document, day):
    try:
        root = ET.fromstring(document)
    except ET.ParseError as error:
        raise ValueError("上交所申赎清单格式无效") from error
    if root.tag != "SSEPortfolioCompositionFile" or root.findtext("FundInstrumentID") != "515450":
        raise ValueError("上交所申赎清单的基金代码无法核验")
    if root.findtext("TradingDay") != day.replace("-", ""):
        return None
    return validate_quantities([(row.findtext("InstrumentID"), row.findtext("Quantity"))
                                for row in root.findall("./ComponentList/Component")], day)


def parse_sina_pcf(document, day):
    from bs4 import BeautifulSoup

    page = BeautifulSoup(document, "html.parser")
    if not page.title or "515450" not in page.title.get_text():
        raise ValueError("申赎清单的基金代码无法核验")
    rows = []
    for row in page.find_all("tr"):
        cells = [cell.get_text(strip=True) for cell in row.find_all("td", recursive=False)]
        if len(cells) < 8 or cells[2] != day or not re.fullmatch(r"\d{6}", cells[3]):
            continue
        rows.append((cells[3], cells[5]))
    return validate_quantities(rows, day)


def validate_quantities(rows, day):
    from tushare_client import a_share_ts_code

    quantities = {}
    for raw_code, raw_quantity in rows:
        if not re.fullmatch(r"\d{6}", raw_code or ""):
            raise ValueError("申赎清单包含无效证券代码")
        code = a_share_ts_code(raw_code)
        quantity = (raw_quantity or "").strip().replace(",", "")
        if code in quantities or not re.fullmatch(r"\d+(?:\.0+)?", quantity):
            raise ValueError(f"申赎清单存在重复证券或无效股数（{code}）")
        quantities[code] = int(quantity.split(".")[0])
    if len(quantities) != CONSTITUENT_COUNT or not any(quantities.values()):
        raise ValueError(f"{day} 申赎清单覆盖 {len(quantities)}/{CONSTITUENT_COUNT} 只或股数无效")
    return quantities


def calculate_basket_yield(quantities, daily_rows, day):
    observations = {}
    for row in daily_rows:
        code = row.get("ts_code")
        if not quantities.get(code) or row.get("trade_date") != day:
            continue
        if code in observations:
            raise ValueError(f"个股收盘数据重复（{code}）")
        observations[code] = row

    basket_values, contributions, missing = [], [], []
    for code, quantity in quantities.items():
        if quantity == 0:
            continue
        row = observations.get(code, {})
        close, dividend_yield = row.get("close"), row.get("dv_ttm")
        if (type(close) not in (int, float) or not isfinite(close) or close <= 0
                or type(dividend_yield) not in (int, float) or not isfinite(dividend_yield) or dividend_yield < 0):
            missing.append(code)
            continue
        value = quantity * close
        basket_values.append(value)
        contributions.append(value * dividend_yield)
    if missing or not basket_values:
        raise ValueError(f"同日个股收盘价或股息率缺失（{', '.join(missing)}）")
    return fsum(contributions) / fsum(basket_values)


def load_basket_inputs(day, fetch_text, client=None):
    from tushare_client import TushareClient

    quantities = parse_sse_pcf(fetch_text(SSE_PCF_URL, "dividend-basket-pcf"), day)
    source, source_url = "上海证券交易所", SSE_PCF_PAGE
    if quantities is None:
        quantities = parse_sina_pcf(fetch_text(SINA_PCF_URL, "dividend-basket-pcf"), day)
        source, source_url = "新浪财经（同日申赎清单）", SINA_PCF_URL
    if client is None:
        client = TushareClient(extra_env_paths=(Path(__file__).resolve().parents[1] / ".env",), retries=0)
    market_rows = client.call("daily_basic", trade_date=day, fields="ts_code,trade_date,close,dv_ttm")
    return quantities, market_rows, source, source_url


def load_dividend_basket_yield(day, fetch_text, client=None):
    quantities, market_rows, source, source_url = load_basket_inputs(day, fetch_text, client)
    return {
        "instrumentId": "515450",
        "date": day,
        "value": calculate_basket_yield(quantities, market_rows, day),
        "listedCount": len(quantities),
        "positiveCount": sum(quantity > 0 for quantity in quantities.values()),
        "source": source,
        "sourceUrl": source_url,
    }
