from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from urllib.request import urlopen

from scripts.akshare_dividend_history import AKShareDividendHistory, SHANGHAI, validate_prices, fetch_akshare_prices
from scripts.local_proxy import create_server
from tests.dividend_fixture import seed_dividend_vault


class AKShareDividendTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.now = datetime(2026, 11, 16, 17, tzinfo=SHANGHAI)
        self.path = Path(self.tmp.name)/'history.json'
        self.rows = [{'date':'2026-11-13','close':5600}, {'date':'2026-11-16','close':5589.29}]
        self.loader = Mock(return_value=self.rows)
        self.reader = AKShareDividendHistory(self.path, self.loader, lambda:self.now)

    def test_fetch_cache_force_and_copy(self):
        result = self.reader.query()
        self.assertEqual(result['source'], 'AKShare · 腾讯财经')
        self.assertEqual(result['lastDate'], '2026-11-16')
        result['data'].clear()
        self.assertEqual(len(self.reader.query()['data']), 2)
        self.loader.assert_called_once_with('tencent')
        self.reader.query(force=True)
        self.assertEqual(self.loader.call_count, 2)
        new = AKShareDividendHistory(self.path, self.loader, lambda:self.now)
        self.assertTrue(new.query()['cacheHit'])
        self.assertEqual(self.loader.call_count, 2)

    def test_fallback_is_whole_source_not_mixed(self):
        self.loader.side_effect = [RuntimeError('private error'), self.rows]
        result = self.reader.query()
        self.assertEqual(result['sourceKey'], 'sina')
        self.assertEqual(result['warnings'], ['腾讯财经读取或校验失败'])
        self.assertNotIn('private', json.dumps(result))

    def test_failed_refresh_keeps_success_timestamp_disk_and_retries(self):
        success = self.reader.query()
        before = self.path.read_bytes()
        self.loader.side_effect = RuntimeError('offline')
        result = self.reader.query(force=True)
        self.assertEqual(result['status'], 'cached')
        self.assertEqual(result['fetchedAt'], success['fetchedAt'])
        self.assertEqual(self.path.read_bytes(), before)
        calls = self.loader.call_count
        self.reader.expires=0
        self.assertEqual(self.reader.query()['status'], 'cached')
        self.assertEqual(self.loader.call_count,calls+2)

    def test_missing_corrupt_or_wrong_identity_cache_never_invents_prices(self):
        self.loader.side_effect = RuntimeError('offline')
        self.path.write_text('{broken',encoding='utf-8')
        self.assertEqual(self.reader.query()['status'], 'missing')
        self.path.write_text(json.dumps({'schemaVersion':1,'instrumentId':'515450','provider':'akshare','sourceKey':'tencent','data':self.rows}),encoding='utf-8')
        self.assertEqual(self.reader.query(force=True)['data'], [])

    def test_bad_rows_and_regression_do_not_replace_cache(self):
        original=self.reader.query();before=self.path.read_bytes()
        for rows in [[{'date':'2026-11-13','close':0}], [{'date':'2026-11-13','close':float('nan')}], [{'date':'2026-11-14','close':1}], [{'date':'2026-02-30','close':1}], [self.rows[0]], [self.rows[0],{'date':'2026-11-13','close':1}]]:
            self.loader.return_value=rows
            self.assertEqual(self.reader.query(force=True)['status'],'cached')
            self.assertEqual(self.path.read_bytes(),before)
        self.assertEqual(original['lastDate'],'2026-11-16')

    def test_intraday_future_filter_and_dedup_sort(self):
        rows=validate_prices([self.rows[1],self.rows[0],self.rows[0],{'date':'2026-11-17','close':1}],self.now.replace(hour=10))
        self.assertEqual(rows,[self.rows[0]])

    def test_cache_write_failure_and_worker_timeout(self):
        with patch('scripts.akshare_dividend_history.os.replace',side_effect=OSError()):
            result=self.reader.query()
        self.assertEqual(result['status'],'updated')
        self.assertIn('缓存保存失败',result['warnings'][-1])
        self.assertEqual(list(self.path.parent.glob('*.tmp')),[])
        import subprocess
        with patch('scripts.akshare_dividend_history.subprocess.run',side_effect=subprocess.TimeoutExpired('worker',25)):
            with self.assertRaisesRegex(RuntimeError,'失败或超时'):fetch_akshare_prices('tencent')

    def test_http_contract_rejects_untrusted_parameters_before_fetch(self):
        dashboard,_=seed_dividend_vault(self.tmp.name)
        server=create_server(port=0,dashboard_path=dashboard,dividend_history_loader=self.loader)
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        base=f'http://127.0.0.1:{server.server_address[1]}/api/dividend-index-history'
        try:
            for suffix in ['?code=515450','?code=000922&code=000922','?url=https://example.com','?refresh=bad']:
                with self.assertRaises(HTTPError) as error:urlopen(base+suffix)
                self.assertEqual(error.exception.code,400)
            self.loader.assert_not_called()
            with urlopen(base+'?code=000922') as response:result=json.load(response)
            self.assertEqual(result['provider'],'akshare')
            self.assertEqual(result['instrumentId'],'000922')
            self.loader.side_effect=RuntimeError('offline')
            with urlopen(base+'?refresh=1') as response: cached=json.load(response)
            self.assertEqual(cached['status'],'cached')
            self.assertEqual(cached['fetchedAt'],result['fetchedAt'])
            (dashboard.parent/'data'/'红利信号'/'中证红利AKShare日线.json').unlink()
            with self.assertRaises(HTTPError) as error:urlopen(base+'?refresh=1')
            self.assertEqual(error.exception.code,503)
            self.assertEqual(json.load(error.exception)['status'],'missing')
        finally:
            server.shutdown();server.server_close();thread.join(timeout=3)
