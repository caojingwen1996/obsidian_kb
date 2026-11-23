import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryStorage} from '../src/data-service.mjs';
import {HOME_DAILY_CACHE_KEY,HOME_DAILY_FIELDS,homeRefreshDay,saveHomeDailyCache,readHomeDailyCache} from '../src/startup-checks.mjs';
const now=Date.parse('2026-11-13T10:00:00Z');
const state=Object.fromEntries(HOME_DAILY_FIELDS.map(k=>[k,{status:'missing',data:null}]));
state.snapshot={mode:'live',domains:{market:{status:'latest',data:{value:1}},absent:{status:'missing',data:null}}};
const checks=[{id:'market',status:'warning',detail:'部分缺失'}];
test('same Beijing day restores all home fields and failure statuses; tomorrow requires refresh',()=>{
 const storage=createMemoryStorage();assert.equal(saveHomeDailyCache(storage,state,checks,null,now,now),true);
 assert.deepEqual(readHomeDailyCache(storage,now+1000).state,state);
 assert.equal(readHomeDailyCache(storage,now+1000).checks[0].status,'warning');
 assert.equal(homeRefreshDay(Date.parse('2026-11-13T15:59:59Z')),'2026-11-13');
 assert.equal(homeRefreshDay(Date.parse('2026-11-13T16:00:00Z')),'2026-11-14');
 assert.equal(readHomeDailyCache(storage,Date.parse('2026-11-13T16:00:00Z')),null);
});
test('pending, empty, example and failed writes cannot cause startup bypass',()=>{
 for(const change of [{snapshot:{mode:'example',domains:{}}},{snapshot:{mode:'live',domains:{bad:{status:'missing'}}}},{nasdaq100:{status:'loading'}}]) {
  const storage=createMemoryStorage();assert.equal(saveHomeDailyCache(storage,{...state,...change},checks,null,now,now),false);assert.equal(readHomeDailyCache(storage,now),null);
 }
 assert.equal(saveHomeDailyCache(createMemoryStorage(),state,[{status:'loading'}],null,now,now),false);
 const denied={setItem(){throw Error('quota');},getItem(){throw Error('denied');}};
 assert.equal(saveHomeDailyCache(denied,state,checks,null,now,now),false);assert.equal(readHomeDailyCache(denied,now),null);
});
test('corrupt, incomplete, future and midnight-spanning snapshots cannot skip refresh',()=>{
 const storage=createMemoryStorage({[HOME_DAILY_CACHE_KEY]:'broken'});assert.equal(readHomeDailyCache(storage,now),null);
 storage.setItem(HOME_DAILY_CACHE_KEY,JSON.stringify({version:1,day:homeRefreshDay(now),savedAt:now,state:{}}));assert.equal(readHomeDailyCache(storage,now),null);
 assert.equal(saveHomeDailyCache(storage,state,checks,null,now,now+86400000),false);
 saveHomeDailyCache(storage,state,checks,null,now,now);assert.equal(readHomeDailyCache(storage,now-1),null);
});
