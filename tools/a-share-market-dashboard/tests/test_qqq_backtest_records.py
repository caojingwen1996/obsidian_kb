import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.qqq_backtest_records import save


class BacktestRecordsTest(unittest.TestCase):
    def test_independent_atomic_runs_and_safe_names(self):
        strategy = {'name': '../策略', 'columns': ['日期', '买入（元）'],
                    'days': [['2025-12-01', 123.45]], 'years': [{'累计净投入（元）': 123.45}]}
        payload = {'settings': {'初始现金储备（元）': 1000}, 'strategies': [strategy, strategy]}
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            runs = [save(root, payload), save(root, payload)]
            self.assertNotEqual(runs[0]['directory'], runs[1]['directory'])
            for run in runs:
                files = list((root / Path(run['directory']).name).glob('*.jsonl'))
                self.assertEqual(len(files), 2)
                records = [json.loads(line) for line in files[0].read_text(encoding='utf-8').splitlines()]
                self.assertEqual(records[1], {'类型': '逐日计算', '日期': '2025-12-01', '买入（元）': 123.45})
                self.assertEqual(records[2]['累计净投入（元）'], 123.45)
            with self.assertRaises(ValueError):
                save(root, {**payload, 'strategies': [strategy, {**strategy, 'days': [[1]]}]})
            self.assertEqual(len(list(root.iterdir())), 2)
