import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizar } from '../packages/core/src/index.ts';
import { createLynxAdapter } from '../packages/adapters/src/lynx.ts';
import { createLynxImagePixels } from '../packages/adapters/src/lynx-image-pixels.ts';

const receipt = { sha256: 'f'.repeat(64), crc32: '00000001', size: 3 };
function setup(extra, modules = {}) {
  const calls = [];
  const adapter = createLynxAdapter({ fetch: null, bridge: {
    getCapabilities(cb) { cb({ data: { version: '2', operations: ['releaseFiles', 'writeManagedFile', ...extra] } }); },
    invoke(op, raw, cb) {
      const data = JSON.parse(raw);
      calls.push([op, data]);
      if (op === 'writeManagedFile') cb({ data: { id: 'managed:1', size: 3, path: 'owned://1' } });
      else if (op === 'hashManagedFile') cb({ data: receipt });
      else cb({ data: null });
    }
  } });
  const api = createMizar({ appId: 'file-test', adapter, modules });
  return { api, adapter, calls };
}

test('managed hash: no inline bytes, no path input, exact owner and interceptor', async () => {
  const { api, adapter, calls } = setup(['hashManagedFile']);
  const { id } = await adapter.writeManagedFile({ data: 'YWJj', encoding: 'base64' });
  assert.equal(api.canIUse('hashManagedFile'), true);
  assert.deepEqual(await api.hashManagedFile({ fileId: id }), receipt);
  assert.deepEqual(calls.at(-1), ['hashManagedFile', { fileId: id }]);
  const off = api.addInterceptor('hashManagedFile', { invoke: () => false });
  await assert.rejects(api.hashManagedFile({ fileId: id }), { code: 'CANCELLED' });
  off();
  for (const input of [{ fileId: '/tmp/external' }, { fileId: 'other' }, { fileId: id, url: 'extra' }]) {
    await assert.rejects(api.hashManagedFile(input), { code: 'INVALID_ARGUMENT' });
  }
  await api.releaseFiles({ ids: [id] });
  await assert.rejects(api.hashManagedFile({ fileId: id }), { code: 'INVALID_ARGUMENT' });
  assert.equal(calls.filter(([op]) => op === 'hashManagedFile').length, 1);
  api.dispose();
});

test('managed hash: missing host, disabled native tasks and malformed receipts', async () => {
  for (const args of [[[]], [['hashManagedFile'], { nativeTasks: false }]]) {
    const { api } = setup(...args);
    await assert.rejects(api.hashManagedFile({ fileId: 'a' }), { code: 'UNSUPPORTED' });
    assert.equal(api.canIUse('hashManagedFile'), false);
    api.dispose();
  }
  for (const bad of [{ size: 268435457 }, { size: -1 }, { path: 'extra' }, { crc32: '1' }, { sha256: 'g'.repeat(64) }]) {
    const api = createMizar({ appId: 'bad-hash', adapter: { target: 'lynx', hashManagedFile: async () => ({ ...receipt, ...bad }) } });
    await assert.rejects(api.hashManagedFile({ fileId: 'a' }), { code: 'MEDIA_ERROR' });
    api.dispose();
  }
});

test('native editor filter wire retains the source, cleans invalid results and adopts only new PNGs', async () => {
  const operations = new Set(['filterImagePixels','cancelImagePixels','releaseFiles']);
  const owned = new Set(['a']), calls = [];
  const data = { id: 'b', path: 'owned://b', width: 2, height: 1, size: 42, mimeType: 'image/png', type: 'image' };
  const port = createLynxImagePixels({ invoke(op, raw, cb) {
    calls.push([op, JSON.parse(raw)]);
    cb({ data: op === 'releaseFiles' ? null : { ...data } });
  } }, Promise.resolve(), operations, owned);
  const input = { fileId: 'a', width: 2, height: 1, filter: 'sepia', timeout: 5000 };
  assert.equal((await port.filterImagePixels(input)).id, 'b');
  assert.deepEqual([...owned], ['a','b']);
  assert.deepEqual(calls.map(([op]) => op), ['filterImagePixels']);
  assert.deepEqual(Object.keys(calls[0][1]).sort(), ['fileId','filter','height','requestId','timeout','width']);
  data.id = 'a';
  await assert.rejects(port.filterImagePixels(input), { code: 'MEDIA_ERROR' });
  assert.equal(calls.length, 2);
  data.id = 'c'; data.width = 1;
  await assert.rejects(port.filterImagePixels(input), { code: 'MEDIA_ERROR' });
  assert.deepEqual(calls.at(-1), ['releaseFiles', { ids: ['c'] }]);
  operations.delete('filterImagePixels');
  await assert.rejects(port.filterImagePixels(input), { code: 'UNSUPPORTED' });
  port.dispose();
});
