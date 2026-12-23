import { execFile } from 'node:child_process';
import { bindIDEControl } from './devtools-control.mjs';
import { fstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AndroidDeviceError, discoverAndroidDevices, resolveAdb } from './android-devices.mjs';
import { emulatorArguments } from './android-emulator.mjs';
import { privateIPv4 } from './dev-ios-lan.mjs';
import { HarmonyDeviceError, discoverHarmonyDevices, resolveHdc } from './harmony-devices.mjs';
import { resolveToolPaths, toolEnvironment, toolFields } from './tool-paths.mjs';
import { deduplicateAndroidWireless, discoverAndroid, pairAndroid } from './wireless-android.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const execute = promisify(execFile);
const quiet = () => {};
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
const reasons = {
  offline: '设备离线，请重新连接', unauthorized: '请在手机上确认调试授权', authorizing: '等待调试授权',
  'no-permissions': '请检查主机 USB 权限', connecting: '连接中', bootloader: '引导模式', recovery: '恢复模式',
  sideload: '侧载模式', rescue: '救援模式', Ready: '等待完成调试握手', Offline: '设备离线，请重新连接',
  Unauthorized: '请在设备上确认调试授权', Unknown: '连接状态未知',
};

function describe(platform, raw, includeRaw) {
  const ready = platform === 'android' ? raw.state === 'device' : platform === 'harmony' ? raw.state === 'Connected'
    : raw.state === 'ready' || raw.state === 'shutdown'; // dev:ios 能直接启动选中的关机模拟器。
  const connection = raw.connection === 'emulator' ? 'simulator'
    : ['usb', 'wireless', 'simulator'].includes(raw.connection) ? raw.connection : 'other';
  const name = platform === 'android' ? raw.model.replaceAll('_', ' ') || 'Android'
    : platform === 'harmony' ? (raw.name && raw.name !== 'localhost' ? raw.name : 'HarmonyOS')
    : [raw.name || raw.model || 'iOS', raw.runtime].filter(Boolean).join(' · ');
  const reason = raw.reason || (ready ? '' : reasons[raw.state] || '设备不可用');
  return { platform, id: raw.id, name, connection, ready, reason,
    ...(raw.route ? { route: raw.route } : {}), ...(includeRaw ? { raw } : {}) };
}

async function androidList({ environment, run, signal }) {
  const adb = await resolveAdb({ environment });
  const devices = await discoverAndroidDevices(adb, { run });
  try {
    return { devices: await deduplicateAndroidWireless(devices, { signal,
      run: async args => (await run(adb, args)).stdout }) };
  } catch {
    signal?.throwIfAborted();
    return { devices, warnings: ['无法核对 ADB 无线设备别名，同一设备可能出现两次。'] };
  }
}

async function harmonyList({ environment, run }) {
  const hdc = await resolveHdc({ environment });
  return { devices: await discoverHarmonyDevices(hdc, { run }) };
}

async function iosList({ environment, run, platform, projectRoot, signal }) {
  if (platform !== 'darwin' && platform !== 'win32') return { devices: [] };
  const { ensureIOSDeviceTools, probeAppleMobileDeviceService } = await import('./ios-device-tools.mjs');
  const { discoverMacIOSDevices, mergeMacIOSDevices } = await import('./ios-mac-devices.mjs');
  // 只校验并复用当前项目的工具；刷新设备清单不下载工具、不安装驱动。
  let needsTool = false;
  const cachedTools = async options => {
    try { return await ensureIOSDeviceTools({ ...options, cacheOnly: true, signal, output: quiet }); }
    catch (error) { needsTool = true; throw error; }
  };
  const prepareHint = 'iOS USB 工具未就绪，请先准备 iOS 连接工具（prepare-ios）。';
  if (platform === 'darwin') {
    const result = await discoverMacIOSDevices({ projectRoot, environment, signal, ensureTools: cachedTools });
    if (needsTool) result.warnings.push(prepareHint);
    return result;
  }
  const [binary, service] = await Promise.all([
    cachedTools({ root: projectRoot }).catch(() => undefined),
    probeAppleMobileDeviceService(),
  ]);
  const warnings = [];
  if (!binary) warnings.push(prepareHint);
  if (!service) warnings.push('请在 Windows 上安装或启动 Apple Mobile Device 服务后重试。');
  if (warnings.length) return { devices: [], warnings };
  const { iosDeviceEnvironment, parseGoIOSDevices } = await import('./run-ios-prebuilt.mjs');
  const { stdout } = await run(binary, ['list', '--details'], { env: iosDeviceEnvironment(environment) });
  return { devices: mergeMacIOSDevices([], parseGoIOSDevices(stdout)) };
}

async function avdList({ environment, run, platform }) {
  if (!environment.ANDROID_HOME) return [];
  const emulator = join(environment.ANDROID_HOME, 'emulator', platform === 'win32' ? 'emulator.exe' : 'emulator');
  const { stdout } = await run(emulator, emulatorArguments(['--list']));
  return [...new Set(stdout.split(/\r?\n/).filter(name => {
    try { return emulatorArguments([name])[0] === '-avd'; } catch { return false; }
  }))];
}

const readers = { android: androidList, ios: iosList, harmony: harmonyList, avds: avdList };
const unavailable = {
  android: '无法读取 Android 设备，请检查 SDK Platform-Tools。',
  ios: '无法读取 iOS 设备，请检查本机连接工具、USB 连接和手机信任状态。',
  harmony: '无法读取 HarmonyOS 设备，请检查 HDC。',
  avds: '无法读取 Android 虚拟设备，请检查 Android Emulator。',
};

// 原始设备身份只传给同进程的运行器；IDE 收到的是独立的展示数据。
export async function listDevices({ signal, includeRaw = false, projectRoot = root, environment = process.env,
  platform = process.platform, sources = readers } = {}) {
  signal?.throwIfAborted();
  const env = toolEnvironment(projectRoot, environment, { platform });
  const run = (binary, args, options) => execute(binary, args, {
    cwd: projectRoot, env, timeout: 10000, maxBuffer: 1024 * 1024, windowsHide: true, ...options, signal, shell: false,
  });
  const keys = Object.keys(sources);
  const results = await Promise.allSettled(keys.map(async key => sources[key]({
    projectRoot, environment: env, run, signal, platform,
  })));
  signal?.throwIfAborted();
  const inventory = { devices: [], warnings: [], avds: [] };
  results.forEach((result, i) => {
    const key = keys[i];
    if (result.status === 'rejected') {
      const error = result.reason;
      if (key === 'avds' && error?.code === 'ENOENT') return; // 仅安装真机工具也可正常开发。
      inventory.warnings.push(error instanceof AndroidDeviceError || error instanceof HarmonyDeviceError
        ? error.message : unavailable[key]);
    } else if (key === 'avds') {
      inventory.avds = result.value;
    } else {
      inventory.devices.push(...result.value.devices.map(device => describe(key, device, includeRaw)));
      inventory.warnings.push(...(result.value.warnings || []));
    }
  });
  return inventory;
}

const connections = {
  android: discoverAndroid,
  harmony: async options => (await import('./wireless-harmony.mjs')).discoverHarmony(options),
};

// 只投影工具路径与来源，绝不序列化完整环境、账户或签名配置。
export function devtoolsPaths(options) {
  const resolved = resolveToolPaths({ root, discoverWechatWindows: true, ...options });
  const tools = {};
  for (const key of toolFields) {
    if (!Object.hasOwn(resolved, key)) continue;
    const { path, source, explicit } = resolved[key];
    tools[key] = { path, source, explicit };
  }
  return { tools };
}

// 独立的用户动作。仅复用固定官方版本及归档、可执行文件两层校验，不启动或安装 Apple 服务。
async function prepareIOS({ signal, host = process.platform, arch = process.arch, prepareTools }) {
  const windows = host === 'win32' && arch === 'x64';
  if (!windows && !(host === 'darwin' && ['arm64', 'x64'].includes(arch))) {
    throw new Error('iOS USB 工具仅支持 Windows x64 和 macOS arm64/x64。');
  }
  const { ensureIOSDeviceTools, iosDeviceToolsManifest: manifest } = await import('./ios-device-tools.mjs');
  const asset = manifest.assets[windows ? 'win32-x64' : 'darwin-universal'];
  const release = 'https://github.com/danielpaulus/go-ios/releases/download/v' + manifest.version;
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version) || asset?.url !== release + (windows ? '/go-ios-win.zip' : '/go-ios-mac.zip')
      || asset.binary !== (windows ? 'ios.exe' : 'ios') || !/^[a-f0-9]{64}$/.test(asset.archiveSha256)
      || !/^[a-f0-9]{64}$/.test(asset.binarySha256)) throw new Error('项目 iOS USB 工具清单无效，已停止准备。');
  try {
    await (prepareTools ?? ensureIOSDeviceTools)({ root, platform: host, arch, signal, output: quiet });
  } catch {
    signal?.throwIfAborted();
    throw new Error('准备 iOS USB 工具失败，请检查网络、项目缓存和工具校验结果。');
  }
  return { message: 'iOS USB 连接工具 go-ios ' + manifest.version + ' 已校验就绪，未安装驱动。' };
}

export async function runDeviceCommand(args, { signal, pair = pairAndroid, connect = connections, presentQR,
  host, arch, prepareTools } = {}) {
  signal?.throwIfAborted();
  const [action, platform, endpoint] = args;
  if (action === 'list' && args.length === 1) return listDevices({ signal });
  if (action === 'tools' && args.length === 1) return devtoolsPaths();
  if (action === 'prepare-ios' && args.length === 1) return prepareIOS({ signal, host, arch, prepareTools });
  if (action === 'pair' && args.length === 1) {
    if (!presentQR) {
      const pipe = fstatSync(process.stdout.fd);
      if (!pipe.isFIFO() && !pipe.isSocket()) throw new Error('系统配对码只允许通过 IDE 进程管道显示。');
      presentQR = qr => send({ qr });
    }
    await pair({ signal, presentQR });
    return { message: 'Android 系统配对成功，设备已上线。' };
  }
  if (action === 'connect' && args.length === 3 && ['android', 'harmony'].includes(platform)) {
    const match = /^([\d.]+):([1-9]\d{0,4})$/.exec(endpoint);
    if (!match || !privateIPv4(match[1]) || match[1] === '127.0.0.1' || Number(match[2]) > 65535) {
      throw new Error('请填写手机无线调试页的局域网 IPv4:连接端口。');
    }
    const devices = await connect[platform]({ connect: [endpoint], signal, log: quiet });
    if (!devices.some(item => item.id === endpoint)) {
      throw new Error('指定的设备未上线，请核对连接端口并在手机上完成授权。');
    }
    return { message: '无线设备已连接。' };
  }
  throw new Error('用法：list | tools | prepare-ios | pair | connect android|harmony IPv4:端口');
}

// IDE 用 130 关闭已过期的扫码窗口，不能让闲置二维码覆盖另一台设备已上线的状态。
// 只有未发现本次扫码服务且当前确有无线设备在线才按取消处理，绝不返回配对成功。
export async function deviceExitCode(error, { signal, environment = process.env, discover = discoverAndroid } = {}) {
  if (signal?.aborted) return 130;
  if (environment.MIZAR_IDE_CONTROL === '1' && error.code === 'MIZAR_ANDROID_QR_EXPIRED') {
    try {
      if ((await discover({ signal })).length) return 130;
    } catch { /* 清单不可用，保留超时错误。 */ }
  }
  return signal?.aborted ? 130 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  const releaseControl = bindIDEControl(stop);
  process.stdout.on('error', stop);
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(name, stop);
  try {
    send(await runDeviceCommand(process.argv.slice(2), { signal: abort.signal }));
  } catch (error) {
    // 系统工具错误可能包含原始命令、stdout、stderr；不向 IDE 转发这些内容。
    if (!abort.signal.aborted) process.stderr.write((error.cmd ? '系统设备命令执行失败。' : error.message) + '\n');
    process.exitCode = await deviceExitCode(error, { signal: abort.signal });
  } finally {
    releaseControl();
  }
}
