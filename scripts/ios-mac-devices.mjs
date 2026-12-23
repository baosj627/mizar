import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { IOSDeviceError, discoverIOSDevices, resolveXcrun as resolveXcode, validIOSDeviceId } from './ios-devices.mjs';
import { ensureIOSDeviceTools } from './ios-device-tools.mjs';
import { iosDeviceEnvironment, parseGoIOSDevices } from './run-ios-prebuilt.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const clean = value => String(value || '').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100);
const identifier = value => {
  if (!validIOSDeviceId(value)) throw new IOSDeviceError('MIZAR_INVALID_IOS_DEVICE_OUTPUT', 'iOS 设备清单包含无效设备 ID。');
  return value.toLowerCase();
};
const friendlyModel = value => ({ 'iPhone10,2': 'iPhone 8 Plus', 'iPhone10,5': 'iPhone 8 Plus',
  'iPhone10,1': 'iPhone 8', 'iPhone10,4': 'iPhone 8', 'iPhone10,3': 'iPhone X', 'iPhone10,6': 'iPhone X' }[value] || clean(value));
const labeled = device => ({ ...device, label: `${device.name || device.model || 'iOS 设备'}${device.model && device.model !== device.name ? ` · ${device.model}` : ''} (${device.id})` });

/** USBMux sees iOS 15/16 devices that CoreDevice omits. Never invent a CoreDevice ID. */
export function mergeMacIOSDevices(xcodeDevices, usbDevices) {
  if (!Array.isArray(xcodeDevices) || !Array.isArray(usbDevices) || xcodeDevices.length > 512 || usbDevices.length > 512) {
    throw new IOSDeviceError('MIZAR_INVALID_IOS_DEVICE_OUTPUT', 'iOS 设备清单无效。');
  }
  const native = new Map(), result = [], seen = new Set();
  for (const device of xcodeDevices) {
    const id = identifier(device.id);
    if (device.kind === 'physical' && (!native.has(id) || device.state === 'ready')) native.set(id, device);
  }
  for (const device of usbDevices) {
    const id = identifier(device.id);
    if (seen.has(id)) continue;
    if (!/^\d+(?:\.\d+){0,2}$/.test(device.version || '')) throw new IOSDeviceError('MIZAR_INVALID_IOS_DEVICE_OUTPUT', 'iPhone 系统版本无效。');
    seen.add(id);
    const core = native.get(id), model = friendlyModel(device.model), name = clean(device.name);
    if (core?.state === 'ready') {
      result.push(labeled({ ...core, name: core.name || name, model: core.model || model,
        connection: 'usb', runtime: core.runtime || `iOS ${device.version}`, route: 'native' }));
    } else {
      const available = Number(device.version.split('.')[0]) >= 15;
      // id 仅是忽略大小写的索引键，执行 USB 操作必须保留设备返回的原始标识。
      result.push(labeled({ id: device.id, name: name === device.model ? model : name, model, kind: 'physical', connection: 'usb',
        state: available ? 'ready' : 'unavailable', runtime: `iOS ${device.version}`,
        reason: available ? '' : '需要 iOS 15 或更新版本', route: 'prebuilt' }));
    }
  }
  for (const kind of ['physical', 'simulator']) {
    for (const device of xcodeDevices) {
      if (device.kind !== kind) continue;
      const id = identifier(device.id);
      if (seen.has(id)) continue;
      seen.add(id); result.push(labeled({ ...device, route: 'native' }));
    }
  }
  return result;
}

/** Read-only device inventory: no pairing, booting, installation, tunnel or launch. */
export async function discoverMacIOSDevices({ projectRoot = root, environment = process.env,
  platform = process.platform, arch = process.arch, signal, scope,
  output = process.stdout, errorOutput = process.stderr, ensureTools = ensureIOSDeviceTools,
  resolveXcrun = resolveXcode, discoverXcode = discoverIOSDevices } = {}) {
  if (platform !== 'darwin') throw new IOSDeviceError('MIZAR_IOS_REQUIRES_MACOS', '合并 Xcode 与 USB 手机清单需要 macOS。');
  const processes = scope || createOwnedProcessScope({ stdout: output, stderr: errorOutput });
  const env = iosDeviceEnvironment(environment);
  const active = () => signal?.throwIfAborted();
  const invoke = async (binary, args, timeoutMs = 15000) => {
    active();
    const result = await processes.run(binary, args, { cwd: projectRoot, env, signal, timeoutMs, stream: false });
    active();
    if (result.code !== undefined && result.code !== 0 || result.signal || result.error) throw new Error('iOS inventory command failed');
    return result;
  };
  try {
    active();
    const results = await Promise.allSettled([
      (async () => {
        const xcrun = await resolveXcrun({ environment, platform });
        active();
        return discoverXcode(xcrun, { run: (binary, args, options) => invoke(binary, args, options.timeout) });
      })(),
      (async () => {
        const binary = await ensureTools({ root: projectRoot, platform, arch, signal, output });
        const devices = parseGoIOSDevices((await invoke(binary, ['list', '--details'])).stdout);
        await Promise.all(devices.map(async device => {
          try {
            const raw = JSON.parse((await invoke(binary, ['devicename', `--udid=${device.id}`])).stdout).devicename;
            if (typeof raw === 'string' && clean(raw)) device.name = clean(raw);
          } catch { active(); /* Keep the actual product model if a locked phone cannot return its name. */ }
        }));
        return devices;
      })(),
    ]);
    active();
    const [xcode, usb] = results;
    if (xcode.status === 'rejected' && usb.status === 'rejected') {
      throw new IOSDeviceError('MIZAR_IOS_DISCOVERY_FAILED', '无法读取 Xcode 或 USB iPhone 设备清单，请检查 Xcode、USB 连接，并解锁手机确认信任。');
    }
    const warnings = xcode.status === 'fulfilled' ? [...(xcode.value.warnings || [])]
      : ['无法读取 Xcode 清单，仍可选择 USB 手机使用预编译基座。'];
    if (usb.status === 'rejected') warnings.push('无法读取 USB 手机清单，iOS 15/16 真机可能未显示；请检查连接工具、解锁手机并确认信任。');
    return { devices: mergeMacIOSDevices(xcode.status === 'fulfilled' ? xcode.value.devices : [],
      usb.status === 'fulfilled' ? usb.value : []), warnings };
  } finally { if (!scope) await processes.stop(); }
}
