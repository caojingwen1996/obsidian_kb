import hashlib
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

from scripts.local_proxy import create_server


@unittest.skipUnless(shutil.which('node'), 'Node is required by the dashboard')
class FeaturedPostsTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.artifact = self.root / 'tools' / 'a-share-market-dashboard' / 'dashboard.html'
        self.artifact.parent.mkdir(parents=True)
        self.artifact.write_text('<html>unchanged artifact</html>', encoding='utf-8')
        self.source = self.root / 'sources' / 'automations' / 'BBXM每日汇总'
        self.source.mkdir(parents=True)
        self.server = create_server(port=0, dashboard_path=self.artifact)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f'http://127.0.0.1:{self.server.server_address[1]}/api/featured-posts'

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
        self.temp.cleanup()

    def read(self):
        with urlopen(self.url, timeout=25) as response:
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            return json.load(response)

    def test_second_get_reads_new_markdown_without_build_or_server_restart(self):
        before = hashlib.sha256(self.artifact.read_bytes()).hexdigest()
        self.assertEqual(self.read()['authors'][0]['count'], 0)
        post = self.source / '2026-11-26_120000_文章.md'
        post.write_text('标题：新到文章\n发布时间：2026-11-26 12:00\n正文：\n新到正文', encoding='utf-8')
        payload = self.read()
        self.assertEqual(payload['authors'][0]['count'], 1)
        self.assertIn('新到文章', payload['authors'][0]['html'])
        self.assertEqual(before, hashlib.sha256(self.artifact.read_bytes()).hexdigest())

    def test_query_cannot_choose_a_filesystem_path(self):
        with self.assertRaises(HTTPError) as caught:
            urlopen(self.url + '?root=/tmp')
        self.assertEqual(caught.exception.code, 400)

    def test_failed_scan_is_not_reported_as_an_empty_success(self):
        with patch('scripts.local_proxy.read_featured_posts', side_effect=RuntimeError('private content')):
            with self.assertRaises(HTTPError) as caught:
                urlopen(self.url)
            self.assertEqual(caught.exception.code, 503)
            self.assertNotIn('private', caught.exception.read().decode())
