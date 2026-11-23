"""Extract the user-supplied policy workbook without modifying it (stdlib only)."""
import datetime
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / 'sources/manual/创业板政策事件/创业板_十三五十四五十五五_政策事件时间表_2016-2026.xlsx'
OUTPUT = ROOT / 'tools/a-share-market-dashboard/data/市场总览/five-year-policy-events.json'
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
FIELDS = ['id', 'date', 'plan', 'planYear', 'originalLabel', 'label', 'title',
          'issuer', 'category', 'summary', 'hypothesis', 'mechanism', 'dateNote', 'url', 'caution']

with zipfile.ZipFile(SOURCE) as archive:
    strings = []
    if 'xl/sharedStrings.xml' in archive.namelist():
        strings = [''.join(node.itertext()) for node in ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('m:si', NS)]
    sheet = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
    events = []
    for row in sheet.findall('.//m:sheetData/m:row', NS):
        values = {}
        for cell in row.findall('m:c', NS):
            value = cell.find('m:v', NS)
            inline = cell.find('m:is', NS)
            text = value.text if value is not None else ''.join(inline.itertext()) if inline is not None else ''
            if cell.get('t') == 's':
                text = strings[int(text)]
            values[''.join(c for c in cell.get('r') if c.isalpha())] = text
        if not values.get('A', '').isdigit():
            continue
        event = dict(zip(FIELDS, [values.get(chr(65+i), '') for i in range(15)]))
        event['id'] = int(event['id'])
        event['date'] = (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(event['date']))).isoformat()
        event['sourceRow'] = int(row.get('r'))
        if not event['url'].startswith(('https://', 'http://')):
            raise ValueError(f"Invalid source URL in row {event['sourceRow']}")
        events.append(event)
    if len(events) != 24 or len({event['id'] for event in events}) != 24:
        raise ValueError('Expected 24 unique policy records; review workbook changes before importing')
payload = {'source': str(SOURCE.relative_to(ROOT)), 'sheet': '政策事件时间表',
           'sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
           'provenance': '用户整理；按首次公开日期列导入，本次未独立核实政策内容', 'events': events}
OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'Imported {len(events)} policy events: {events[0]["date"]} — {events[-1]["date"]}')
