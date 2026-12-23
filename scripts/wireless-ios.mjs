import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { formatIOSDeviceError } from './ios-device-errors.mjs';
import { parseIOSPhysicalDevices, resolveXcrun } from './ios-devices.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { parseDeviceControlResult } from './run-ios.mjs';
import { toolEnvironment } from './tool-paths.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const execute = promisify(execFile);

async function deviceControl({ projectRoot = root, environment = process.env, platform = process.platform,
  run = execute, signal } = {}) {
  signal?.throwIfAborted();
  const env = toolEnvironment(projectRoot, environment, { platform });
  for (const key of Object.keys(env)) {
    if (/^(?:SIMCTL_CHILD_|DEVICECTL_CHILD_|MIZAR_DEV_)/i.test(key)) delete env[key];
  }
  const xcrun = await resolveXcrun({ environment: env, platform });
  return async (args, seconds, stage) => {
    signal?.throwIfAborted();
    try {
      // launch 的 bundle ID 后面是 App 参数，devicectl 自己的选项必须放在前面。
      const flags = ['--json-output', '-', '--timeout', String(seconds)];
      const command = stage === 'launch' || stage === 'install'
        ? [...args.slice(0, -1), ...flags, args.at(-1)] : [...args, ...flags];
      const { stdout } = await run(xcrun, ['devicectl', ...command], {
        cwd: projectRoot, env, signal, timeout: (seconds + 5) * 1000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, shell: false,
      });
      signal?.throwIfAborted();
      return stage ? parseDeviceControlResult(stdout) : stdout;
    } catch (error) {
      signal?.throwIfAborted();
      if (!stage) throw new Error('无法读取 Xcode 真机清单，请检查 devicectl 和设备配对。');
      // 不回显包含启动参数的命令，也不打印完整 JSON 回执。
      throw new Error(formatIOSDeviceError({ stderr: error.stderr, code: error.code,
        message: error.cmd ? undefined : error.message }, { stage }));
    }
  };
}

async function inventory(command, connection = 'wireless') {
  const json = await command(['list', 'devices'], 10);
  return parseIOSPhysicalDevices(json)
    .filter(row => row.state === 'ready' && row.connection === connection)
    .map(({ id, coreDeviceId, name, model }) => ({ id, coreDeviceId, name: name || model || 'iOS' }));
}

export async function discoverIOS(options = {}) {
  return inventory(await deviceControl(options));
}

// 与 native.mjs 约定：仅接受本次成功归档的签名真机 Debug 产物；拒绝旧包和模拟器包。
export async function signedApp(projectRoot, profile, bundleId, builtAfter, simulator = false) {
  const output = join(projectRoot, 'dist/native', profile, 'ios/debug');
  const artifact = profile === 'app' ? 'Mizar.app' : 'MizarExplorer.app';
  const app = join(output, artifact), receipt = join(output, 'build-info.json');
  const [directory, info] = await Promise.all([lstat(app), lstat(receipt)]);
  if (directory.isDirectory() && info.isFile() && info.size < 1024 * 1024 &&
      Number.isFinite(builtAfter) && info.mtimeMs >= builtAfter && directory.mtimeMs >= builtAfter) {
    const metadata = JSON.parse(await readFile(receipt, 'utf8'));
    if (metadata.platform === 'ios' && metadata.profile === profile && metadata.configuration === 'debug' &&
        metadata.bundleId === bundleId && metadata.artifact === artifact &&
        metadata.signing === (simulator ? 'simulator-local-adhoc' : 'configured-ios-signature')) return app;
  }
  throw new Error('未找到本轮对应产品的已签名 iOS 真机 Debug 基座，请检查 Xcode 签名并重新构建。');
}

/** 使用选定的 Xcode 通道。每台设备独立交接，始终核对 UDID 和 CoreDevice ID。 */
export async function deployIOS({ device, profile = 'app', install = true, builtAfter, bytes, session = randomUUID(),
  isCurrent = () => true, log = () => {}, projectRoot = root, signal, devtools = false, installOnly = false, ...options }) {
  const bundleId = getNativeProduct(loadNativeWorkspace(projectRoot), 'ios', profile).bundleId;
  const command = await deviceControl({ ...options, projectRoot, signal });
  const current = async () => {
    signal?.throwIfAborted();
    if (!isCurrent()) return false;
    if (!(await inventory(command, devtools ? device.connection : 'wireless'))
        .some(row => row.id === device.id && row.coreDeviceId === device.coreDeviceId)) {
      if (devtools) throw new Error('所选 iOS 设备连接或配对身份已改变，请刷新列表后重新选择。');
      throw new Error('所选 iOS 设备无线连接已断开或配对身份改变，请检查 Xcode 网络连接与开发者模式。');
    }
    return isCurrent();
  };
  const result = { installed: false, launched: false };
  const target = ['--device', device.coreDeviceId];
  const values = {};
  if (bytes !== undefined) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 64 * 1024 * 1024 ||
        typeof session !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(session)) {
      throw new Error('iOS 开发包无效、超过 64 MiB 或会话标识有误。');
    }
    values.MIZAR_DEV_BUNDLE_FILE = 'mizar-cli-' + session + '.lynx.bundle';
  }
  if (install) {
    const app = await signedApp(projectRoot, profile, bundleId, builtAfter);
    if (!await current()) return result;
    const receipt = await command(['device', 'install', 'app', ...target, app], 180, 'install');
    const installed = receipt.installedApplications;
    if ((devtools || installed !== undefined) && (!Array.isArray(installed) ||
        !installed.some(row => (row.bundleID ?? row.bundleIdentifier) === bundleId))) {
      throw new Error('Xcode 未确认所选 iOS 基座安装成功，请检查签名和描述文件是否覆盖所选设备。');
    }
    result.installed = true;
    log('Xcode 已确认安装 iOS 真机 Debug 基座。');
  }
  if (installOnly) return result;
  if (bytes !== undefined) {
    if (!await current()) return result;
    const staging = await mkdtemp(join(tmpdir(), 'mizar-ios-wireless-'));
    try {
      const name = values.MIZAR_DEV_BUNDLE_FILE;
      const source = join(staging, name);
      await writeFile(source, bytes, { mode: 0o600, signal });
      if (!isCurrent()) return result;
      await command(['device', 'copy', 'to', ...target, '--source', source, '--destination', 'Library/Caches/' + name,
        '--domain-type', 'appDataContainer', '--domain-identifier', bundleId], 60, 'handoff');
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
  if (!await current()) return result;
  const receipt = await command(['device', 'process', 'launch', ...target, '--terminate-existing',
    '--environment-variables', JSON.stringify(values), bundleId], 30, 'launch');
  const pid = receipt.process?.processIdentifier ?? receipt.processIdentifier;
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Xcode 未确认所选 iOS 基座已启动。');
  return { ...result, launched: true };
}
