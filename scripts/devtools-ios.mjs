import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { startIOSConnectionKeeper } from './ios-connection-keeper.mjs';
import { ensureIOSDeviceTools, probeAppleMobileDeviceService } from './ios-device-tools.mjs';
import { startIOSDeviceTunnel } from './ios-device-tunnel.mjs';
import { parseIOSSimulators, resolveXcrun } from './ios-devices.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { iosDeviceEnvironment, parseGoIOSDevices, readIOSPrebuiltPackage, runIOSPrebuilt } from './run-ios-prebuilt.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { deployIOS, signedApp } from './wireless-ios.mjs';
import { createIOSTarget } from './wireless-session.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const execute = promisify(execFile);
const quiet = { write() {} };
const cachedTools = async ({ signal }) => {
  try { return await ensureIOSDeviceTools({ root, cacheOnly: true, signal, output: quiet }); }
  catch { signal?.throwIfAborted(); throw new Error('请先准备本机 iOS USB 工具并重新选择设备。'); }
};
const product = profile => getNativeProduct(loadNativeWorkspace(root), 'ios', profile).bundleId;

// 既有固定 IPA 必须同时通过签名回执、有效期、产品和原生配置校验。
export async function matchingIPA(profile, signal) {
  const pkg = await readIOSPrebuiltPackage(root, profile);
  const { stdout } = await execute(process.execPath, [resolve(root, 'scripts/ios-dev-base-identity.mjs')], {
    cwd: root, env: { ...process.env, MIZAR_ENVIRONMENT: 'development', MIZAR_APP_PLATFORM: 'ios' },
    signal, timeout: 20000, shell: false,
  });
  const identity = JSON.parse(stdout);
  if (pkg.bundleId !== product(profile) || ['appId', 'moduleFingerprint', 'nativeFingerprint', 'environment']
    .some(key => pkg.identity[key] !== identity[key])) throw new Error('iOS 固定 IPA 与当前原生配置不匹配。');
  return pkg;
}

export async function simulator({ device, profile, signal, run = execute, environment = process.env,
  platform = process.platform, bundleId = product(profile) }) {
  const env = toolEnvironment(root, environment, { platform });
  for (const key of Object.keys(env)) if (/^(SIMCTL_CHILD_|DEVICECTL_CHILD_|MIZAR_DEV_)/i.test(key)) delete env[key];
  const xcrun = await resolveXcrun({ environment: env, platform });
  const invoke = async (args, timeout = 15000, values = {}) => {
    signal.throwIfAborted();
    const { stdout } = await run(xcrun, ['simctl', ...args], { signal, env: { ...env, ...values },
      shell: false, timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout.trim();
  };
  const verify = async allowShutdown => {
    const current = parseIOSSimulators(await invoke(['list', 'devices', 'available', '--json']))
      .find(item => item.id === device.id && item.runtime === device.runtime);
    if (current?.state === 'ready') return;
    if (allowShutdown && current?.state === 'shutdown') {
      await invoke(['boot', device.id]);
      await invoke(['bootstatus', device.id, '-b'], 120000);
      return verify(false);
    }
    throw new Error('所选 iOS 模拟器已不可用，不会切换到其他模拟器。');
  };
  return {
    boot: () => verify(true),
    async install(builtAfter) {
      const app = await signedApp(root, profile, bundleId, builtAfter, true);
      await verify(false);
      await invoke(['install', device.id, app], 120000);
    },
    async launch(port, session, sequence, isCurrent) {
      await verify(false);
      if (!isCurrent()) return;
      const line = await invoke(['launch', '--terminate-running-process', device.id, bundleId], 35000, {
        SIMCTL_CHILD_MIZAR_DEV_BUNDLE_URL: 'http://127.0.0.1:' + port + '/main.lynx.bundle?mizar_reload=' + session + '-' + sequence,
      });
      if (!line.startsWith(bundleId + ': ') || !/^[1-9]\d*$/.test(line.slice(bundleId.length + 2))) {
        throw new Error('模拟器未确认所选 iOS 基座已启动。');
      }
    },
  };
}

export async function installIOS(options) {
  const { device, profile, signal, builtAfter } = options;
  if (device.kind === 'simulator') return (await simulator(options)).install(builtAfter);
  if (device.route !== 'prebuilt') {
    const receipt = await deployIOS({ ...options, devtools: true, install: true, installOnly: true });
    if (!receipt.installed) throw new Error('未确认安装 iOS Debug 基座。');
    return;
  }
  const pkg = await matchingIPA(profile, signal);
  const result = await runIOSPrebuilt({ profile, device: device.id, noWatch: true }, {
    signal, output: quiet, errorOutput: quiet, tools: cachedTools,
    driver: async ({ platform }) => {
      if (platform === 'win32' && !await probeAppleMobileDeviceService()) throw new Error('请先检查 Windows 苹果 USB 驱动和服务。');
    },
    // 上层已获得并持有 ios-run 独占锁，不抢占已有会话，也不重复加锁。
    reclaimSession: async () => {},
    ...(options.lock ? { acquireLock: () => ({ release() {} }) } : {}),
    packageReader: async () => {
      const current = await readIOSPrebuiltPackage(root, profile);
      if (current.sha256 !== pkg.sha256) throw new Error('所选 IPA 在安装前已变化。');
      return current;
    },
  });
  if (!result.installed) throw new Error('未收到 iOS USB 安装确认。');
}

async function openUSB({ device, profile, signal, session, log }) {
  const pkg = await matchingIPA(profile, signal);
  const env = iosDeviceEnvironment(process.env);
  const binary = await cachedTools({ signal });
  const scope = createOwnedProcessScope({ stdout: quiet, stderr: quiet });
  const invoke = (args, timeoutMs = 20000) => scope.run(binary, args, { cwd: root, env, timeoutMs, signal, stream: false });
  let keeper, latest;
  return {
    async reload(packet) {
      const rows = parseGoIOSDevices((await invoke(['list', '--details'])).stdout);
      const selected = rows.find(row => row.id === device.id && row.available);
      if (!selected) throw new Error('所选 USB 手机已断开。');
      if (!packet.isCurrent()) return;
      latest = packet;
      if (keeper) {
        if (keeper.disconnected) throw new Error('已在手机端断开，请重新运行。');
        return keeper.pollNow();
      }
      keeper = await startIOSConnectionKeeper({ usbSession: session, bundleId: pkg.bundleId, projectRoot: root,
        deviceId: device.id, invoke, log, signal, expectedRevision: () => latest.sequence,
        bundleSource: { readBundle: async () => latest.bytes, identity: pkg.identity, profile,
          latest: () => ({ session, sequence: latest.sequence, ok: true }) },
        onState: state => {
          if (state.phase === 'ready') log('手机已确认页面 #' + state.revision + ' 就绪。');
          if (['mismatch', 'load-failed'].includes(state.phase)) log('页面加载失败，请检查基座身份和应用日志。');
        } });
      let tunnel;
      try {
        tunnel = await startIOSDeviceTunnel({ binary, device: selected, root, scope, env, signal, output: quiet });
        await invoke(['launch', pkg.bundleId, '--udid=' + device.id, ...tunnel.args]);
        log('USB 已交接页面包并发送启动命令。');
      } catch {
        signal.throwIfAborted();
        throw new Error('已交接页面包，无法自动启动，请手动打开对应 App。');
      } finally { await tunnel?.stop(); }
    },
    async stop() {
      keeper?.stopScheduling();
      try { await scope.stop(); } finally { await keeper?.drain(); }
    },
  };
}

export async function openIOS(options) {
  if (options.device.route === 'prebuilt') return openUSB(options);
  if (options.device.kind !== 'simulator') return createIOSTarget(options);
  const target = await simulator(options);
  return {
    async reload({ sequence, isCurrent }) {
      await target.launch(options.port, options.session, sequence, isCurrent);
      if (isCurrent()) options.log('模拟器已启动第 ' + sequence + ' 版。');
    },
    async stop() {},
  };
}
