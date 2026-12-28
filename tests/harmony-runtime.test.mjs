import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate as tick } from 'node:timers/promises';
import ts from 'typescript';

const host = 'hosts/harmony/entry/src/main/ets/';
const noop = () => {};
// 运行实际的 ArkTS 逻辑；SDK 模块、时钟和传输端口均由测试注入，不访问网络或设备。
function load(file, ports, globals = {}) {
  const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  assert.deepEqual(diagnostics, []);
  const exports = {};
  runInNewContext(outputText, { exports, require: name => ports[name] ?? {}, ...globals }, { filename: file });
  return exports;
}

test('首次同意等待隐私根页就绪，后台不切页，恢复后只替换一次而非再次装载', async () => {
  const events = [], privacy = Promise.withResolvers(), image = Promise.withResolvers();
  const { MizarNativeStartup } = load(host + 'module/MizarNativeStartup.ets', {
    './MizarWindowControls': { MizarWindowControls: { attach: noop } },
  }, { AppStorage: { setOrCreate: noop } });
  // 只替代无关 SDK 的初始化和状态通知，保留真实的挂载、暂停与唤醒逻辑。
  class Startup extends MizarNativeStartup {
    start() { this.imageServiceReady = image.promise; }
    foreground() { this.wasBackground = false; this.releaseMount(); }
    background() { this.wasBackground = true; }
  }
  class Gate {
    constructor(_, accept) { this.accept = () => { this.approved = true; accept(); }; }
    async prepare() { return false; }
    isApproved() { return this.approved === true; }
    setForeground() {}
  }
  const { default: Entry } = load(host + 'entryability/EntryAbility.ets', {
    '@kit.AbilityKit': { UIAbility: class {} },
    '../module/MizarPrivacyGate': { MizarPrivacyGate: Gate },
    '../module/MizarNativeStartup': { MizarNativeStartup: Startup },
  });
  const page = new Entry();
  page.onCreate({}, {});
  page.onForeground();
  page.onWindowStageCreate({
    loadContent(name) { events.push('load ' + name); return privacy.promise; },
    async getMainWindow() {
      events.push('window');
      return {
        setWindowLayoutFullScreen: noop,
        getUIContext: () => ({ getRouter: () => ({ replaceUrl: ({ url }) => events.push('replace ' + url) }) }),
      };
    },
  });
  await tick();
  page.privacy.accept();
  await tick();
  assert.deepEqual(events, ['load pages/Privacy']);
  privacy.resolve();
  await tick();
  page.onBackground();
  image.resolve();
  await tick();
  assert.deepEqual(events, ['load pages/Privacy', 'window']);
  page.onForeground();
  await tick();
  page.onForeground();
  await tick();
  assert.deepEqual(events, ['load pages/Privacy', 'window', 'replace pages/Index']);
});

test('原生缓存与分片策略只接收覆盖完整缓冲区的数组', () => {
  const count = view => view.length;
  const { MizarPolicy } = load('plugins/runtime-policy/native/harmony/MizarPolicy.ets', {
    'libmizar_policy.so': { default: { cache: count, segments: count } },
  });
  for (const [invoke, view] of [[MizarPolicy.cache, new Float64Array(12)], [MizarPolicy.segments, new Int32Array(8)]]) {
    assert.equal(invoke(view), view.length);
    assert.equal(invoke(view.subarray(1)), -1);
    assert.equal(invoke(view.subarray(0, 2)), -1);
  }
});

test('图片缓存拒绝残缺响应，超限延迟取消且不处理已结束会话的进度', async () => {
  class CacheError extends Error { constructor(code) { super(code); this.code = code; } }
  const { MizarImageSourceCacheStore } = load(host + 'module/MizarImageSourceCacheStore.ets', {
    '@kit.RemoteCommunicationKit': { rcp: { Request: class {} } },
    './MizarImageSourceCache': { MizarImageSourceCacheError: CacheError },
  }, { setTimeout, clearTimeout });
  const store = new MizarImageSourceCacheStore('fixture'), calls = [];
  const limit = 16 * 1024 * 1024;
  let events;
  const fetch = (length, received) => store.fetchImage('https://example.invalid/image', {
    async fetch(request) {
      assert.equal(request.destination, 'array-buffer');
      events = request.configuration.tracing.httpEventsHandler;
      assert.equal(events.onDataReceive, undefined);
      events.onDownloadProgress(length, received);
      calls.push('returned');
      return { statusCode: 200, headers: { 'content-type': 'image/png', 'content-length': String(length) },
        body: Uint8Array.of(1, 2, 3).buffer };
    },
    cancel() { calls.push('cancel'); },
  });
  await assert.rejects(fetch(3, limit + 1), { code: 'RESOURCE_EXHAUSTED' });
  assert.deepEqual(calls, ['returned', 'cancel']);
  await assert.rejects(fetch(4, 3), { code: 'NETWORK_ERROR' });
  assert.equal((await fetch(3, 3)).byteLength, 3);
  events.onDownloadProgress(0, limit + 1);
  await tick();
  assert.deepEqual(calls, ['returned', 'cancel', 'returned', 'returned']);
});

for (const file of [host + 'module/MizarRequest.ets', 'plugins/request/native/harmony/MizarRequest.ets']) {
  test(file + '：H3 仅限只读，回退共用总期限，普通响应不逐块回调', async () => {
    let clock = 0;
    const requests = [], plans = [];
    const rcp = {
      Request: class {},
      createSession: () => ({
        fetch(request) { const reply = Promise.withResolvers(); requests.push({ request, ...reply }); return reply.promise; },
        cancel: noop, close: noop,
      }),
    };
    const { MizarRequest } = load(file, {
      '@kit.RemoteCommunicationKit': { rcp },
      '@kit.ArkTS': { buffer: Buffer, url: { URL: { parseURL: value => new URL(value) } } },
      '@kit.BasicServicesKit': { systemDateTime: { TimeType: { STARTUP: 0 }, getUptime: () => clock } },
      './MizarPolicy': { MizarPolicy: { network(...args) { plans.push(args); return (700 << 2) | 2; } } },
    }, { setTimeout, clearTimeout });
    const engine = new MizarRequest();
    const invoke = method => engine.invoke('request', JSON.stringify({
      requestId: method, method, url: 'https://example.invalid/', headers: {}, body: null, timeout: 5000, replaySafe: true,
    }));
    const read = invoke('GET'), first = requests[0].request;
    assert.equal(first.destination, 'array-buffer');
    assert.equal(first.configuration.transfer.assumesHTTP3Capable, true);
    assert.equal(first.configuration.transfer.timeout.connectMs, 700);
    const events = first.configuration.tracing.httpEventsHandler;
    assert.equal(events.onDataReceive, undefined);
    clock = 700;
    events.onTimeInfo({ totalTimeMs: clock, tlsHandshakeTimeMs: 0, preTransferTimeMs: 0, startTransferTimeMs: 0 });
    requests[0].reject({ code: 1007900028 });
    await tick();
    const fallback = requests[1].request.configuration.transfer;
    assert.equal(fallback.assumesHTTP3Capable, false);
    assert.equal(fallback.timeout.transferMs, 4300);
    requests[1].resolve({ statusCode: 200, headers: {}, body: new TextEncoder().encode('已恢复').buffer });
    assert.equal((await read).body, '已恢复');
    const write = assert.rejects(invoke('POST'), { code: 'NETWORK_ERROR' });
    assert.equal(requests[2].request.configuration.transfer.assumesHTTP3Capable, false);
    requests[2].reject({ code: 1007900007 });
    await write;
    assert.equal(requests.length, 3);
    assert.deepEqual(plans, [[1, 5000]]);
    engine.dispose();
  });
}
