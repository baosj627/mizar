import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createRequestClient } from '../packages/core/src/request-client.ts';

const defaults = { getScope: () => 'test' };
const input = { url: 'https://example.invalid/items', effect: 'read', cacheTtl: 60000 };
const response = value => ({ statusCode: 200, headers: {}, data: { value } });

test('a slow disk hit cannot replace a completed refresh or cancel its persistent write', async t => {
  let stored = null;
  const api = {
    request: async () => response('old'),
    getStorage: async () => structuredClone(stored),
    setStorage: async (_, value) => { stored = structuredClone(value); },
    removeStorage: async () => { stored = null; },
  };
  const settings = { ...defaults, persistentCache: { name: 'refresh-during-read' } };
  const seed = createRequestClient(api, settings);
  await seed.request(input);
  await flush();
  seed.dispose();

  const network = Promise.withResolvers(), disk = Promise.withResolvers(), started = Promise.withResolvers();
  api.request = () => network.promise;
  let reads = 0;
  api.getStorage = async () => {
    const snapshot = structuredClone(stored);
    if (++reads === 2) { started.resolve(); await disk.promise; }
    return snapshot;
  };
  const client = createRequestClient(api, settings);
  t.after(() => client.dispose());
  const events = [];
  const first = client.request({ ...input, forceRefresh: true });
  const second = client.request({ ...input, onCacheUpdate: value => events.push(value.data.value) });
  await started.promise;
  network.resolve(response('new'));
  await first;
  disk.resolve();
  assert.equal((await second).data.value, 'new');
  await flush();
  assert.deepEqual(events, ['new']);
  assert.equal((await client.request(input)).data.value, 'new');
  assert.equal(stored.records[0].response.data.value, 'new');
});

test('a hit observer clearing the cache must not have its entry reinserted by LRU promotion', async t => {
  let attempts = 0;
  const client = createRequestClient({ request: async () => response(++attempts) }, defaults);
  t.after(() => client.dispose());
  await client.request(input);
  await client.request({ ...input, onCacheUpdate: () => client.clearCache() });
  assert.equal((await client.request(input)).data.value, 2);
});
