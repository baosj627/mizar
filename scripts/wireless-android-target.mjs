import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAdb, parseAndroidDevices } from './android-devices.mjs';
import { requirePinnedAndroidDevice } from './android-device-reconnect.mjs';
import { androidAdbFailure } from './run-android.mjs';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { androidLaunchArguments, parseReverseMappings } from './android-run-protocol.mjs';
import { androidStartReportsFailure, isAmbiguousAndroidStart, readAndroidApplicationPids, waitForAndroidLaunch } from './android-launch-ack.mjs';
import { inspectAndroidInstallation, installAndroidApk } from './android-install.mjs';
import { createAndroidReverseTunnel } from './android-reverse.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { toolEnvironment } from './tool-paths.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

// 固定所选传输；即便同一台手机也不自动改走 USB 或另一条新连接。
export async function createAndroidTarget({ device, profile, install, signal, session, port, log, devtools = false, force = false }) {
  if ((!devtools && device.connection !== 'wireless') || device.state !== 'device') throw new Error('请选择在线的 ADB 设备。');
  const env = toolEnvironment(root);
  const adb = await resolveAdb({ environment: env });
  const workspace = devtools ? loadNativeWorkspace(root) : JSON.parse(await readFile(resolve(root, 'mizar.workspace.json'), 'utf8'));
  const { bundleId } = getNativeProduct(workspace, 'android', profile);
  androidLaunchArguments({ bundleId });
  const target = device.transport == null ? ['-s', device.id] : ['-t', device.transport];
  const scope = createOwnedProcessScope();
  let tunnel;
  const run = async (args, { phase = '设备操作', ...options } = {}) => {
    signal.throwIfAborted();
    try { return await scope.run(adb, args, { cwd: root, env, timeoutMs: 10000, stream: false, signal, ...options,
      ...(devtools ? { stream: false } : {}) }); }
    catch (error) { throw androidAdbFailure(error, phase); }
  };
  const verifyDevice = async () => requirePinnedAndroidDevice(device, parseAndroidDevices((await run(['devices', '-l'])).stdout));
  const adbRun = (args, options) => run([...target, ...args], options);
  const owns = result => parseReverseMappings(result.stdout).some(m => m.remote === tunnel.remote && m.local === tunnel.local);
  try {
    await verifyDevice();
    if (install) {
      const apk = resolve(root, 'dist/native', profile, 'android/debug', 'app-' + profile + '-debug.apk');
      const info = await inspectAndroidInstallation({ apk, bundleId, adbRun, verifyDevice, signal });
      await verifyDevice();
      if (force || !info.identical) await installAndroidApk({ apk, bytes: info.bytes, connection: device.connection, adbRun, log });
      else log('当前基座一致，跳过安装。');
    }
  } catch (error) { await scope.stop(); throw error; }

  return {
    async reload({ sequence, isCurrent }) {
      await verifyDevice();
      if (!isCurrent()) return;
      if (!tunnel || !owns(await adbRun(['reverse', '--list']))) {
        tunnel = await createAndroidReverseTunnel({ adbRun, hostPort: port });
      }
      const previousPids = await readAndroidApplicationPids(adbRun, bundleId);
      if (!isCurrent()) return;
      const args = androidLaunchArguments({ bundleId, devicePort: tunnel.remote, session, revision: sequence });
      try {
        const result = await adbRun(args, { phase: '启动调试基座', timeoutMs: 30000 });
        if (androidStartReportsFailure(result.stdout + result.stderr)) throw androidAdbFailure(result, '启动调试基座');
      } catch (error) { if (!isAmbiguousAndroidStart(error, bundleId)) throw error; }
      await waitForAndroidLaunch({ adbRun, bundleId, previousPids, bundleURL: args.at(-1), session, revision: sequence, signal });
      if (isCurrent()) log('已确认第 ' + sequence + ' 版首屏加载。');
    },
    async stop() {
      try {
        if (!tunnel) return;
        // signal 已取消；只移除仍属于同一条连接且两端端口均匹配的映射。
        const clean = args => scope.run(adb, args, { env, timeoutMs: 5000, stream: false });
        requirePinnedAndroidDevice(device, parseAndroidDevices((await clean(['devices', '-l'])).stdout));
        if (owns(await clean([...target, 'reverse', '--list']))) {
          await clean([...target, 'reverse', '--remove', 'tcp:' + tunnel.remote]);
        }
      } catch { log('设备已断开或映射已变更，未删除未知映射。'); }
      finally { await scope.stop(); }
    },
  };
}
