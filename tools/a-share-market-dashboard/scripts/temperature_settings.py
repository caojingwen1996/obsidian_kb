"""Atomic project storage for dashboard parameters, using the UI validators."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from threading import Lock
from datetime import datetime, timezone

LOCK = Lock()
FILENAME = '红利温度计参数配置.json'

class Conflict(ValueError):
    pass


def validate(config, migrate=False):
    if not isinstance(config, dict) or config.get('version') != '2.1':
        raise ValueError('温度计配置格式无效')
    module = (Path(__file__).resolve().parents[1] / 'src/dividend-temperature.mjs').as_uri()
    script = "import {validateDividendTemperatureParameters as validate,normalizeDividendTemperatureParameters as normalize} from " + json.dumps(module) + ";let s='';for await(const c of process.stdin)s+=c;let config=JSON.parse(s);" + ("config=normalize(config);" if migrate else "") + "process.stdout.write(JSON.stringify({config,errors:validate(config)}));"
    result = subprocess.run([shutil.which('node') or 'node', '--input-type=module', '-e', script], input=json.dumps(config, allow_nan=False), capture_output=True, text=True, timeout=10, check=True)
    checked = json.loads(result.stdout)
    errors = checked["errors"]
    if errors:
        raise ValueError('；'.join(error['message'] for error in errors))
    return checked['config']


def validate_pendulum(config, migrate=False):
    return _validate_with_node(config, 'pendulum-strategy.mjs', 'validatePendulumExperiment')


def validate_pendulum_v2(config, migrate=False):
    return _validate_with_node(config, 'pendulum-v2.mjs', 'validateP2')


def _validate_with_node(config, filename, validator):
    module = (Path(__file__).resolve().parents[1] / 'src' / filename).as_uri()
    script = '''import {%s as validateConfig} from %s;
        let input = '';
        for await (const chunk of process.stdin) input += chunk;
        try { validateConfig(JSON.parse(input)); }
        catch (error) { process.stdout.write(error.message); }
    ''' % (validator, json.dumps(module))
    result = subprocess.run([shutil.which('node') or 'node', '--input-type=module', '-e', script],
                            input=json.dumps(config, allow_nan=False), capture_output=True, text=True,
                            timeout=10, check=True)
    if result.stdout:
        raise ValueError(result.stdout)
    return config


def read(path, validator=validate):
    path = Path(path)
    if not path.exists():
        return {'schemaVersion': 1, 'revision': 0, 'config': None}
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict) or data.get('schemaVersion') != 1 or type(data.get('revision')) is not int or data['revision'] < 1:
        raise ValueError('项目配置文件格式无效，未覆盖原文件')
    data['config'] = validator(data.get('config'), migrate=True)
    return data


def save(path, config, expected_revision, validator=validate):
    if type(expected_revision) is not int or expected_revision < 0:
        raise ValueError('配置版本无效')
    validator(config)
    with LOCK:
        current = read(path, validator)
        if current['revision'] != expected_revision:
            raise Conflict('配置已被其他页面更新，请刷新后重新修改')
        data = {'schemaVersion': 1, 'revision': expected_revision + 1, 'updatedAt': datetime.now(timezone.utc).isoformat(), 'config': config}
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = None
        try:
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, prefix='.temperature-', suffix='.tmp', delete=False) as handle:
                temp = Path(handle.name)
                json.dump(data, handle, ensure_ascii=False, indent=2, allow_nan=False)
                handle.write('\n')
            temp.replace(path)
        finally:
            if temp and temp.exists():
                temp.unlink()
        return data
