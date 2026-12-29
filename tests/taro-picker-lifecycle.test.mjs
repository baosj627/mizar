import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaroCapture, taroCaptureSessions } from '../packages/adapters/src/taro-capture.ts';
import { beginTaroPickerLifecycle, createTaroPickerPageLifecycle, reconcileTaroPickerPages } from '../packages/adapters/src/taro-picker-lifecycle.ts';

const code = expected => error => error.code === expected;
const drain = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture() {
  const owner = { route: 'capabilities/pages/detail' }, destination = { route: 'pages/index' };
  const actual = deferred(), controller = new AbortController(), state = { stack: [owner], started: 0, hides: 0, copied: [], discarded: [], released: [], copy: null };
  const taro = { getCurrentPages: () => state.stack, chooseMedia() { state.started++; return actual.promise; } };
  const page = createTaroPickerPageLifecycle(taro, owner, () => { state.hides++; controller.abort(); });
  const port = createTaroCapture(taro, {
    async register(input, check) { if (state.copy) await state.copy.promise; check(); const file = { ...input, id: 'owned-qr', path: '/private/qr.png' }; state.copied.push(file); return file; },
    async discard(paths) { state.discarded.push(...paths); }, async release(ids) { state.released.push(...ids); },
  });
  const choose = () => port.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album'], timeout: 500, signal: controller.signal });
  const value = { type: 'image', tempFiles: [{ tempFilePath: '/system/qr.png', size: 4096, fileType: 'image' }] };
  return { owner, destination, actual, controller, state, taro, page, port, choose, value };
}
test('picker failure and duplicate hide/show do not invent foreground or successful selection', async () => {
  for (const [message, expected] of [['system busy', 'MEDIA_ERROR'], ['cancel', 'CANCELLED'], ['permission denied', 'PERMISSION_DENIED']]) {
    const f = fixture(), pending = f.choose(), rejected = assert.rejects(pending, code(expected));
    await drain(); f.page.hide(); f.page.hide(); f.actual.reject({ errMsg: 'chooseMedia:fail ' + message }); await drain();
    const awaitingReturn = expected === 'PERMISSION_DENIED';
    assert.equal(taroCaptureSessions.has(f.taro), awaitingReturn);
    assert.equal(f.state.hides, awaitingReturn ? 0 : 1);
    f.page.show(); f.page.show(); await rejected;
    assert.equal(taroCaptureSessions.has(f.taro), false);
    assert.deepEqual(f.state.copied, []);
    if (awaitingReturn) f.page.hide();
    assert.equal(f.state.hides, 1); f.page.unload(); f.port.dispose();
  }
});
