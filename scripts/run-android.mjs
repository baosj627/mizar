import { readFile, access } from 'node:fs/promises';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveAdb, discoverAndroidDevices, selectAndroidDevice, formatAndroidDevices, parseAndroidDevices } from './android-devices.mjs';
import { refreshAndroidDeviceAfterBuild, requirePinnedAndroidDevice, createAndroidWatchConnection } from './android-device-reconnect.mjs';
import { acquireNativeDevelopmentLock } from './native-dev-recovery.mjs';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { watchApplicationConfig } from './watch-config.mjs';
import { createCompileMessageParser, createReloadQueue, parseReverseMappings, parseAndroidRunArguments, androidLaunchArguments } from './android-run-protocol.mjs';
import { androidStartReportsFailure, isAmbiguousAndroidStart, readAndroidApplicationPids, waitForAndroidLaunch } from './android-launch-ack.mjs';
import { inspectAndroidInstallation, installAndroidApk } from './android-install.mjs';
import { createAndroidReverseTunnel } from './android-reverse.mjs';
import { createAndroidBundleSnapshotServer, readAndroidCompilationSnapshot } from './android-bundle-snapshot.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { toolEnvironment } from './tool-paths.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Mizar Android 一键开发\n\n  pnpm dev:android                       列出设备并选择，再构建、安装、启动和监听\n  pnpm dev:android --device <设备 ID>     指定唯一设备（非交互终端必需）\n  pnpm dev:android --profile explorer     使用 Explorer 调试基座\n  pnpm dev:android --no-watch             构建、安装并启动 Debug App，不保持开发服务\n  pnpm devices:android                   只列设备，不构建或安装\n\nUSB、已连接的无线设备及已启动的模拟器均可选择。Ctrl+C 只停止本次服务和本次 Bundle 隧道，不卸载或清除数据。\n`;

/** Preserve bounded ADB diagnostics without allowing terminal escape/control injection. */
export function androidAdbFailure(error, phase) {
  if (error?.code === 'MIZAR_PROCESS_CANCELLED') return error;
  const readable = value => String(value || '')
    .replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim().slice(-2048);
  const details = [readable(error?.stderr), readable(error?.stdout)].filter(Boolean).join('\n');
  const status = Number.isInteger(error?.exitCode) ? `（退出码 ${error.exitCode}）` : '';
  const failure = new Error(`ADB ${phase}失败${status}${details ? `：\n${details}` : `：${readable(error?.message) || '未返回具体错误'}`}`, { cause: error });
  failure.code = error?.code || 'MIZAR_ADB_FAILED';
  failure.phase = phase;
  failure.exitCode = error?.exitCode;
  failure.exitSignal = error?.exitSignal;
  if (/no device with transport id|device (?:offline|not found)|device '[^'\r\n]+' not found|no devices\/emulators found/i.test(details)) {
    failure.code = 'MIZAR_ADB_CONNECTION_CHANGED';
    failure.message += '\n所选设备连接已失效，可能是 adb 服务重启或设备重连。请重新运行并选择设备；不会自动切换连接或重启 adb 服务。';
  }
  return failure;
}

export async function runAndroid(options, { projectRoot = root, environment = process.env, input = process.stdin,
  output = process.stdout, errorOutput = process.stderr, spawnChild, signal, pollMs = 5000 } = {}) {
  if (options.help) { output.write(help); return; }
  environment = toolEnvironment(projectRoot, environment);
  const abort = new AbortController();
  const forwardAbort = () => abort.abort(signal?.reason);
  signal?.addEventListener('abort', forwardAbort, { once: true });
  if (signal?.aborted) forwardAbort();
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  let runLock, outputLock, reserved, compiler, tunnel, snapshotServer, captureAbort, cleanupTarget, resolvedAdb, queue, stopConfig, timer, polling = false, stopping = false;
  const session = randomUUID();
  let settleStopped, rejectReady, resolveReady, latest, launched = false;
  const successfulWaiters = new Set();
  const stopped = new Promise(resolveStop => { settleStopped = resolveStop; });
  const firstCompilation = new Promise((resolveReadyPromise, rejectReadyPromise) => { resolveReady = resolveReadyPromise; rejectReady = rejectReadyPromise; });
  // A cancelled early stage must not create an unhandled promise rejection.
  firstCompilation.catch(() => {});
  let terminalError;
  const log = text => output.write(`[Mizar] ${text}\n`);
  const ensureActive = () => { if (stopping || abort.signal.aborted) throw Object.assign(new Error('Android 运行已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' }); };
  const fail = error => { if (!stopping) { terminalError = error; abort.abort(error); } };
  const stop = async () => {
    if (stopping) return stopped;
    stopping = true; stopConfig?.();
    if (!abort.signal.aborted) abort.abort();
    if (timer) clearInterval(timer);
    rejectReady(new Error('Android 运行已停止。'));
    for (const waiter of successfulWaiters) waiter.reject(new Error('Android 运行已停止。'));
    successfulWaiters.clear();
    await scope.stop('SIGTERM');
    await queue?.stop();
    await snapshotServer?.close();
    if (reserved) { await new Promise(resolveClose => reserved.close(resolveClose)); reserved = undefined; }
    settleStopped();
    return stopped;
  };
  const onAbort = () => { void stop().catch(error => { terminalError ??= error; settleStopped(); }); };
  abort.signal.addEventListener('abort', onAbort, { once: true });
  try {
    const runtimeEnvironment = environment.MIZAR_ENVIRONMENT || 'development';
    if (!/^[a-z][a-z0-9-]*$/.test(runtimeEnvironment)) throw new Error('MIZAR_ENVIRONMENT 格式无效。');
    const adb = resolvedAdb = await resolveAdb({ environment });
    ensureActive();
    const runAdb = async (args, { phase = '设备操作', ...extras } = {}) => {
      ensureActive();
      try { return await scope.run(adb, args, { cwd: projectRoot, env: environment, timeoutMs: 10000, stream: false, ...extras }); }
      catch (error) { ensureActive(); throw androidAdbFailure(error, phase); }
    };
    const inventory = await discoverAndroidDevices(adb, { run: (_command, args) => runAdb(args, { phase: '读取设备列表' }) });
    ensureActive();
    if (options.list) { output.write(formatAndroidDevices(inventory)); return; }
    let selected = await selectAndroidDevice(inventory, { deviceId: options.deviceId, input, output, signal: abort.signal });
    cleanupTarget = selected;
    if (abort.signal.aborted) throw new Error('Android 运行已取消。');
    // A prior command may acquire its lock while this terminal waits for device selection.
    const takeoverStartedAt = Date.now();
    runLock = await acquireNativeDevelopmentLock(projectRoot, 'android-run', { signal: abort.signal, log, startedAt: takeoverStartedAt });
    ensureActive();
    const workspace = JSON.parse(await readFile(resolve(projectRoot, 'mizar.workspace.json'), 'utf8'));
    ensureActive();
    const bundleId = getNativeProduct(workspace, 'android', options.profile).bundleId;
    androidLaunchArguments({ bundleId }); // Validate before any device mutation.
    let target = selected.transport === null ? ['-s', selected.id] : ['-t', selected.transport];
    const adbRun = (args, extras = {}) => runAdb([...target, ...args], extras);
    const verifyDevice = async () => {
      if (abort.signal.aborted) throw new Error('Android 运行已停止。');
      const result = await runAdb(['devices', '-l'], { phase: '核对所选设备连接' });
      requirePinnedAndroidDevice(selected, parseAndroidDevices(result.stdout));
    };
    log(`所选设备：${selected.label}。正在构建 ${options.profile} Debug 基座…`);
    const nativeEnvironment = { ...environment, MIZAR_ENVIRONMENT: runtimeEnvironment, MIZAR_APP_PLATFORM: 'android' };
    delete nativeEnvironment.MIZAR_ANDROID_RUN_SESSION; delete nativeEnvironment.MIZAR_ANDROID_RUN_PORT;
    delete nativeEnvironment.MIZAR_ANDROID_SNAPSHOT_PORT;
    delete nativeEnvironment.MIZAR_NATIVE_RUN_SESSION; delete nativeEnvironment.MIZAR_NATIVE_RUN_PORT; delete nativeEnvironment.MIZAR_NATIVE_RUN_HOST;
    await scope.run(process.execPath, [resolve(projectRoot, 'scripts/native.mjs'), 'build', 'android', options.profile], {
      cwd: projectRoot, env: nativeEnvironment,
    });
    ensureActive();
    const apk = resolve(projectRoot, `dist/native/${options.profile}/android/debug/app-${options.profile}-debug.apk`);
    await access(apk);
    // No selected-device command has run yet. A host build can outlive an ADB
    // server restart; refresh only the same, physically anchored USB connection.
    selected = await refreshAndroidDeviceAfterBuild(selected, {
      readDevices: async () => parseAndroidDevices((await runAdb(['devices', '-l'], { phase: '核对构建后的所选设备连接' })).stdout),
      signal: abort.signal, log,
    });
    cleanupTarget = selected;
    target = selected.transport === null ? ['-s', selected.id] : ['-t', selected.transport];
    ensureActive();
    log('正在核对手机中的调试包，相同安装包会跳过重复传输和安装…');
    const installation = await inspectAndroidInstallation({ apk, bundleId, adbRun, verifyDevice, signal: abort.signal });
    ensureActive(); await verifyDevice();
    if (installation.identical) log('手机中的 APK 与本次产物完全一致，跳过传输和安装。');
    else await installAndroidApk({ apk, bytes: installation.bytes, connection: selected.connection, adbRun, log });
    ensureActive();
    await verifyDevice();
    const launch = async packet => {
      await verifyDevice();
      if (tunnel && (!latest?.ok || latest.sequence !== packet.sequence || stopping)) return;
      const previousPids = await readAndroidApplicationPids(adbRun, bundleId);
      if (tunnel && (!latest?.ok || latest.sequence !== packet.sequence || stopping)) return;
      const args = androidLaunchArguments({ bundleId, ...(tunnel ? { devicePort: tunnel.remote, session, revision: packet.sequence } : {}) });
      let ambiguous;
      try {
        const result = await adbRun(args, { phase: '启动所选应用', timeoutMs: 30000 });
        if (androidStartReportsFailure(result.stdout + result.stderr)) throw androidAdbFailure(Object.assign(new Error('Android 启动命令报告错误。'), result), '启动所选应用');
      } catch (error) {
        if (!isAmbiguousAndroidStart(error, bundleId)) throw error;
        ambiguous = error;
      }
      try {
        await waitForAndroidLaunch({ adbRun, bundleId, previousPids,
          ...(tunnel ? { bundleURL: args.at(-1), session, revision: packet.sequence } : {}), signal: abort.signal });
      } catch (error) { if (ambiguous && !abort.signal.aborted) throw new Error(`${ambiguous.message}\n${error.message}`, { cause: error }); throw error; }
      if (ambiguous) log(tunnel ? '系统启动命令返回异常，但已核对新进程、前台页面和当前开发包首屏加载成功，继续开发。' : '系统启动命令返回异常，但已核对新的应用进程和所选前台页面。');
      log(tunnel ? `编译 #${packet.sequence} 已在所选设备重新加载。` : '应用已在所选设备启动。');
    };
    if (!options.watch) { await launch({ sequence: 1 }); return; }
    outputLock = await acquireNativeDevelopmentLock(projectRoot, 'android-run', { lockTarget: 'app', signal: abort.signal, log, startedAt: takeoverStartedAt });
    // The device only sees immutable, fully verified bytes. Its native HTTP
    // request must never wait on Rspeedy's next (potentially slow) compilation.
    snapshotServer = await createAndroidBundleSnapshotServer({ session, signal: abort.signal });
    await verifyDevice();
    tunnel = await createAndroidReverseTunnel({ adbRun, hostPort: snapshotServer.port });
    ensureActive();
    // Reserve an unused host port during preparation. Strict binding, not a
    // foreign listener or a process kill, resolves any later close/bind race.
    reserved = createServer();
    await new Promise((resolveListen, rejectListen) => {
      const cancel = () => rejectListen(new Error('Android 运行已停止。'));
      abort.signal.addEventListener('abort', cancel, { once: true });
      reserved.once('error', rejectListen);
      reserved.listen(0, '127.0.0.1', () => { abort.signal.removeEventListener('abort', cancel); resolveListen(); });
    });
    ensureActive();
    const port = reserved.address().port;
    const devEnvironment = { ...environment, NODE_ENV: 'development', MIZAR_ENVIRONMENT: runtimeEnvironment, MIZAR_BUILD_TARGET: 'app', MIZAR_APP_PLATFORM: 'android',
      MIZAR_ANDROID_RUN_SESSION: session, MIZAR_ANDROID_RUN_PORT: String(port), MIZAR_ANDROID_SNAPSHOT_PORT: String(tunnel.remote) };
    delete devEnvironment.MIZAR_NATIVE_RUN_SESSION; delete devEnvironment.MIZAR_NATIVE_RUN_PORT; delete devEnvironment.MIZAR_NATIVE_RUN_HOST;
    await scope.run(process.execPath, [resolve(projectRoot, 'scripts/prepare-lynx.mjs')], { cwd: projectRoot, env: devEnvironment });
    ensureActive();
    await new Promise(resolveClose => reserved.close(resolveClose)); reserved = undefined;
    const captureSnapshot = async packet => {
      const isCurrent = () => !stopping && latest?.ok && latest.sequence === packet.sequence;
      if (!isCurrent()) return false;
      const localAbort = captureAbort = new AbortController();
      const captureSignal = AbortSignal.any([abort.signal, localAbort.signal]);
      for (let attempt = 0; attempt < 40; attempt++) {
        ensureActive();
        if (!isCurrent()) return false;
        try {
          const snapshot = await readAndroidCompilationSnapshot({ origin: `http://127.0.0.1:${port}/`, packet, signal: captureSignal, isCurrent });
          if (!snapshot || !isCurrent()) return false;
          return await snapshotServer.publish(snapshot, { isCurrent });
        } catch (error) {
          ensureActive();
          if (!isCurrent()) return false;
          if (error.code === 'MIZAR_BUNDLE_TOO_LARGE') throw error;
          if (error.code === 'MIZAR_COMPILE_SNAPSHOT_CHANGED') { log(error.message); return false; }
        }
        try { await delay(100, undefined, { signal: captureSignal }); }
        catch (error) { ensureActive(); if (!isCurrent()) return false; throw error; }
      }
      throw new Error('开发 Bundle 尚未就绪；不会让手机加载一个未确认的开发地址。');
    };
    const observeConnection = createAndroidWatchConnection(selected);
    let disconnected = false, reconnectNeeded = false, connectionCheck;
    const markDisconnected = () => {
      if (!disconnected) log('所选设备已断开或通道暂不可用。继续监听代码，手机使用最后缓存页面；重连同一设备后自动恢复。Ctrl+C 结束。');
      disconnected = true;
    };
    const checkConnection = () => connectionCheck ||= (async () => {
      try {
        const devices = parseAndroidDevices((await runAdb(['devices', '-l'], { phase: '检查开发连接' })).stdout);
        const current = observeConnection(devices);
        if (!current) { markDisconnected(); return false; }
        const changed = current.transport !== selected.transport || current.usbPath !== selected.usbPath;
        selected = cleanupTarget = current;
        target = selected.transport === null ? ['-s', selected.id] : ['-t', selected.transport];
        const mappings = parseReverseMappings((await adbRun(['reverse', '--list'])).stdout);
        const existing = mappings.find(item => item.remote === tunnel.remote);
        if (existing && existing.local !== tunnel.local) { markDisconnected(); return false; }
        if (!existing) {
          await adbRun(['reverse', '--no-rebind', `tcp:${tunnel.remote}`, `tcp:${tunnel.local}`]);
          const confirmed = parseReverseMappings((await adbRun(['reverse', '--list'])).stdout);
          if (!confirmed.some(item => item.remote === tunnel.remote && item.local === tunnel.local)) { markDisconnected(); return false; }
        }
        const restored = disconnected || changed || !existing;
        disconnected = false;
        if (restored) {
          log('同一设备已重新连接，Bundle 通道已恢复，正在同步最新编译页面。');
          reconnectNeeded = true;
        }
        return true;
      } catch (error) { ensureActive(); markDisconnected(); return false; }
    })().finally(() => { connectionCheck = undefined; });
    const reload = async packet => {
      // Keep publishing valid snapshots even while the phone is disconnected.
      if (snapshotServer.revision !== packet.sequence && !await captureSnapshot(packet)) return;
      if (!await checkConnection()) return;
      try { await launch(packet); reconnectNeeded = false; }
      catch (error) {
        ensureActive();
        if (!await checkConnection()) return;
        throw error;
      }
    };
    queue = createReloadQueue({ reload, onError: error => {
      // A native load error must not terminate the compiler or erase last-good.
      if (!stopping) log(`页面暂未重新加载：${error.message}；保留上一版，修正后保存继续。`);
    } });
    const feed = createCompileMessageParser(session, packet => {
      latest = packet;
      captureAbort?.abort();
      if (!packet.ok) { queue.invalidate(packet.sequence); log('页面编译未通过，保留当前手机页面；修正错误后会继续。'); return; }
      resolveReady(packet);
      for (const waiter of successfulWaiters) waiter.resolve(packet);
      successfulWaiters.clear();
      if (launched) queue.request(packet);
    });
    compiler = scope.spawn(process.execPath, [resolve(projectRoot, 'node_modules/@lynx-js/rspeedy/bin/rspeedy.js'), 'dev', '--config', 'lynx.config.ts'], {
      cwd: projectRoot, env: devEnvironment, onStdout: feed,
    });
    outputLock.setChildPid(compiler.child.pid);
    compiler.completion.then(() => { if (!stopping) fail(new Error('Android 页面编译服务已退出。')); });
    stopConfig = watchApplicationConfig(projectRoot, {
      regenerate: () => scope.run(process.execPath, [resolve(projectRoot, 'scripts/prepare-lynx.mjs')], { cwd: projectRoot, env: devEnvironment }),
      onError: error => { if (!stopping) log(`配置未更新：${error.message}`); },
    });
    await firstCompilation; ensureActive();
    let attempted = 0;
    while (!launched) {
      ensureActive();
      if (!latest?.ok || latest.sequence <= attempted) {
        await new Promise((resolveNext, rejectNext) => successfulWaiters.add({ resolve: resolveNext, reject: rejectNext }));
        continue;
      }
      const launchPacket = latest; attempted = launchPacket.sequence;
      if (!await captureSnapshot(launchPacket)) continue;
      await launch(launchPacket); ensureActive();
      // launch itself fences a superseded successful/failed compiler packet.
      if (latest?.ok && latest.sequence === launchPacket.sequence) launched = true;
    }
    log('已就绪。保存页面后自动编译并重新加载（不保留页面内存状态）。Ctrl+C 停止本次服务。');
    log('修改原生插件或宿主后，请停止并重新运行此指令；业务接口不经过 Bundle 隧道。');
    timer = setInterval(() => {
      if (polling || stopping) return;
      polling = true; checkConnection().then(online => {
        if (online && reconnectNeeded && latest?.ok) { reconnectNeeded = false; queue.request(latest, { retry: true }); }
      }).catch(error => { if (!stopping) fail(error); }).finally(() => { polling = false; });
    }, pollMs);
    await stopped;
    if (terminalError) throw terminalError;
  } finally {
    // Cleanup uses its own short-lived scope only after all live commands
    // acknowledge exit. It never stops the app or touches other mappings.
    await stop();
    if (tunnel) {
      const cleanup = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
      try {
        const adb = resolvedAdb;
        const devices = await discoverAndroidDevices(adb, { run: (command, args) => cleanup.run(command, args, { env: environment, timeoutMs: 5000, stream: false }) });
        if (cleanupTarget) {
          requirePinnedAndroidDevice(cleanupTarget, devices);
          const target = cleanupTarget.transport === null ? ['-s', cleanupTarget.id] : ['-t', cleanupTarget.transport];
          const mapping = await cleanup.run(adb, [...target, 'reverse', '--list'], { env: environment, timeoutMs: 5000, stream: false });
          if (parseReverseMappings(mapping.stdout).some(item => item.remote === tunnel.remote && item.local === tunnel.local)) {
            await cleanup.run(adb, [...target, 'reverse', '--remove', `tcp:${tunnel.remote}`], { env: environment, timeoutMs: 5000, stream: false });
          }
        }
      } catch { log('设备不可达或端口映射已改变，未删除未知映射。'); }
      finally { await cleanup.stop(); }
    }
    outputLock?.release(); runLock?.release();
    signal?.removeEventListener('abort', forwardAbort); abort.signal.removeEventListener('abort', onAbort);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  // Terminal groups and package managers can both forward an interrupt. Keep
  // handlers until async cleanup is complete, including repeated Ctrl+C.
  process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try { await runAndroid(parseAndroidRunArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) {
    process.stderr.write(`[Mizar] ${error.message}\n`);
    process.exitCode = error.code === 'MIZAR_DEVICE_SELECTION_CANCELLED' || abort.signal.aborted ? 130 : 1;
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
