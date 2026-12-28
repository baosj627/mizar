import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAndroidBundleSnapshotServer } from './android-bundle-snapshot.mjs';
import { createReloadQueue } from './android-run-protocol.mjs';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { createWirelessCompilers } from './wireless-compiler.mjs';
import { createAndroidTarget } from './wireless-android-target.mjs';
import { createHarmonyTarget } from './wireless-harmony.mjs';
import { deployIOS } from './wireless-ios.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function buildDebugBase(platform, profile, device, signal, { quiet = false, onStdout, onStderr } = {}) {
  const scope = createOwnedProcessScope();
  const args = [resolve(root, 'scripts/native.mjs'), 'build', platform, profile];
  const env = { ...process.env, MIZAR_ENVIRONMENT: 'development', MIZAR_APP_PLATFORM: platform };
  for (const key of Object.keys(env)) {
    if (/^MIZAR_(ANDROID_RUN_|ANDROID_SNAPSHOT_|NATIVE_RUN_|DIST_ROOT)/.test(key)) delete env[key];
  }
  if (platform === 'ios') {
    if (device.route === 'prebuilt') args.push('--ipa');
    else args.push(...(device.kind === 'simulator' ? [] : ['--physical']), '--device', device.id);
  }
  if (platform === 'harmony') {
    args.push(device.kind === 'emulator' ? '--harmony-emulator' : '--signed');
    env.MIZAR_HARMONY_DEBUG_SDK = 'local';
  }
  try { await scope.run(process.execPath, args, { cwd: root, env, signal, stream: !quiet, onStdout, onStderr }); }
  finally { await scope.stop(); }
}

export async function createIOSTarget(options) {
  let install = options.install;
  return {
    async reload({ sequence, bytes, isCurrent }) {
      const receipt = await deployIOS({ ...options, install, bytes, isCurrent });
      if (receipt.installed) install = false;
      if (receipt.launched) options.log('Xcode 已启动第 ' + sequence + ' 版。');
    },
    async stop() {},
  };
}

const targets = { android: createAndroidTarget, ios: createIOSTarget, harmony: createHarmonyTarget };

// 一台设备的安装、启动和回执串行；不同设备互不等待。连续保存仅排队最后一版。
function connection(options, create) {
  const { signal, log } = options;
  let target, latest;
  const queue = createReloadQueue({
    debounceMs: 0,
    async reload(packet) {
      target ??= await create(options);
      if (packet.isCurrent()) {
        await target.reload(packet);
        if (options.delivered) await options.delivered();
        options.complete?.();
      }
    },
    onError: error => {
      if (!signal.aborted) {
        log('未完成同步：' + (error.cmd ? '设备命令失败' : error.message) +
          (options.complete ? '。' : '；其他设备继续，修复后保存重试。'));
        options.complete?.(error);
      }
    },
  });
  return {
    push(snapshot) {
      const packet = { ok: true, sequence: snapshot.sequence,
        isCurrent: () => !signal.aborted && latest === packet,
        bytes: options.device.platform === 'ios' ? snapshot.files.get('/main.lynx.bundle') : undefined };
      latest = packet;
      queue.request(packet);
    },
    async stop() {
      await queue.stop();
      await target?.stop();
    },
  };
}

export async function runWirelessSession(devices, { profile, install, signal: parent, log, once = false, devtools = false,
  build = buildDebugBase, compile = createWirelessCompilers, open = targets, serve = createAndroidBundleSnapshotServer }) {
  const abort = new AbortController();
  const signal = parent ? AbortSignal.any([parent, abort.signal]) : abort.signal;
  const groups = Map.groupBy(devices, device => device.platform);
  const builtAfter = new Map(), clients = [], servers = [];
  let compilers, failure;
  const fail = error => { if (!signal.aborted) { failure = error; abort.abort(); } };
  try {
    // 原生构建共用暂存路径，先逐平台构建，然后再获取整个监听期的 app 输出锁。
    for (const [platform, selected] of groups) {
      signal.throwIfAborted();
      if (!install) continue;
      log(platform + '：为 ' + selected.length + ' 台设备构建一份 ' + profile + ' Debug 基座…');
      builtAfter.set(platform, Date.now());
      try { await build(platform, profile, selected[0], signal); }
      catch (error) {
        signal.throwIfAborted();
        log(platform + ' 构建失败，不会安装上次的包：' + error.message);
        groups.delete(platform);
      }
    }
    if (!groups.size) throw new Error('没有可运行的无线调试目标。');
    signal.throwIfAborted();
    compilers = await compile(root, { log, fail, signal, once, devtools });
    let remaining = devices.length;
    const complete = error => {
      if (error) failure ??= new Error('部分设备未完成同步。');
      if (--remaining === 0) abort.abort();
    };
    for (const [platform, selected] of groups) {
      signal.throwIfAborted();
      const session = randomUUID(), publishers = [], group = [];
      let shared, published = false;
      for (const device of selected) {
        let server, delivered;
        if (platform !== 'ios' || device.kind === 'simulator') {
          // 单次启动时，HDC / simctl 的启动回执早于下载。每台设备独立等到快照发送完毕再关隧道。
          if (once && platform !== 'android') {
            const sent = Promise.withResolvers();
            server = await serve({ session, signal, onMainDelivered: () => sent.resolve() });
            delivered = () => new Promise((done, reject) => {
              const timer = setTimeout(() => reject(new Error('等待设备读取页面包超时。')), 45000);
              const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); done(); };
              if (signal.aborted) stop();
              else { signal.addEventListener('abort', stop, { once: true }); sent.promise.then(stop); }
            });
          } else server = shared ??= await serve({ session, signal });
          if (!publishers.includes(server)) { publishers.push(server); servers.push(server); }
        }
        const client = connection({
          device, profile, install, builtAfter: builtAfter.get(platform), signal, session, port: server?.port,
          devtools, delivered, complete: once ? complete : undefined,
          log: message => log('[' + platform + ':' + (devtools ? device.number : device.id) + '] ' + message),
        }, open[platform]);
        group.push(client);
        clients.push(client);
      }
      await compilers.watchPlatform(platform, async (snapshot, isCurrent) => {
        if (signal.aborted || !isCurrent() || (once && published)) return;
        for (const server of publishers) if (!await server.publish(snapshot, { isCurrent })) return;
        published = true;
        log(platform + ' 编译 #' + snapshot.sequence + ' 已就绪，正在同步至 ' + group.length + ' 台设备。');
        for (const client of group) client.push(snapshot);
      });
    }
    if (!once) log('已开始监听，保存后整页重载；Ctrl+C 停止。');
    if (!signal.aborted) await new Promise(done => signal.addEventListener('abort', done, { once: true }));
    if (failure) throw failure;
  } finally {
    abort.abort();
    const closed = await Promise.allSettled([compilers?.stop(), ...clients.map(c => c.stop()), ...servers.map(s => s.close())]);
    for (const item of closed) if (item.status === 'rejected') log('资源清理失败：' + item.reason.message);
  }
}
