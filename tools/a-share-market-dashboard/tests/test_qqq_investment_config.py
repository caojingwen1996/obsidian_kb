import copy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts import qqq_investment_config as store


class InvestmentConfigTest(unittest.TestCase):
    def test_enhancement_save_conflicts_invalid_rules_and_empty_list(self):
        seed = Path(__file__).resolve().parents[1] / 'data' / 'qqq-enhancement-strategies.json'
        with TemporaryDirectory() as directory:
            path = Path(directory) / seed.name
            path.write_bytes(seed.read_bytes())
            validate = store.validate_enhancement
            before = store.read(path, validate)
            profile = dict(name='测试', buyCycle=dict(frequency='cycle', reset='reclaim-high'),
                           buyThresholds=dict(type='peak-drawdown', thresholds=[-20, -35, -50, -65, -80],
                                              unitsByTier=[1, 1, 1, 1, 1], tolerance=0.5),
                           sellRule=dict(type='recovery', gain=15, recovery=80, trail=5), sell=[], buyUnits=None)
            edit = copy.deepcopy(before)
            edit['config'].update(active='测试', profiles=[profile])
            saved = store.save(path, edit, validate)
            self.assertTrue(saved['config']['initialized'])
            self.assertEqual(store.read(path, validate), saved)
            with self.assertRaises(FileExistsError):
                store.save(path, before, validate)
            for field, key, value in [('buyThresholds', 'tolerance', 20), ('buyThresholds', 'unitsByTier', [1]),
                                      ('sellRule', 'type', 'ma-deviation'), ('sellRule', 'trail', 100), ('buyCycle', 'reset', 'bad')]:
                invalid = copy.deepcopy(saved)
                invalid['config']['profiles'][0][field][key] = value
                with self.assertRaises(ValueError):
                    store.save(path, invalid, validate)
                self.assertEqual(store.read(path, validate), saved)
            saved['config']['profiles'] = []
            with self.assertRaises(ValueError):
                store.save(path, saved, validate)
            saved['config']['active'] = None
            store.save(path, saved, validate)
            self.assertEqual(store.read(path, validate)['config']['profiles'], [])

    def test_legacy_trigger_defaults_and_saved_selection(self):
        seed = Path(__file__).resolve().parents[1] / 'data' / 'qqq-daily-investment.json'
        config = json.loads(seed.read_bytes())
        del config['rules']['triggers']
        with TemporaryDirectory() as directory:
            path = Path(directory) / seed.name
            path.write_text(json.dumps(config), encoding='utf-8')
            edit = store.read(path)
            triggers = edit['config']['rules']['triggers']
            self.assertEqual(triggers, {'positiveProfit': True, 'lowCashReserve': False, 'cashReserveThreshold': 0.1})
            triggers['lowCashReserve'] = True
            committed = store.save(path, edit)
            self.assertEqual(store.read(path), committed)
            for key, value in [('lowCashReserve', 1), ('positiveProfit', None), ('cashReserveThreshold', 1.1)]:
                invalid = copy.deepcopy(committed)
                invalid['config']['rules']['triggers'][key] = value
                with self.assertRaises(ValueError):
                    store.save(path, invalid)
            self.assertEqual(store.read(path), committed)

    def test_stale_and_invalid_writes_leave_file_intact(self):
        seed = Path(__file__).resolve().parents[1] / 'data' / 'qqq-daily-investment.json'
        with TemporaryDirectory() as directory:
            path = Path(directory) / seed.name
            path.write_bytes(seed.read_bytes())
            before = store.read(path)
            edit = copy.deepcopy(before)
            edit['config']['amounts'] = {'reserveYuan': 32100.50, 'unitYuan': 50}
            committed = store.save(path, edit)
            self.assertEqual(committed, store.read(path))
            self.assertEqual(json.loads(path.read_bytes())['amounts'], edit['config']['amounts'])
            with self.assertRaises(FileExistsError):
                store.save(path, before)
            for field, value in [('profitShare', 1.1), ('rebalanceDay', '02-30')]:
                invalid = copy.deepcopy(committed)
                invalid['config']['rules'][field] = value
                with self.assertRaises(ValueError):
                    store.save(path, invalid)
            self.assertEqual(committed, store.read(path))
