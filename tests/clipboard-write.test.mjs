import test from 'node:test';
import assert from 'node:assert/strict';
import { processApis } from '@tarojs/shared';
import { createMizar } from '../packages/core/src/index.ts';
import { createLynxAdapter, createTaroAdapter } from '../packages/adapters/src/index.ts';
import { createWebSystemRuntime } from '../packages/adapters/src/web-system.mjs';

const code = value => error => error.code === value;
const windowInfo = { windowWidth: 390, windowHeight: 800, safeAreaInsets: null };

function fakeBrowser() {
  const listeners = new Map();
  const browser = {
    navigator: { clipboard: {} },
    document: {
      addEventListener: (name, handler) => listeners.set(name, handler),
      removeEventListener(name, handler) { if (listeners.get(name) === handler) listeners.delete(name); },
    },
  };
  return { browser, listeners };
}

test('App 复制锁定点击时的文本，仅接受原生明确的写入回执', async t => {
  const writes = [];
  let packet = { data: null };
  const api = createMizar({ appId: 'clipboard-app', adapter: createLynxAdapter({ fetch: null, bridge: {
    getCapabilities(cb) { cb({ data: { version: '2', operations: ['setClipboardData'] } }); },
    invoke(action, json, cb) {
      if (action === 'setClipboardData') writes.push(JSON.parse(json));
      cb(packet);
    },
  } }) });
  t.after(() => api.dispose());
  const data = '000123456789\n中文';
  const input = { data, extra: '不要透传' };
  const pending = api.setClipboardData(input);
  input.data = '下一行';
  assert.equal(await pending, undefined);
  assert.deepEqual(writes, [{ data }]);
  for (packet of [{}, { data: undefined }, { data: false }, { data: { written: false } }]) {
    await assert.rejects(api.setClipboardData({ data }), code('SYSTEM_ERROR'));
  }
  packet = { data: null, error: { code: 'PERMISSION_DENIED', message: 'denied' } };
  await assert.rejects(api.setClipboardData({ data }), code('PERMISSION_DENIED'));
  assert.equal(writes.length, 6);
});

test('复制适配器不能用失败值冒充 void 成功回执', async t => {
  let result;
  const api = createMizar({ appId: 'clipboard-custom', adapter: { target: 'web', setClipboardData: async () => result } });
  t.after(() => api.dispose());
  assert.equal(await api.setClipboardData({ data: 'x' }), undefined);
  for (result of [false, { written: false }]) {
    await assert.rejects(api.setClipboardData({ data: 'x' }), code('SYSTEM_ERROR'));
  }
});

test('微信真实 Taro Promise 封装透传写入成功与拒绝，不能把失败当成成功', async t => {
  const writes = [];
  const runtime = { getEnv: () => 'WEAPP', canIUse: key => key === 'setClipboardData' };
  processApis(runtime, {
    setClipboardData({ data, success, fail }) {
      writes.push(data);
      if (writes.length === 1) success({ errMsg: 'setClipboardData:ok' });
      else fail({ errMsg: 'setClipboardData:fail permission denied' });
    },
  }, { isOnlyPromisify: true, needPromiseApis: ['setClipboardData'] });
  const api = createMizar({ appId: 'clipboard-taro', adapter: createTaroAdapter(runtime) });
  t.after(() => api.dispose());
  assert.equal(api.canIUse('setClipboardData'), true);
  assert.equal(await api.setClipboardData({ data: '000001\n中文' }), undefined);
  await assert.rejects(api.setClipboardData({ data: '000002' }), code('PERMISSION_DENIED'));
  assert.deepEqual(writes, ['000001\n中文', '000002']);
});

test('微信复制核对能力、成功和失败回执，不误报成功或重复写入', async t => {
  const writes = [];
  let packet = { errMsg: 'setClipboardData:ok' };
  const write = async input => { writes.push(input); return packet; };
  function mount(runtime) {
    const api = createMizar({ appId: 'clipboard-mp', adapter: createTaroAdapter({ getEnv: () => 'WEAPP', ...runtime }) });
    t.after(() => api.dispose());
    return api;
  }
  for (const runtime of [{ setClipboardData: true }, { canIUse: () => false, setClipboardData: write }]) {
    const disabled = mount(runtime);
    assert.equal(disabled.canIUse('setClipboardData'), false);
    await assert.rejects(disabled.setClipboardData({ data: 'x' }), code('UNSUPPORTED'));
  }
  const api = mount({ setClipboardData: write });
  const input = { data: '00012', extra: true };
  const pending = api.setClipboardData(input);
  input.data = '34';
  assert.equal(await pending, undefined);
  assert.deepEqual(writes, [{ data: '00012' }]);
  for (packet of [undefined, {}, false, { errMsg: 'setClipboardData:okay' }, { errMsg: 'other:ok' }]) {
    await assert.rejects(api.setClipboardData({ data: 'x' }), code('SYSTEM_ERROR'));
  }
  packet = { errMsg: 'setClipboardData:fail permission denied' };
  await assert.rejects(api.setClipboardData({ data: 'x' }), code('PERMISSION_DENIED'));
  packet = { errMsg: 'setClipboardData:fail cancel' };
  await assert.rejects(api.setClipboardData({ data: 'x' }), code('CANCELLED'));
  assert.equal(writes.length, 8);
});

test('H5 无 Clipboard API 时仅在手势内写纯文本，命令和事件都成功才回执', async t => {
  const { browser, listeners } = fakeBrowser();
  delete browser.navigator.clipboard;
  browser.navigator.userActivation = { isActive: true };
  const copied = [], commands = [];
  browser.document.execCommand = command => {
    commands.push(command);
    const event = { preventDefault() { this.prevented = true; }, clipboardData: { setData: (...args) => copied.push(args) } };
    listeners.get('copy')(event);
    return event.prevented;
  };
  const runtime = createWebSystemRuntime(browser, () => windowInfo);
  t.after(runtime.dispose);
  assert.ok(runtime.operations.includes('setClipboardData'));
  assert.ok(!runtime.operations.includes('getClipboardData'));
  const write = () => runtime.invoke('setClipboardData', { data: '00001234567890' });
  await write();
  assert.deepEqual(commands, ['copy']);
  assert.deepEqual(copied, [['text/plain', '00001234567890']]);
  assert.equal(listeners.has('copy'), false);
  browser.navigator.userActivation.isActive = false;
  await assert.rejects(write(), code('PERMISSION_DENIED'));
  assert.equal(commands.length, 1);
  browser.navigator.userActivation.isActive = true;
  for (const result of [false, true]) {
    browser.document.execCommand = () => result;
    await assert.rejects(write(), code('PERMISSION_DENIED'));
    assert.equal(listeners.has('copy'), false);
  }
  browser.document.execCommand = () => { throw new Error('unavailable'); };
  await assert.rejects(write(), code('SYSTEM_ERROR'));
  assert.equal(listeners.has('copy'), false);
});

test('H5 Clipboard API 被拒绝不绕过授权，没有复制接口时不报告可用', async t => {
  const { browser } = fakeBrowser();
  let copies = 0;
  browser.document.execCommand = () => { copies++; return true; };
  browser.navigator.clipboard.writeText = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  const runtime = createWebSystemRuntime(browser, () => windowInfo);
  t.after(runtime.dispose);
  await assert.rejects(runtime.invoke('setClipboardData', { data: 'text' }), code('PERMISSION_DENIED'));
  assert.equal(copies, 0);
  delete browser.navigator.clipboard;
  browser.document.queryCommandSupported = () => false;
  const unavailable = createWebSystemRuntime(browser, () => windowInfo);
  t.after(unavailable.dispose);
  assert.ok(!unavailable.operations.includes('setClipboardData'));
  await assert.rejects(unavailable.invoke('setClipboardData', { data: 'text' }), code('UNSUPPORTED'));
});
