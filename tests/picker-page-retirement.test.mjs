import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizar } from '../packages/core/src/index.ts';

const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(t) {
  const guards = new Set(), requests = [], released = [];
  let page = { key: 'first', path: '/first', query: {} };
  const navigation = {
    getCurrentPages: () => [page],
    addLeaveGuard(guard, key) {
      assert.equal(key, page.key);
      guards.add(guard);
      return () => guards.delete(guard);
    },
    navigateBack() {
      const from = page;
      page = { key: 'second', path: '/second', query: {} };
      for (const guard of [...guards]) guard({ action: 'navigateBack', from, to: page });
    },
  };
  // Ignore abort in the fake host: even a late OS receipt must not escape to the next page.
  const pick = ({ signal }) => new Promise(resolve => requests.push({ signal, resolve }));
  const release = async ({ ids }) => { released.push(...ids); };
  const api = createMizar({
    appId: 'picker-owner', navigation,
    adapter: { target: 'web', chooseMedia: pick, chooseFile: pick, releaseMedia: release, releaseFiles: release },
  });
  t.after(() => api.dispose());
  return { api, guards, requests, released, leave: navigation.navigateBack };
}

const image = id => ({ files: [{ id, path: 'blob:image', type: 'image', size: 3 }] });
const album = api => api.chooseMedia({ sourceType: ['album'], mediaType: ['image'] });

for (const [name, select, result] of [
  ['album', album, image('photo')],
  ['camera', api => api.chooseMedia({ sourceType: ['camera'], mediaType: ['image'] }), image('camera')],
  ['file', api => api.chooseFile({ extensions: ['pdf'] }),
    { source: 'system', files: [{ id: 'pdf', name: 'file.pdf', path: 'blob:file', size: 3 }] }],
]) {
  test(name + ' aborts on page exit, releases late results and can reopen on the next page', async t => {
    const f = fixture(t);
    const cancelled = assert.rejects(select(f.api), { code: 'CANCELLED' });
    await flush();
    assert.equal(f.guards.size, 1);
    f.leave();
    assert.equal(f.requests[0].signal.aborted, true);
    await cancelled;
    await flush();
    assert.equal(f.guards.size, 0);
    f.requests[0].resolve(result);
    await flush();
    assert.deepEqual(f.released, [result.files[0].id]);

    const next = select(f.api);
    await flush();
    f.requests[1].resolve(result);
    assert.deepEqual(await next, result);
    assert.equal(f.guards.size, 0);
    assert.equal(f.released.length, 1);
  });

  test(name + ' cannot open on a replacement page before async dispatch', async t => {
    const f = fixture(t);
    const cancelled = assert.rejects(select(f.api), { code: 'CANCELLED' });
    f.leave();
    await cancelled;
    await flush();
    assert.equal(f.guards.size, 0);
    assert.equal(f.requests.length, 0);
  });
}

test('independent direct picks retain their own caller signals and navigation guards', async t => {
  const f = fixture(t), controller = new AbortController();
  const cancelled = assert.rejects(f.api.chooseMedia({ sourceType: ['album'], signal: controller.signal }), { code: 'CANCELLED' });
  const other = album(f.api);
  await flush();
  assert.equal(f.requests.length, 2);
  controller.abort();
  await cancelled;
  await flush();
  assert.equal(f.requests[0].signal.aborted, true);
  assert.equal(f.requests[1].signal.aborted, false);
  assert.equal(f.guards.size, 1);
  f.requests[1].resolve(image('other'));
  assert.deepEqual(await other, image('other'));
  assert.equal(f.guards.size, 0);
});
