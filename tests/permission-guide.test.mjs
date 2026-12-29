import assert from 'node:assert/strict';
import test from 'node:test';
import { createMizar } from '../packages/core/src/index.ts';
import { createTaroAdapter } from '../packages/adapters/src/taro.ts';
import { createTaroCapture } from '../packages/adapters/src/taro-capture.ts';
import { createTaroPickerPageLifecycle } from '../packages/adapters/src/taro-picker-lifecycle.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));
const purpose = '需要相册访问权限才能选图。';
const yes = { confirm: true, cancel: false };
function fixture(runtime = {}, choose = () => yes) {
  const modals = [], settings = [];
  const adapter = createTaroAdapter({
    getEnv: () => 'WEAPP', canIUse: () => true,
    openSetting: async () => { settings.push('mini'); },
    openAppAuthorizeSetting: async () => { settings.push('host'); },
    ...runtime,
  });
  const api = createMizar({ appId: 'permission-guide', adapter, overlay: {
    showModal(options) { modals.push(options); return choose(options); },
  } });
  return { api, modals, settings };
}

test('a confirmed action opens only the matching settings panel, never retries authorization', async () => {
  const f = fixture({ authorize: () => assert.fail('must not re-request') });
  assert.equal(f.api.canIUse('guidePermissionDenied'), true);
  for (const scope of ['system', 'mini-program']) await f.api.guidePermissionDenied({ scope, purpose });
  assert.deepEqual(f.settings, ['host', 'mini']);
  assert.equal(f.modals.length, 2);
  for (const modal of f.modals) {
    assert.ok(modal.content.includes(purpose));
    assert.equal(modal.confirmText, '去设置'); assert.equal(modal.cancelText, '取消');
  }
  f.api.dispose();
});

test('Alipay uses its own mini-program settings, never a WeChat stub', async () => {
  let opened = 0;
  const f = fixture({ getEnv: () => 'ALIPAY', miniGlobal: { openSetting(options) { opened++; options.success({}); } } });
  assert.equal(f.api.canIUse('openAppSettings'), false);
  await f.api.guidePermissionDenied({ scope: 'mini-program', purpose });
  assert.equal(opened, 1); assert.deepEqual(f.settings, []);
  f.api.dispose();
});

test('no misleading settings button for browser or undeclared APIs; failed navigation gives manual instructions', async () => {
  const f = fixture({ canIUse: () => false });
  for (const scope of ['system', 'mini-program', 'browser']) await f.api.guidePermissionDenied({ scope, purpose });
  assert.equal(f.modals.length, 3); assert.ok(f.modals.every(m => !m.showCancel && m.confirmText === '我知道了'));
  assert.deepEqual(f.settings, []); f.api.dispose();
  const g = fixture({ openSetting: async () => { throw new Error('raw host failure'); } });
  await g.api.guidePermissionDenied({ scope: 'mini-program', purpose });
  assert.equal(g.modals.length, 2); assert.match(g.modals[1].content, /小程序/);
  assert.doesNotMatch(g.modals[1].content, /raw host failure/); assert.deepEqual(g.settings, []); g.api.dispose();
});

test('cancel, concurrent requests, leaving the page and aborting never authorize a jump', async () => {
  let answer;
  const f = fixture({}, () => new Promise(resolve => { answer = resolve; }));
  for (const exit of ['cancel', 'leave', 'abort']) {
    let active = true;
    const controller = new AbortController();
    const options = { scope: 'system', purpose, active: () => active, signal: controller.signal };
    const pending = f.api.guidePermissionDenied(options);
    await tick(); await f.api.guidePermissionDenied(options);
    if (exit === 'leave') active = false;
    if (exit === 'abort') controller.abort();
    answer(exit === 'cancel' ? { confirm: false, cancel: true } : yes); await pending;
  }
  assert.equal(f.modals.length, 3); assert.deepEqual(f.settings, []); f.api.dispose();
});

test('only real media authorization errors are eligible, not privacy, cancellation or sandbox copy errors', async () => {
  for (const [message, code] of [['auth deny', 'PERMISSION_DENIED'], ['system permission denied', 'PERMISSION_DENIED'],
    ['auth cancel', 'CANCELLED'], ['privacy authorization denied', 'MEDIA_ERROR'], ['auth check failed', 'MEDIA_ERROR'],
    ['permission check failed', 'MEDIA_ERROR'], ['copy', 'MEDIA_ERROR']]) {
    const capture = createTaroCapture({ chooseMedia: async () => {
      if (message === 'copy') return { tempFiles: [{ fileType: 'image', tempFilePath: 'tmp://file', size: 10 }] };
      throw { errMsg: 'chooseMedia:fail ' + message };
    } }, { register: async () => { throw { errMsg: 'copyFile:fail permission denied' }; }, discard: async () => {}, release: async () => {} });
    await assert.rejects(capture.chooseMedia({ mediaType: ['image'], sourceType: ['album'] }), { code });
    capture.dispose();
  }
});

test('WeChat denial preceding onShow waits for the owner; leaving cancels instead', async () => {
  for (const leave of [false, true]) {
    let deny, hidden = 0, delivered = false;
    const page = {}, taro = { getCurrentPages: () => [page], chooseMedia: () => new Promise((_, reject) => { deny = reject; }) };
    const lifecycle = createTaroPickerPageLifecycle(taro, page, () => hidden++);
    const capture = createTaroCapture(taro, {});
    const result = capture.chooseMedia().catch(error => { delivered = true; return error.code; });
    await tick(); lifecycle.hide(); deny({ errMsg: 'chooseMedia:fail auth deny' }); await tick();
    assert.equal(delivered, false); assert.equal(hidden, 0);
    if (leave) lifecycle.unload(); else lifecycle.show();
    assert.equal(await result, leave ? 'CANCELLED' : 'PERMISSION_DENIED');
    lifecycle.unload(); capture.dispose();
  }
});
