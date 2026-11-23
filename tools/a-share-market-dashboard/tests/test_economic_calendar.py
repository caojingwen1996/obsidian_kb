import json
from threading import Thread
from types import SimpleNamespace
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

from scripts import economic_calendar as calendar
from scripts.local_proxy import create_server


class EconomicCalendarTests(unittest.TestCase):
    def setUp(self):
        calendar._CACHE.clear()

    def test_bounds_and_invalid_requests(self):
        self.assertEqual(calendar.calendar_bounds('2024-02'), ('2024-02-01', '2024-02-29'))
        for month in ('2026-13', '0000-01', '2026-1', '', '../.env'):
            with self.assertRaises(ValueError):
                calendar.calendar_bounds(month)
        with self.assertRaises(ValueError):
            calendar.economic_calendar('2026-11', '')

    def test_cache_and_country_are_separate(self):
        payload={'dataset':'eco_cal','rows':[], 'possible_upstream_truncation':True, 'capped_dates':['2026-11-11']}
        with patch.object(calendar.subprocess, 'run', return_value=SimpleNamespace(stdout=json.dumps(payload))) as run:
            self.assertFalse(calendar.economic_calendar('2026-11')['cache_hit'])
            self.assertTrue(calendar.economic_calendar('2026-11')['cache_hit'])
            self.assertEqual(run.call_count, 1)
            self.assertTrue(calendar.economic_calendar('2026-11', '中国')['possible_upstream_truncation'])
            self.assertEqual(run.call_count, 2)
            self.assertEqual(run.call_args.kwargs['timeout'], 150)

    def test_errors_do_not_disclose_upstream_output(self):
        with patch.object(calendar.subprocess, 'run', side_effect=OSError('private-token')):
            with self.assertRaises(RuntimeError) as error:
                calendar.economic_calendar('2026-11')
            self.assertNotIn('private-token', str(error.exception))
            self.assertEqual(calendar._CACHE, {})

    def test_rate_budget_survives_worker_restart(self):
        with TemporaryDirectory() as directory:
            path=Path(directory) / 'rate.json'
            path.write_text(json.dumps([990] * 20), encoding='utf-8')
            clock=[1000]
            def advance(seconds):
                clock[0] += seconds
            with patch.object(calendar, 'time', side_effect=lambda: clock[0]), patch.object(calendar, 'sleep', side_effect=advance) as sleep:
                calendar.CalendarRateLimiter(path).wait()
                sleep.assert_called_once_with(51)
                self.assertEqual(json.loads(path.read_text(encoding='utf-8')), [1051])
                calendar.CalendarRateLimiter(path).wait()
                self.assertEqual(len(json.loads(path.read_text(encoding='utf-8'))), 2)

    def test_http_contract(self):
        with patch.object(calendar, 'economic_calendar', return_value={'dataset':'eco_cal','rows':[]}) as fetch:
            server=create_server(port=0)
            thread=Thread(target=server.serve_forever, daemon=True)
            thread.start()
            url=f'http://127.0.0.1:{server.server_address[1]}/api/economic-calendar'
            try:
                with urlopen(url+'?month=2026-11', timeout=3) as response:
                    self.assertEqual(json.load(response)['dataset'], 'eco_cal')
                fetch.assert_called_once_with('2026-11', None)
                for query in ('', '?month=2026-11&token=x', '?month=2026-11&month=2026-12'):
                    with self.assertRaises(HTTPError) as error:
                        urlopen(url+query, timeout=3)
                    self.assertEqual(error.exception.code, 400)
                fetch.side_effect=RuntimeError('private-token')
                with self.assertRaises(HTTPError) as error:
                    urlopen(url+'?month=2026-11', timeout=3)
                self.assertEqual(error.exception.code, 503)
                self.assertNotIn('private-token', error.exception.read().decode())
            finally:
                server.shutdown()
                server.server_close()
                thread.join()


if __name__ == '__main__':
    unittest.main()
