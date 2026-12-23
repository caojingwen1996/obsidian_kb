import json
import unittest
from datetime import datetime, timezone
from threading import Thread
from unittest.mock import patch
from urllib.request import urlopen
from urllib.error import HTTPError

from scripts import market_pendulum as mp
from scripts import local_proxy


class PendulumSources(unittest.TestCase):
    def test_pdf_annual_column_and_interim_year(self):
        pages = iter(['Table 9 (updated December 4, 2026)\nFraction of IPOs with Negative Earnings',
                      'Tech Stocks    IPOs with EPS<0    EPS<0\n'
                      '2014  2,051 206   25%   71%    17.1%   11.4%\n'
                      '2025   90   34%   53% 39.8% 17.2%\n'
                      '2026   87   25%   70%   26.0% 9.3%\n'
                      '1980-2026 9,432 36% 43% 26.7% 13.3%'])
        self.assertEqual(mp.ipo_rows(pages), {2014:'71', 2025:'53'})

    def test_month_quarter_and_units(self):
        self.assertEqual(mp.parse_fred(b'<td>AAA</td><td>Percent</td>#2025-12-01| 5.31', 'AAA'), {2025:'5.31'})
        self.assertEqual(mp.parse_fred(b'<td>BOGZ1FL153064486Q</td><td>Percent</td>'
            b'2025-07-01</th><td>40</td>2025-10-01</th><td>45.6139989261</td>',
            'BOGZ1FL153064486Q'), {2025:'45.6139989261'})
        self.assertEqual(mp.standard_value('P03',[{'value':'6.00'},{'value':'5.20'}]),'0.80000000')
        self.assertEqual(mp.standard_value('P05',[{'value':'800000'},{'value':'40000000000000'}]),'2.00000000')
        with self.assertRaises(ValueError):
            mp.standard_value('P05',[{'value':'800000'},{'value':'0'}])

    def test_1999_window_starts_in_1984(self):
        now = datetime(2026, 1, 2, tzinfo=timezone.utc)
        series = {'cape': {1983: '9', 1984: '10', 1999: '44'}, 'cap': {1984:'100'}, 'debit': {}}
        result = mp.update_snapshot({}, series, now, [])
        self.assertEqual([(r['indicatorId'], r['year']) for r in result['observations']],
                         [('P01', 1984), ('P01', 1999)])

    def test_closed_year_only_and_revision_lineage(self):
        now=datetime(2026,1,1,4,59,tzinfo=timezone.utc)
        values={'BAA':{2025:'6.0'},'AAA':{2025:'5.20'}}
        self.assertFalse(mp.update_snapshot({},values,now,[])['observations'])
        a=mp.update_snapshot({},values,now.replace(hour=5),[])
        b=mp.update_snapshot(a,values,now.replace(hour=6),[])
        self.assertEqual(a['observations'],b['observations'])
        values['AAA'][2025]='5.00'
        c=mp.update_snapshot(b,values,now.replace(hour=7),[])
        first,second=c['observations']
        self.assertEqual(first['value'],'0.80000000')
        self.assertEqual(second['value'],'1.00000000')
        self.assertEqual(second['availableAt'],max(p['availableAt'] for p in second['components']))
        self.assertEqual(second['revision'],2)
        self.assertEqual(second['components'][0],first['components'][0])
        self.assertEqual(mp.update_snapshot(c,{},now.replace(hour=8),[])['observations'],c['observations'])

    def test_route(self):
        with local_proxy.create_server(port=0) as server, patch.object(local_proxy,'read_market_pendulum',return_value={'ok':True}) as reader:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                url='http://127.0.0.1:%d/api/market-pendulum'%server.server_port
                with urlopen(url+'?refresh=1',timeout=3) as response:
                    self.assertTrue(json.load(response)['ok'])
                reader.assert_called_once_with(True)
                with self.assertRaises(HTTPError) as error:
                    urlopen(url+'?year=2020',timeout=3)
                self.assertEqual(error.exception.code,400)
            finally:
                server.shutdown()
                thread.join()
