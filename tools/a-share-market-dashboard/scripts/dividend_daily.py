"""Independent, bounded daily refresh. Never reads or confirms the user's ledger."""
import argparse
from contextlib import redirect_stdout
from datetime import date, datetime
import fcntl
import importlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
from tempfile import NamedTemporaryFile
from time import monotonic, sleep
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('Asia/Shanghai')
ROOT = Path(__file__).resolve().parents[3]
DASHBOARD = Path(__file__).resolve().parents[1]
RELATIVE = Path('sources/automations/中证红利信号/每日更新')
LABEL = 'local.cjw.dividend-dashboard.daily'
DNS_ERRORS = ('nodename nor servname provided', 'temporary failure in name resolution',
              'name or service not known', 'getaddrinfo failed')


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as stream:
            temporary = Path(stream.name)
            json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write('\n')
        os.replace(temporary, path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


def read_json(path, default=None):
    return json.loads(path.read_text(encoding='utf-8-sig')) if path.exists() else default


def node_json(arguments, node=None):
    executable = node or os.environ.get('DIVIDEND_NODE') or shutil.which('node')
    if not executable:
        raise RuntimeError('未找到Node，无法核验交易日和生成策略信号')
    result = subprocess.run([executable, str(DASHBOARD / 'scripts/dividend-daily-signals.mjs'), *arguments],
                            capture_output=True, text=True, encoding='utf-8', timeout=30)
    if result.returncode:
        raise RuntimeError(result.stderr.strip()[-1500:] or '策略信号程序失败')
    return json.loads(result.stdout)


def execute_step(name, root, stamp, *, close_date=None):
    if name == 'basketYield':
        if __package__:
            from .dividend_basket_yield import BASKET_YIELD_FILENAME, load_dividend_basket_yield
            from .local_proxy import fetch_upstream_text
        else:
            from dividend_basket_yield import BASKET_YIELD_FILENAME, load_dividend_basket_yield
            from local_proxy import fetch_upstream_text
        if (not isinstance(close_date, str) or date.fromisoformat(close_date).isoformat() != close_date
                or close_date > datetime.fromisoformat(stamp).date().isoformat()):
            raise ValueError('缺少有效的 ETF 收盘日期')
        result = load_dividend_basket_yield(close_date, fetch_upstream_text)
        atomic_json(root / RELATIVE / BASKET_YIELD_FILENAME,
                    {**result, 'schemaVersion': 1, 'calculatedAt': datetime.now(ZONE).isoformat(timespec='seconds')})
        return {'status': 'success', 'date': result['date'], 'value': result['value'], 'source': result['source']}

    from local_proxy import dividend_strategy_store, read_dividend_backtest_data, write_proxy_log
    from dividend_metrics import DividendMetrics
    if name == 'metrics':
        store = dividend_strategy_store()
        service = DividendMetrics(root, store, importlib.import_module(store.__package__ + '.scoring'), read_dividend_backtest_data)
        result = service.refresh(force=True)
        return {'status': 'success', 'metrics': result.get('metrics'), 'checkedAt': result.get('checkedAt')}
    if name == 'prices':
        from dividend_etf_query import DividendEtfQuery
        result = DividendEtfQuery(root / 'tools/a-share-market-dashboard').query()
        status = result.get('sourceStatus', {})
        if status.get('status') != 'updated':
            raise RuntimeError(status.get('error', 'ETF行情未更新，保留原记录'))
        return {'status': 'success', 'priceThrough': result['daily'][-1]['date'], 'warning': status.get('distributionError', '')}
    if name == 'index':
        from shared_market_data import csi_dividend_payload, closed_cn_date
        from dividend_index_history import refresh_index_history
        path = root / 'sources/automations/中证红利信号/中证红利指数日线.json'
        today = datetime.fromisoformat(stamp).date()
        start = today.replace(year=today.year - 1, day=min(today.day, 28)).isoformat()
        end = closed_cn_date(datetime.fromisoformat(stamp)).isoformat()
        calendar = node_json(['--calendar', end])
        if not calendar['trading']:
            end = calendar['previousTradingDay']
        _, status = refresh_index_history(path, {start, end}, lambda *_: csi_dividend_payload(start, end), write_proxy_log)
        if status.get('status') != 'updated':
            raise RuntimeError(status.get('message', '指数未更新，保留此前记录'))
        return {**status, 'status': 'success'}
    raise ValueError('未知更新步骤')


def bounded_step(name, root, stamp, *, close_date=None):
    args = [sys.executable, str(Path(__file__).resolve()), '--step', name, '--root', str(root), '--stamp', stamp]
    if close_date is not None:
        args.extend(['--close-date', close_date])
    # launchd can resume a missed run before DNS is available after wake.
    deadline = monotonic() + 180
    for attempt, delay in enumerate((0, 5, 15, 45)):
        if delay:
            if monotonic() + delay >= deadline:
                break
            sleep(delay)
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError(f'{name}更新超时')
        result = subprocess.run(args, capture_output=True, text=True, encoding='utf-8',
                                timeout=remaining, env={**os.environ, 'TZ': 'Asia/Shanghai'})
        if not result.returncode:
            data = json.loads(result.stdout)
            if attempt:
                data['dnsRetries'] = attempt
            return data
        message = result.stderr.strip()[-1500:] or f'{name}更新失败'
        if not any(marker in message.lower() for marker in DNS_ERRORS):
            break
    raise RuntimeError(message)


def run_daily(root=ROOT, *, now=None, scheduled=False, force=False, step=bounded_step, node=node_json):
    now = (now or datetime.now(ZONE)).astimezone(ZONE)
    today, stamp = now.date().isoformat(), now.isoformat(timespec='seconds')
    directory = root / RELATIVE
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / 'run.lock').open('a', encoding='utf-8') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {'status': 'running', 'message': '已有更新程序运行，未重复启动'}
        previous = read_json(directory / '状态.json', {})
        if scheduled and now.hour < 9:
            return {'status': 'pending', 'message': '未到北京时间09:00'}
        completed = previous.get('status') == 'success' and previous.get('steps', {}).get('basketYield', {}).get('status') == 'success'
        if not force and previous.get('runDate') == today and (completed or previous.get('status') == 'skipped'):
            return {**previous, 'alreadyRun': True}
        run = {'schemaVersion': 1, 'runDate': today, 'startedAt': stamp, 'status': 'running',
               'source': 'execution', 'stage': '数据采集', 'schedule': '09:00 Asia/Shanghai', 'steps': {}, 'error': ''}
        atomic_json(directory / '状态.json', run)
        errors = []
        try:
            calendar = node(['--calendar', today])
            if not calendar['trading']:
                run.update(status='skipped', stage='非交易日跳过')
            else:
                for name in ('metrics', 'prices', 'index'):
                    try:
                        run['steps'][name] = step(name, root, stamp)
                    except Exception as error:
                        message = str(error)
                        run['steps'][name] = {'status': 'failed', 'error': message}
                        errors.append(f'{name}：{message}')
                    atomic_json(directory / '状态.json', run)
                prices = run['steps']['prices']
                if prices['status'] == 'success':
                    try:
                        run['steps']['basketYield'] = step('basketYield', root, stamp, close_date=prices['priceThrough'])
                    except Exception as error:
                        run['steps']['basketYield'] = {'status': 'failed', 'date': prices.get('priceThrough'), 'error': str(error)}
                        errors.append(f'515450加权股息率：{error}')
                else:
                    run['steps']['basketYield'] = {'status': 'failed', 'error': 'ETF行情未更新，保留上次有效股息率'}
                atomic_json(directory / '状态.json', run)
                if run['steps']['prices']['status'] == 'success':
                    run['stage'] = '计算并写入信号'
                    etf_path = root / 'tools/a-share-market-dashboard/data/红利信号/南方红利低波50ETF.json'
                    signals = node(['--signals', str(etf_path), stamp])
                    atomic_json(directory / '策略信号.json', signals)
                    run['steps']['signals'] = {'status': 'success', 'priceThrough': signals['priceThrough'], 'count': len(signals['signals']), 'incomplete': signals['incomplete']}
                    if signals['incomplete']:
                        errors.append('策略信号：部分历史周期不完整，相关信号未生成')
                else:
                    run['steps']['signals'] = {'status': 'failed', 'error': '价格采集失败，保留此前信号'}
                run.update(status='partial' if errors else 'success', stage='结果核验')
                if all(item['status'] == 'failed' for item in run['steps'].values()):
                    run['status'] = 'failed'
        except Exception as error:
            errors.append(str(error))
            run['status'] = 'partial' if any(item.get('status') == 'success' for item in run['steps'].values()) else 'failed'
        ended = datetime.now(ZONE)
        run.update(error='；'.join(errors), endedAt=ended.isoformat(timespec='seconds'), durationSeconds=max(0, round((ended - now).total_seconds(), 1)))
        atomic_json(directory / '状态.json', run)
        atomic_json(directory / '运行记录' / f'{today}-{now.strftime("%H%M%S")}-{os.getpid()}.json', run)
        return run


def install(root=ROOT):
    python = root / '.work/zzhl-dividend-signal/.venv/bin/python'
    node = shutil.which('node')
    if not python.is_file() or not node:
        raise RuntimeError('缺少专用Python环境或Node，未安装定时任务')
    if 'Asia/Shanghai' not in str(Path('/etc/localtime').resolve()):
        raise RuntimeError('本机时区不是Asia/Shanghai，未安装09:00计划')
    directory = root / RELATIVE
    directory.mkdir(parents=True, exist_ok=True)
    target = Path.home() / 'Library/LaunchAgents' / f'{LABEL}.plist'
    payload = {'Label': LABEL, 'ProgramArguments': [str(python), str(Path(__file__).resolve()), '--scheduled'],
               'WorkingDirectory': str(root), 'StartCalendarInterval': {'Hour': 9, 'Minute': 0}, 'RunAtLoad': True,
               'EnvironmentVariables': {'TZ': 'Asia/Shanghai', 'DIVIDEND_NODE': node, 'PYTHONUNBUFFERED': '1'},
               'StandardOutPath': str(directory / 'scheduler.log'), 'StandardErrorPath': str(directory / 'scheduler-error.log')}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(plistlib.dumps(payload))
    domain = f'gui/{os.getuid()}'
    subprocess.run(['launchctl', 'bootout', f'{domain}/{LABEL}'], capture_output=True)
    subprocess.run(['launchctl', 'bootstrap', domain, str(target)], check=True, capture_output=True)
    atomic_json(directory / '配置.json', {'enabled': True, 'label': LABEL, 'time': '09:00', 'timezone': 'Asia/Shanghai', 'plist': str(target)})
    return {'installed': str(target), 'time': '09:00 Asia/Shanghai'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduled', action='store_true')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--install', action='store_true')
    parser.add_argument('--step', choices=['metrics', 'prices', 'index', 'basketYield'])
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--stamp')
    parser.add_argument('--close-date')
    args = parser.parse_args()
    try:
        with redirect_stdout(sys.stderr):
            result = install(args.root) if args.install else execute_step(args.step, args.root, args.stamp, close_date=args.close_date) if args.step else run_daily(args.root, scheduled=args.scheduled, force=args.force)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
        sys.exit(1 if result.get('status') in ('partial', 'failed') else 0)
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
