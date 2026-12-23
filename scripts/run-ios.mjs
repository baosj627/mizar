import { readFile, access, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveXcrun, discoverIOSDevices, selectIOSDevice, formatIOSDevices } from './ios-devices.mjs';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { createReloadQueue } from './android-run-protocol.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { startNativeDevSession } from './native-dev-session.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { reclaimNativeDevelopment } from './native-dev-recovery.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Mizar iOS 一键开发\n\n  pnpm dev:ios                       列出设备并选择，构建、安装、启动和监听\n  pnpm dev:ios --device <设备 ID>     指定唯一真机或模拟器（非交互终端必需）\n  pnpm dev:ios --profile explorer     使用 Explorer 调试基座\n  pnpm dev:ios --no-watch             运行 Debug App，不保持开发服务\n  pnpm devices:ios                   只列设备，不启动、构建或安装\n\n需要 macOS、完整 Xcode 和 CocoaPods。选择未启动模拟器仅启动该目标。真机需要已配对、开发者模式和项目已有开发签名；不会代办账号、签名或系统设置。\n代码保存后完整重载，Ctrl+C 不卸载、不清除数据、不关闭模拟器。真机通过 Xcode USB/无线传输开发包，不向局域网开放开发服务。\n`;

export function parseIOSRunArguments(args) {
  const options = { profile: 'app', watch: true, list: false, help: false, deviceId: undefined };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--') continue;
    if (flag === '--list') options.list = true;
    else if (flag === '--help' || flag === '-h') options.help = true;
    else if (flag === '--no-watch') options.watch = false;
    else if (flag === '--device' || flag === '--profile') {
      const value = args[++index]; if (!value || value.startsWith('-')) throw new Error(`${flag} 需要一个值。`);
      if (flag === '--device') options.deviceId = value;
      else if (['app', 'explorer'].includes(value)) options.profile = value;
      else throw new Error('--profile 只能是 app 或 explorer。');
    } else throw new Error(`未知参数：${flag}。运行 pnpm dev:ios --help 查看用法。`);
  }
  return options;
}

export function parseDeviceControlResult(stdout) {
  if (typeof stdout !== 'string' || Buffer.byteLength(stdout) > 4 * 1024 * 1024) throw new Error('Xcode 设备操作未返回有效结果。');
  let result; try { result = JSON.parse(stdout); } catch { throw new Error('Xcode 设备操作未返回有效 JSON 结果。'); }
  if (result?.info?.outcome !== 'success' || !result.result || typeof result.result !== 'object') throw new Error('Xcode 设备操作未确认成功，请检查设备信任、开发者模式和开发签名。');
  return result.result;
}

const cleanLaunchEnvironment = environment => {
  const result = { ...environment };
  for (const key of Object.keys(result)) if (key.startsWith('SIMCTL_CHILD_') || key.startsWith('DEVICECTL_CHILD_')) delete result[key];
  return result;
};

/** One explicit target, one owned compiler, no signing/account/device repair. */
export async function runIOS(options, { projectRoot = root, environment = process.env, input = process.stdin,
  output = process.stdout, errorOutput = process.stderr, spawnChild, signal, platform = process.platform,
  startSession = startNativeDevSession, selectDevice = selectIOSDevice, pollMs = 5000 } = {}) {
  if (options.help) { output.write(help); return; }
  environment = toolEnvironment(projectRoot, environment, { platform });
  const abort = new AbortController(), scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  let runLock, session, queue, timer, polling = false, staging, terminalError, launched = false, stopPromise;
  let settleStopped; const stopped = new Promise(done => { settleStopped = done; });
  const log = message => output.write(`[Mizar] ${message}\n`);
  const ensureActive = () => { if (abort.signal.aborted || scope.stopping) throw Object.assign(new Error('iOS 运行已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' }); };
  const stop = () => {
    if (stopPromise) return stopPromise;
    if (timer) clearInterval(timer);
    stopPromise = Promise.resolve().then(async () => {
      await scope.stop(); await queue?.stop(); await session?.stop();
      settleStopped();
    });
    return stopPromise;
  };
  const onAbort = () => { void stop().catch(error => { terminalError ??= error; settleStopped(); }); };
  const forwardAbort = () => abort.abort(signal?.reason);
  const fail = error => { if (!abort.signal.aborted) { terminalError = error; abort.abort(error); } };
  abort.signal.addEventListener('abort', onAbort, { once: true });
  signal?.addEventListener('abort', forwardAbort, { once: true });
  if (signal?.aborted) forwardAbort();
  try {
    const runtimeEnvironment = environment.MIZAR_ENVIRONMENT || 'development';
    if (!/^[a-z][a-z0-9-]*$/.test(runtimeEnvironment)) throw new Error('MIZAR_ENVIRONMENT 格式无效。');
    const xcrun = await resolveXcrun({ environment, platform }); ensureActive();
    const command = (args, settings = {}) => {
      ensureActive(); return scope.run(xcrun, args, { cwd: projectRoot, env: environment, timeoutMs: 15000, stream: false, ...settings });
    };
    const inventory = async () => discoverIOSDevices(xcrun, { run: (executable, args) => {
      ensureActive(); return scope.run(executable, args, { env: environment, timeoutMs: 15000, stream: false });
    } });
    const first = await inventory(); ensureActive();
    for (const warning of first.warnings) log(warning);
    if (options.list) { output.write(formatIOSDevices(first.devices)); return; }
    const selected = await selectDevice(first.devices, { deviceId: options.deviceId, input, output, signal: abort.signal }); ensureActive();
    await reclaimNativeDevelopment(projectRoot, 'ios-run', { signal: abort.signal, log }); ensureActive();
    runLock = acquireBuildOutputLock(projectRoot, 'ios-run', 'dev');
    const workspace = loadNativeWorkspace(projectRoot); ensureActive();
    const bundleId = getNativeProduct(workspace, 'ios', options.profile).bundleId;
    const physical = selected.kind === 'physical';
    const verifyDevice = async ({ allowShutdown = false } = {}) => {
      ensureActive(); const current = (await inventory()).devices.find(item => item.id === selected.id); ensureActive();
      if (!current || current.kind !== selected.kind || physical && current.coreDeviceId !== selected.coreDeviceId
        || current.state !== 'ready' && !(allowShutdown && current.kind === 'simulator' && current.state === 'shutdown')) {
        throw new Error('所选 iOS 设备已断开、不可用或连接身份改变。请重新运行选择设备；不会切换到其他设备。');
      }
      return current;
    };
    await verifyDevice({ allowShutdown: true });
    if (!physical && selected.state === 'shutdown') {
      log(`仅启动所选模拟器：${selected.label}。`);
      await command(['simctl', 'boot', selected.id]);
      await command(['simctl', 'bootstatus', selected.id, '-b'], { timeoutMs: 120000 });
      await verifyDevice();
    }
    log(`所选设备：${selected.label}。正在构建 ${options.profile} Debug 基座${physical ? '（使用项目已有开发签名）' : ''}…`);
    const nativeEnvironment = { ...environment, MIZAR_ENVIRONMENT: runtimeEnvironment, MIZAR_APP_PLATFORM: 'ios' };
    for (const key of ['MIZAR_ANDROID_RUN_SESSION', 'MIZAR_ANDROID_RUN_PORT', 'MIZAR_NATIVE_RUN_SESSION', 'MIZAR_NATIVE_RUN_PORT', 'MIZAR_NATIVE_RUN_HOST']) delete nativeEnvironment[key];
    const nativeArgs = [resolve(projectRoot, 'scripts/native.mjs'), 'build', 'ios', options.profile, '--device', selected.id, ...(physical ? ['--physical'] : [])];
    const native = scope.spawn(process.execPath, nativeArgs, { cwd: projectRoot, env: nativeEnvironment });
    runLock.setChildPid(native.child.pid);
    const built = await native.completion; ensureActive();
    if (built.error || built.code !== 0 || built.signal) {
      const error = new Error(physical ? 'iOS 真机构建失败。请检查 Xcode 原始日志及所选配置的开发签名；不会自动创建证书、修改团队或重新登录账号。' : 'iOS 模拟器构建失败，请检查 Xcode 原始构建日志。', { cause: built.error });
      throw error;
    }
    const app = resolve(projectRoot, `dist/native/${options.profile}/ios/debug/${options.profile === 'explorer' ? 'MizarExplorer' : 'Mizar'}.app`);
    await access(app); await verifyDevice();
    if (physical) parseDeviceControlResult((await command(['devicectl', 'device', 'install', 'app', '--device', selected.coreDeviceId,
      '--json-output', '-', '--timeout', '60', app], { timeoutMs: 65000 })).stdout);
    else await command(['simctl', 'install', selected.id, app], { timeoutMs: 65000 });
    ensureActive();

    const launch = async packet => {
      ensureActive(); await verifyDevice();
      const env = cleanLaunchEnvironment(environment), values = {};
      const current = () => !packet || session?.latest?.ok && session.latest.sequence === packet.sequence;
      if (packet) {
        if (!current()) return;
        await session.waitBundle(); ensureActive(); if (!current()) return;
        if (physical) {
          const bytes = await session.readBundle(); ensureActive(); if (!current()) return;
          if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 64 * 1024 * 1024) throw new Error('iOS 开发包无效或超过 64 MiB。');
          if (!staging) staging = await mkdtemp(join(tmpdir(), 'mizar-ios-run-'));
          ensureActive(); const name = `mizar-cli-${session.session}.lynx.bundle`;
          if (!/^mizar-cli-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.lynx\.bundle$/.test(name)) throw new Error('iOS 开发包会话无效。');
          const file = join(staging, name); await writeFile(file, bytes, { mode: 0o600 }); ensureActive(); if (!current()) return;
          await verifyDevice(); if (!current()) return;
          parseDeviceControlResult((await command(['devicectl', 'device', 'copy', 'to', '--device', selected.coreDeviceId,
            '--source', file, '--destination', `Library/Caches/${name}`, '--domain-type', 'appDataContainer',
            '--domain-identifier', bundleId, '--json-output', '-', '--timeout', '30'], { timeoutMs: 35000 })).stdout);
          ensureActive(); if (!current()) return;
          values.MIZAR_DEV_BUNDLE_FILE = name;
        } else env.SIMCTL_CHILD_MIZAR_DEV_BUNDLE_URL = session.urlFor(packet.sequence);
      }
      ensureActive(); if (!current()) return;
      if (physical) {
        const receipt = parseDeviceControlResult((await command(['devicectl', 'device', 'process', 'launch', '--device', selected.coreDeviceId,
          '--terminate-existing', '--environment-variables', JSON.stringify(values), '--json-output', '-', '--timeout', '30', bundleId], { env, timeoutMs: 35000 })).stdout);
        const pid = receipt.process?.processIdentifier ?? receipt.processIdentifier;
        if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Xcode 未确认所选 iOS 应用已启动。');
      } else {
        const receipt = await command(['simctl', 'launch', '--terminate-running-process', selected.id, bundleId], { env, timeoutMs: 35000 });
        const line = receipt.stdout.trim();
        if (!line.startsWith(`${bundleId}: `) || !/^[1-9]\d*$/.test(line.slice(bundleId.length + 2))) throw new Error('模拟器未确认所选 iOS 应用已启动。');
      }
      log(packet ? `iOS 已重新加载（第 ${packet.sequence} 次编译）。` : 'iOS 内置 Debug 包已启动。');
    };
    if (!options.watch) { await launch(); return; }
    let disconnected = false;
    const connected = async () => {
      try { await verifyDevice(); return true; }
      catch { ensureActive();
        if (!disconnected) log('所选 iOS 设备暂时断开，继续监听；手机可使用最后缓存页面，重连同一设备后自动同步。');
        disconnected = true; return false;
      }
    };
    queue = createReloadQueue({ reload: async packet => {
      if (!await connected()) return;
      try { await launch(packet); disconnected = false; }
      catch (error) { if (await connected()) throw error; }
    }, onError: error => { if (!abort.signal.aborted) log(`页面暂未重新加载：${error.message}；保留上一版，保存代码后重试。`); } });
    session = await startSession({ projectRoot, environment: nativeEnvironment, scope, signal: abort.signal,
      onCompiled: packet => {
        if (!packet.ok) queue.invalidate(packet.sequence);
        else if (launched) queue.request(packet);
      }, onError: fail });
    ensureActive();
    // A failing compile during HTTP readiness must not launch an older success.
    let initial;
    do { initial = await session.waitForSuccess(); await launch(initial); ensureActive(); }
    while (!session.latest?.ok || session.latest.sequence !== initial.sequence);
    launched = true;
    log(physical ? '正在监听源码，成功编译后通过所选 Xcode 设备连接复制开发包并完整重载。Ctrl+C 停止，不卸载或清除数据。' : '正在监听源码，成功编译后完整重载。Ctrl+C 停止，不卸载、清除数据或关闭模拟器。');
    ensureActive();
    timer = setInterval(() => {
      if (polling || abort.signal.aborted) return;
      polling = true;
      connected().then(online => {
        if (online && disconnected) {
          disconnected = false; log('同一 iOS 设备已重连，正在同步最新页面。');
          if (session.latest?.ok) queue.request(session.latest, { retry: true });
        }
      }).catch(error => { if (!abort.signal.aborted) fail(error); }).finally(() => { polling = false; });
    }, pollMs);
    await stopped; if (terminalError) throw terminalError;
  } finally {
    await stop();
    // Only this invocation's locally generated staging directory is removed.
    if (staging) await rm(staging, { recursive: true, force: true });
    runLock?.release(); signal?.removeEventListener('abort', forwardAbort); abort.signal.removeEventListener('abort', onAbort);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try { await runIOS(parseIOSRunArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted || error.code === 'MIZAR_DEVICE_SELECTION_CANCELLED' ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
