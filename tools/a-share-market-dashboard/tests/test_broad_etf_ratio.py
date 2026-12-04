from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch
from scripts.broad_etf_ratio import pair_ratios, ratio_snapshot, FLOW_BASIS, CAP_BASIS, BASIS, ASSETS_BASIS
from scripts.lixinger_web import parse_cap, read_page, WebReadError, PAGE_URL, CANONICAL_URL


def page(day='2026-11-20', amount='22.02万亿元'):
    return f'沪深300 (000300.sh) 流通市值48.23万亿元 自由流通市值{amount}\n最后更新于：{day}'


def flow(values=(912.0658535723652,)):
    return {'basis': FLOW_BASIS, 'status': 'ok', 'points': [
        {'date': f'2026-11-{20-i:02}', 'value': -999, 'complete': False, 'received': 17, 'expected': 18,
         'assets': {'basis': ASSETS_BASIS, 'value': v, 'complete': True, 'received': 18, 'expected': 18}}
        for i, v in enumerate(values)]}


def save_flow(path, values=(912.0658535723652,)):
    (path / 'broad-etf').mkdir(exist_ok=True)
    (path / 'broad-etf' / 'series.json').write_text(json.dumps(flow(values)), encoding='utf-8')


class EtfRatioTests(TestCase):
    def test_same_day_and_webpage_units(self):
        cap = parse_cap(page(), date(2026, 11, 23))
        rows = pair_ratios(flow((912.0658535723652, 487.93)), [cap], '2026-11-20')
        self.assertIsNone(rows[0]['value'])
        self.assertAlmostEqual(rows[1]['value'], .41419884358418035)
        self.assertEqual(rows[1]['capYi'], 220200)
        self.assertTrue(rows[1]['approximate'])
        for amount in ['220,200亿元', '2202000000万元', '22020000000000元']:
            self.assertEqual(parse_cap(page(amount=amount), date(2026, 11, 23))['value'], cap['value'])
        self.assertEqual(cap['date'], '2026-11-20')
        self.assertIn('自由流通市值22.02万亿元', cap['evidence'])

    def test_browser_header_raw_value_matches_display_and_uses_beijing_date(self):
        payload = {'text': page().split('最后更新于')[0], 'url': CANONICAL_URL,
                   'quote': {'stockCode': '000300', 'name': '沪深300', 'date': '2026-11-19T16:00:00.000Z',
                             'ecmc': 22018591128671.07}}
        cap = parse_cap(payload, date(2026, 11, 23))
        self.assertEqual(cap['date'], '2026-11-20')
        self.assertEqual(cap['value'], 22018591128671.07)
        self.assertFalse(cap['approximate'])
        for changes in [{'ecmc': 48234588286168}, {'ecmc': True}, {'stockCode': '000905'},
                        {'date': '2026-11-20T00:00:00'}, {'date': '2026-11-24T00:00:00+08:00'}]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                parse_cap({**payload, 'quote': {**payload['quote'], **changes}}, date(2026, 11, 23))
        with self.assertRaisesRegex(WebReadError, 'display_date_mismatch'):
            parse_cap({**payload, 'text': page(day='2026-11-19')}, date(2026, 11, 23))

    def test_identity_metric_date_and_ambiguous_values_rejected(self):
        bad = [page().replace('000300', '000905'), page().replace('自由流通市值', '总市值'),
               page().replace('最后更新于：', '抓取日期：'), page(day='2026-11-24'),
               page(day='2026-02-30'), page(amount='0元'), page()+'自由流通市值23万亿元',
               page()+'最后更新于：2026-11-19']
        for text in bad:
            with self.subTest(text=text), self.assertRaises(ValueError): parse_cap(text, date(2026, 11, 23))

    def test_negative_assets_rejected_zero_allowed_and_missing_asset_basis_not_flow(self):
        caps = [parse_cap(page(), date(2026, 11, 23))]
        self.assertIsNone(pair_ratios(flow((-10,)), caps, '2026-11-20')[0]['value'])
        self.assertEqual(pair_ratios(flow((0,)), caps, '2026-11-20')[0]['value'], 0)
        f = flow(); f['points'][0]['assets']['complete'] = False
        self.assertIsNone(pair_ratios(f, caps, '2026-11-20')[0]['value'])
        f = flow(); del f['points'][0]['assets']
        self.assertIsNone(pair_ratios(f, caps, '2026-11-20')[0]['value'])
        f = flow(); f['points'][0]['assets']['basis']='old_net_buy'
        self.assertIsNone(pair_ratios(f, caps, '2026-11-20')[0]['value'])
        f = flow(); f['basis'] = 'other_formula'
        self.assertIsNone(pair_ratios(f, caps, '2026-11-20')[0]['value'])

    def test_tushare_tradable_cache_is_never_used(self):
        with TemporaryDirectory() as directory:
            p = Path(directory); save_flow(p)
            old = p / 'broad-etf-ratio'; old.mkdir()
            legacy = {'basis': 'tushare_csi300_float_mv_cny_v1', 'points': [{'date': '2026-11-20', 'value': 48234588286168}]}
            for name in ('denominator-tushare.json', 'denominator-web.json'):
                (old / name).write_text(json.dumps(legacy), encoding='utf-8')
            reader = Mock(side_effect=RuntimeError('private-key'))
            result = ratio_snapshot(p, today=date(2026, 11, 23), reader=reader, seed_path=p/'none')
            self.assertEqual(result['basis'], BASIS)
            self.assertEqual(result['pairedCount'], 0)
            self.assertIsNone(result['points'][0]['value'])
            self.assertNotIn('private-key', json.dumps(result))
            self.assertEqual(json.loads((old / 'denominator-tushare.json').read_text()), legacy)

    def test_dated_observations_accumulate_cache_and_failures_preserve(self):
        with TemporaryDirectory() as directory:
            p = Path(directory); save_flow(p, (912.0658535723652, 487.93))
            reader = Mock(return_value=page(day='2026-11-19'))
            first = ratio_snapshot(p, today=date(2026, 11, 23), reader=reader, seed_path=p/'none')
            self.assertEqual(first['status'], 'partial')
            self.assertIsNone(first['points'][-1]['value'])
            ratio_snapshot(p, today=date(2026, 11, 23), reader=reader, seed_path=p/'none')
            self.assertEqual(reader.call_count, 1)
            reader.return_value = page()
            result = ratio_snapshot(p, today=date(2026, 11, 23), reader=reader, seed_path=p/'none', force=True)
            self.assertEqual(result['status'], 'ok')
            self.assertEqual(result['pairedCount'], 2)
            reader.side_effect = WebReadError('login_required')
            failed = ratio_snapshot(p, today=date(2026, 11, 23), reader=reader, seed_path=p/'none', force=True)
            self.assertEqual(failed['status'], 'stale')
            self.assertIn('登录', failed['error'])
            self.assertEqual(failed['fetchedAt'], result['fetchedAt'])
            self.assertEqual(failed['points'], result['points'])
            ratio_snapshot(p, today=date(2026, 11, 24), reader=reader, seed_path=p/'none')
            self.assertEqual(reader.call_count, 4)

    def test_seed_is_explicitly_web_sourced_and_never_fills_other_dates(self):
        with TemporaryDirectory() as directory:
            p = Path(directory); save_flow(p, (912.0658535723652, 487.93))
            seed = p/'seed.json'
            seed.write_text(json.dumps({'basis': 'lixinger_csi300_ecmc_cny_v1', 'points': [
                {'date': '2026-11-20', 'value': 22020000000000, 'approximate': True, 'sourceUrl': PAGE_URL},
                {'date': '2026-11-19', 'value': 22020000000000, 'approximate': True, 'sourceUrl': 'wrong'}]}), encoding='utf-8')
            result = ratio_snapshot(p, today=date(2026, 11, 23), seed_path=seed, reader=Mock(side_effect=WebReadError('login_required')))
            self.assertEqual(result['pairedCount'], 1)
            self.assertIsNone(result['points'][0]['value'])
            self.assertIsNone(result['fetchedAt'])

    def test_empty_or_future_numerator_does_not_fetch(self):
        with TemporaryDirectory() as directory:
            p = Path(directory); reader = Mock()
            result = ratio_snapshot(p, today=date(2026, 11, 20), reader=reader, seed_path=p/'none')
            self.assertEqual(result['points'], [])
            save_flow(p)
            result = ratio_snapshot(p, today=date(2026, 11, 20), reader=reader, seed_path=p/'none')
            self.assertEqual(result['points'], [])
            reader.assert_not_called()

    def test_browser_errors_and_redirects_are_not_data(self):
        with patch('scripts.lixinger_web.shutil.which', return_value='/node'), patch('scripts.lixinger_web.subprocess.run') as run:
            run.return_value = Mock(returncode=1, stdout='{"error":"login_required"}')
            with self.assertRaisesRegex(WebReadError, 'login_required'): read_page()
            run.return_value = Mock(returncode=0, stdout=json.dumps({'url':'https://www.lixinger.com/login','text':page()}))
            with self.assertRaisesRegex(WebReadError, 'unexpected_page'): read_page()
            run.return_value = Mock(returncode=0, stdout=json.dumps({'url':PAGE_URL,'text':page()}))
            self.assertEqual(read_page()['text'], page())

    def test_api_validates_parameters(self):
        from threading import Thread
        from urllib.request import urlopen
        from urllib.error import HTTPError
        from scripts.local_proxy import create_server
        server = create_server(port=0)
        thread = Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            base = f'http://127.0.0.1:{server.server_address[1]}/api/liquidity/broad-etf-ratio'
            with patch('scripts.broad_etf_ratio.ratio_snapshot', return_value={'basis': BASIS, 'points': []}) as fetch:
                with urlopen(base + '?refresh=1') as response:
                    self.assertEqual(json.load(response)['basis'], BASIS)
                self.assertTrue(fetch.call_args.kwargs['force'])
                for suffix in ['?refresh=2', '?refresh=1&refresh=1', '?code=000905.SH']:
                    with self.assertRaises(HTTPError) as error: urlopen(base + suffix)
                    self.assertEqual(error.exception.code, 400)
                self.assertEqual(fetch.call_count, 1)
        finally:
            server.shutdown(); server.server_close(); thread.join()
