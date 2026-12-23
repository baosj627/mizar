import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';

const execute = promisify(execFile);
const controls = /[\p{Cc}\p{Cf}]/u;
const uuid = /^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}$/;
const udid = /^(?:[A-Fa-f0-9]{8}-[A-Fa-f0-9]{16}|[A-Fa-f0-9]{40})$/;
export const validIOSDeviceId = value => typeof value === 'string' && (uuid.test(value) || udid.test(value));

export class IOSDeviceError extends Error {
  constructor(code, message, options) { super(message, options); this.name = 'IOSDeviceError'; this.code = code; }
}
const invalid = () => new IOSDeviceError('MIZAR_INVALID_IOS_DEVICE_OUTPUT', 'Xcode 返回的 iOS 设备清单无效。');
function text(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || value.length > 256 || controls.test(value)) throw invalid();
  return value;
}
function decode(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 4 * 1024 * 1024) throw invalid();
  try { return JSON.parse(value); } catch { throw invalid(); }
}
function validate(device) {
  if (!device || !validIOSDeviceId(device.id) || !['physical', 'simulator'].includes(device.kind)
    || !['ready', 'shutdown', 'unavailable'].includes(device.state)
    || !['usb', 'wireless', 'simulator', 'unknown'].includes(device.connection)) throw invalid();
  if (device.route !== undefined && !['native', 'prebuilt'].includes(device.route)) throw invalid();
  if (device.route === 'prebuilt') {
    // USB fallback devices have a real UDID, not a fabricated CoreDevice UUID.
    if (device.kind !== 'physical' || device.connection !== 'usb' || !udid.test(device.id)
      || device.coreDeviceId !== undefined || device.state === 'shutdown') throw invalid();
  } else if (device.kind === 'physical' && !uuid.test(device.coreDeviceId)) throw invalid();
  const name = text(device.name), model = text(device.model), reason = text(device.reason), runtime = text(device.runtime);
  return { ...device, name, model, reason, runtime, label: `${name || model || 'iOS 设备'} (${device.id})` };
}
function validated(devices) {
  if (!Array.isArray(devices) || devices.length > 512) throw invalid();
  const result = devices.map(validate);
  if (new Set(result.map(device => device.id)).size !== result.length) throw invalid();
  return result;
}

/** Read both current CoreDevice properties and the older Xcode JSON schema. */
export function parseIOSPhysicalDevices(json) {
  const document = decode(json);
  if (document?.info?.outcome !== 'success' || !Array.isArray(document?.result?.devices)) throw invalid();
  const devices = [];
  if (document.result.devices.length > 512) throw invalid();
  for (const raw of document.result.devices) {
    const hardware = raw.properties?.hardware ?? raw.hardwareProperties ?? {};
    if (hardware.reality !== 'physical' || !['iOS', 'iPadOS'].includes(hardware.platform)) continue;
    const connection = raw.properties?.connection ?? raw.connectionProperties ?? {};
    const state = raw.properties?.state ?? raw.deviceProperties ?? {};
    const oldState = raw.deviceProperties ?? {};
    const connected = ['connected', 'available'].includes(connection.state ?? connection.tunnelState);
    const paired = connection.pairingState === 'paired';
    const developerMode = state.developerModeStatus ?? oldState.developerModeStatus;
    const disabled = developerMode === 'disabled' || developerMode?.disabled !== undefined;
    const transport = connection.transportType ?? raw.connectionProperties?.transportType;
    devices.push({ id: hardware.udid, coreDeviceId: raw.identifier,
      name: text(state.name ?? oldState.name), model: text(hardware.marketingName), kind: 'physical',
      state: connected && paired && !disabled ? 'ready' : 'unavailable',
      reason: !paired ? '请先在 Xcode 完成配对和信任' : disabled ? '请在设备开启开发者模式' : !connected ? '设备未连接或不可用' : '',
      connection: transport === 'wired' || transport === 'usb' ? 'usb' : transport === 'wireless' || transport === 'wifi' || transport === 'network' ? 'wireless' : 'unknown' });
  }
  return validated(devices);
}

export function parseIOSSimulators(json) {
  const document = decode(json);
  if (!document?.devices || typeof document.devices !== 'object' || Array.isArray(document.devices)) throw invalid();
  const devices = [];
  for (const [runtime, items] of Object.entries(document.devices)) {
    if (!/^com\.apple\.CoreSimulator\.SimRuntime\.iOS-[\d-]+$/.test(runtime)) continue;
    if (!Array.isArray(items) || items.length > 512) throw invalid();
    for (const item of items) {
      if (!item.isAvailable) continue;
      const state = item.state === 'Booted' ? 'ready' : item.state === 'Shutdown' ? 'shutdown' : 'unavailable';
      devices.push({ id: item.udid, name: text(item.name), model: '', kind: 'simulator', connection: 'simulator',
        state, runtime: runtime.replace('com.apple.CoreSimulator.SimRuntime.iOS-', 'iOS ').replaceAll('-', '.'),
        reason: state === 'shutdown' ? '选择后仅启动此模拟器' : state === 'unavailable' ? '模拟器正在转换状态，请稍后重试' : '' });
    }
  }
  return validated(devices);
}

/** Resolve an existing Xcode entry point; no tool or account installation. */
export async function resolveXcrun({ environment = process.env, platform = process.platform, probeExecutable } = {}) {
  if (platform !== 'darwin') throw new IOSDeviceError('MIZAR_IOS_REQUIRES_MACOS', 'iOS 一键运行需要 macOS、完整 Xcode 和 CocoaPods。');
  const candidate = environment.MIZAR_XCRUN || '/usr/bin/xcrun';
  if (typeof candidate !== 'string' || !isAbsolute(candidate) || controls.test(candidate)) throw new IOSDeviceError('MIZAR_INVALID_XCRUN_PATH', 'MIZAR_XCRUN 必须是存在且可执行的完整路径。');
  const probe = probeExecutable || (async path => { try { if (!(await stat(path)).isFile()) return false; await access(path, constants.X_OK); return true; } catch { return false; } });
  if (!(await probe(candidate))) throw new IOSDeviceError('MIZAR_XCRUN_NOT_FOUND', '未找到 Xcode 的 xcrun，请安装完整 Xcode 并确认当前开发者目录。');
  return candidate;
}

/** Listing never boots, pairs, installs or reconnects a device. */
export async function discoverIOSDevices(xcrun, { run = execute } = {}) {
  const warnings = [], devices = [];
  const invoke = args => run(xcrun, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024, shell: false });
  const physical = await invoke(['devicectl', 'list', 'devices', '--json-output', '-', '--timeout', '10']).catch(() => undefined);
  if (physical) devices.push(...parseIOSPhysicalDevices(typeof physical === 'string' ? physical : physical.stdout));
  else warnings.push('无法读取真机清单：请使用包含 devicectl 的完整 Xcode，并确认设备配对和连接。');
  const simulated = await invoke(['simctl', 'list', 'devices', 'available', '--json']).catch(() => undefined);
  if (simulated) devices.push(...parseIOSSimulators(typeof simulated === 'string' ? simulated : simulated.stdout));
  else warnings.push('无法读取模拟器清单：请确认 Xcode 已安装 iOS 模拟器运行时。');
  if (!physical && !simulated) throw new IOSDeviceError('MIZAR_IOS_DISCOVERY_FAILED', '无法读取 iOS 设备清单，请检查完整 Xcode 和当前开发者目录。');
  return { devices: validated(devices), warnings };
}

const connections = { usb: 'USB', wireless: '无线连接', simulator: '模拟器', unknown: 'Xcode 设备连接' };
export function formatIOSDevices(devices) {
  const list = validated(devices);
  if (!list.length) return 'iOS 设备：未发现设备。请连接并信任 iPhone / iPad，或在 Xcode 安装 iOS 模拟器运行时。\n';
  return 'iOS 设备：\n' + list.map((item, index) => `  ${index + 1}. ${item.label}${item.model && !item.name.includes(item.model) ? ` · ${item.model}` : ''} · ${connections[item.connection]}${item.runtime ? ` / ${item.runtime}` : ''} · ${item.state === 'ready' ? item.route === 'prebuilt' ? '可运行（项目基座）' : '可运行' : item.reason || '不可用'}`).join('\n') + '\n';
}
const cancelled = () => new IOSDeviceError('MIZAR_DEVICE_SELECTION_CANCELLED', '已取消设备选择，未构建、安装或启动设备。');
export async function selectIOSDevice(devices, { deviceId, input = process.stdin, output = process.stdout,
  interactive = Boolean(input?.isTTY && output?.isTTY), signal } = {}) {
  const list = validated(devices); output.write(formatIOSDevices(list));
  const choose = item => {
    if (!item) throw new IOSDeviceError('MIZAR_IOS_DEVICE_NOT_FOUND', '选择的设备不在当前清单中。');
    if (item.state === 'unavailable') throw new IOSDeviceError('MIZAR_IOS_DEVICE_UNAVAILABLE', `设备不可运行：${item.reason || '请检查 Xcode 和设备连接'}。`);
    return item;
  };
  if (deviceId !== undefined) {
    if (!validIOSDeviceId(deviceId)) throw new IOSDeviceError('MIZAR_INVALID_IOS_DEVICE_ID', '--device 需要清单中的完整设备 ID，不能使用设备名称或别名。');
    return choose(list.find(item => item.id === deviceId));
  }
  if (!list.some(item => item.state !== 'unavailable')) throw new IOSDeviceError('MIZAR_NO_AVAILABLE_IOS_DEVICES', '没有可运行的 iOS 真机或可启动的模拟器。');
  if (!interactive) throw new IOSDeviceError('MIZAR_DEVICE_SELECTION_REQUIRED', '非交互终端请传入 --device <完整设备 ID>，不会自动选择设备。');
  if (signal?.aborted || input.readableEnded || input.destroyed) throw cancelled();
  return new Promise((resolve, reject) => {
    const reader = createInterface({ input, output, terminal: Boolean(input.isTTY && output.isTTY), crlfDelay: Infinity });
    let settled = false, completeLines = 0;
    const finish = (error, item) => {
      if (settled) return; settled = true;
      process.removeListener('SIGINT', interrupt); signal?.removeEventListener('abort', interrupt);
      input.removeListener('data', data); input.removeListener('error', interrupt);
      reader.removeAllListeners('line'); reader.removeAllListeners('close'); reader.removeAllListeners('SIGINT'); reader.close();
      error ? reject(error) : resolve(item);
    };
    const interrupt = () => finish(cancelled());
    const data = chunk => { const content = chunk.toString(); completeLines += (content.match(/\r\n|\r|\n/g) || []).length; if (content.includes('\x03')) interrupt(); };
    input.prependListener('data', data); input.once('error', interrupt);
    process.on('SIGINT', interrupt); signal?.addEventListener('abort', interrupt, { once: true });
    reader.once('SIGINT', interrupt); reader.once('close', interrupt);
    reader.once('line', value => {
      if (completeLines < 1) return interrupt();
      const choice = value.trim();
      if (!choice || /^(?:q|quit|cancel|exit)$/i.test(choice)) return interrupt();
      try { finish(null, choose(list.find(item => item.id === choice) || (/^[1-9]\d*$/.test(choice) ? list[Number(choice) - 1] : undefined))); }
      catch (error) { finish(error); }
    });
    output.write('选择设备序号或完整 ID（q 取消；选择未启动模拟器会启动该模拟器）：');
  });
}
