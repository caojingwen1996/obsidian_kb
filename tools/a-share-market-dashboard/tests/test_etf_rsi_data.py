from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.request import urlopen
from urllib.error import HTTPError
from threading import Thread
import json
from scripts.etf_rsi_data import etf_rsi_history, CN
from scripts.local_proxy import create_server

class EtfRsiTests(TestCase):
    def test_adjusted_etf_route_cache_and_failure_preservation(self):
        api = Mock()
        api.query.return_value = {"rows": [{"trade_date": f"2026{m:02d}20", "close": m} for m in range(1,9)]}
        with TemporaryDirectory() as directory:
            now = datetime(2026,11,18,10,tzinfo=CN)
            payload = etf_rsi_history('159915', api=api, now=now, data_dir=directory)
            self.assertEqual(api.query.call_args.kwargs['ts_code'],'159915.SZ')
            self.assertEqual(api.query.call_args.kwargs['adjustment'],'qfq')
            self.assertEqual(api.query.call_args.kwargs['end_date'],'2026-11-17')
            self.assertEqual(etf_rsi_history('159915',api=api,now=now,data_dir=directory),payload)
            self.assertEqual(api.query.call_count,1)
            before=(Path(directory)/'159915.json').read_bytes()
            api.query.side_effect=RuntimeError('offline')
            with self.assertRaises(RuntimeError):
                etf_rsi_history('159915',api=api,now=datetime(2026,11,19,10,tzinfo=CN),data_dir=directory)
            self.assertEqual((Path(directory)/'159915.json').read_bytes(),before)
            with self.assertRaises(ValueError): etf_rsi_history('../secret',api=api,data_dir=directory)

    def test_endpoint_validation_and_sanitized_error(self):
        server=create_server(port=0)
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        base=f'http://127.0.0.1:{server.server_port}/api/etf-rsi-history'
        try:
            with patch('scripts.local_proxy.etf_rsi_history',return_value={'code':'510500','daily':[]}) as fetch:
                with urlopen(base+'?code=510500') as response: self.assertEqual(json.load(response)['code'],'510500')
                fetch.assert_called_once_with('510500')
                for query in ['', '?code=000001','?code=510500&code=159915','?code=510500&token=anything']:
                    with self.assertRaises(HTTPError) as error: urlopen(base+query)
                    self.assertEqual(error.exception.code,400)
            with patch('scripts.local_proxy.etf_rsi_history',side_effect=RuntimeError('private detail')):
                with self.assertRaises(HTTPError) as error: urlopen(base+'?code=159915')
                self.assertEqual(error.exception.code,503)
                self.assertNotIn(b'private',error.exception.read())
        finally:
            server.shutdown();server.server_close();worker.join()
