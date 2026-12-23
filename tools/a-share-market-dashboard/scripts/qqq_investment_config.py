"""The local dashboard's QQQ strategy files, with optimistic concurrency."""
import hashlib
import json
import math
import os
import re
import tempfile
from datetime import date
from threading import Lock

lock = Lock()


def valid_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def validate(config):
    def require(condition, message):
        if not condition:
            raise ValueError(message)

    def keys(obj, names):
        return isinstance(obj, dict) and set(obj) == set(names.split())

    def units(value):
        return keys(value, '冷 凉 平 温 热') and all(valid_number(v) for v in value.values())

    def amounts(value):
        return (keys(value, 'reserveYuan unitYuan') and all(valid_number(v) for v in value.values())
                and value['reserveYuan'] >= 0 and value['unitYuan'] >= 0.01)

    require(keys(config, 'version initialized defaults rules active profiles rebalanceNames backtestRange funding amounts holdings')
            and type(config['version']) is int and config['version'] == 1
            and type(config['initialized']) is bool, '日定投配置格式无效')
    defaults = config['defaults']
    require(keys(defaults, 'units amounts allocationWeights') and units(defaults['units'])
            and amounts(defaults['amounts']), '默认份额或金额无效')
    weights = defaults['allocationWeights']
    require(isinstance(weights, list) and len(weights) == 3 and all(valid_number(v) and v >= 0 for v in weights)
            and sum(weights) > 0, '仓位权重无效')
    rules = config['rules']
    if keys(rules, 'coldBudgetUnits rebalanceDay profitShare'):
        # Previously the positive-profit trigger was implicit in every saved strategy.
        rules['triggers'] = {'positiveProfit': True, 'lowCashReserve': False, 'cashReserveThreshold': 0.1}
    require(keys(rules, 'coldBudgetUnits rebalanceDay profitShare triggers') and valid_number(rules['coldBudgetUnits'])
            and rules['coldBudgetUnits'] > 0 and valid_number(rules['profitShare'])
            and 0 <= rules['profitShare'] <= 1, '再平衡比例或冷区份额无效')
    triggers = rules['triggers']
    require(keys(triggers, 'positiveProfit lowCashReserve cashReserveThreshold')
            and type(triggers['positiveProfit']) is bool and type(triggers['lowCashReserve']) is bool
            and valid_number(triggers['cashReserveThreshold']) and 0 <= triggers['cashReserveThreshold'] <= 1,
            '再平衡触发条件无效')
    day = rules['rebalanceDay']
    require(isinstance(day, str) and re.fullmatch(r'\d{2}-\d{2}', day), '再平衡日期须为 MM-DD')
    date.fromisoformat('2023-' + day)
    require(isinstance(config['profiles'], list), '方案列表无效')
    names = set()
    for p in config['profiles']:
        require(keys(p, 'name units') and isinstance(p['name'], str) and 0 < len(p['name']) <= 40
                and p['name'].strip() == p['name'] and p['name'] not in names and units(p['units']), '方案名称或份额无效')
        names.add(p['name'])
    a = config['active']
    require(a is None or (keys(a, 'name units useBaseline') and isinstance(a['name'], str)
            and (not a['name'] or a['name'] in names) and (a['units'] is None or units(a['units']))
            and type(a['useBaseline']) is bool), '当前方案无效')
    enabled = config['rebalanceNames']
    require(isinstance(enabled, list) and all(isinstance(n, str) and (not n or n in names) for n in enabled)
            and len(set(enabled)) == len(enabled), '再平衡方案无效')
    window = config['backtestRange']
    require(keys(window, 'start end') and all(isinstance(v, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', v)
            for v in window.values()) and date.fromisoformat(window['start']) <= date.fromisoformat(window['end']),
            '回测日期区间无效')
    h = config['holdings']
    require(h is None or (keys(h, 'coreYuan livingYuan') and all(valid_number(v) and v >= 0 for v in h.values())), '仓位金额无效')
    require(config['funding'] in ('equal', 'needed') and (config['amounts'] is None or amounts(config['amounts'])), '入金方式或金额无效')


def validate_enhancement(config):
    def require(condition, message):
        if not condition:
            raise ValueError(message)

    def positive(value):
        return valid_number(value) and value > 0

    def period(value, minimum):
        return type(value) is int and minimum <= value <= 9007199254740991

    require(isinstance(config, dict) and set(config) == {'version', 'initialized', 'active', 'profiles'}
            and type(config['version']) is int and config['version'] == 1
            and type(config['initialized']) is bool and isinstance(config['profiles'], list), '增强策略文件格式无效')
    names = set()
    for item in config['profiles']:
        require(isinstance(item, dict) and set(item) == {'name', 'buyThresholds', 'buyCycle', 'sellRule', 'buyUnits', 'sell'}
                and isinstance(item['name'], str) and 0 < len(item['name']) <= 40
                and item['name'].strip() == item['name'] and item['name'] not in names, '增强方案名称或字段无效')
        names.add(item['name'])
        cycle, buy, sell = item['buyCycle'], item['buyThresholds'], item['sellRule']
        require(isinstance(cycle, dict) and cycle.get('frequency') in ('cycle', 'crossing')
                and cycle.get('reset') in ('reclaim-high', 'enter-hot'), '买入周期无效')
        require(isinstance(buy, dict), '买入条件无效')
        if buy.get('type') == 'peak-drawdown':
            levels, units, tolerance = buy.get('thresholds'), buy.get('unitsByTier'), buy.get('tolerance')
            require(isinstance(levels, list) and len(levels) == 5
                    and all(valid_number(x) and -100 < x < 0 for x in levels)
                    and all(a > b for a, b in zip(levels, levels[1:]))
                    and isinstance(units, list) and len(units) == 5
                    and all(valid_number(x) and x >= 0 for x in units)
                    and valid_number(tolerance) and 0 <= tolerance < -levels[0], '回撤门槛、容差或份数无效')
        else:
            require(valid_number(buy.get('rsiCrossBelow')) and 0 <= buy['rsiCrossBelow'] < 100
                    and positive(buy.get('drawdownCold')) and buy['drawdownCold'] < 100
                    and period(buy.get('maPeriod'), 1) and buy.get('temperatureBand') in ('冷', '凉', '平', '温', '热')
                    and ('vxnMin' not in buy or valid_number(buy['vxnMin']) and buy['vxnMin'] >= 0), '旧版买入条件无效')
        require(isinstance(sell, dict) and sell.get('type') in
                ('reclaim-high', 'fixed-return', 'recovery', 'trailing')
                and positive(sell.get('gain')) and positive(sell.get('recovery')) and sell['recovery'] <= 100
                and positive(sell.get('trail')) and sell['trail'] < 100, '止盈参数无效')
        require((item['buyUnits'] is None or positive(item['buyUnits'])) and isinstance(item['sell'], list),
                '旧版增强份数或卖出条件无效')
        for rule in item['sell']:
            require(isinstance(rule, dict) and isinstance(rule.get('condition'), str) and rule['condition'].strip()
                    and isinstance(rule.get('unit'), str) and (valid_number(rule.get('threshold'))
                    or 'threshold' in rule and rule['threshold'] is None and not rule['unit'])
                    and 'units' in rule and (rule['units'] is None or period(rule['units'], 1))
                    and ('trigger' not in rule or rule['trigger'] in ('gain', 'loss') and rule['unit'] == '%'
                         and positive(rule['threshold']) and rule['units']
                         and (rule['trigger'] != 'loss' or rule['threshold'] <= 100)), '旧版卖出规则无效')
    active = config['active']
    require(active is None or isinstance(active, str) and active in names, '当前增强方案不存在')


def read(path, validator=validate):
    raw = path.read_bytes()
    config = json.loads(raw)
    validator(config)
    return {'revision': hashlib.sha256(raw).hexdigest(), 'config': config}


def save(path, request, validator=validate):
    if not isinstance(request, dict) or set(request) != {'revision', 'config'}:
        raise ValueError('缺少策略配置或版本')
    config = request['config']
    validator(config)
    with lock:
        if read(path, validator)['revision'] != request['revision']:
            raise FileExistsError('配置已更新，请重新载入后保存')
        config['initialized'] = True
        raw = (json.dumps(config, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode()
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            try:
                tmp.write(raw)
                tmp.flush()
                os.fsync(tmp.fileno())
                tmp.close()
                os.replace(tmp.name, path)
            finally:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
        return {'revision': hashlib.sha256(raw).hexdigest(), 'config': config}
