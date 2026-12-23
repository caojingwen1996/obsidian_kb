import unittest
from unittest.mock import Mock

from scripts.dividend_basket_yield import (
    SINA_PCF_URL, SSE_PCF_PAGE, SSE_PCF_URL, calculate_basket_yield, load_dividend_basket_yield,
    parse_sse_pcf,
)
from scripts import local_proxy  # Initializes the dashboard's shared Tushare import path.


DAY = "2026-12-15"
CODES = [f"600{x:03d}" for x in range(50)]


def official_pcf(codes=CODES, day="20261215"):
    rows = "".join(f"<Component><InstrumentID>{code}</InstrumentID><Quantity>{index}</Quantity></Component>"
                   for index, code in enumerate(codes))
    return (f"<SSEPortfolioCompositionFile><FundInstrumentID>515450</FundInstrumentID><TradingDay>{day}</TradingDay>"
            f"<ComponentList>{rows}</ComponentList></SSEPortfolioCompositionFile>")


def sina_pcf():
    rows = "".join(f"<tr><td>1</td><td>{DAY}</td><td>{DAY}</td><td>{code}</td><td>股票</td>"
                   f"<td>{index}.00</td><td>必须</td><td>34</td></tr>" for index, code in enumerate(CODES))
    return f"<title>515450 ETF</title><table>{rows}</table>"


class DividendBasketYieldTest(unittest.TestCase):
    def test_official_xml_is_primary_and_older_date_uses_dated_fallback(self):
        client = Mock()
        client.call.return_value = [dict(ts_code=f"{code}.SH", trade_date=DAY, close=10, dv_ttm=4)
                                    for code in CODES[1:]]
        fetch = Mock(return_value=official_pcf())
        result = load_dividend_basket_yield(DAY, fetch, client)
        self.assertEqual((result["value"], result["listedCount"], result["positiveCount"]), (4, 50, 49))
        self.assertEqual(result["sourceUrl"], SSE_PCF_PAGE)
        fetch.assert_called_once_with(SSE_PCF_URL, "dividend-basket-pcf")

        fetch.reset_mock(side_effect=True)
        fetch.side_effect = [official_pcf(day="20261216"), sina_pcf()]
        self.assertEqual(load_dividend_basket_yield(DAY, fetch, client)["sourceUrl"], SINA_PCF_URL)
        self.assertEqual(fetch.call_count, 2)

    def test_bad_counts_and_duplicate_symbols_fail(self):
        with self.assertRaisesRegex(ValueError, "49/50"):
            parse_sse_pcf(official_pcf(CODES[:-1]), DAY)
        with self.assertRaisesRegex(ValueError, "重复证券"):
            parse_sse_pcf(official_pcf([*CODES[:-1], CODES[0]]), DAY)

    def test_market_value_weights_and_missing_nonzero_component(self):
        quantities = {"600000.SH": 0, "600001.SH": 100, "600002.SH": 200}
        rows = [dict(ts_code="600001.SH", trade_date=DAY, close=10, dv_ttm=4),
                dict(ts_code="600002.SH", trade_date=DAY, close=20, dv_ttm=7)]
        self.assertAlmostEqual(calculate_basket_yield(quantities, rows, DAY), 6.4)
        with self.assertRaisesRegex(ValueError, "600002.SH"):
            calculate_basket_yield(quantities, rows[:1], DAY)


if __name__ == "__main__":
    unittest.main()
