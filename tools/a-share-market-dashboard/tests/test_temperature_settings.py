from copy import deepcopy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from scripts import temperature_settings as store
from tests.test_dividend_strategy_api import strategy_server, request_json


class TemperatureSettingsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        module = (Path(store.__file__).resolve().parents[1] / 'src/dividend-temperature.mjs').as_uri()
        result = subprocess.run(['node', '--input-type=module', '-e',
            'import {DIVIDEND_TEMPERATURE_DEFAULTS as config} from ' + json.dumps(module) + ';console.log(JSON.stringify(config))'],
            check=True, capture_output=True, text=True)
        cls.config = json.loads(result.stdout)

    def test_pendulum_parameters_are_separate_and_validated(self):
        config = dict(version='PENDULUM_EXPERIMENT_V1', start=1999, end=2025, mode='vintage',
                      windowSize=10, low=35, initial=50, high=65,
                      weights=[20, 20, 20, 20, 10, 10], signs=[1, -1, -1, 1, 1, 1])
        with TemporaryDirectory() as directory, strategy_server(directory) as base:
            endpoint = base + '/api/pendulum-settings'
            self.assertIsNone(request_json(endpoint)['config'])
            saved = request_json(endpoint, {'config': config, 'expectedRevision': 0}, origin=base)
            self.assertEqual(saved['config'], config)
            self.assertEqual(saved['revision'], 1)
            for change, revision, origin, code in [
                ({}, 0, base, 409), ({'low': 51}, 1, base, 400), ({'weights': [100]}, 1, base, 400),
                ({}, 1, 'https://other.example', 403), ({'start': 2026}, 1, base, 400),
            ]:
                with self.assertRaises(HTTPError) as error:
                    request_json(endpoint, {'config': {**config, **change}, 'expectedRevision': revision}, origin)
                self.assertEqual(error.exception.code, code)
            self.assertEqual(request_json(endpoint), saved)
            self.assertEqual(request_json(base + '/api/dividend-temperature-settings')['revision'], 0)
            with patch.object(Path, 'replace', side_effect=OSError('failure')):
                with self.assertRaises(HTTPError) as error:
                    request_json(endpoint, {'config': dict(config, low=20), 'expectedRevision': 1}, base)
                self.assertEqual(error.exception.code, 500)
            self.assertEqual(request_json(endpoint), saved)

    def test_persistence_and_conflict(self):
        with TemporaryDirectory() as directory, strategy_server(directory) as base:
            endpoint = base + '/api/dividend-temperature-settings'
            self.assertEqual(request_json(endpoint)['revision'], 0)
            config = deepcopy(self.config)
            config.update(maTimeframe='month', rsiTimeframe='week', maPeriod=20, rsiPeriod=6)
            saved = request_json(endpoint, {'config': config, 'expectedRevision': 0}, origin=base)
            self.assertEqual(saved['revision'], 1)
            files = list(Path(directory).rglob(store.FILENAME))
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0].parent.name, 'data')
            self.assertEqual(store.read(files[0])['config'], config)
            self.assertEqual(request_json(endpoint), saved)
            before = files[0].read_bytes()
            for payload, origin, status in [
                ({'config': config, 'expectedRevision': 0}, base, 409),
                ({'config': config, 'expectedRevision': 1}, 'https://other.example', 403),
                ({'config': {**config, 'maPeriod': 1}, 'expectedRevision': 1}, base, 400),
                ({'config': config, 'expectedRevision': True}, base, 400),
            ]:
                with self.assertRaises(HTTPError) as error:
                    request_json(endpoint, payload, origin=origin)
                self.assertEqual(error.exception.code, status)
                self.assertEqual(files[0].read_bytes(), before)

    def test_legacy_dividend_direction_migrates_without_changing_other_parameters(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / store.FILENAME
            old = deepcopy(self.config)
            old['dividendDirection'] = 'ascending'
            old['thresholds']['dividend'] = [4, 4.2, 4.5, 5.5]
            path.write_text(json.dumps({'schemaVersion': 1, 'revision': 2, 'config': old}), encoding='utf-8')
            before = path.read_bytes()
            migrated = store.read(path)
            self.assertEqual(path.read_bytes(), before)
            self.assertEqual(migrated['config']['thresholds']['dividend'], [5.5, 4.5, 4.2, 4])
            self.assertEqual(migrated['config']['weights'], old['weights'])
            self.assertEqual(store.save(path, migrated['config'], 2)['revision'], 3)
            self.assertEqual(store.read(path)['config']['dividendDirection'], 'descending')

    def test_failed_replace_keeps_previous_file(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / store.FILENAME
            store.save(path, self.config, 0)
            before = path.read_bytes()
            with patch.object(Path, 'replace', side_effect=OSError('write failed')):
                with self.assertRaises(OSError):
                    store.save(path, self.config, 1)
            self.assertEqual(path.read_bytes(), before)
            self.assertEqual(list(Path(directory).glob('*.tmp')), [])

    def test_corrupt_file_is_not_overwritten(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / store.FILENAME
            for raw in ['{broken', '[]', '{"schemaVersion":1,"revision":1,"config":{}}']:
                path.write_text(raw, encoding='utf-8')
                with self.assertRaises(ValueError):
                    store.save(path, self.config, 0)
                self.assertEqual(path.read_text(encoding='utf-8'), raw)


if __name__ == '__main__':
    unittest.main()
