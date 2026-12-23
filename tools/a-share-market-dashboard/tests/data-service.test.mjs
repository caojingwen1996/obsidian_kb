import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMemoryStorage,
  loadDomain,
  refreshDomains,
  createExampleSnapshot,
  createDefaultDomainDefinitions,
} from '../src/data-service.mjs';
import { resolveTreeNavigation, shouldApplyPortfolioLoad } from '../src/app.mjs';

test('tree navigation restores the last view for a domain and rejects unknown domains', () => {
  assert.deepEqual(
    resolveTreeNavigation({ thermometer: 'position-view', industry: 'industry-emerging' }, 'industry'),
    { domain: 'industry', viewId: 'industry-emerging' },
  );
  assert.deepEqual(
    resolveTreeNavigation({}, 'strategy'),
    { domain: 'strategy', viewId: 'dividend-management-view' },
  );
  assert.deepEqual(
    resolveTreeNavigation({}, 'changelog'),
    { domain: 'changelog', viewId: 'changelog-view' },
  );
  assert.deepEqual(
    resolveTreeNavigation({}, 'unknown'),
    { domain: 'thermometer', viewId: 'market-summary' },
  );
});

test('retired strategy routes restore the first remaining strategy', () => {
  const target = { domain: 'strategy', viewId: 'dividend-management-view' };
  for (const retired of ['fugui-strategy', 'xiaomei-strategy']) {
    assert.deepEqual(resolveTreeNavigation({strategy:retired}, 'strategy'), target);
    assert.deepEqual(resolveTreeNavigation({}, 'strategy', retired), target);
    assert.deepEqual(resolveTreeNavigation({}, 'thermometer', retired), target);
  }
});

test('stale portfolio loads cannot overwrite newer local edits', () => {
  assert.equal(shouldApplyPortfolioLoad(0, 0), true);
  assert.equal(shouldApplyPortfolioLoad(0, 1), false);
});

test('the retired holding tracker menu restores the portfolio allocation view', () => {
  const target = { domain: 'personal', viewId: 'portfolio-allocation' };
  assert.deepEqual(resolveTreeNavigation({}, 'personal', 'holding-tracker'), target);
  assert.deepEqual(resolveTreeNavigation({ personal: 'holding-tracker' }, 'personal'), target);
});

test('a successful provider stores source and timestamps', async () => {
  const storage = createMemoryStorage();
  const result = await loadDomain({
    id: 'position',
    providers: [{ name: 'primary', load: async () => ({ ok: true }) }],
    validate: data => data.ok === true,
    storage,
    now: () => 1000,
    maxAgeMs: 500,
  });
  assert.equal(result.status, 'latest');
  assert.equal(result.source, 'primary');
  assert.equal(result.fetchedAt, 1000);
  assert.deepEqual(JSON.parse(storage.getItem('a-share-dashboard:position')).data, { ok: true });
});

test('provider failure returns a non-expired snapshot', async () => {
  const storage = createMemoryStorage({
    'a-share-dashboard:position': JSON.stringify({ data: { cached: true }, source: 'old', savedAt: 900, dataAt: 900 }),
  });
  const result = await loadDomain({
    id: 'position',
    providers: [{ name: 'primary', load: async () => { throw new Error('offline'); } }],
    storage,
    now: () => 1000,
    maxAgeMs: 500,
  });
  assert.equal(result.status, 'snapshot');
  assert.deepEqual(result.data, { cached: true });
  assert.match(result.errors[0], /primary: offline/);
});

test('an expired snapshot is marked expired instead of current', async () => {
  const storage = createMemoryStorage({
    'a-share-dashboard:position': JSON.stringify({ data: {}, source: 'old', savedAt: 1, dataAt: 1 }),
  });
  const result = await loadDomain({
    id: 'position',
    providers: [],
    storage,
    now: () => 1000,
    maxAgeMs: 500,
  });
  assert.equal(result.status, 'expired');
});

test('invalid provider data does not overwrite a valid cache', async () => {
  const storage = createMemoryStorage({
    'a-share-dashboard:position': JSON.stringify({ data: { cached: true }, source: 'old', savedAt: 900, dataAt: 900 }),
  });
  const result = await loadDomain({
    id: 'position',
    providers: [{ name: 'bad', load: async () => ({ ok: false }) }],
    validate: data => data.ok === true,
    storage,
    now: () => 1000,
    maxAgeMs: 500,
  });
  assert.equal(result.status, 'snapshot');
  assert.deepEqual(result.data, { cached: true });
  assert.match(result.errors[0], /validation failed/);
});

test('provider timeout returns a bounded missing result', async () => {
  const result = await loadDomain({
    id: 'slow',
    providers: [{ name: 'slow-source', load: () => new Promise(() => {}) }],
    storage: createMemoryStorage(),
    now: () => 1000,
    providerTimeoutMs: 5,
  });

  assert.equal(result.status, 'missing');
  assert.match(result.errors[0], /slow-source: slow-source timed out after 5ms/);
});

test('refreshDomains isolates a failed domain from successful peers', async () => {
  const storage = createMemoryStorage();
  const result = await refreshDomains([
    { id: 'good', providers: [{ name: 'good-source', load: async () => [1] }], validate: Array.isArray, maxAgeMs: 100 },
    { id: 'bad', providers: [{ name: 'bad-source', load: async () => { throw new Error('down'); } }], maxAgeMs: 100 },
  ], { storage, now: () => 1000 });
  assert.equal(result.good.status, 'latest');
  assert.equal(result.bad.status, 'missing');
});

test('refreshDomains honors a sequential concurrency limit', async () => {
  let active = 0;
  let maximumActive = 0;
  const definitions = ['one', 'two', 'three'].map(id => ({
    id,
    providers: [{
      name: id,
      load: async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await Promise.resolve();
        active -= 1;
        return [id];
      },
    }],
    validate: Array.isArray,
  }));

  const result = await refreshDomains(definitions, {
    storage: createMemoryStorage(),
    now: () => 1000,
    concurrency: 1,
  });

  assert.equal(maximumActive, 1);
  assert.deepEqual(Object.keys(result), ['one', 'two', 'three']);
});

test('example snapshot is deterministic, long enough for ten years, and explicitly marked', () => {
  const first = createExampleSnapshot();
  const second = createExampleSnapshot();
  assert.equal(first.mode, 'example');
  assert.equal(first.domains.shanghaiHistory.data.length, 2750);
  assert.equal(first.domains.csi300History.data.length, 2750);
  assert.equal(first.domains.csiAllHistory.data.length, 2750);
  assert.deepEqual(first, second);
});

test('live domain definitions include turnover history and an explicit missing forward-PE domain', () => {
  const definitions = createDefaultDomainDefinitions(new Date('2026-07-17T00:00:00Z'));
  const ids = definitions.map(definition => definition.id);
  assert.ok(ids.includes('turnoverHistory'));
  assert.ok(ids.includes('forwardPe'));
  assert.ok(ids.includes('usdJpy'));
  assert.equal(definitions.find(definition => definition.id === 'csi300History').providers.length, 2);
  assert.equal(definitions.find(definition => definition.id === 'csiAllHistory').providers.length, 2);
  assert.equal(definitions.find(definition => definition.id === 'forwardPe').providers.length, 0);
});

test('refreshDomains publishes fast results before a blocked domain times out', async () => {
  const progress = [];
  let publishFast;
  const fastPublished = new Promise(resolve => { publishFast = resolve; });
  const storage = createMemoryStorage();
  const refresh = refreshDomains([
    { id: 'slow', providers: [{ name: 'slow', load: () => new Promise(() => {}) }] },
    { id: 'fast', providers: [{ name: 'fast', load: async () => [1] }] },
  ], {
    storage,
    providerTimeoutMs: 30,
    onProgress: update => {
      progress.push(update);
      if (update.id === 'fast') publishFast();
    },
  });
  await fastPublished;
  assert.deepEqual(progress.map(update => update.id), ['fast']);
  assert.equal(progress[0].completed, 1);
  assert.equal(progress[0].total, 2);
  assert.equal(progress[0].result.status, 'latest');
  const results = await refresh;
  assert.equal(results.slow.status, 'missing');
  assert.match(results.slow.errors[0], /timed out/);
  assert.equal(progress[1].completed, 2);
  assert.equal(storage.getItem('a-share-dashboard:slow'), null);
});

test('live domain definitions identify local proxy sources', () => {
  const definitions = createDefaultDomainDefinitions(
    new Date('2026-07-17T00:00:00Z'),
    { protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:8765' },
  );
  assert.match(definitions[0].providers[0].name, /Tushare index_daily.*本地代理/);
  assert.match(
    definitions.find(definition => definition.id === 'market').providers[0].name,
    /东方财富 \/ 新浪备援.*本地代理/,
  );
  assert.equal(definitions.find(definition => definition.id === 'treasury').providers.length, 1);
});
