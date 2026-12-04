from datetime import date, timedelta
from tempfile import TemporaryDirectory
from pathlib import Path
import json
from unittest import TestCase
from unittest.mock import patch
from scripts.broad_etf import BASKET, basket_day, broad_etf_snapshot, collect_basket, update_cumulative, BASIS, CUMULATIVE_START


def inputs():
    day, prev = '2026-11-19', '2026-11-18'
    funds = [dict(ts_code=c, name=n, fund_type='股票型', list_date='2020-01-01') for c,n,g in BASKET]
    shares = [dict(ts_code=c, trade_date=day, fd_share=2000000) for c,n,g in BASKET]
    prior = [dict(ts_code=c, trade_date=prev, fd_share=2000000) for c,n,g in BASKET]
    navs = [dict(ts_code=c, nav_date=day, unit_nav=1, adj_nav=1) for c,n,g in BASKET]
    old_navs = [dict(ts_code=c, nav_date=prev, unit_nav=1, adj_nav=1) for c,n,g in BASKET]
    quotes = {(c,day):dict(amount=12895, vol=100000, low=1.2, high=1.4) for c,n,g in BASKET}
    return [day,prev,funds,shares,prior,navs,old_navs,quotes]


class BroadEtfTests(TestCase):
    def test_image_formula_units_signed_sum_and_groups(self):
        args=inputs()
        args[3][0]['fd_share']=438.56*10000
        args[4][0]['fd_share']=361.70*10000
        args[3][1]['fd_share']-=10000
        result=basket_day(*args)
        self.assertAlmostEqual(result['funds'][0]['average'],1.2895)
        self.assertAlmostEqual(result['funds'][0]['value'],99.11097)
        self.assertAlmostEqual(result['value'],99.11097-1.2895)
        self.assertEqual(result['received'],18)
        self.assertTrue(result['complete'])
        groups={g['name']:g for g in result['groups']}
        self.assertEqual(groups['中证500']['expected'],1)
        self.assertEqual(groups['中证A500']['expected'],5)

    def test_assets_use_same_day_shares_times_unit_nav_not_vwap_or_share_change(self):
        args=inputs()
        args[5][0]['unit_nav']=2
        args[5][0]['adj_nav']=2
        args[7][(BASKET[0][0],args[0])]['vol']=0
        result=basket_day(*args)
        self.assertFalse(result['complete'])
        self.assertTrue(result['assets']['complete'])
        self.assertEqual(result['assets']['value'],3800)
        self.assertEqual(result['assets']['received'],18)
        self.assertEqual(result['funds'][0]['assetsYi'],400)
        self.assertEqual(result['funds'][0]['unitNav'],2)
        args[5][0]['unit_nav']=None
        result=basket_day(*args)
        self.assertIsNone(result['assets']['value'])
        self.assertEqual(result['assets']['received'],17)
        self.assertIn('单位净值',result['funds'][0]['assetsReason'])

    def test_missing_share_is_not_zero_or_full_total(self):
        args=inputs();args[4].pop()
        result=basket_day(*args)
        self.assertIsNone(result['value'])
        self.assertEqual(result['received'],17)
        self.assertEqual(result['partialValue'],0)
        self.assertIsNone(result['funds'][-1]['value'])
        self.assertIn('份额',result['funds'][-1]['reason'])

    def test_invalid_prices_and_corporate_actions_excluded(self):
        args=inputs()
        args[7][(BASKET[0][0],args[0])]['vol']=0
        args[7][(BASKET[1][0],args[0])]['amount']=128950
        args[5][2]['adj_nav']=2
        result=basket_day(*args)
        self.assertEqual(result['received'],15)
        self.assertIn('均价',result['funds'][0]['reason'])
        self.assertIn('高低价',result['funds'][1]['reason'])
        self.assertIn('折算',result['funds'][2]['reason'])

    def test_wrong_day_and_duplicate_rejected(self):
        args=inputs();args[4][0]['trade_date']=args[0]
        with self.assertRaises(Exception):basket_day(*args)
        args=inputs();args[3].append(args[3][0])
        with self.assertRaises(Exception):basket_day(*args)

    def test_cache_refresh_failure_and_day_roll(self):
        with TemporaryDirectory() as path, patch('scripts.broad_etf.collect_basket') as collect:
            collect.return_value=[basket_day(*inputs())]
            first=broad_etf_snapshot(path,today=date(2026,11,20),client=object())
            broad_etf_snapshot(path,today=date(2026,11,20),client=object())
            self.assertEqual(collect.call_count,1)
            collect.side_effect=RuntimeError('secret not printable')
            failed=broad_etf_snapshot(path,force=True,today=date(2026,11,20),client=object())
            self.assertEqual(failed['status'],'stale')
            self.assertEqual(failed['fetchedAt'],first['fetchedAt'])
            self.assertEqual(failed['points'],first['points'])
            self.assertNotIn('secret',failed['error'])
            broad_etf_snapshot(path,today=date(2026,11,21),client=object())
            self.assertEqual(collect.call_count,3)

    def test_partial_refresh_replaces_complete_day_without_faking_total(self):
        with TemporaryDirectory() as path, patch('scripts.broad_etf.collect_basket') as collect:
            collect.return_value=[basket_day(*inputs())]
            broad_etf_snapshot(path,today=date(2026,11,20),client=object())
            args=inputs();args[4].pop()
            collect.return_value=[basket_day(*args)]
            result=broad_etf_snapshot(path,force=True,today=date(2026,11,20),client=object())
            self.assertEqual(result['status'],'partial')
            self.assertIsNone(result['points'][-1]['value'])

    def test_cumulative_anchor_signed_flows_and_fixed_target(self):
        base=basket_day(*inputs())
        rows=[{**base,'date':'2026-11-18','value':10000},
              {**base,'value':487.93049263885183},
              {**base,'date':'2026-11-20','previousDate':'2026-11-19','value':912.0658535723652}]
        data={'points':rows}
        update_cumulative(data,'2026-11-20')
        self.assertAlmostEqual(data['cumulative']['netInflowYi'],1399.996346211217)
        self.assertAlmostEqual(data['cumulative']['ratioPct'],34.99990865528043)
        self.assertEqual(data['cumulative']['targetYi'],4000)
        self.assertEqual(data['cumulative']['days'],2)
        for value,expected in [(-2000,-600.003653788783),(3000,4399.996346211217)]:
            data={'points':rows+[{**base,'date':'2026-11-23','previousDate':'2026-11-20','value':value}]}
            update_cumulative(data,'2026-11-23')
            self.assertAlmostEqual(data['cumulative']['netInflowYi'],expected)
            self.assertAlmostEqual(data['cumulative']['ratioPct'],expected/4000*100)

    def test_cumulative_missing_anchor_day_or_fund_never_reports_complete_total(self):
        base=basket_day(*inputs())
        later={**base,'date':'2026-11-23','previousDate':'2026-11-20'}
        for rows in [[],[later],[base,later],[{**base,'complete':False,'received':17,'value':None}]]:
            with self.subTest(rows=rows):
                data={'points':rows};update_cumulative(data,'2026-11-23')
                self.assertFalse(data['cumulative']['complete'])
                self.assertIsNone(data['cumulative']['netInflowYi'])
                self.assertIsNone(data['cumulative']['ratioPct'])
        data={'points':[{**base,'value':0}]};update_cumulative(data,'2026-11-19')
        self.assertEqual(data['cumulative']['netInflowYi'],0)
        self.assertTrue(data['cumulative']['complete'])

    def test_cumulative_survives_detail_rollover_and_revisions_replace_not_add(self):
        base=basket_day(*inputs());start=date.fromisoformat(CUMULATIVE_START)
        rows=[{**base,'date':(start+timedelta(days=i)).isoformat(),
               'previousDate':(start+timedelta(days=i-1)).isoformat(),'value':1} for i in range(261)]
        with TemporaryDirectory() as directory, patch('scripts.broad_etf.collect_basket',return_value=[rows[-1]]):
            folder=Path(directory)/'broad-etf';folder.mkdir()
            (folder/'series.json').write_text(json.dumps({'basis':BASIS,'points':rows[:-1],'status':'ok'}),encoding='utf-8')
            data=broad_etf_snapshot(directory,today=start+timedelta(days=261),client=object())
            self.assertEqual(len(data['points']),260)
            self.assertEqual(data['cumulative']['netInflowYi'],261)
            saved=json.loads((folder/'series.json').read_text(encoding='utf-8'))
            self.assertEqual(len(saved['cumulativePoints']),261)
            saved['points'][-1]['value']=-10
            update_cumulative(saved,rows[-1]['date'])
            self.assertEqual(saved['cumulative']['netInflowYi'],250)
            update_cumulative(saved,rows[-1]['date'])
            self.assertEqual(saved['cumulative']['netInflowYi'],250)

    def test_api_rejects_extra_parameters_and_refresh_is_forwarded(self):
        import json
        from threading import Thread
        from urllib.request import urlopen
        from urllib.error import HTTPError
        from scripts.local_proxy import create_server
        server=create_server(port=0)
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            base=f'http://127.0.0.1:{server.server_address[1]}/api/liquidity/broad-etf'
            with patch('scripts.broad_etf.broad_etf_snapshot',return_value={'points':[]}) as fetch:
                with urlopen(base+'?refresh=1') as response:
                    self.assertEqual(json.load(response),{'points':[]})
                self.assertTrue(fetch.call_args.kwargs['force'])
                for suffix in ['?refresh=2','?refresh=1&refresh=1','?code=510300.SH']:
                    with self.assertRaises(HTTPError) as error:urlopen(base+suffix)
                    self.assertEqual(error.exception.code,400)
                self.assertEqual(fetch.call_count,1)
        finally:
            server.shutdown();server.server_close();thread.join()
