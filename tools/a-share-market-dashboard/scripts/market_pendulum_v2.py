"""Build traceable annual V2 features. Never backdate first-seen observations."""
import io
import json
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal as D, ROUND_HALF_UP
from tempfile import NamedTemporaryFile

if __package__:
    from . import market_pendulum as old
    from .update_qqq_fundamentals import PE_URL, forward_pe_points
else:
    import market_pendulum as old
    from update_qqq_fundamentals import PE_URL, forward_pe_points

VERSION = 'US_MARKET_PENDULUM_V2_0'
TARGET = old.TARGET.with_name('market-pendulum-v2.json')
SPF = 'https://www.philadelphiafed.org/-/media/FRBP/Assets/Surveys-And-Data/survey-of-professional-forecasters/historical-data/medianLevel.xlsx'
MACRO = ['GDPC1','UNRATE','PCECC96','PNFIC1','INDPRO','CPIAUCSL','CPATAX']
SURVEY = ['RGDP','UNEMP','RCONSUM','RNRESIN','INDPROD','CPI','CPROF']
# Wind EDB G1139859, US BofA HY OAS (%). Overlap checked against FRED at 2023–25 year ends.
OAS_FILE = TARGET.with_name('pendulum-oas-wind.json')
NDX_EPS_URL = 'https://historyofmarket.com/api/ndx/forward-pe.json'


def rounded(x):
    return format(D(str(x)).quantize(D('0.000001'), rounding=ROUND_HALF_UP), 'f')


def growth(current, base):
    if base <= 0:
        raise ValueError('亏转盈或基数异常')
    return D(100) * (current / base - 1)


def ndx_eps_estimate(payload, through):
    """Pair the two daily PE series only. Their different baskets make this an estimate."""
    cutoff = min(through, date.fromisoformat(payload['updated']))

    def points(key):
        result = {}
        for row in payload[key]:
            day = date.fromisoformat(row['date'])
            if day > cutoff:
                continue
            if day in result:
                raise ValueError('重复的 PE 日期')
            result[day] = row
        return result

    trailing, forward = points('trailing'), points('forwardOwn')
    common = trailing.keys() & forward.keys()
    if not common:
        raise ValueError('没有同日滚动和远期 PE')
    day = max(common)
    if forward[day].get('basis') != 'dl-blended-fy1fy2':
        raise ValueError('远期 PE 口径变更')
    t, f = (D(str(series[day]['value'])) for series in (trailing, forward))
    if not all(x.is_finite() and x > 0 for x in (t, f)):
        raise ValueError('PE 无效')
    return dict(source='History of Market (historyofmarket.com)', sourceRef=NDX_EPS_URL,
                date=day.isoformat(), updated=payload['updated'], basis=forward[day]['basis'],
                trailing=str(t), forwardOwn=str(f), trailingDate=max(trailing).isoformat(),
                forwardDate=max(forward).isoformat(), growth=rounded(growth(t, f)))


def fetch_ndx_eps():
    try:
        raw = old.fetch(NDX_EPS_URL)
    except subprocess.CalledProcessError as exc:
        if exc.returncode != 28:  # curl timeout
            raise
        raw = old.fetch(NDX_EPS_URL)
    payload = json.loads(raw, parse_float=D)
    return ndx_eps_estimate(payload, datetime.now(old.NY).date())


def attach_ndx_eps(snapshot, previous, estimate):
    # A live reference must never enter annual observations or block their archive.
    prior = previous.get('ndxEpsEstimate')
    if estimate and (not prior or estimate['date'] >= prior['date']):
        snapshot['ndxEpsEstimate'] = estimate
    else:
        if prior:
            snapshot['ndxEpsEstimate'] = prior
        snapshot['ndxEpsError'] = 'E01-A08 实时估算刷新失败'


def deviation(ratios):
    if len(ratios) != 11 or any(x <= 0 for x in ratios):
        raise ValueError('缺连续十年正值')
    logs = [x.ln() for x in ratios[:-1]]
    slope = sum((i - D('4.5')) * v for i, v in enumerate(logs)) / D('82.5')
    trend = (sum(logs)/10 + slope*D('5.5')).exp()
    return growth(ratios[-1], trend)


def fred(code):
    html = old.fetch('https://fred.stlouisfed.org/data/' + code + '.txt').decode()
    if '<td>' + code + '</td>' not in html:
        raise ValueError('FRED series')
    pairs = re.findall(r'(\d{4}-\d\d-\d\d)(?:\s*\||</th>\s*<td[^>]*>)\s*(-?[\d,.]+)', html)
    result = {day: D(x.replace(',', '')) for day,x in pairs if x not in ('.','') and day >= '1974'}
    if not result:
        raise ValueError('Empty series')
    return result


def spf(raw):
    import openpyxl
    book = openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
    result = {}
    try:
        for code in SURVEY:
            rows = iter(book[code].values)
            names = list(next(rows))
            cols = [names.index(code+s) for s in ('A','B')]
            for row in rows:
                if row[1] not in (3,4) or not isinstance(row[0], (int,float)):
                    continue
                result[code, int(row[0]), int(row[1])] = [
                    D(str(row[i])) if isinstance(row[i], (float,int)) else None for i in cols]
    finally:
        book.close()
    return result


def survey_value(code, values):
    a,b = values
    if b is None or (code not in ('CPI','UNEMP') and a is None):
        raise KeyError('missing SPF horizon')
    return b if code in ('CPI','UNEMP') else growth(b,a)


def last_day(series, year, other=None):
    end = date(year,12,31)
    for offset in range(8):
        day = (end-timedelta(days=offset)).isoformat()
        if day in series and (other is None or day in other):
            return day
    raise KeyError('no common day')


def annual_features(series, end):
    for y in range(1984,end+1):
        def emit(key, value, period, source, legs, unit='PERCENT', **extra):
            return dict(year=y, indicatorId=key, value=rounded(value) if value is not None else None, unit=unit,
                        sourcePeriod=period, source=source, inputs=legs, **extra)
        for i,code in enumerate(MACRO,1):
            suffix = '-12' if code in ('UNRATE','INDPRO','CPIAUCSL') else '-Q4'
            day = '-12-01' if suffix == '-12' else '-10-01'
            try:
                data = series[code]
                value = data[str(y)+day]
                legs = {str(y)+suffix:str(value)}
                if code != 'UNRATE':
                    prev = data[str(y-1)+day]
                    legs[str(y-1)+suffix] = str(prev)
                    if prev <= 0:
                        yield emit(f'R01-A0{i}',None,str(y)+suffix,'FRED · '+code,legs,
                                   missingReason='亏转盈或基数异常')
                        continue
                    value = growth(value,prev)
                yield emit(f'R01-A0{i}',value,str(y)+suffix,'FRED · '+code,legs)
            except (KeyError, ValueError):
                continue
        for i,code in enumerate(SURVEY,1):
            try:
                forecast = series['SPF'][code,y,4]
                if code=='CPROF' and forecast[0] is not None and forecast[0]<=0:
                    yield emit('E01-A07',None,f'{y}-Q4','费城联储 SPF · CPROF',
                               dict(A=str(forecast[0]),B=str(forecast[1])),
                               forecastTarget=str(y+1),missingReason='亏转盈或基数异常')
                    continue
                value = survey_value(code,forecast)
                legs = {'B':str(forecast[1])}
                if code not in ('UNEMP','CPI'):
                    legs['A'] = str(forecast[0])
                try:
                    q3 = survey_value(code,series['SPF'][code,y,3])
                    legs['较 Q3 修正（百分点）'] = rounded(value-q3)
                except (KeyError,ValueError):
                    pass
                method = 'SPF-'+code
                if code == 'CPROF':
                    method += '-IVA-CCAdj' if y >= 2006 else '-pre2006'
                yield emit(f'E01-A0{i}', value, f'{y}-Q4', '费城联储 SPF · '+code, legs,
                           forecastTarget=str(y+1),methodId=method)
            except (KeyError,ValueError):
                continue
        try:
            legs, ratios = {}, []
            for k in range(y-10,y+1):
                cap = D(series['cap'][k])
                gdp = series['GDP'][f'{k}-10-01']
                legs[str(k)+' 市值美元 / GDP 十亿美元'] = f'{cap} / {gdp}'
                ratios.append(cap/(gdp*10**9))
            yield emit('R02-A02',deviation(ratios),f'{y}-Q4','世界银行 · CM.MKT.LCAP.CD / FRED · GDP',legs)
        except (KeyError,ValueError,ArithmeticError):
            pass
        for code,key,unit in [('DFII10','R02-A03','PERCENT'),('BAMLH0A0HYM2','E02-A05','PERCENTAGE_POINT'),
                              ('PE','E02-A01','MULTIPLE'),('SPREAD','E02-A02','PERCENTAGE_POINT')]:
            try:
                if code in ('PE','SPREAD'):
                    pe = series['PE']
                    yields = series['DGS10'] if code=='SPREAD' else None
                    day = last_day(pe,y,yields)
                    value = pe[day]
                    if value <= 0:
                        continue
                    legs = {'NTM PE':str(value)}
                    src = 'Dollar Liquidity · NDX NTM PE'
                    if yields is not None:
                        legs['DGS10'] = str(yields[day])
                        value = 100/value - yields[day]
                        src += ' / FRED · DGS10'
                else:
                    data = series.get(code,{})
                    src = 'FRED · '+code
                    if code == 'BAMLH0A0HYM2' and y < 2023:
                        data = series['wind']
                        src = 'Wind EDB · G1139859'
                    day = last_day(data,y)
                    value = data[day]
                    legs = {code:str(value)}
                yield emit(key,value,day,src,legs,unit)
            except KeyError:
                continue


def merge(previous, features, stamp):
    rows = list(previous)
    latest = {(r['indicatorId'],r['year']):r for r in rows}
    for row in features:
        key = row['indicatorId'],row['year']
        prior = latest.get(key)
        if prior and all(prior.get(k)==v for k,v in row.items()):
            continue
        rows.append(dict(row, revision=prior['revision']+1 if prior else 1,
                         availableAt=stamp, availabilityBasis='FIRST_SEEN'))
    return rows


def refresh():
    previous = json.loads(TARGET.read_text(encoding='utf8')) if TARGET.exists() else {}
    series, errors = {}, []
    jobs = {code:(lambda c=code: fred(c)) for code in MACRO+['GDP','DFII10','DGS10','BAMLH0A0HYM2']}
    jobs.update(SPF=lambda:spf(old.fetch(SPF)),cap=lambda:old.read_series('cap'),
                PE=lambda:{d.isoformat():D(str(v)) for d,v in forward_pe_points(old.fetch(PE_URL).decode()).items()})
    with ThreadPoolExecutor(7) as pool:
        eps_job = pool.submit(fetch_ndx_eps)
        pending = {k:pool.submit(fn) for k,fn in jobs.items()}
        for k,f in pending.items():
            try:
                series[k] = f.result()
            except Exception as exc:
                errors.append(f'{k} 采集失败（{type(exc).__name__}）')
        try:
            estimate = eps_job.result()
        except (subprocess.SubprocessError, OSError, KeyError, TypeError, ValueError, ArithmeticError):
            estimate = None
    if not series:
        raise RuntimeError('未取得任何新版序列')
    seed = json.loads(OAS_FILE.read_text(encoding='utf8'))
    series['wind'] = {day:D(str(x)) for day,x in seed['values'].items()}
    for day,x in series['wind'].items():
        if day in series.get('BAMLH0A0HYM2',{}) and series['BAMLH0A0HYM2'][day] != x:
            errors.append('高收益债 OAS 重叠日期不符，暂停合并')
            series.pop('wind')
            break
    now = datetime.now(timezone.utc)
    stamp = now.isoformat(timespec='milliseconds')
    rows = merge(previous.get('observations',[]),annual_features(series,now.astimezone(old.NY).year-1),stamp)
    snapshot = dict(strategyVersion=VERSION,checkedAt=stamp,observations=rows,errors=errors)
    attach_ndx_eps(snapshot, previous, estimate)
    with NamedTemporaryFile('w',encoding='utf8',dir=TARGET.parent,delete=False) as temp:
        json.dump(snapshot,temp,ensure_ascii=False,allow_nan=False)
        temp.write('\n')
    os.replace(temp.name,TARGET)
    if not errors and old.TARGET.exists():
        subprocess.run(['node', str(old.ROOT / 'scripts/pendulum-snapshots.mjs')], check=True, timeout=15)
    print(len(rows),'observations',errors)


if __name__=='__main__':
    refresh()
