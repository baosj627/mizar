import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizar } from '../packages/core/src/index.ts';
import { createLynxAdapter } from '../packages/adapters/src/lynx.ts';

async function setup(options = {}) {
  const calls = [];
  const operations = ['releaseFiles', 'writeManagedFile', 'hashManagedFile'];
  if (!options.legacy) operations.push('transformManagedFile');
  const adapter = createLynxAdapter({ fetch: null, bridge: {
    getCapabilities(cb) { cb({ data: { version: '2', operations } }); },
    invoke(op, raw, cb) {
      const input = JSON.parse(raw);
      calls.push([op, input]);
      if (op === 'writeManagedFile') cb({ data: { id: 'owned', path: 'owned://1', size: 3 } });
      else if (op === 'transformManagedFile') cb({ data: { id: 'output', path: 'owned://2', size: 6, ...options.receipt } });
      else if (op === 'hashManagedFile') cb({ data: { sha256: 'a'.repeat(64), crc32: '00000000', size: 6 } });
      else cb({ data: null });
    },
  } });
  const api = createMizar({ appId: 'file-test', adapter, modules: options.modules });
  await adapter.writeManagedFile({ data: 'YWJj', encoding: 'base64' });
  return { calls, api };
}

test('managed transforms adopt only fresh resources, preserve source order and honor release', async () => {
  const { calls, api } = await setup();
  assert.equal(api.canIUse('transformManagedFile'), true);
  const input = { fileIds: ['owned', 'owned'], operation: 'merge' };
  const file = await api.transformManagedFile(input);
  assert.deepEqual(calls.at(-1), ['transformManagedFile', { ...input, maxBytes: 52428800 }]);
  assert.deepEqual(file, { id: 'output', path: 'owned://2', size: 6 });
  assert.equal((await api.hashManagedFile({ fileId: file.id })).size, 6);
  await api.releaseFiles({ ids: [file.id] });
  await assert.rejects(api.transformManagedFile({ operation: 'gzip', fileIds: [file.id] }), { code: 'INVALID_ARGUMENT' });
  await api.hashManagedFile({ fileId: 'owned' });
  api.dispose();
});

test('managed transform rejects foreign IDs, malformed arrays, unbounded writes and interceptor veto', async () => {
  const { calls, api } = await setup();
  const ids = [];
  Object.defineProperty(ids, 0, { get() { assert.fail('accessor executed'); } });
  const valid = { operation: 'gzip', fileIds: ['owned'] };
  for (const bad of [{ fileIds: [] }, { fileIds: ids }, { fileIds: ['owned', 'owned'] }, { fileIds: ['unknown'] },
    { fileIds: ['/tmp/path'] }, { fileIds: Array(33).fill('owned'), operation: 'merge' },
    { maxBytes: 134217729 }, { maxBytes: 0 }, { maxBytes: 1.1 }, { operation: 'zip' }, { path: '/tmp' }]) {
    await assert.rejects(api.transformManagedFile({ ...valid, ...bad }), { code: 'INVALID_ARGUMENT' });
  }
  api.addInterceptor('transformManagedFile', { invoke: () => false });
  await assert.rejects(api.transformManagedFile(valid), { code: 'CANCELLED' });
  assert.equal(calls.some(([op]) => op === 'transformManagedFile'), false);
  api.dispose();
});

test('old hosts and disabled modules do not expose transforms', async () => {
  for (const options of [{ legacy: true }, { modules: { nativeTasks: false } }]) {
    const { api } = await setup(options);
    assert.equal(api.canIUse('transformManagedFile'), false);
    await assert.rejects(api.transformManagedFile({ operation: 'gunzip', fileIds: ['owned'] }), { code: 'UNSUPPORTED' });
    api.dispose();
  }
});

test('invalid receipts release only fresh output; never revoke existing files', async () => {
  for (const receipt of [{ id: 'owned' }, { size: 7 }, { path: '' }]) {
    const { api, calls } = await setup({ receipt });
    await assert.rejects(api.transformManagedFile({ operation: 'gzip', maxBytes: 6, fileIds: ['owned'] }), { code: 'MEDIA_ERROR' });
    assert.deepEqual(calls.filter(([op]) => op === 'releaseFiles'), receipt.id ? [] : [['releaseFiles', { ids: ['output'] }]]);
    await api.hashManagedFile({ fileId: 'owned' });
    api.dispose();
  }
});
