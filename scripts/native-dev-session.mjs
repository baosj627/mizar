import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { watchApplicationConfig } from './watch-config.mjs';
import { createCompileMessageParser } from './android-run-protocol.mjs';

/** Shared native compiler session. Platform runners own device installation/launch. */
export async function startNativeDevSession({ projectRoot, environment = process.env, scope, signal,
  host = '127.0.0.1', onCompiled = () => {}, onError = () => {}, reserveServer = createServer }) {
  if (!scope || !projectRoot || host !== '127.0.0.1') throw new Error('Native development requires an owned scope and loopback host.');
  const runtimeEnvironment = environment.MIZAR_ENVIRONMENT || 'development';
  if (!/^[a-z][a-z0-9-]*$/.test(runtimeEnvironment)) throw new Error('Invalid MIZAR_ENVIRONMENT.');
  let lock, reserved, compiler, stopConfig, stopped = false, stopPromise, latest, terminalError;
  const session = randomUUID(), waiters = new Set();
  const active = () => {
    if (stopped || signal?.aborted) throw Object.assign(new Error('Native development stopped.'), { code: 'MIZAR_PROCESS_CANCELLED' });
    if (terminalError) throw terminalError;
  };
  const failure = error => {
    if (stopped) return;
    terminalError = error;
    for (const waiter of waiters) waiter.reject(error);
    waiters.clear(); onError(error);
  };
  const stop = () => {
    if (stopPromise) return stopPromise;
    stopped = true; stopConfig?.();
    for (const waiter of waiters) waiter.reject(Object.assign(new Error('Native development stopped.'), { code: 'MIZAR_PROCESS_CANCELLED' }));
    waiters.clear();
    stopPromise = (async () => {
      await scope.stop();
      if (reserved) { await new Promise(done => reserved.close(done)); reserved = undefined; }
      lock?.release(); signal?.removeEventListener('abort', abort);
    })();
    return stopPromise;
  };
  const abort = () => { void stop().catch(onError); };
  const waitForSuccess = async () => {
    active(); if (latest?.ok) return latest;
    return new Promise((resolveNext, reject) => waiters.add({ resolve: resolveNext, reject }));
  };
  let port;
  const urlFor = (sequence, publicHost = host) => {
    if (publicHost !== '127.0.0.1' || !Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid native bundle URL.');
    return `http://${publicHost}:${port}/main.lynx.bundle?mizar_reload=${session}-${sequence}`;
  };
  const readBundle = async () => {
    active();
    const response = await fetch(`http://${host}:${port}/main.lynx.bundle`, {
      // Large development bundles can approach the 64 MiB budget. Keep a
      // bounded read deadline without treating normal local I/O as a failure.
      redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    });
    const limit = 64 * 1024 * 1024, declared = Number(response.headers.get('content-length'));
    if (!response.ok || !response.body || Number.isFinite(declared) && declared > limit) {
      await response.body?.cancel();
      throw Object.assign(new Error('Native development Bundle is unavailable or exceeds 64 MiB.'), { code: declared > limit ? 'MIZAR_BUNDLE_TOO_LARGE' : 'MIZAR_BUNDLE_NOT_READY' });
    }
    const reader = response.body.getReader(), chunks = []; let size = 0;
    try {
      while (true) {
        active(); const item = await reader.read(); if (item.done) break;
        size += item.value.byteLength;
        if (size > limit) throw Object.assign(new Error('Native development Bundle exceeds 64 MiB.'), { code: 'MIZAR_BUNDLE_TOO_LARGE' });
        chunks.push(item.value);
      }
      active(); if (!size) throw new Error('Native development Bundle is empty.');
      return Buffer.concat(chunks, size);
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  };
  const waitBundle = async () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      active();
      try { await readBundle(); return; }
      catch (error) { active(); if (error.code === 'MIZAR_BUNDLE_TOO_LARGE') throw error; }
      await delay(100, undefined, { signal });
    }
    throw new Error('Native development Bundle did not become ready.');
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    active(); lock = acquireBuildOutputLock(projectRoot, 'app', 'dev');
    reserved = reserveServer();
    await new Promise((done, reject) => {
      const cancelled = () => reject(Object.assign(new Error('Native development stopped.'), { code: 'MIZAR_PROCESS_CANCELLED' }));
      const cleanup = () => { signal?.removeEventListener('abort', cancelled); reserved?.removeListener('error', failed); };
      const failed = error => { cleanup(); reject(error); };
      signal?.addEventListener('abort', cancelled, { once: true });
      reserved.once('error', failed);
      reserved.listen(0, host, () => { cleanup(); done(); });
      if (signal?.aborted) cancelled();
    });
    active(); port = reserved.address().port;
    const env = { ...environment, NODE_ENV: 'development', MIZAR_ENVIRONMENT: runtimeEnvironment,
      MIZAR_BUILD_TARGET: 'app', MIZAR_NATIVE_RUN_SESSION: session, MIZAR_NATIVE_RUN_PORT: String(port), MIZAR_NATIVE_RUN_HOST: host };
    delete env.MIZAR_ANDROID_RUN_SESSION; delete env.MIZAR_ANDROID_RUN_PORT;
    await scope.run(process.execPath, [resolve(projectRoot, 'scripts/prepare-lynx.mjs')], { cwd: projectRoot, env });
    active(); await new Promise(done => reserved.close(done)); reserved = undefined;
    const feed = createCompileMessageParser(session, packet => {
      latest = packet;
      if (packet.ok) { for (const waiter of waiters) waiter.resolve(packet); waiters.clear(); }
      onCompiled(packet);
    });
    compiler = scope.spawn(process.execPath, [resolve(projectRoot, 'node_modules/@lynx-js/rspeedy/bin/rspeedy.js'), 'dev', '--config', 'lynx.config.ts'], { cwd: projectRoot, env, onStdout: feed });
    lock.setChildPid(compiler.child.pid);
    compiler.completion.then(result => {
      if (!stopped) failure(new Error(`Native page compiler exited (${result.code ?? result.signal ?? 'unknown'}).`));
    }).catch(failure);
    stopConfig = watchApplicationConfig(projectRoot, {
      regenerate: () => { active(); return scope.run(process.execPath, [resolve(projectRoot, 'scripts/prepare-lynx.mjs')], { cwd: projectRoot, env }); },
      onError: failure,
    });
    await waitForSuccess(); await waitBundle(); active();
    return { session, port, urlFor, readBundle, waitBundle, waitForSuccess, stop, get latest() { return latest; } };
  } catch (error) { await stop(); throw error; }
}
