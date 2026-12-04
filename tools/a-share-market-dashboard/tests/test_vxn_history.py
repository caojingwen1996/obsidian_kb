import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

from scripts.vxn_history import VXN_URL, read_vxn_history


class TestVxnHistory(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / 'vxn.json'
        self.seed = {'symbol': 'VXN', 'daily': [['2001-02-02', 54.89], ['2026-11-30', 29.0]]}
        self.path.write_text(json.dumps(self.seed), encoding='utf-8')

    def test_refresh_keeps_seed_and_uses_corrected_closes(self):
        fetch = Mock(return_value='DATE,CLOSE\n11/30/2026,28.9\n12/01/2026,27.26\n')
        history = read_vxn_history(fetch, self.path)
        self.assertEqual(dict(history['daily']), {'2001-02-02':54.89, '2026-11-30':28.9, '2026-12-01':27.26})
        self.assertEqual(read_vxn_history(fetch, self.path), json.loads(self.path.read_text(encoding='utf-8')))
        fetch.assert_called_once_with(VXN_URL, 'vxn')

    def test_failed_or_incomplete_refresh_preserves_stored_closes(self):
        for fetch in [Mock(side_effect=RuntimeError()), Mock(return_value='DATE,CLOSE\n11/30/2026,NaN'),
                      Mock(return_value='DATE,CLOSE\n11/27/2026,22.0')]:
            result = read_vxn_history(fetch, self.path)
            self.assertIn('2026-11-30', result['warning'])
            self.assertEqual(result['daily'], self.seed['daily'])
            self.assertEqual(json.loads(self.path.read_text(encoding='utf-8')), self.seed)
