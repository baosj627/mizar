import { execFile } from 'node:child_process';
import { isIPv4 } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { discoverHarmonyDevices, resolveHdc, safeHarmonyConnectKey } from './harmony-devices.mjs';
import { isLocalHarmonyEmulator, preflightHarmonySigning } from './run-harmony.mjs';
import { workspaceDirectory } from './native-plan.mjs';
import { createHarmonyTunnel, harmonyLaunchArguments, installHarmonyPackage, launchHarmonyAbility,
  parseHarmonyPortMappings } from './run-harmony.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { verifyHarmonyIdentity } from './verify-harmony-identity.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const runFile = promisify(execFile);

function networkKey(id) {
  if (typeof id !== 'string') return false;
  const match = /^([0-9.]+):([1-9]\d{0,4})$/.exec(id);
  if (!match || !isIPv4(match[1]) || Number(match[2]) > 65535) return false;
  const first = Number(match[1].split('.')[0]);
  return first > 0 && first !== 127 && first < 224;
}

async function client({ projectRoot = root, environment = process.env, run = runFile }) {
  const env = toolEnvironment(projectRoot, environment);
  const hdc = await resolveHdc({ environment: env });
  const command = (args, signal, timeout = 10000) => {
    signal?.throwIfAborted();
    return run(hdc, args, { env, signal, timeout, encoding: 'utf8', maxBuffer: 1024 * 1024, shell: false, windowsHide: true });
  };
  const all = signal => discoverHarmonyDevices(hdc, { run: (_, args) => command(args, signal) });
  const list = async signal => {
    const devices = await all(signal);
    return devices.filter(item => item.connection === 'wireless' && item.state === 'Connected' && networkKey(item.id))
      .map(({ id, name }) => ({ id, name: !name || name === 'localhost' ? 'HarmonyOS' : name }));
  };
  return { command, list, all, env };
}

// 仅连接显式提供的系统调试地址。不要切换 USB 模式、重启 HDC 或连接扫描到的陌生端口。
export async function discoverHarmony({ connect = [], signal, log = console.warn, ...tools } = {}) {
  if (!Array.isArray(connect) || !connect.every(networkKey)) throw new Error('Harmony 无线调试地址应为手机显示的 IPv4:端口。');
  const { command, list } = await client(tools);
  let devices = await list(signal);
  for (const id of new Set(connect)) {
    if (devices.some(item => item.id === id)) continue;
    log('正在连接 Harmony ' + id + '，首次连接请在手机上确认调试授权。');
    let failed = false;
    try {
      const result = await command(['tconn', id], signal, 30000);
      failed = /\[Fail\]|\bfailed\b/i.test(result.stdout + result.stderr);
    } catch {
      signal?.throwIfAborted();
      failed = true;
    }
    // tconn 成功不代表系统授权已完成；只有清单里明确标为 Connected 才能启动。
    for (let i = 0; ; i++) {
      devices = await list(signal);
      if (devices.some(item => item.id === id)) break;
      if (failed || i >= 10) {
        log('Harmony ' + id + ' 未连接，请核对端口并完成设备授权后重试。');
        break;
      }
      await delay(500, undefined, { signal });
    }
  }
  return devices;
}

// 每台手机独占一个 Reverse 端口，多个目标只共享电脑上的只读编译快照。
export async function createHarmonyTarget({ device, profile = 'app', install = true, signal, session, port, log = console.warn,
  devtools = false, installOnly = false,
  projectRoot = root, ...tools }) {
  const id = device?.id;
  if (devtools ? !safeHarmonyConnectKey(id) : !networkKey(id)) throw new Error('请选择已连接的 Harmony 无线设备。');
  if (!installOnly && !Number.isInteger(port)) throw new Error('Harmony 开发端口无效。');
  const workspace = loadNativeWorkspace(projectRoot);
  const bundleId = getNativeProduct(workspace, 'harmony', profile).bundleId;
  harmonyLaunchArguments({ bundleId, devicePort: port, session, revision: 1 });
  const { command, list, all, env } = await client({ projectRoot, ...tools });
  const target = (args, abort, timeout) => command(['-t', id, ...args], abort, timeout);
  const online = async abort => devtools
    ? (await all(abort)).some(item => item.id === id && item.state === 'Connected' &&
      item.connection === device.connection && item.kind === device.kind && item.name === device.name)
    : (await list(abort)).some(item => item.id === id);
  const verify = async () => {
    if (!await online(signal)) throw new Error('所选 Harmony 设备已断开或未授权，不会切换到其他设备。');
  };
  let tunnel, pending, stopping;
  const run = (args, { timeoutMs } = {}) => {
    if (stopping) throw new Error('Harmony 调试已停止。');
    signal?.throwIfAborted();
    // 创建隧道时等待有界回执，以便停止时仍能确认映射归属。
    return target(args, args[0] === 'rport' ? undefined : signal, timeoutMs);
  };
  if (install) {
    const emulator = devtools && device.kind === 'emulator';
    const hap = resolve(projectRoot, 'dist/native', profile, 'harmony/debug', emulator ? 'emulator' : '.',
      'entry-' + profile + (emulator ? '-unsigned.hap' : '-signed.hap'));
    verifyHarmonyIdentity(hap, bundleId, profile);
    if (devtools && !emulator) {
      await verify();
      await preflightHarmonySigning(projectRoot, workspaceDirectory(projectRoot, workspace.hosts.harmony), profile, env, run);
    }
    await verify();
    if (emulator && !await isLocalHarmonyEmulator(device, run)) throw new Error('无法确认本机模拟器，拒绝安装免签 HAP。');
    await installHarmonyPackage(run, hap, { emulator });
  } else await verify();
  async function mapped(abort) {
    const result = await target(['fport', 'ls'], abort, 5000);
    if (/\[Fail\]/i.test(result.stdout + result.stderr)) throw new Error('HDC 未能读取端口映射。');
    const matches = parseHarmonyPortMappings(result.stdout).filter(entry => entry.id === id && entry.first === tunnel.first);
    if (!matches.length) return false;
    if (matches.length !== 1 || matches[0].direction !== 'Reverse' || matches[0].second !== port) {
      throw new Error('Harmony 反向隧道映射已改变，未触碰其他映射。');
    }
    return true;
  }
  async function launch({ sequence, isCurrent }) {
    if (!isCurrent()) return;
    await verify();
    if (!tunnel || !await mapped(signal)) {
      tunnel = undefined;
      await createHarmonyTunnel(run, { id, port, onCreated: created => { tunnel = created; } });
    }
    if (!isCurrent()) return;
    await launchHarmonyAbility(run, { bundleId, devicePort: tunnel.first, session, revision: sequence });
    if (isCurrent()) log('HDC 已确认第 ' + sequence + ' 版启动命令成功。');
  }
  async function cleanup() {
    await pending?.catch(() => {});
    if (!tunnel) return;
    try {
      if (await online() && await mapped()) {
        const result = await target(['fport', 'rm', 'tcp:' + tunnel.first, 'tcp:' + port], undefined, 5000);
        if (/\[Fail\]/i.test(result.stdout + result.stderr)) log('Harmony ' + id + ' 未能清理本次反向隧道，请检查 hdc fport ls。');
      }
    } catch { log('Harmony ' + id + ' 设备不可达或映射已改变，未删除未知映射。'); }
  }
  return {
    async reload(packet) {
      if (pending || stopping) throw new Error('Harmony 调试正在刷新或已停止。');
      pending = launch(packet);
      try { await pending; } finally { pending = undefined; }
    },
    stop() { return stopping ??= cleanup(); },
  };
}
