"""Cboe VXN daily closes with a FRED VXNCLS seed for earlier dates."""
import csv
import io
import json
import math
import os
import tempfile
from datetime import datetime
from pathlib import Path
from threading import Lock
from time import monotonic

VXN_URL = 'https://cdn.cboe.com/api/global/us_indices/daily_prices/VXN_History.csv'
VXN_PATH = Path(__file__).resolve().parents[1] / 'data' / '市场总览' / 'vxn-daily.json'
_lock = Lock()
_checked = {}


def read_vxn_history(fetch_text, path=VXN_PATH):
    with _lock:
        history = json.loads(path.read_text(encoding='utf-8'))
        if monotonic() < _checked.get(path, 0):
            return history
        try:
            rows = csv.DictReader(io.StringIO(fetch_text(VXN_URL, 'vxn')))
            closes = {}
            for row in rows:
                day = datetime.strptime(row['DATE'], '%m/%d/%Y').date().isoformat()
                value = float(row['CLOSE'])
                if not math.isfinite(value) or value <= 0 or day in closes:
                    raise ValueError('Invalid VXN observation')
                closes[day] = value
            if not closes or max(closes) < history['daily'][-1][0]:
                raise ValueError('Incomplete VXN history')
            merged = sorted((dict(history['daily']) | closes).items())
            if dict(merged) != dict(history['daily']):
                replacement = {**history, 'daily': merged}
                output = tempfile.NamedTemporaryFile('w', dir=path.parent, encoding='utf-8', delete=False)
                temporary = Path(output.name)
                try:
                    with output:
                        json.dump(replacement, output, separators=(',', ':'))
                        output.write('\n')
                    os.replace(temporary, path)
                finally:
                    temporary.unlink(missing_ok=True)
                history = replacement
            _checked[path] = monotonic() + 3600
        except (OSError, ValueError, KeyError, TypeError, RuntimeError, csv.Error):
            return {**history, 'warning': f'VXN 更新失败，沿用已保存收盘至 {history["daily"][-1][0]}。'}
        return history
