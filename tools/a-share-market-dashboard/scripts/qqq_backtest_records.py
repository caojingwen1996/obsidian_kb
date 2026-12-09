"""Publish one UTF-8 calculation journal per strategy as one completed run."""

from datetime import datetime
import json
from pathlib import Path
import re
import tempfile
from uuid import uuid4


def save(root, payload):
    if not isinstance(payload, dict) or not isinstance(payload.get('settings'), dict):
        raise ValueError('缺少回测参数')
    strategies = payload.get('strategies')
    if not isinstance(strategies, list) or not strategies:
        raise ValueError('缺少策略计算记录')
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    now = datetime.now().astimezone()
    name = now.strftime('%Y%m%d-%H%M%S') + '-' + uuid4().hex[:12]
    with tempfile.TemporaryDirectory(dir=root, prefix='.writing-') as tmp:
        stage = Path(tmp) / name
        stage.mkdir()
        for i, strategy in enumerate(strategies, 1):
            if not isinstance(strategy, dict) or not isinstance(strategy.get('name'), str):
                raise ValueError('策略名称无效')
            columns, days, years = (strategy.get(k) for k in ('columns', 'days', 'years'))
            if (not isinstance(columns, list) or not columns or not all(isinstance(c, str) for c in columns)
                    or len(set(columns)) != len(columns) or not isinstance(days, list) or not days
                    or not isinstance(years, list) or not years):
                raise ValueError('缺少逐日计算或年度明细')
            safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', strategy['name']).strip('. ')[:60]
            with (stage / f'{i:02d}-{safe or "策略"}.jsonl').open('w', encoding='utf-8') as file:
                def record(kind, data):
                    file.write(json.dumps({'类型': kind, **data}, ensure_ascii=False, allow_nan=False) + '\n')

                record('回测参数', {**payload['settings'], '归档时间': now.isoformat(),
                                 '策略': strategy['name'], '策略标识': strategy.get('profileKey'),
                                 '交易份数': strategy.get('units'), '启用再平衡': strategy.get('rebalance'),
                                 '启用年度买入上限': strategy.get('capped'), '收益率单位': '小数，0.1 表示 10%'})
                for day in days:
                    if not isinstance(day, list) or len(day) != len(columns):
                        raise ValueError('逐日记录与字段不匹配')
                    record('逐日计算', dict(zip(columns, day)))
                for year in years:
                    if not isinstance(year, dict):
                        raise ValueError('年度明细无效')
                    record('年度结算', year)
        stage.rename(root / name)
    return {'directory': 'data/日定投回测记录/' + name, 'count': len(strategies)}
