import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { createCompileMessageParser, createReloadQueue } from './android-run-protocol.mjs';
import { readAndroidCompilationSnapshot } from './android-bundle-snapshot.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { watchApplicationConfig } from './watch-config.mjs';
import { createServer } from 'node:net';

async function reserveLoopbackPort() {
  const server = createServer();
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  const port = server.address().port;
  await new Promise(done => server.close(done));
  return port;
}

// Only one process owns shared route generation. Watchers have separate
// conditional flags, ports, sessions, output roots and publication queues.
export async function createWirelessCompilers(root, { log, fail, once = false, devtools = false, environment = process.env, signal: parent }) {
  const lock = acquireBuildOutputLock(root, 'app', 'dev');
  const scope = createOwnedProcessScope(), abort = new AbortController(), { signal } = abort;
  const env = { ...environment, NODE_ENV: 'development', MIZAR_ENVIRONMENT: 'development',
    MIZAR_BUILD_TARGET: 'app', MIZAR_NATIVE_ASSET_DELIVERY: 'embedded' };
  delete env.MIZAR_ANDROID_SNAPSHOT_PORT;
  delete env.MIZAR_APP_PLATFORM;
  const queues = new Map();
  let stopConfig;
  const stop = async () => {
    abort.abort();
    stopConfig?.();
    try { await Promise.all([scope.stop(), ...Array.from(queues.values(), queue => queue.stop())]); }
    finally { lock.release(); }
  };
  try {
    await scope.run(process.execPath, [resolve(root, 'scripts/prepare-lynx.mjs')], { cwd: root, env, signal: parent, stream: !devtools });
    stopConfig = watchApplicationConfig(root, {
      regenerate: () => fail(new Error('项目配置已改变，请重新启动无线调试。')), onError: fail,
    });
  } catch (error) { await stop(); throw error; }

  async function watchPlatform(platform, publish) {
    if (!['android', 'ios', 'harmony'].includes(platform) || queues.has(platform)) throw new Error('无效或重复的平台。');
    const port = await reserveLoopbackPort(), session = randomUUID();
    signal.throwIfAborted();
    const origin = 'http://127.0.0.1:' + port;
    let latest;
    const queue = createReloadQueue({
      async reload(packet) {
        const isCurrent = () => !signal.aborted && latest === packet;
        for (let attempt = 1; isCurrent(); attempt++) {
          try {
            const snapshot = await readAndroidCompilationSnapshot({ origin, packet, signal, isCurrent });
            if (snapshot && isCurrent()) await publish(snapshot, isCurrent);
            return;
          } catch (error) {
            if (!isCurrent()) return;
            if (attempt >= 3) throw error;
            await delay(250 * attempt, undefined, { signal });
          }
        }
      },
      onError: error => once ? fail(error) : log(platform + ' 读取失败，保留上一次成功版本：' + error.message),
    });
    queues.set(platform, queue);
    const feed = createCompileMessageParser(session, packet => {
      latest = packet;
      if (packet.ok && packet.assets) queue.request(packet);
      else {
        queue.invalidate(packet.sequence);
        if (once) return fail(new Error(platform + ' 编译未通过或包超出限制。'));
        log(platform + ' 编译未通过或包超出限制，等待下次保存。');
      }
    });
    log('开始编译 ' + platform + '，同平台后续设备将复用此编译器。');
    const compiler = scope.spawn(process.execPath, [resolve(root, 'node_modules/@lynx-js/rspeedy/bin/rspeedy.js'),
      'dev', '--config', 'lynx.config.ts'], {
      cwd: root, onStdout: feed, stream: !devtools,
      // Reuse the compiler's byte-level snapshot hook on all three platforms.
      env: { ...env, MIZAR_APP_PLATFORM: platform, MIZAR_DIST_ROOT: '.cache/wireless/' + platform,
        MIZAR_ANDROID_RUN_SESSION: session, MIZAR_NATIVE_RUN_SESSION: session, MIZAR_NATIVE_RUN_HOST: '127.0.0.1',
        MIZAR_NATIVE_RUN_PORT: String(port) },
    });
    lock.addWorker(compiler.child.pid);
    compiler.completion.then(() => {
      if (!signal.aborted) fail(new Error(platform + ' 编译进程已退出。'));
    }).catch(fail);
  }
  return { watchPlatform, stop };
}
