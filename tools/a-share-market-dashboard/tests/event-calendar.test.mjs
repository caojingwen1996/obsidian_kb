import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarEscape, normalizeCalendarRows } from '../src/event-calendar.mjs';

test('calendar retains upstream values and missing values without making release claims', () => {
  const [row] = normalizeCalendarRows([{date:'2026-11-11',event:'中国CPI',value:0,fore_value:null,pre_value:'0.4%'}]);
  assert.equal(row.actual, '0');
  assert.equal(row.forecast, '—');
  assert.equal(row.previous, '0.4%');
  assert.equal(row.kind, 'data');
  assert.equal(normalizeCalendarRows([{date:'2026-11-11',event:'其他事件'}])[0].status, '今值未提供');
});

test('calendar preserves local notes, separates revisions and keeps identity when a value arrives', () => {
  const raw={date:'2026-11-11',time:'09:30',country:'中国',event:'CPI'};
  const before=normalizeCalendarRows([raw]);
  const after=normalizeCalendarRows([{...raw,value:'0.3%'}]);
  assert.equal(before[0].id, after[0].id);
  const revisions=normalizeCalendarRows([raw,{...raw,value:'0.4%'}]);
  assert.notEqual(revisions[0].id,revisions[1].id);
  const [local]=normalizeCalendarRows([{date:raw.date,title:'复核',note:'核对数据',type:'复核'}], 'local');
  assert.equal(local.note, '核对数据');
  assert.equal(local.kind, 'local');
  assert.deepEqual(normalizeCalendarRows([null,{}, {date:'invalid'}]), []);
});

test('untrusted upstream strings are escaped for HTML and attributes', () => {
  assert.equal(calendarEscape('<img onerror="x"> & \'test\''), '&lt;img onerror=&quot;x&quot;&gt; &amp; &#39;test&#39;');
  const [row]=normalizeCalendarRows([{date:'2026-11-11',event:'<script>"\'</script>'}]);
  assert.doesNotMatch(row.id, /[<>"']/);
});

import {calendarCacheMonth,readCalendarMonthCache} from '../src/event-calendar.mjs';
import {createMemoryStorage} from '../src/data-service.mjs';
test('calendar cache is monthly in Beijing, scopes requests, and reuses this month’s daily cache',()=>{
 const now=Date.parse('2026-11-13T07:00:00Z'),query='month=2026-11';
 const data={dataset:'eco_cal',rows:[]};
 const storage=createMemoryStorage({'event-calendar-daily-v1:month=2026-11':JSON.stringify({day:'2026-11-01',data})});
 assert.deepEqual(readCalendarMonthCache(storage,query,now),data);
 assert.equal(readCalendarMonthCache(storage,'month=2026-11&country=中国',now),null);
 assert.equal(readCalendarMonthCache(storage,'month=2026-12',now),null);
 assert.equal(calendarCacheMonth(Date.parse('2026-11-30T15:59:59Z')),'2026-11');
 assert.equal(calendarCacheMonth(Date.parse('2026-11-30T16:00:00Z')),'2026-12');
 assert.equal(readCalendarMonthCache(storage,query,Date.parse('2026-11-30T16:00:00Z')),null);
 storage.setItem('event-calendar-monthly-v1:'+query,JSON.stringify({refreshedMonth:'2026-11',data}));
 assert.deepEqual(readCalendarMonthCache(storage,query,now),data);
});
test('corrupt, malformed and unavailable calendar cache allows retry',()=>{
 const now=Date.parse('2026-11-13T07:00:00Z');
 for(const value of ['broken',JSON.stringify({refreshedMonth:'2026-11',data:{dataset:'eco_cal',rows:null}})]) {
  assert.equal(readCalendarMonthCache(createMemoryStorage({'event-calendar-monthly-v1:month=2026-11':value}),'month=2026-11',now),null);
 }
 assert.equal(readCalendarMonthCache({getItem(){throw Error('blocked');}},'month=2026-11',now),null);
});
