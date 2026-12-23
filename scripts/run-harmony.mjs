import { access, readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSON5 from 'json5';
import { resolveHdc, discoverHarmonyDevices, selectHarmonyDevice, formatHarmonyDevices, safeHarmonyConnectKey } from './harmony-devices.mjs';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { createReloadQueue } from './android-run-protocol.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { workspaceDirectory } from './native-plan.mjs';
import { startNativeDevSession } from './native-dev-session.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import localSigning from './harmony-local-signing.cjs';
import { toolEnvironment } from './tool-paths.mjs';
import { reclaimNativeDevelopment } from './native-dev-recovery.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const help = `Mizar Harmony 一键开发\n\n  pnpm dev:harmony                         列出设备并选择，再构建、安装、启动和监听\n  pnpm dev:harmony --device <完整设备 ID>   指定唯一设备（非交互终端必需）\n  pnpm dev:harmony --profile explorer       使用 Explorer 调试基座\n  pnpm dev:harmony --no-watch               构建、安装并启动 Debug App，不保持开发服务\n  pnpm devices:harmony                     只列设备，不构建或安装\n\n支持已连接并授权的 USB、无线设备及已启动的模拟器。已确认的本机 DevEco 模拟器自动免签；真机或无法确认的设备需要配置调试签名。Ctrl+C 不卸载应用、不清除数据。\n`;

export function parseHarmonyRunArguments(args) {
  const options = { profile: 'app', watch: true, list: false, help: false, deviceId: undefined };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--') continue;
    if (flag === '--list') options.list = true;
    else if (flag === '--help' || flag === '-h') options.help = true;
    else if (flag === '--no-watch') options.watch = false;
    else if (flag === '--device' || flag === '--profile') {
      const value = args[++index]; if (!value || value.startsWith('-')) throw new Error(`${flag} 需要一个值。`);
      if (flag === '--device') { if (!safeHarmonyConnectKey(value)) throw new Error('Harmony 设备 ID 格式无效。'); options.deviceId = value; }
      else if (['app', 'explorer'].includes(value)) options.profile = value;
      else throw new Error('--profile 只能是 app 或 explorer。');
    } else throw new Error(`未知参数：${flag}。运行 pnpm dev:harmony --help 查看用法。`);
  }
  return options;
}

export function assertHarmonySigning(profileText, profile) {
  if (typeof profileText !== 'string' || Buffer.byteLength(profileText) > 1024 * 1024) throw new Error('Harmony 构建配置无效。');
  const config = JSON5.parse(profileText);
  const product = config?.app?.products?.find(item => item?.name === profile);
  const name = product?.signingConfig;
  if (typeof name !== 'string' || !name || !config?.app?.signingConfigs?.some(item => item?.name === name)) {
    const error = new Error(`Harmony ${profile} 尚未配置调试签名。请在 DevEco Studio 的 Project Structure → Signing Configs 为该产品配置签名，再重新运行；不会安装 unsigned HAP，也不会自动创建证书或修改账号。`);
    error.code = 'MIZAR_HARMONY_SIGNING_REQUIRED'; throw error;
  }
}

/** Inventory tokens are never sent back unless all selected key/ports/direction agree. */
export function parseHarmonyPortMappings(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) throw new Error('HDC 端口映射清单无效。');
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    // HDC aligns inventory columns with spaces (and some versions use tabs).
    // Accept horizontal separators, never infer an omitted device or direction.
    const match = line.trim().match(/^(\S+)[ \t]+tcp:(\d{1,5})[ \t]+tcp:(\d{1,5})[ \t]+\[(Reverse|Forward)\]$/);
    if (!match || !safeHarmonyConnectKey(match[1])) continue;
    const first = Number(match[2]), second = Number(match[3]);
    if (first < 1 || first > 65535 || second < 1 || second > 65535) continue;
    result.push({ id: match[1], first, second, direction: match[4] });
  }
  return result;
}

function validBundle(bundleId) {
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(bundleId)) throw new Error('Harmony 应用标识无效。');
}
export function harmonyLaunchArguments({ bundleId, devicePort, session, revision }) {
  validBundle(bundleId);
  let command = `aa start -a EntryAbility -b ${bundleId} -m entry`;
  if (devicePort !== undefined) {
    if (!Number.isInteger(devicePort) || devicePort < 1 || devicePort > 65535 || !sessionPattern.test(session) || !Number.isSafeInteger(revision) || revision < 1) throw new Error('Harmony 开发地址无效。');
    command += ` --ps mizar_dev_url http://127.0.0.1:${devicePort}/main.lynx.bundle?mizar_reload=${session}-${revision}`;
  }
  // HDC shell is a remote shell. Every dynamic field above uses a strict
  // allowlist; the complete command is one argument, as the SDK documents.
  return ['shell', command];
}

// 单机 USB 和多机无线运行都必须确认 HDC 回执；不能仅凭子进程退出码判断成功。
export async function installHarmonyPackage(hdcRun, hap, { emulator = false, stream = false } = {}) {
  const installed = await hdcRun(['install', '-r', hap], { timeoutMs: 180000, stream });
  if (/\[Fail\]|\berror\b|\bfailed\b/i.test(installed.stdout + installed.stderr) || !/install (?:bundle )?successfully/i.test(installed.stdout)) {
    const reason = emulator ? '请检查模拟器镜像、CPU 架构及已有安装包是否兼容。' : '请检查签名是否包含所选设备与产品标识。';
    throw new Error(`HDC 未确认安装成功。${reason}不会卸载、清除数据或自动授予权限。`);
  }
}

export async function launchHarmonyAbility(hdcRun, launch) {
  const args = harmonyLaunchArguments(launch);
  await hdcRun(['shell', `aa force-stop ${launch.bundleId}`], { timeoutMs: 30000 });
  // Once the owned app has stopped, always finish this previously approved
  // successful reload. A newer failed compile cannot leave the app stopped.
  const result = await hdcRun(args, { timeoutMs: 30000 });
  if (/\[Fail\]|\berror\b|\bfailed\b/i.test(result.stdout + result.stderr) || !/start ability successfully/i.test(result.stdout)) throw new Error('Harmony 未确认应用启动成功。请检查所选设备、签名、EntryAbility 与设备日志。');
}

export async function createHarmonyTunnel(hdcRun, { id, port, onCreated, chooseRemotePort = () => randomInt(32768, 61000) }) {
  const mappings = parseHarmonyPortMappings((await hdcRun(['fport', 'ls'])).stdout);
  const occupied = new Set(mappings.flatMap(item => [item.first, item.second]));
  let remote;
  for (let attempt = 0; attempt < 64; attempt++) {
    const candidate = chooseRemotePort();
    if (!Number.isInteger(candidate) || candidate < 1024 || candidate > 65535) throw new Error('Harmony 隧道端口无效。');
    if (!occupied.has(candidate) && candidate !== port) { remote = candidate; break; }
  }
  if (remote === undefined) throw new Error('无法分配独占 Harmony Bundle 隧道端口。');
  const allocated = await hdcRun(['rport', `tcp:${remote}`, `tcp:${port}`]);
  if (/\[Fail\]/i.test(allocated.stdout + allocated.stderr) || !/Forwardport result:\s*OK\.?/i.test(allocated.stdout)) throw new Error('HDC 未确认 Bundle 隧道创建成功。未覆盖、删除其他映射，请检查端口与连接后重试。');
  // Record only an acknowledged, newly-created candidate before checking
  // cancellation. Cleanup still requires the exact current Reverse mapping.
  onCreated({ id, first: remote, second: port, direction: 'Reverse' });
  const after = parseHarmonyPortMappings((await hdcRun(['fport', 'ls'])).stdout);
  const matches = after.filter(item => item.id === id && item.first === remote && item.second === port && item.direction === 'Reverse');
  if (matches.length !== 1) throw new Error('HDC 未返回本次独占 Bundle 反向隧道，未删除未知映射。');
  return matches[0];
}

// 本机 TCP 也可能是转发到真机的端口。只对系统明确确认的模拟器使用免签包。
export async function isLocalHarmonyEmulator(device, hdcRun) {
  if (device.kind !== 'emulator') return false;
  try {
    const result = await hdcRun(['shell', 'param get const.product.model'], { timeoutMs: 5000, stream: false });
    return !result.stderr.trim() && result.stdout.trim().toLowerCase() === 'emulator';
  } catch { return false; }
}

export async function preflightHarmonySigning(projectRoot, host, profile, environment, hdcRun) {
  let coversDevice;
  const dependencies = { environment, onDebugUdidCheck(check) { coversDevice = check; } };
  if (localSigning.hasDirectHarmonySigning(projectRoot, profile)) {
    localSigning.validateHarmonyLocalSigning(projectRoot, profile, dependencies);
  } else {
    const source = JSON5.parse(await readFile(resolve(host, 'build-profile.json5'), 'utf8'));
    const signingProfile = localSigning.mergeHarmonyLocalSigning(projectRoot, source, dependencies, profile);
    assertHarmonySigning(JSON.stringify(signingProfile), profile);
  }
  if (!coversDevice) return;
  // 仅接受所选设备明确返回的单个 UDID。旧系统不支持、输出含糊时仍由原安装流程校验。
  let result;
  try { result = await hdcRun(['shell', 'bm get -u'], { timeoutMs: 5000, stream: false }); }
  catch { return; }
  if (result.stderr.trim()) return;
  const id = /^(?:udid(?: of current device is)?\s*:\s*)?([a-f0-9]{64})$/i.exec(result.stdout.trim())?.[1];
  if (!id || /^0+$/.test(id)) return;
  if (!coversDevice(id)) {
    throw new Error('当前调试签名未覆盖所选鸿蒙设备，已停止构建。请将设备 UDID 加入调试设备列表，重新生成并配置所选产品的调试 Profile。若使用本机模拟器，请确认 hdc 能正确读取模拟器机型。');
  }
}

export async function runHarmony(options, { projectRoot = root, environment = process.env, input = process.stdin,
  output = process.stdout, errorOutput = process.stderr, spawnChild, signal, startDevSession = startNativeDevSession,
  chooseRemotePort = () => randomInt(32768, 61000), pollMs = 5000 } = {}) {
  if (options.help) { output.write(help); return; }
  environment = toolEnvironment(projectRoot, environment);
  const abort = new AbortController();
  const forwardAbort = () => abort.abort(signal?.reason); signal?.addEventListener('abort', forwardAbort, { once: true });
  if (signal?.aborted) forwardAbort();
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  let selected, hdc, runLock, dev, tunnel, createdTunnel, queue, timer, polling = false, stopping = false, stopWork, terminalError, launched = false;
  let settleStopped;
  const stopped = new Promise(resolveStop => { settleStopped = resolveStop; });
  const log = message => output.write(`[Mizar] ${message}\n`);
  const ensureActive = () => { if (stopping || abort.signal.aborted) throw Object.assign(new Error('Harmony 运行已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' }); };
  const fail = error => { if (!stopping) { terminalError = error; abort.abort(error); } };
  const stop = () => {
    if (stopWork) return stopWork;
    stopping = true; if (timer) clearInterval(timer);
    if (!abort.signal.aborted) abort.abort();
    stopWork = Promise.resolve().then(async () => {
      // The shared session releases its output lock only after all this scope's
      // compiler/configuration children physically acknowledge termination.
      await scope.stop(); await queue?.stop(); await dev?.stop(); settleStopped();
    });
    return stopWork;
  };
  const onAbort = () => { void stop().catch(error => { terminalError ??= error; settleStopped(); }); };
  abort.signal.addEventListener('abort', onAbort, { once: true });
  const list = runScope => discoverHarmonyDevices(hdc, { run: (command, args) => runScope.run(command, args, { env: environment, timeoutMs: 10000, stream: false }) });
  try {
    const runtimeEnvironment = environment.MIZAR_ENVIRONMENT || 'development';
    if (!/^[a-z][a-z0-9-]*$/.test(runtimeEnvironment)) throw new Error('MIZAR_ENVIRONMENT 格式无效。');
    hdc = await resolveHdc({ environment }); ensureActive();
    const inventory = await list(scope); ensureActive();
    if (options.list) { output.write(formatHarmonyDevices(inventory)); return; }
    selected = await selectHarmonyDevice(inventory, { deviceId: options.deviceId, input, output, signal: abort.signal }); ensureActive();
    await reclaimNativeDevelopment(projectRoot, 'harmony-run', { signal: abort.signal, log }); ensureActive();
    runLock = acquireBuildOutputLock(projectRoot, 'harmony-run', 'dev');
    const workspace = loadNativeWorkspace(projectRoot); ensureActive();
    const bundleId = getNativeProduct(workspace, 'harmony', options.profile).bundleId; validBundle(bundleId);
    const host = workspaceDirectory(projectRoot, workspace.hosts.harmony);
    const hdcRun = (args, extras = {}) => { ensureActive(); return scope.run(hdc, ['-t', selected.id, ...args], { cwd: projectRoot, env: environment, timeoutMs: 10000, stream: false, ...extras }); };
    const emulator = await isLocalHarmonyEmulator(selected, hdcRun);
    ensureActive();
    if (!emulator) await preflightHarmonySigning(projectRoot, host, options.profile, environment, hdcRun);
    ensureActive();
    const verifyDevice = async () => {
      ensureActive();
      const current = (await list(scope)).find(item => item.id === selected.id);
      if (!current || current.state !== 'Connected' || current.link !== selected.link) throw new Error('所选 Harmony 设备已断开、未授权或连接改变。请重新运行并选择设备；不会切换到其他设备。');
      ensureActive();
    };
    const nativeEnvironment = { ...environment, MIZAR_ENVIRONMENT: runtimeEnvironment, MIZAR_APP_PLATFORM: 'harmony' };
    for (const name of ['MIZAR_ANDROID_RUN_SESSION', 'MIZAR_ANDROID_RUN_PORT', 'MIZAR_NATIVE_RUN_SESSION', 'MIZAR_NATIVE_RUN_PORT', 'MIZAR_NATIVE_RUN_HOST']) delete nativeEnvironment[name];
    log(`所选设备：${selected.label}。正在构建 ${options.profile} Debug ${emulator ? '模拟器免签' : '签名'}基座…`);
    await scope.run(process.execPath, [resolve(projectRoot, 'scripts/native.mjs'), 'build', 'harmony', options.profile, emulator ? '--harmony-emulator' : '--signed'], { cwd: projectRoot, env: nativeEnvironment });
    ensureActive();
    const hap = resolve(projectRoot, `dist/native/${options.profile}/harmony/debug`, emulator ? 'emulator' : '.',
      `entry-${options.profile}-${emulator ? 'unsigned' : 'signed'}.hap`);
    try { await access(hap); } catch {
      throw new Error(emulator ? '未找到所选产品的模拟器免签 HAP。请检查构建日志。' : '未找到所选产品的 signed HAP。请检查 DevEco 调试签名与构建日志；不会回退安装 unsigned HAP。');
    }
    await verifyDevice();
    if (emulator && !await isLocalHarmonyEmulator(selected, hdcRun)) throw new Error('无法再次确认所选设备为本机模拟器，已停止安装免签 HAP。');
    log('正在安装到所选设备（保留数据，不自动卸载或授予权限）…');
    await installHarmonyPackage(hdcRun, hap, { emulator, stream: true }); ensureActive();
    const launch = async packet => {
      await verifyDevice();
      if (dev && (!dev.latest?.ok || dev.latest.sequence !== packet.sequence)) return;
      await launchHarmonyAbility(hdcRun, { bundleId, ...(dev ? { devicePort: tunnel.first, session: dev.session, revision: packet.sequence } : {}) });
      log(dev ? `编译 #${packet.sequence} 已在所选设备重新加载。` : '应用已在所选设备启动。');
    };
    if (!options.watch) { await launch({ sequence: 1 }); return; }
    let disconnected = false, connectionCheck;
    const connected = () => connectionCheck ||= (async () => {
      try {
        await verifyDevice();
        const mappings = parseHarmonyPortMappings((await hdcRun(['fport', 'ls'])).stdout);
        const existing = mappings.filter(item => item.id === selected.id && item.first === tunnel.first);
        if (existing.length && (existing.length !== 1 || existing[0].direction !== 'Reverse' || existing[0].second !== tunnel.second)) throw new Error('Bundle 隧道端口已被其他映射使用。');
        if (!existing.length) {
          const result = await hdcRun(['rport', `tcp:${tunnel.first}`, `tcp:${tunnel.second}`]);
          if (!/Forwardport result:\s*OK\.?/i.test(result.stdout)) throw new Error('Bundle 隧道尚未恢复。');
          const confirmed = parseHarmonyPortMappings((await hdcRun(['fport', 'ls'])).stdout);
          if (!confirmed.some(item => item.id === selected.id && item.first === tunnel.first && item.second === tunnel.second && item.direction === 'Reverse')) throw new Error('Bundle 隧道尚未确认。');
          disconnected = true;
        }
        return true;
      } catch { ensureActive();
        if (!disconnected) log('所选 Harmony 设备或 Bundle 通道暂时断开，继续监听；手机使用最后缓存页面，重连后自动同步。');
        disconnected = true; return false;
      }
    })().finally(() => { connectionCheck = undefined; });
    queue = createReloadQueue({ reload: async packet => {
      if (!await connected()) return;
      try { await dev.waitBundle(); await launch(packet); disconnected = false; }
      catch (error) { if (await connected()) throw error; }
    }, onError: error => { if (!stopping) log(`页面暂未重新加载：${error.message}；保留上一版，保存代码后重试。`); } });
    dev = await startDevSession({ projectRoot, environment: nativeEnvironment, scope, signal: abort.signal,
      onCompiled: packet => {
        if (!packet.ok) { queue.invalidate(packet.sequence); log('页面编译未通过，保留当前设备页面；修正后继续。'); }
        else if (launched) queue.request(packet);
      }, onError: fail }); ensureActive();
    await verifyDevice();
    tunnel = await createHarmonyTunnel(hdcRun, { id: selected.id, port: dev.port, chooseRemotePort,
      onCreated: created => { createdTunnel = created; } });
    ensureActive();
    const initial = dev.latest?.ok ? dev.latest : await dev.waitForSuccess(); ensureActive();
    await launch(initial); ensureActive(); launched = true;
    if (dev.latest.sequence > initial.sequence) queue.request(dev.latest);
    log('已就绪。保存页面后自动编译并重新加载（不保留页面内存状态）。Ctrl+C 停止本次服务。');
    log('原生插件或宿主修改后请重新运行；业务接口不经过 Bundle 隧道。');
    timer = setInterval(() => {
      if (polling || stopping) return; polling = true;
      connected().then(online => {
        if (online && disconnected) {
          disconnected = false; log('同一 Harmony 设备及 Bundle 通道已恢复，正在同步最新页面。');
          if (dev.latest?.ok) queue.request(dev.latest, { retry: true });
        }
      }).catch(error => { if (!stopping) fail(error); }).finally(() => { polling = false; });
    }, pollMs);
    await stopped; if (terminalError) throw terminalError;
  } finally {
    await stop();
    const ownedTunnel = tunnel || createdTunnel;
    if (ownedTunnel && selected) {
      const cleanup = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
      try {
        const current = (await list(cleanup)).find(item => item.id === selected.id);
        if (current?.state === 'Connected' && current.link === selected.link) {
          const result = await cleanup.run(hdc, ['-t', selected.id, 'fport', 'ls'], { env: environment, timeoutMs: 5000, stream: false });
          const matches = parseHarmonyPortMappings(result.stdout).filter(item => item.id === ownedTunnel.id && item.first === ownedTunnel.first && item.second === ownedTunnel.second);
          if (matches.length === 1 && matches[0].direction === 'Reverse') await cleanup.run(hdc, ['-t', selected.id, 'fport', 'rm', `tcp:${ownedTunnel.first}`, `tcp:${ownedTunnel.second}`], { env: environment, timeoutMs: 5000, stream: false });
        }
      } catch { log('设备不可达或映射已改变，未删除未知映射。'); }
      finally { await cleanup.stop(); }
    }
    runLock?.release(); signal?.removeEventListener('abort', forwardAbort); abort.signal.removeEventListener('abort', onAbort);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try { await runHarmony(parseHarmonyRunArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted || error.code === 'MIZAR_DEVICE_SELECTION_CANCELLED' ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
