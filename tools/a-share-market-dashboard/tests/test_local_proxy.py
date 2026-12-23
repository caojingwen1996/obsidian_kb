from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, urlparse
from urllib.request import Request, urlopen

from scripts.local_proxy import (
    DEFAULT_PORT,
    DIVIDEND_WORKBOOK_PATH,
    RouteError,
    UpstreamError,
    apply_todo_json_action,
    append_review_diary_entry,
    build_upstream_url,
    create_server,
    delete_bbxm_featured_post,
    fetch_fugui_candidate,
    fetch_legacy_index_history as fetch_index_history,
    fetch_market_margin,
    fetch_market_snapshot,
    fetch_yahoo_nasdaq100_snapshot as fetch_nasdaq100_snapshot,
    fetch_stock_close_performance,
    fetch_stock_dividend_yield,
    fetch_legacy_stock_quote as fetch_stock_quote,
    fetch_usd_jpy,
    fetch_us_dollar_index,
    fetch_us_treasury_yield,
    parse_damodaran_erp,
    parse_fed_policy_targets,
    fetch_youzhiyouxing_temperature,
    list_review_diaries,
    normalize_nasdaq100_chart,
    normalize_review_diary_payload,
    open_dividend_workbook,
    parse_json_payload,
    parse_youzhiyouxing_temperature,
    rerender_tracking_reports,
)
from tushare_client import token_from_env_file


DASHBOARD = Path(__file__).resolve().parents[1] / "a-share-market-dashboard.html"
REPORT_PATH = "/sources/automations/支柱产业/电网/2026-07-17-十五五电网投资与电网行业完整分析报告.html"
WEBPAGE_PATH = "/sources/webpages/2026-07-15-航天电子卖方评级与近期催化剂检索记录.md"
PAPER_PATH = "/sources/papers/航天电子机构研报-2026-07-15/2025年年度报告.pdf"
WORKBENCH_PATH = "/workbench/index.md"
DAILY_MONITOR_PATH = "/data/601208-东材科技-每日监控-2026-08-06.md"


def read_text(url):
    with urlopen(url, timeout=3) as response:
        return response.read().decode("utf-8")


def read_json(url):
    return json.loads(read_text(url))


class DataFrameStub:
    def __init__(self, rows):
        self.rows = rows

    def to_dict(self, orient):
        if orient != "records":
            raise ValueError("unsupported orient")
        return self.rows


@contextmanager
def running_server(fetcher):
    with TemporaryDirectory() as temporary_directory:
        portfolio_path = Path(temporary_directory) / "portfolio.json"
        server = create_server(
            port=0,
            fetcher=fetcher,
            dashboard_path=DASHBOARD,
            portfolio_path=portfolio_path,
            review_diary_dir=Path(temporary_directory) / "workbench" / "journal",
        )
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        host, port = server.server_address
        try:
            yield f"http://{host}:{port}"
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=3)


class RouteTests(unittest.TestCase):
    def test_dashboard_uses_a_fixed_default_port(self):
        self.assertEqual(DEFAULT_PORT, 49888)

    def test_builds_only_allowlisted_index_history_url(self):
        url = build_upstream_url(
            "/api/eastmoney-kline",
            {"secid": ["1.000300"], "limit": ["3000"]},
        )

        parsed = urlparse(url)
        self.assertEqual(parsed.hostname, "push2his.eastmoney.com")
        self.assertEqual(parse_qs(parsed.query)["secid"], ["1.000300"])
        self.assertEqual(parse_qs(parsed.query)["lmt"], ["3000"])

    def test_rejects_unknown_route_and_invalid_index(self):
        with self.assertRaises(RouteError):
            build_upstream_url("/api/unknown", {})
        with self.assertRaises(RouteError):
            build_upstream_url(
                "/api/eastmoney-kline",
                {"secid": ["https://example.com"], "limit": ["3000"]},
            )

    def test_nasdaq_etf_history_is_allowlisted_with_forward_adjustment(self):
        url = build_upstream_url('/api/eastmoney-kline', {'secid': ['0.159941'], 'limit': ['4000']})
        query = parse_qs(urlparse(url).query)
        self.assertEqual(query['secid'], ['0.159941'])
        self.assertEqual(query['fqt'], ['1'])
        self.assertEqual(query['lmt'], ['4000'])

    def test_nasdaq_etf_history_uses_tencent_fallback(self):
        rows = [[(date(2025, 1, 1) + timedelta(days=i)).isoformat(), '4', '4.2', '4.3', '3.9', '100'] for i in range(250)]

        def fake_fetch(url, source):
            if 'push2his.eastmoney.com' in url:
                return {'data': None}
            self.assertIn('sz159941', url)
            return {'data': {'sz159941': {'qfqday': rows}}}

        payload = fetch_index_history('0.159941', 250, fetcher=fake_fetch)
        self.assertEqual(len(payload['data']['klines']), 250)
        self.assertEqual(payload['proxySource'], '腾讯行情')

    def test_nasdaq_etf_history_paginates_beyond_tencent_640_row_limit(self):
        rows = [[(date(2024, 1, 1) + timedelta(days=i)).isoformat(), '4', '4.2', '4.3', '3.9', '100'] for i in range(700)]
        calls = []

        def fake_fetch(url, source):
            if 'push2his.eastmoney.com' in url:
                return {'data': None}
            parameter = parse_qs(urlparse(url).query)['param'][0].split(',')
            end, count = parameter[3], int(parameter[4])
            self.assertLessEqual(count, 640)
            calls.append(end)
            page = [row for row in rows if not end or row[0] <= end][-count:]
            return {'data': {'sz159941': {'qfqday': page}}}

        payload = fetch_index_history('0.159941', 4000, fetcher=fake_fetch)
        self.assertEqual(len(calls), 2)
        self.assertEqual(len(payload['data']['klines']), 700)
        self.assertTrue(payload['data']['klines'][0].startswith(rows[0][0]))
        self.assertTrue(payload['data']['klines'][-1].startswith(rows[-1][0]))

    def test_builds_stock_quote_url_for_valid_a_share_secids(self):
        for secid in (
            "0.300001",
            "1.600000",
            "1.688102",
        ):
            with self.subTest(secid=secid):
                url = build_upstream_url(
                    "/api/stock-quote",
                    {"secid": [secid]},
                )

                parsed = urlparse(url)
                query = parse_qs(parsed.query)
                self.assertEqual(parsed.hostname, "push2.eastmoney.com")
                self.assertEqual(parsed.path, "/api/qt/stock/get")
                self.assertEqual(query["secid"], [secid])
                self.assertEqual(query["fields"], ["f43,f57,f58,f60,f86,f170"])

        for bad_secid in ("https://example.com", "2.600000", "1.60000", "sh600000"):
            with self.subTest(secid=bad_secid):
                with self.assertRaises(RouteError):
                    build_upstream_url(
                        "/api/stock-quote",
                        {"secid": [bad_secid]},
                    )

class PayloadTests(unittest.TestCase):
    def test_fed_policy_targets_use_effective_dates_and_omit_future_changes(self):
        document = '''<h4>2026</h4><div><table><thead><tr><th>Level (%)</th></tr></thead><tbody>
          <tr><td>December 10</td><td>25</td><td>0</td><td>4.00-4.25</td></tr>
          <tr><td>September 17</td><td>25</td><td>0</td><td>3.75–4.00</td></tr></tbody></table></div>
          <h4>2025</h4><table><tr><th>Level (%)</th></tr>
          <tr><td>December 11</td><td>0</td><td>25</td><td>3.50-3.75</td></tr></table>'''
        payload = parse_fed_policy_targets(document, date(2026, 12, 9))
        self.assertEqual(payload, {"asOf": "2026-12-09", "rows": [
            {"date": "2025-12-11", "lower": 3.50, "upper": 3.75},
            {"date": "2026-09-17", "lower": 3.75, "upper": 4.00},
        ]})
        with self.assertRaises(UpstreamError):
            parse_fed_policy_targets(document.replace('3.75–4.00', 'unexpected'), date(2026, 12, 9))

    def test_damodaran_erp_uses_only_current_trailing_cash_yield(self):
        current = ('<p><strong>Implied ERP on December 1, 2026 </strong>= 4.62%'
                   ' (Trailing 12 month, with adjusted payout); <span>3.97%</span>'
                   ' (Trailing 12 month cash yield); 3.58% (Net cash yield)</p>')
        previous = '<p>Implied ERP in previous month = 3.79% (Trailing 12 month cash yield)</p>'
        result = parse_damodaran_erp(current + previous)
        self.assertEqual((result['date'], result['value'], result['basis']),
                         ('2026-12-01', 3.97, 'trailing-12-month-cash-yield'))
        with self.assertRaises(UpstreamError):
            parse_damodaran_erp(current.replace('12 month cash yield', '12 month adjusted yield') + previous)


    def test_accepts_json_and_unwraps_jsonp(self):
        self.assertEqual(parse_json_payload(b'{"ok": true}'), {"ok": True})
        self.assertEqual(parse_json_payload(b'callback123({"ok": true});'), {"ok": True})

    def test_decodes_gb18030_market_names(self):
        body = '{"name":"测试股份"}'.encode("gb18030")
        self.assertEqual(parse_json_payload(body, encoding="gb18030"), {"name": "测试股份"})

    def test_parses_youzhiyouxing_market_temperature_page(self):
        page = """
        <main>
          温度更新时间：2026年7月22日 20:00
          全市场温度 使用说明 38° 中估 温度下降
          当前市场处于 低估 40% 中估 38% 高估 22%
        </main>
        """

        payload = parse_youzhiyouxing_temperature(page)

        self.assertEqual(payload["proxySource"], "有知有行公开温度计")
        self.assertEqual(payload["data"]["temperature"], 38)
        self.assertEqual(payload["data"]["band"], "中估")
        self.assertEqual(payload["data"]["trend"], "温度下降")
        self.assertEqual(payload["data"]["updatedText"], "2026年7月22日 20:00")
        self.assertEqual(payload["data"]["probabilities"], {"low": 40.0, "mid": 38.0, "high": 22.0})

    def test_fetches_youzhiyouxing_market_temperature_through_injected_fetcher(self):
        def fake_fetch(url, source):
            self.assertEqual(source, "youzhiyouxing-temperature")
            self.assertEqual(url, "https://youzhiyouxing.cn/data")
            return "温度更新时间：2026年7月22日 20:00 全市场温度 38° 中估 温度下降 低估 40% 中估 38% 高估 22%"

        payload = fetch_youzhiyouxing_temperature(fake_fetch)

        self.assertEqual(payload["data"]["temperature"], 38)

    def test_normalizes_nasdaq100_chart_current_point_and_drawdown(self):
        payload = normalize_nasdaq100_chart({
            "chart": {
                "result": [{
                    "meta": {
                        "regularMarketPrice": 18000.0,
                        "regularMarketTime": 1784601060,
                    },
                    "indicators": {
                        "quote": [{
                            "close": [12000.0, None, 20000.0, 18000.0],
                        }],
                    },
                }],
            },
        })

        self.assertEqual(payload["data"]["currentPoint"], 18000.0)
        self.assertEqual(payload["data"]["highPoint"], 20000.0)
        self.assertEqual(payload["data"]["drawdownPercent"], -10.0)
        self.assertEqual(payload["proxySource"], "Yahoo Finance")

    def test_fetches_nasdaq100_snapshot_through_fixed_yahoo_url(self):
        def fake_fetch(url, source):
            self.assertEqual(source, "nasdaq100")
            self.assertIn(url, [
                "https://query1.finance.yahoo.com/v8/finance/chart/%5ENDX?range=max&interval=1d",
                "https://query1.finance.yahoo.com/v8/finance/chart/%5ENDX?range=2y&interval=1d",
            ])
            return {
                "chart": {
                    "result": [{
                        "meta": {"regularMarketPrice": 95.0},
                        "indicators": {"quote": [{"close": [80.0, 100.0, 90.0]}]},
                    }],
                },
            }

        payload = fetch_nasdaq100_snapshot(fake_fetch)

        self.assertEqual(payload["data"]["currentPoint"], 95.0)
        self.assertEqual(payload["data"]["highPoint"], 100.0)
        self.assertEqual(payload["data"]["drawdownPercent"], -5.0)

    def test_fetches_fugui_candidate_by_name_and_auto_fills_fields(self):
        calls = []
        testcase = self

        class AkshareStub:
            def stock_info_a_code_name(self):
                return DataFrameStub([
                    {"code": "600900", "name": "长江电力"},
                ])

            def stock_profile_cninfo(self, symbol):
                testcase.assertEqual(symbol, "600900")
                return DataFrameStub([
                    {
                        "A股代码": "600900",
                        "A股简称": "长江电力",
                        "所属行业": "电力",
                        "注册资金": 2_175_438.5965,
                        "入选指数": "中证央企",
                    },
                ])

            def stock_history_dividend_detail(self, symbol, indicator):
                testcase.assertEqual(symbol, "600900")
                testcase.assertEqual(indicator, "分红")
                return DataFrameStub([
                    {"公告日期": "2026-04-22", "派息": 16.53, "进度": "预案"},
                    {"公告日期": "2025-07-15", "除权除息日": "2025-08-22", "派息": 16.53, "进度": "实施"},
                ])

        def fake_fetch(url, source):
            calls.append((url, source))
            if source == "yahoo-chart":
                from tests.test_yahoo_data import fixture, stamp
                result = fixture('600900.SS')
                result['chart']['result'][0]['meta'].update(regularMarketPrice=28.5, regularMarketTime=stamp('2026-11-05'))
                return result
            self.assertEqual(source, "treasury")
            return {"result": {"data": [{"SOLAR_DATE": "2026-07-24", "EMM00166466": 1.73}]}}

        payload = fetch_fugui_candidate("长江电力", fake_fetch, AkshareStub())

        candidate = payload["data"]["candidate"]
        self.assertEqual(candidate["industry"], "电力")
        self.assertEqual(candidate["code"], "600900")
        self.assertEqual(candidate["name"], "长江电力")
        self.assertEqual(candidate["ownership"], "央企")
        self.assertEqual(candidate["price"], 28.5)
        self.assertEqual(candidate["marketCapYi"], 6200.0)
        self.assertEqual(candidate["dividendYield"], 5.8)
        self.assertEqual(candidate["bond10yYield"], 1.73)
        self.assertEqual([source for _, source in calls], ["yahoo-chart", "treasury"])

    def test_fetches_fugui_candidate_from_tushare_provider(self):
        calls = []
        testcase = self

        class TushareStub:
            def stock_basic(self, exchange, list_status, fields):
                testcase.assertEqual(list_status, "L")
                return DataFrameStub([
                    {"ts_code": "600900.SH", "symbol": "600900", "name": "长江电力", "industry": "电力"},
                ])

            def daily_basic(self, ts_code, fields):
                testcase.assertEqual(ts_code, "600900.SH")
                return DataFrameStub([
                    {
                        "ts_code": "600900.SH",
                        "trade_date": "20260728",
                        "close": 28.5,
                        "dv_ratio": 1.2,
                        "dv_ttm": 5.8,
                        "total_mv": 62_000_000,
                    },
                ])

        def fake_fetch(url, source):
            calls.append((url, source))
            self.assertEqual(source, "treasury")
            return {"result": {"data": [{"SOLAR_DATE": "2026-07-24", "EMM00166466": 1.73}]}}

        payload = fetch_fugui_candidate(
            "长江电力",
            fake_fetch,
            tushare_provider=TushareStub(),
            provider="tushare",
        )

        candidate = payload["data"]["candidate"]
        self.assertEqual(candidate["industry"], "电力")
        self.assertEqual(candidate["code"], "600900")
        self.assertEqual(candidate["name"], "长江电力")
        self.assertEqual(candidate["price"], 28.5)
        self.assertEqual(candidate["marketCapYi"], 6200.0)
        self.assertEqual(candidate["dividendYield"], 5.8)
        self.assertEqual(candidate["bond10yYield"], 1.73)
        self.assertIn([source for _, source in calls], ([], ["treasury"]))

    def test_fetches_stock_dividend_yield_from_tushare_daily_basic(self):
        testcase = self

        class TushareStub:
            def daily_basic(self, ts_code, fields):
                testcase.assertEqual(ts_code, "601766.SH")
                return DataFrameStub([
                    {"ts_code": "601766.SH", "trade_date": "20260805", "dv_ttm": 5.19},
                ])

        payload = fetch_stock_dividend_yield("1.601766", tushare_provider=TushareStub())

        self.assertEqual(payload["data"]["code"], "601766")
        self.assertEqual(payload["data"]["dividendYieldTtm"], 5.19)
        self.assertEqual(payload["data"]["tradeDate"], "2026-08-05")
        self.assertEqual(payload["proxySource"], "Tushare daily_basic.dv_ttm")

    def test_reads_tushare_token_from_env_file(self):
        with TemporaryDirectory() as directory:
            env_path = Path(directory) / ".env"
            env_path.write_text("TUSHARE_TOKEN=\nTUSHARE_PRO_TOKEN='abc123'\n", encoding="utf-8")

            self.assertEqual(token_from_env_file(env_path), "abc123")

    def test_index_history_falls_back_to_tencent_and_normalizes_rows(self):
        rows = [
            [(date(2025, 11, 10) + timedelta(days=index)).isoformat(), "3500", str(3510 + index), "3520", "3490", "100"]
            for index in range(250)
        ]

        def fake_fetch(url, source):
            if "push2his.eastmoney.com" in url:
                raise UpstreamError(source)
            return {"data": {"sh000001": {"qfqday": rows}}}

        payload = fetch_index_history("1.000001", 250, fetcher=fake_fetch)

        self.assertEqual(len(payload["data"]["klines"]), 250)
        self.assertEqual(payload["data"]["klines"][0], "2025-11-10,3500,3510,3520,3490,100")
        self.assertEqual(payload["proxySource"], "腾讯行情")

    def test_stock_quote_falls_back_to_tencent_when_eastmoney_is_unavailable(self):
        quote = [""] * 33
        quote[1] = "航天电子"
        quote[2] = "600879"
        quote[3] = "15.15"
        quote[4] = "14.65"
        quote[30] = "20260721111726"
        quote[32] = "3.41"

        def fake_fetch(url, source):
            if "push2.eastmoney.com" in url:
                raise UpstreamError(source)
            return {
                "data": {
                    "sh600879": {
                        "data": {"data": [], "date": "20260721"},
                        "qt": {"sh600879": quote},
                    }
                }
            }

        payload = fetch_stock_quote("1.600879", fetcher=fake_fetch)

        self.assertEqual(payload["data"]["price"], 15.15)
        self.assertEqual(payload["data"]["prevClose"], 14.65)
        self.assertEqual(payload["data"]["changePercent"], 3.41)
        self.assertEqual(payload["data"]["quoteTimestamp"], 1784603846)
        self.assertEqual(payload["proxySource"], "腾讯行情")

    def test_market_snapshot_aggregates_every_reported_page(self):
        def fake_fetch(url, source):
            page = int(parse_qs(urlparse(url).query)["pn"][0])
            rows = [{"f12": f"{page}-{index}"} for index in range(100 if page == 1 else 50)]
            return {"data": {"total": 150, "diff": rows}}

        payload = fetch_market_snapshot(fetcher=fake_fetch, workers=1)

        self.assertEqual(payload["data"]["total"], 150)
        self.assertEqual(len(payload["data"]["diff"]), 150)

    def test_market_snapshot_falls_back_to_sina_and_normalizes_fields(self):
        def fake_fetch(url, source):
            if "push2.eastmoney.com" in url:
                raise UpstreamError(source)
            if "getHQNodeStockCount" in url:
                return "2"
            return [
                {"changepercent": 1.2, "amount": 100, "code": "600001", "name": "甲", "settlement": 10},
                {"changepercent": -2.3, "amount": 200, "code": "000001", "name": "乙", "settlement": 11},
            ]

        payload = fetch_market_snapshot(fetcher=fake_fetch, workers=1)

        self.assertEqual(payload["proxySource"], "新浪财经分页聚合")
        self.assertEqual(payload["data"]["total"], 2)
        self.assertEqual(payload["data"]["diff"][0], {
            "f3": 1.2,
            "f6": 100,
            "f12": "600001",
            "f14": "甲",
            "f18": 10,
        })

    def test_fetches_market_margin_through_tushare_tool(self):
        calls = []

        def fake_tool(client, args):
            calls.append((client, args))
            return {
                "dataset": "margin",
                "rows": [{"trade_date": "2026-07-29", "exchange_id": "SSE", "rzye": 10}],
                "row_count": 1,
                "summary": [{"trade_date": "2026-07-29", "rzye": 30}],
            }

        payload = fetch_market_margin(
            {"trade_date": ["2026-07-29"]},
            client=object(),
            market_margin_tool=fake_tool,
        )

        self.assertEqual(calls[0][1], {"trade_date": "2026-07-29"})
        self.assertEqual(payload["summary"][0]["rzye"], 30)
        self.assertEqual(payload["proxySource"], "Tushare margin via tushare-data")

    def test_fetches_us_treasury_yield_through_tushare_tool(self):
        calls = []

        def fake_tool(client, args):
            calls.append((client, args))
            return {
                "dataset": "us_tycr",
                "tenor": "y10",
                "rows": [{"date": "2026-07-30", "y10": 4.51}],
                "row_count": 1,
                "latest": {"date": "2026-07-30", "y10": 4.51},
            }

        payload = fetch_us_treasury_yield(
            {"start_date": ["2026-07-01"], "end_date": ["2026-07-30"]},
            client=object(),
            us_treasury_tool=fake_tool,
        )

        self.assertEqual(calls[0][1], {"start_date": "2026-07-01", "end_date": "2026-07-30"})
        self.assertEqual(payload["latest"], {"date": "2026-07-30", "y10": 4.51})
        self.assertEqual(payload["proxySource"], "Tushare us_tycr via tushare-data")

    def test_us_treasury_yield_rejects_unknown_parameters(self):
        with self.assertRaises(RouteError):
            fetch_us_treasury_yield({"market": ["US"]}, client=object(), us_treasury_tool=lambda client, args: {})

    def test_fetches_us_dollar_index_through_tushare_tool(self):
        calls = []

        def fake_tool(client, args):
            calls.append((client, args))
            return {
                "dataset": "fx_daily",
                "symbol": "USDOLLAR.FXCM",
                "rows": [{"trade_date": "2026-07-30", "close": 100.2}],
                "row_count": 1,
                "latest": {"trade_date": "2026-07-30", "close": 100.2},
            }

        payload = fetch_us_dollar_index(
            {"start_date": ["2026-07-01"], "end_date": ["2026-07-30"]},
            client=object(),
            us_dollar_tool=fake_tool,
        )

        self.assertEqual(calls[0][1], {"start_date": "2026-07-01", "end_date": "2026-07-30"})
        self.assertEqual(payload["latest"], {"trade_date": "2026-07-30", "close": 100.2})
        self.assertEqual(payload["proxySource"], "Tushare fx_daily via tushare-data")

    def test_us_dollar_index_rejects_unknown_parameters(self):
        with self.assertRaises(RouteError):
            fetch_us_dollar_index({"market": ["US"]}, client=object(), us_dollar_tool=lambda client, args: {})

    def test_fetches_usd_jpy_through_tushare_tool(self):
        calls = []

        def fake_tool(client, args):
            calls.append((client, args))
            return {
                "dataset": "fx_daily",
                "symbol": "USDJPY.FXCM",
                "rows": [{"trade_date": "2026-07-30", "close": 160.2}],
                "row_count": 1,
                "latest": {"trade_date": "2026-07-30", "close": 160.2},
                "risk_level": "high",
                "is_yen_depreciation_risk": True,
            }

        payload = fetch_usd_jpy(
            {"start_date": ["2026-07-01"], "end_date": ["2026-07-30"], "risk_threshold": ["160"]},
            client=object(),
            usd_jpy_tool=fake_tool,
        )

        self.assertEqual(calls[0][1], {"start_date": "2026-07-01", "end_date": "2026-07-30", "risk_threshold": "160"})
        self.assertEqual(payload["latest"], {"trade_date": "2026-07-30", "close": 160.2})
        self.assertEqual(payload["proxySource"], "Tushare USDJPY fx_daily via tushare-data")

    def test_usd_jpy_rejects_unknown_parameters(self):
        with self.assertRaises(RouteError):
            fetch_usd_jpy({"market": ["US"]}, client=object(), usd_jpy_tool=lambda client, args: {})

    def test_market_margin_rejects_legacy_market_parameter(self):
        with self.assertRaises(RouteError):
            fetch_market_margin({"market": ["1"]}, client=object(), market_margin_tool=lambda client, args: {})


class OpenDividendSourceTests(unittest.TestCase):
    def test_opens_original_unicode_path_with_excel_on_mac(self):
        with TemporaryDirectory(prefix="signal source ") as directory:
            workbook = Path(directory) / DIVIDEND_WORKBOOK_PATH
            workbook.parent.mkdir(parents=True)
            workbook.write_bytes(b"workbook fixture")
            for platform, command in (("darwin", ["open", "-b", "com.microsoft.Excel"]), ("linux", ["xdg-open"])):
                with self.subTest(platform=platform), patch("scripts.local_proxy.sys.platform", platform), patch("scripts.local_proxy.subprocess.run") as run:
                    self.assertTrue(open_dividend_workbook(directory)["opened"])
                    run.assert_called_once_with([*command, str(workbook.resolve())], check=True, capture_output=True, timeout=10)
            with patch("scripts.local_proxy.sys.platform", "win32"), patch("scripts.local_proxy.os.startfile", create=True) as startfile:
                open_dividend_workbook(directory)
                startfile.assert_called_once_with(str(workbook.resolve()))

    def test_missing_workbook_never_launches_application(self):
        with TemporaryDirectory() as directory, patch("scripts.local_proxy.subprocess.run") as run:
            with self.assertRaises(FileNotFoundError):
                open_dividend_workbook(directory)
            run.assert_not_called()

    def test_unavailable_excel_does_not_fall_back_to_numbers(self):
        with TemporaryDirectory() as directory:
            workbook = Path(directory) / DIVIDEND_WORKBOOK_PATH
            workbook.parent.mkdir(parents=True)
            workbook.write_bytes(b"workbook fixture")
            with patch("scripts.local_proxy.sys.platform", "darwin"), patch("scripts.local_proxy.subprocess.run", side_effect=OSError("Excel unavailable")) as run:
                with self.assertRaises(OSError):
                    open_dividend_workbook(directory)
                run.assert_called_once_with(["open", "-b", "com.microsoft.Excel", str(workbook.resolve())], check=True, capture_output=True, timeout=10)

    def test_open_route_dispatches_only_fixed_source_and_reports_failures(self):
        with running_server(lambda *args: None) as base, patch("scripts.local_proxy.open_dividend_workbook") as opener:
            request = Request(f"{base}/api/open-dividend-source", data=b"{}", headers={"Content-Type": "application/json", "Origin": base}, method="POST")
            opener.return_value = {"opened": True, "file": DIVIDEND_WORKBOOK_PATH.as_posix()}
            with urlopen(request, timeout=3) as response:
                self.assertTrue(json.load(response)["opened"])
            opener.assert_called_once_with(DASHBOARD.resolve().parents[2])
            for error, status in ((FileNotFoundError("missing workbook"), 404), (OSError("application unavailable"), 500)):
                with self.subTest(status=status):
                    opener.side_effect = error
                    with self.assertRaises(HTTPError) as failed:
                        urlopen(request, timeout=3)
                    self.assertEqual(failed.exception.code, status)

    def test_rejects_remote_origins_arbitrary_paths_and_get_requests(self):
        with running_server(lambda *args: None) as base, patch("scripts.local_proxy.open_dividend_workbook") as opener:
            for origin, body, status in (("https://example.com", b"{}", 403), (base, b'{"path":"/tmp/arbitrary.xlsx"}', 400), (base, b"[]", 400)):
                request = Request(f"{base}/api/open-dividend-source", data=body, headers={"Content-Type": "application/json", "Origin": origin}, method="POST")
                with self.assertRaises(HTTPError) as blocked:
                    urlopen(request, timeout=3)
                self.assertEqual(blocked.exception.code, status)
            with self.assertRaises(HTTPError):
                urlopen(f"{base}/api/open-dividend-source", timeout=3)
            opener.assert_not_called()


class ServerTests(unittest.TestCase):
    @staticmethod
    def fake_fetch(url, source):
        if source == 'yahoo-chart':
            from tests.test_yahoo_data import fixture, stamp
            result = fixture('600879.SS')
            meta = result['chart']['result'][0]['meta']
            meta.update(regularMarketTime=stamp('2026-11-05'), regularMarketPrice=14.43,
                        chartPreviousClose=14.65, longName='航天电子')
            return result
        if "kline/get" in url:
            return {"data": {"klines": ["2026-07-17,3500,3510"]}}
        if "stock/get" in url:
            return {
                "data": {
                    "f43": 1443,
                    "f57": "600879",
                    "f58": "航天电子",
                    "f60": 1465,
                    "f86": 1784601060,
                    "f170": -150,
                }
            }
        raise UpstreamError(source)

    def test_health_and_dashboard_are_served_without_exposing_other_files(self):
        with running_server(self.fake_fetch) as base:
            health = read_json(f"{base}/health")
            self.assertTrue(health["ok"])
            self.assertEqual(health["service"], "a-share-market-dashboard")
            self.assertTrue(Path(health["artifact"]).is_absolute())
            self.assertIn("温度计", read_text(f"{base}/"))
            with self.assertRaises(HTTPError) as missing:
                urlopen(f"{base}/AGENTS.md", timeout=3)
            self.assertEqual(missing.exception.code, 404)

    def test_serves_html_reports_from_the_automations_directory(self):
        with running_server(self.fake_fetch) as base:
            report = read_text(f"{base}{quote(REPORT_PATH, safe='/')}")
        self.assertIn("电网投资与电网行业完整分析报告", report)

    def test_serves_files_from_sources_and_workbench_whitelists(self):
        with running_server(self.fake_fetch) as base:
            webpage = read_text(f"{base}{quote(WEBPAGE_PATH, safe='/')}")
            workbench = read_text(f"{base}{quote(WORKBENCH_PATH, safe='/')}")
            daily_monitor = read_text(f"{base}{quote(DAILY_MONITOR_PATH, safe='/')}")
            with urlopen(f"{base}{quote(PAPER_PATH, safe='/')}", timeout=3) as response:
                paper_type = response.headers.get_content_type()
                paper_header = response.read(4)

        self.assertIn("航天电子卖方评级与近期催化剂检索记录", webpage)
        self.assertIn("Investment Workbench", workbench)
        self.assertIn("持仓今日监控", daily_monitor)
        self.assertEqual(paper_type, "application/pdf")
        self.assertEqual(paper_header, b"%PDF")

    def test_rejects_encoded_path_traversal_from_the_automations_directory(self):
        with running_server(self.fake_fetch) as base:
            with self.assertRaises(HTTPError) as blocked:
                urlopen(f"{base}/sources/automations/%2e%2e/%2e%2e/AGENTS.md", timeout=3)
        self.assertEqual(blocked.exception.code, 404)

    def test_rejects_traversal_outside_sources_and_workbench_whitelists(self):
        with running_server(self.fake_fetch) as base:
            for path in (
                "/data/%2e%2e/AGENTS.md",
                "/sources/webpages/%2e%2e/%2e%2e/AGENTS.md",
                "/workbench/%2e%2e/AGENTS.md",
            ):
                with self.subTest(path=path):
                    with self.assertRaises(HTTPError) as blocked:
                        urlopen(f"{base}{path}", timeout=3)
                    self.assertEqual(blocked.exception.code, 404)

    def test_api_returns_normalized_json(self):
        with patch("scripts.local_proxy.kline_payload", return_value={"data": {"klines": ["2026-07-17,3500,3510"]}}), running_server(self.fake_fetch) as base:
            payload = read_json(
                f"{base}/api/eastmoney-kline?secid=1.000300&limit=3000"
            )
        self.assertEqual(payload["data"]["klines"][0].split(",")[0], "2026-07-17")

    def test_youzhiyouxing_temperature_api_returns_normalized_temperature(self):
        def fake_fetch(url, source):
            if url == "https://youzhiyouxing.cn/data":
                return "温度更新时间：2026年7月22日 20:00 全市场温度 38° 中估 温度下降 低估 40% 中估 38% 高估 22%"
            raise UpstreamError(source)

        with running_server(fake_fetch) as base:
            payload = read_json(f"{base}/api/youzhiyouxing-temperature")

        self.assertEqual(payload["proxySource"], "有知有行公开温度计")
        self.assertEqual(payload["data"]["temperature"], 38)
        self.assertEqual(payload["data"]["band"], "中估")

    def test_nasdaq100_api_returns_current_point_and_drawdown(self):
        def fake_fetch(url, source):
            if source == "yahoo-chart":
                from tests.test_yahoo_data import fixture, stamp
                result = fixture()
                node = result['chart']['result'][0]
                node['meta'].update(regularMarketPrice=190., regularMarketTime=stamp('2026-11-05'))
                node['indicators']['quote'][0]['close'] = [100., 200., 190.]
                return result
            raise UpstreamError(source)

        with patch('scripts.wind_data.nasdaq_valuation', return_value={'status': 'missing'}), running_server(fake_fetch) as base:
            payload = read_json(f"{base}/api/nasdaq100")

        self.assertEqual(payload["data"]["currentPoint"], 190.0)
        self.assertEqual(payload["data"]["highPoint"], 200.0)
        self.assertEqual(payload["data"]["drawdownPercent"], -5.0)

    def test_stock_quote_api_returns_normalized_quote_and_rejects_invalid_secids(self):
        with running_server(self.fake_fetch) as base:
            payload = read_json(f"{base}/api/stock-quote?secid=1.600879")
            with self.assertRaises(HTTPError) as bad_request:
                urlopen(f"{base}/api/stock-quote?secid=2.600000", timeout=3)

        self.assertEqual(payload['data']['secid'], '1.600879')
        self.assertEqual(payload['data']['price'], 14.43)
        self.assertEqual(payload['data']['prevClose'], 14.65)
        self.assertAlmostEqual(payload['data']['changePercent'], (14.43/14.65-1)*100)
        self.assertIn('Yahoo', payload['proxySource'])
        self.assertEqual(bad_request.exception.code, 400)

    def test_stock_close_performance_returns_latest_close_and_week_change(self):
        class ClientStub:
            def daily(self, **kwargs):
                self.kwargs = kwargs
                return DataFrameStub([
                    {"trade_date": "20260804", "close": 10.0, "pre_close": 10.3},
                    {"trade_date": "20260803", "close": 10.3, "pre_close": 10.5},
                    {"trade_date": "20260802", "close": 10.5, "pre_close": 10.4},
                    {"trade_date": "20260801", "close": 10.4, "pre_close": 10.8},
                    {"trade_date": "20260731", "close": 9.5, "pre_close": 9.7},
                ])

        client = ClientStub()
        payload = fetch_stock_close_performance("1.600879", client=client)

        self.assertEqual(client.kwargs["ts_code"], "600879.SH")
        self.assertEqual(payload["data"]["secid"], "1.600879")
        self.assertEqual(payload["data"]["tradeDate"], "20260804")
        self.assertEqual(payload["data"]["latestClose"], 10.0)
        self.assertEqual(payload["data"]["preClose"], 10.3)
        self.assertEqual(payload["data"]["weekChangePercent"], 5.26)
        self.assertEqual(payload["data"]["sampleDays"], 5)
        self.assertEqual(payload["proxySource"], "Tushare daily via tushare-data")

    def test_portfolio_api_persists_valid_local_holdings(self):
        payload = {
            "holdings": [{
                "id": "holding-1",
                "code": "600879",
                "name": "航天电子",
                "quantity": 1000,
                "cost": 12.3,
                "price": 14.5,
                "status": "持有",
                "note": "跟踪订单兑现",
                "updatedAt": 1784601060000,
            }],
            "trackingItems": [{
                "id": "tracking-1",
                "code": "",
                "name": "航天电子",
                "status": "观察",
                "thesis": "等待产业逻辑和资金状态重新共振",
                "riskLine": "跌破复核线且资金继续转弱",
                "nextAction": "复核",
                "reviewCondition": "出现风险转弱证据",
                "updatedAt": 1784601060000,
            }],
        }
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/portfolio",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PUT",
            )
            with urlopen(request, timeout=3) as response:
                saved = json.loads(response.read().decode("utf-8"))
            loaded = read_json(f"{base}/api/portfolio")

        self.assertEqual(saved, payload)
        self.assertEqual(loaded, payload)

    def test_portfolio_api_accepts_legacy_holdings_only_payload(self):
        payload = {"holdings": []}
        expected = {"holdings": [], "trackingItems": []}
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/portfolio",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PUT",
            )
            with urlopen(request, timeout=3) as response:
                saved = json.loads(response.read().decode("utf-8"))
            loaded = read_json(f"{base}/api/portfolio")

        self.assertEqual(saved, expected)
        self.assertEqual(loaded, expected)

    def test_review_diary_writer_appends_one_file_per_target(self):
        with TemporaryDirectory() as directory:
            saved = append_review_diary_entry(
                {
                    "trackingId": "tracking-1",
                    "code": "600879",
                    "name": "航天电子",
                    "status": "持有",
                    "content": "今天检查风险方向和明日承接。",
                },
                Path(directory) / "workbench" / "journal",
                now=datetime(2026, 7, 29, 10, 30, tzinfo=timezone(timedelta(hours=8))),
            )
            target = Path(directory) / saved["path"]
            text = target.read_text(encoding="utf-8")

        self.assertEqual(saved["date"], "2026-07-29")
        self.assertEqual(saved["path"], "workbench/journal/600879-航天电子-复盘日记.md")
        self.assertEqual(
            saved["obsidianUrl"],
            f"obsidian://open?path={quote(str((Path(directory) / saved['path']).resolve()), safe='')}",
        )
        self.assertIn("# 航天电子（600879）复盘日记", text)
        self.assertIn("## 2026-07-29", text)
        self.assertIn("记录时间：2026-07-29 10:30（Asia/Shanghai）", text)
        self.assertIn("今天检查风险方向和明日承接。", text)

    def test_review_diary_list_returns_latest_entry_summary(self):
        with TemporaryDirectory() as directory:
            diary_dir = Path(directory) / "workbench" / "journal"
            append_review_diary_entry(
                {
                    "trackingId": "tracking-1",
                    "code": "600879",
                    "name": "航天电子",
                    "status": "观察",
                    "content": "第一条复盘。",
                },
                diary_dir,
                now=datetime(2026, 8, 12, 15, 5, tzinfo=timezone(timedelta(hours=8))),
            )
            append_review_diary_entry(
                {
                    "trackingId": "tracking-1",
                    "code": "600879",
                    "name": "航天电子",
                    "status": "持有",
                    "content": "第二条复盘，等待次日承接。",
                },
                diary_dir,
                now=datetime(2026, 8, 13, 10, 30, tzinfo=timezone(timedelta(hours=8))),
            )
            payload = list_review_diaries(diary_dir)

        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["entryCount"], 2)
        self.assertEqual(payload["items"][0]["name"], "航天电子")
        self.assertEqual(payload["items"][0]["code"], "600879")
        self.assertEqual(payload["items"][0]["entryCount"], 2)
        self.assertEqual(payload["items"][0]["latestDate"], "2026-08-13")
        self.assertEqual(payload["items"][0]["latestTime"], "10:30")
        self.assertEqual(payload["items"][0]["latestStatus"], "持有")
        self.assertEqual(payload["items"][0]["excerpt"], "第二条复盘，等待次日承接。")
        self.assertEqual(payload["items"][0]["path"], "workbench/journal/600879-航天电子-复盘日记.md")
        self.assertTrue(payload["items"][0]["obsidianUrl"].startswith("obsidian://open?path="))
        self.assertEqual(len(payload["items"][0]["entries"]), 2)
        self.assertEqual(payload["items"][0]["entries"][0]["date"], "2026-08-13")
        self.assertEqual(payload["items"][0]["entries"][0]["time"], "10:30")
        self.assertEqual(payload["items"][0]["entries"][0]["status"], "持有")
        self.assertEqual(payload["items"][0]["entries"][0]["excerpt"], "第二条复盘，等待次日承接。")
        self.assertEqual(payload["items"][0]["entries"][1]["date"], "2026-08-12")
        self.assertEqual(payload["items"][0]["entries"][1]["excerpt"], "第一条复盘。")

    def test_review_diary_payload_rejects_invalid_code(self):
        with self.assertRaises(ValueError):
            normalize_review_diary_payload({
                "code": "../AGENTS",
                "name": "航天电子",
                "content": "复盘",
            })

    def test_featured_post_delete_removes_only_allowlisted_daily_post(self):
        with TemporaryDirectory() as directory:
            vault_root = Path(directory)
            post = vault_root / "sources" / "automations" / "BBXM每日汇总" / "2026-07-30" / "冰冰小美" / "162100_样例.md"
            post.parent.mkdir(parents=True)
            post.write_text("标题：样例\n", encoding="utf-8")

            result = delete_bbxm_featured_post(
                {"href": "../../sources/automations/BBXM每日汇总/2026-07-30/冰冰小美/162100_样例.md"},
                vault_root,
            )
            post_exists = post.exists()

        self.assertEqual(result["deleted"], True)
        self.assertEqual(result["path"], "sources/automations/BBXM每日汇总/2026-07-30/冰冰小美/162100_样例.md")
        self.assertFalse(post_exists)

    def test_featured_post_delete_rejects_summary_and_path_escape(self):
        with TemporaryDirectory() as directory:
            vault_root = Path(directory)
            summary = vault_root / "sources" / "automations" / "BBXM每日汇总" / "2026-07-30" / "冰冰小美" / "summary.md"
            summary.parent.mkdir(parents=True)
            summary.write_text("# summary\n", encoding="utf-8")

            with self.assertRaises(ValueError):
                delete_bbxm_featured_post({"href": "../../sources/automations/BBXM每日汇总/2026-07-30/冰冰小美/summary.md"}, vault_root)
            with self.assertRaises(ValueError):
                delete_bbxm_featured_post({"href": "../../AGENTS.md"}, vault_root)
            summary_exists = summary.exists()

        self.assertTrue(summary_exists)

    def test_featured_post_delete_accepts_monthly_post_and_rejects_control_files(self):
        with TemporaryDirectory() as directory:
            vault_root = Path(directory)
            month_dir = vault_root / "sources" / "automations" / "BBXM每日汇总" / "2026" / "07"
            month_dir.mkdir(parents=True)
            post = month_dir / "2026-07-30_162100_样例.md"
            post.write_text("标题：样例\n", encoding="utf-8")
            prefix = "../../sources/automations/BBXM每日汇总/2026/07/"
            result = delete_bbxm_featured_post({"href": prefix + post.name}, vault_root)
            self.assertTrue(result["deleted"])
            self.assertFalse(post.exists())
            for filename in [
                "2026-07-30_summary.md", "2026-07-30_操作.md",
                "2026-07-30_processing_risk-analysis.md", "2026-08-30_162100_错月.md",
            ]:
                path = month_dir / filename
                path.write_text("# 保留\n", encoding="utf-8")
                with self.assertRaises(ValueError):
                    delete_bbxm_featured_post({"href": prefix + filename}, vault_root)
                self.assertTrue(path.exists())

    def test_todo_item_create_move_status_and_delete_update_json(self):
        with TemporaryDirectory() as directory:
            todo_data = Path(directory) / "todo.json"
            shutil.copyfile(DASHBOARD.parent / "data" / "需求清单" / "todo.json", todo_data)

            created = apply_todo_json_action(
                {
                    "action": "create",
                    "title": "面板新增需求测试",
                    "detail": "确认新增写回 JSON",
                    "quadrant": "重要且紧急",
                    "status": "进行中",
                },
                todo_data,
                "create",
                now=datetime(2026, 8, 27, 8, 55, tzinfo=timezone(timedelta(hours=8))),
            )
            moved = apply_todo_json_action(
                {"id": created["id"], "action": "move", "quadrant": "重要不紧急"},
                todo_data,
                "move",
                now=datetime(2026, 8, 27, 9, 0, tzinfo=timezone(timedelta(hours=8))),
            )
            updated = apply_todo_json_action(
                {"id": created["id"], "action": "status", "status": "未开始"},
                todo_data,
                "status",
                now=datetime(2026, 8, 27, 9, 3, tzinfo=timezone(timedelta(hours=8))),
            )
            deleted = apply_todo_json_action(
                {"id": created["id"], "action": "delete"},
                todo_data,
                "delete",
                now=datetime(2026, 8, 27, 9, 5, tzinfo=timezone(timedelta(hours=8))),
            )

        self.assertEqual(created["action"], "created")
        self.assertRegex(created["id"], r"^TODO-\d{3,}$")
        self.assertEqual(created["title"], "面板新增需求测试")
        self.assertEqual(created["quadrant"], "重要且紧急")
        self.assertEqual(created["status"], "进行中")
        self.assertEqual(moved["action"], "moved")
        self.assertEqual(moved["quadrant"], "重要不紧急")
        self.assertGreater(moved["total"], 0)
        self.assertEqual(updated["action"], "status-updated")
        self.assertEqual(updated["quadrant"], "重要不紧急")
        self.assertEqual(updated["status"], "未开始")
        self.assertEqual(updated["counts"], moved["counts"])
        self.assertEqual(updated["total"], moved["total"])
        self.assertEqual(deleted["action"], "deleted")
        self.assertEqual(deleted["counts"]["重要不紧急"], moved["counts"]["重要不紧急"] - 1)
        self.assertEqual(deleted["total"], moved["total"] - 1)

    def test_todo_completed_status_archives_item_for_reports(self):
        with TemporaryDirectory() as directory:
            todo_data = Path(directory) / "todo.json"
            todo_data.write_text(
                json.dumps({
                    "version": 1,
                    "updatedAt": "2026-08-27",
                    "items": [{
                        "id": "TODO-001",
                        "title": "完成后归档测试",
                        "detail": "用于周报月报",
                        "quadrant": "重要且紧急",
                        "status": "进行中",
                        "source": "测试",
                        "createdAt": "2026-08-27",
                        "updatedAt": "2026-08-27",
                    }],
                    "archive": [],
                }, ensure_ascii=False),
                encoding="utf-8",
            )

            result = apply_todo_json_action(
                {"id": "TODO-001", "action": "status", "status": "已完成"},
                todo_data,
                "status",
                now=datetime(2026, 8, 28, 10, 15, tzinfo=timezone(timedelta(hours=8))),
            )
            saved = json.loads(todo_data.read_text(encoding="utf-8"))

        self.assertEqual(result["action"], "archived")
        self.assertEqual(result["status"], "已完成")
        self.assertEqual(result["archived"], True)
        self.assertEqual(result["completedAt"], "2026-08-28")
        self.assertEqual(result["archivedAt"], "2026-08-28")
        self.assertEqual(result["total"], 0)
        self.assertEqual(result["archiveTotal"], 1)
        self.assertEqual(saved["items"], [])
        self.assertEqual(saved["archive"][0]["id"], "TODO-001")
        self.assertEqual(saved["archive"][0]["quadrant"], "重要且紧急")
        self.assertEqual(saved["archive"][0]["completedAt"], "2026-08-28")
        self.assertEqual(saved["archive"][0]["archiveReason"], "status-completed")

    def test_todo_item_api_reads_latest_json_without_rebuilding_dashboard(self):
        with TemporaryDirectory() as directory:
            dashboard_dir = Path(directory) / "tools" / "a-share-market-dashboard"
            data_dir = dashboard_dir / "data" / "需求清单"
            scripts_dir = dashboard_dir / "scripts"
            data_dir.mkdir(parents=True)
            scripts_dir.mkdir()
            dashboard = dashboard_dir / "a-share-market-dashboard.html"
            dashboard.write_text("<!doctype html>", encoding="utf-8")
            shutil.copyfile(DASHBOARD.parent / "data" / "需求清单" / "todo.json", data_dir / "todo.json")
            (scripts_dir / "build.mjs").write_text(
                "from pathlib import Path\nPath('rebuilt-marker.txt').write_text('ok', encoding='utf-8')\n",
                encoding="utf-8",
            )
            server = create_server(
                port=0,
                fetcher=self.fake_fetch,
                dashboard_path=dashboard,
                portfolio_path=Path(directory) / "portfolio.json",
                review_diary_dir=Path(directory) / "workbench" / "journal",
                node_executable=sys.executable,
            )
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            host, port = server.server_address
            try:
                initial = read_json(f"http://{host}:{port}/api/todos")
                create_request = Request(
                    f"http://{host}:{port}/api/todo-item",
                    data=json.dumps({
                        "action": "create",
                        "title": "接口新增需求测试",
                        "detail": "确认 POST 分派新增",
                        "quadrant": "重要不紧急",
                        "status": "未开始",
                    }, ensure_ascii=False).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urlopen(create_request, timeout=3) as response:
                    create_result = json.loads(response.read().decode("utf-8"))
                after_create = read_json(f"http://{host}:{port}/api/todos")
                saved = json.loads((data_dir / "todo.json").read_text(encoding="utf-8"))
                self.assertEqual(saved["items"], after_create["items"])
                self.assertFalse((dashboard_dir / "data" / "todo.json").exists())
                source = read_json(f"http://{host}:{port}/data/{quote('需求清单')}/todo.json")
                self.assertEqual(source, saved)
                status_request = Request(
                    f"http://{host}:{port}/api/todo-item",
                    data=json.dumps({
                        "id": create_result["id"],
                        "action": "status",
                        "status": "进行中",
                    }, ensure_ascii=False).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="PATCH",
                )
                with urlopen(status_request, timeout=3) as response:
                    status_result = json.loads(response.read().decode("utf-8"))
                after_status = read_json(f"http://{host}:{port}/api/todos")
                archive_request = Request(
                    f"http://{host}:{port}/api/todo-item",
                    data=json.dumps({
                        "id": create_result["id"],
                        "action": "status",
                        "status": "已完成",
                    }, ensure_ascii=False).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="PATCH",
                )
                with urlopen(archive_request, timeout=3) as response:
                    archive_result = json.loads(response.read().decode("utf-8"))
                after_archive = read_json(f"http://{host}:{port}/api/todos")
                rebuilt_marker_exists = (dashboard_dir / "rebuilt-marker.txt").exists()
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=3)

        self.assertGreater(len(initial["items"]), 0)
        self.assertEqual(create_result["action"], "created")
        self.assertRegex(create_result["id"], r"^TODO-\d{3,}$")
        self.assertNotIn("rebuilt", create_result)
        self.assertTrue(any(item["id"] == create_result["id"] for item in after_create["items"]))
        self.assertEqual(status_result["action"], "status-updated")
        self.assertEqual(status_result["status"], "进行中")
        self.assertNotIn("rebuilt", status_result)
        updated_item = next(item for item in after_status["items"] if item["id"] == create_result["id"])
        self.assertEqual(updated_item["status"], "进行中")
        self.assertEqual(archive_result["action"], "archived")
        self.assertEqual(archive_result["archived"], True)
        self.assertFalse(any(item["id"] == create_result["id"] for item in after_archive["items"]))
        self.assertTrue(any(item["id"] == create_result["id"] for item in after_archive["archive"]))
        self.assertFalse(rebuilt_marker_exists)

    def test_todo_api_allows_local_dashboard_cross_origin_requests(self):
        with running_server(self.fake_fetch) as base:
            origin = "http://127.0.0.1:49888"
            get_request = Request(f"{base}/api/todos", headers={"Origin": origin})
            with urlopen(get_request, timeout=3) as response:
                payload = json.loads(response.read().decode("utf-8"))
                allowed_origin = response.headers.get("Access-Control-Allow-Origin")
            options_request = Request(
                f"{base}/api/todo-item",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "PATCH",
                    "Access-Control-Request-Headers": "content-type",
                },
                method="OPTIONS",
            )
            with urlopen(options_request, timeout=3) as response:
                options_status = response.status
                allowed_methods = response.headers.get("Access-Control-Allow-Methods")

        self.assertGreater(len(payload["items"]), 0)
        self.assertEqual(allowed_origin, origin)
        self.assertEqual(options_status, 204)
        self.assertIn("PATCH", allowed_methods)

    def test_tracking_report_rerender_overwrites_existing_html(self):
        with TemporaryDirectory() as directory:
            vault_root = Path(directory)
            targets_dir = vault_root / "workbench" / "targets"
            html_dir = vault_root / "sources" / "automations" / "战略资源" / "银锡"
            targets_dir.mkdir(parents=True)
            html_dir.mkdir(parents=True)
            markdown = targets_dir / "2026-07-30-兴业银锡-机构级决策研报.md"
            output = html_dir / "2026-07-30-兴业银锡-机构级决策研报.html"
            renderer = vault_root / "fake_renderer.py"
            markdown.write_text("# 兴业银锡\n\n证券代码：000426.SZ\n", encoding="utf-8")
            output.write_text("<html>old</html>", encoding="utf-8")
            renderer.write_text(
                "from pathlib import Path\n"
                "import sys\n"
                "args = dict(zip(sys.argv[1::2], sys.argv[2::2]))\n"
                "Path(args['--output']).write_text('rendered:' + Path(args['--input']).name, encoding='utf-8')\n",
                encoding="utf-8",
            )

            result = rerender_tracking_reports(
                [{"name": "兴业银锡", "code": "000426"}],
                vault_root,
                renderer_path=renderer,
                node_executable=sys.executable,
            )

            self.assertEqual(output.read_text(encoding="utf-8"), "rendered:2026-07-30-兴业银锡-机构级决策研报.md")

        self.assertEqual(result["total"], 1)
        self.assertEqual(len(result["updated"]), 1)
        self.assertEqual(result["updated"][0]["markdown"], "workbench/targets/2026-07-30-兴业银锡-机构级决策研报.md")
        self.assertEqual(result["updated"][0]["html"], "sources/automations/战略资源/银锡/2026-07-30-兴业银锡-机构级决策研报.html")

    def test_portfolio_api_rejects_invalid_tracking_items(self):
        payload = {
            "holdings": [],
            "trackingItems": [{
                "id": "tracking-1",
                "code": "600879",
                "name": "航天电子",
                "status": "随便买",
                "updatedAt": 1784601060000,
            }],
        }
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/portfolio",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PUT",
            )
            with self.assertRaises(HTTPError) as bad_request:
                urlopen(request, timeout=3)

        self.assertEqual(bad_request.exception.code, 400)

    def test_review_diary_api_writes_markdown_file(self):
        payload = {
            "trackingId": "tracking-1",
            "code": "600879",
            "name": "航天电子",
            "status": "持有",
            "content": "复盘日记接口写入。",
        }
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/review-diary",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(request, timeout=3) as response:
                saved = json.loads(response.read().decode("utf-8"))

        self.assertEqual(saved["path"], "workbench/journal/600879-航天电子-复盘日记.md")
        self.assertTrue(saved["obsidianUrl"].startswith("obsidian://open?path="))

    def test_review_diary_api_writes_market_index_file(self):
        payload = {
            "trackingId": "review-diary-market-index",
            "code": "market-index",
            "name": "大盘指数",
            "status": "观察",
            "content": "大盘指数复盘记录。",
        }
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/review-diary",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(request, timeout=3) as response:
                saved = json.loads(response.read().decode("utf-8"))

        self.assertEqual(saved["path"], "workbench/journal/market-index-大盘指数-复盘日记.md")
        self.assertTrue(saved["obsidianUrl"].startswith("obsidian://open?path="))

    def test_review_diary_api_lists_saved_diaries(self):
        payload = {
            "trackingId": "tracking-1",
            "code": "600879",
            "name": "航天电子",
            "status": "持有",
            "content": "从复盘日记菜单统一查看。",
        }
        with running_server(self.fake_fetch) as base:
            request = Request(
                f"{base}/api/review-diary",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(request, timeout=3):
                pass
            listed = read_json(f"{base}/api/review-diaries")

        self.assertEqual(listed["count"], 1)
        self.assertEqual(listed["items"][0]["name"], "航天电子")
        self.assertIn("统一查看", listed["items"][0]["excerpt"])

    def test_api_rejects_bad_parameters_and_sanitizes_upstream_errors(self):
        with running_server(self.fake_fetch) as base:
            with self.assertRaises(HTTPError) as bad_request:
                urlopen(f"{base}/api/margin?market=3", timeout=3)
            self.assertEqual(bad_request.exception.code, 400)


if __name__ == "__main__":
    unittest.main()
