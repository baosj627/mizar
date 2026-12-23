import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';

const runFile = promisify(execFile);
const deviceStates = new Set(['device', 'offline', 'unauthorized', 'authorizing', 'bootloader', 'recovery', 'sideload', 'connecting', 'rescue', 'no-permissions']);
const connectionKinds = new Set(['usb', 'wireless', 'emulator', 'unknown']);
const forbiddenDisplay = /[\p{Cc}\p{Cf}]/u;
const invalidOutputControl = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

export class AndroidDeviceError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'AndroidDeviceError';
    this.code = code;
  }
}

function safeSerial(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 256
    && /^[A-Za-z0-9\[][A-Za-z0-9._:\[\]%-]*$/.test(value);
}

function permissionPlaceholder(value, state) {
  return state === 'no-permissions' && typeof value === 'string' && /^\?{1,256}$/.test(value);
}

function inferConnection(id, hasUsb = false) {
  if (id.startsWith('emulator-')) return 'emulator';
  if (hasUsb) return 'usb';
  if (/\._adb-tls-connect\._tcp\.?$/.test(id)
    || /^\[[A-Za-z0-9._:%-]+\]:\d+$/.test(id)
    || /^[A-Za-z0-9._%-]+:\d+$/.test(id)) return 'wireless';
  return 'unknown';
}

function validateDevice(device) {
  if (!device || (!safeSerial(device.id) && !permissionPlaceholder(device.id, device.state)) || !deviceStates.has(device.state)) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了无效的设备标识或状态。');
  }
  const model = device.model || '';
  if (typeof model !== 'string' || model.length > 128 || forbiddenDisplay.test(model)
    || (model && !/^[\p{L}\p{N}_.+() -]+$/u.test(model))) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了不安全的设备名称。');
  }
  const transport = device.transport ?? null;
  if (transport !== null && (typeof transport !== 'string' || !/^\d{1,12}$/.test(transport))) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了无效的设备传输标识。');
  }
  const usbPath = device.usbPath ?? null;
  if (usbPath !== null && (typeof usbPath !== 'string' || !/^[A-Za-z0-9._:+-]{1,128}$/.test(usbPath))) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了无效的 USB 连接路径。');
  }
  const kind = device.id.startsWith('emulator-') ? 'emulator' : 'device';
  const connection = device.connection ?? inferConnection(device.id);
  if (!connectionKinds.has(connection)) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了无效的设备连接类型。');
  }
  const readableModel = model.replaceAll('_', ' ');
  return {
    id: device.id,
    state: device.state,
    model,
    label: readableModel ? `${readableModel} (${device.id})` : device.id,
    kind,
    connection,
    transport,
    usbPath,
  };
}

function validatedDevices(devices) {
  if (!Array.isArray(devices) || devices.length > 256) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', '设备清单格式无效。');
  }
  const normalized = devices.map(validateDevice);
  const usableIdentifiers = normalized.filter(device => !permissionPlaceholder(device.id, device.state)).map(device => device.id);
  if (new Set(usableIdentifiers).size !== usableIdentifiers.length) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了重复的设备标识。');
  }
  return normalized;
}

/** Parse only ADB's device inventory; never render untrusted terminal controls. */
export function parseAndroidDevices(stdout) {
  if (typeof stdout !== 'string' || Buffer.byteLength(stdout) > 1024 * 1024 || invalidOutputControl.test(stdout)) {
    throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 设备清单包含无效内容。');
  }
  const devices = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === 'List of devices attached' || line.startsWith('* ')) continue;
    const [id, rawState, ...details] = line.split(/\s+/);
    const state = rawState === 'no' && details[0] === 'permissions' ? 'no-permissions' : rawState;
    if (!deviceStates.has(state)) continue;
    const model = details.find(token => token.startsWith('model:'))?.slice('model:'.length) || '';
    const transport = details.find(token => token.startsWith('transport_id:'))?.slice('transport_id:'.length) ?? null;
    const usbTokens = details.filter(token => token.startsWith('usb:'));
    if (usbTokens.length > 1) throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了重复的 USB 连接路径。');
    const usbPath = usbTokens[0]?.slice('usb:'.length) ?? null;
    const hasUsb = usbPath !== null || permissionPlaceholder(id, state);
    devices.push({ id, state, model, transport, usbPath, connection: inferConnection(id, hasUsb) });
  }
  return validatedDevices(devices);
}

/** Locate an existing executable; do not install tools or change system settings. */
export async function resolveAdb({
  environment = process.env,
  platform = process.platform,
  home = homedir(),
  probeExecutable,
} = {}) {
  const platformPath = platform === 'win32' ? path.win32 : path.posix;
  const executable = platform === 'win32' ? 'adb.exe' : 'adb';
  const probe = probeExecutable || (async candidate => {
    try {
      if (!(await stat(candidate)).isFile()) return false;
      await access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  const safePath = candidate => typeof candidate === 'string' && candidate.length > 0
    && !forbiddenDisplay.test(candidate) && platformPath.isAbsolute(candidate);
  if (environment.MIZAR_ADB) {
    const explicit = environment.MIZAR_ADB;
    if (!safePath(explicit) || !(await probe(explicit))) {
      throw new AndroidDeviceError('MIZAR_INVALID_ADB_PATH', 'MIZAR_ADB 必须指向存在且可执行的 ADB 完整路径。');
    }
    return explicit;
  }
  const sdkRoots = [environment.ANDROID_HOME, environment.ANDROID_SDK_ROOT];
  if (platform === 'darwin') sdkRoots.push(platformPath.join(home, 'Library', 'Android', 'sdk'));
  else if (platform === 'win32') {
    if (environment.LOCALAPPDATA) sdkRoots.push(platformPath.join(environment.LOCALAPPDATA, 'Android', 'Sdk'));
    sdkRoots.push(platformPath.join(home, 'AppData', 'Local', 'Android', 'Sdk'));
  } else sdkRoots.push(platformPath.join(home, 'Android', 'Sdk'), platformPath.join(home, 'Android', 'sdk'));
  const candidates = sdkRoots.filter(safePath).map(root => platformPath.join(root, 'platform-tools', executable));
  const searchPath = environment.PATH ?? environment.Path ?? environment.path ?? '';
  for (const directory of searchPath.split(platform === 'win32' ? ';' : ':')) {
    const unquoted = directory.replace(/^"(.*)"$/, '$1');
    if (safePath(unquoted)) candidates.push(platformPath.join(unquoted, executable));
  }
  for (const candidate of new Set(candidates)) {
    if (await probe(candidate)) return candidate;
  }
  throw new AndroidDeviceError('MIZAR_ADB_NOT_FOUND', '未找到 ADB。请在 Android Studio 安装 SDK Platform-Tools，或配置 ANDROID_HOME / MIZAR_ADB。');
}

/** The inventory request is read-only and always uses argv, not a shell. */
export async function discoverAndroidDevices(adbPath, { run = runFile } = {}) {
  if (typeof adbPath !== 'string' || !adbPath || forbiddenDisplay.test(adbPath)) {
    throw new AndroidDeviceError('MIZAR_INVALID_ADB_PATH', 'ADB 路径无效。');
  }
  let result;
  try {
    result = await run(adbPath, ['devices', '-l'], {
      encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, windowsHide: true, shell: false,
    });
  } catch (cause) {
    throw new AndroidDeviceError('MIZAR_ADB_DISCOVERY_FAILED', '无法读取 Android 设备清单，请检查 SDK Platform-Tools 和设备连接。', { cause });
  }
  return parseAndroidDevices(typeof result === 'string' ? result : result.stdout);
}

const stateLabels = {
  device: '可运行', offline: '离线：请重新连接', unauthorized: '未授权：请在手机确认 USB 调试',
  authorizing: '授权中', 'no-permissions': '无访问权限：请检查主机 USB 权限',
  bootloader: '引导模式，无法运行', recovery: '恢复模式，无法运行', sideload: '侧载模式，无法运行',
  connecting: '连接中', rescue: '救援模式，无法运行',
};
const connectionLabels = { usb: 'USB', wireless: '无线调试', emulator: '模拟器', unknown: '连接类型未知' };

export function formatAndroidDevices(devices) {
  const list = validatedDevices(devices);
  if (!list.length) return 'Android 设备：未发现设备。请连接手机并开启 USB 调试，或先启动 Android 模拟器。\n';
  return 'Android 设备：\n' + list.map((device, index) =>
    `  ${index + 1}. ${device.label} · ${connectionLabels[device.connection]} · ${stateLabels[device.state]}`,
  ).join('\n') + '\n';
}

function unavailableDevice(device) {
  return new AndroidDeviceError('MIZAR_DEVICE_UNAVAILABLE', `所选设备不可运行：${stateLabels[device.state]}。`);
}

function cancelled(message = '已取消选择设备，未向设备执行任何操作。') {
  return new AndroidDeviceError('MIZAR_DEVICE_SELECTION_CANCELLED', message);
}

/** Require an explicit human choice, including when there is just one device. */
export async function selectAndroidDevice(devices, {
  deviceId,
  input = process.stdin,
  output = process.stdout,
  interactive = Boolean(input?.isTTY && output?.isTTY),
  signal,
} = {}) {
  const list = validatedDevices(devices);
  output.write(formatAndroidDevices(list));
  if (deviceId !== undefined) {
    if (!safeSerial(deviceId)) throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_ID', '--device 必须是设备清单中的完整设备 ID。');
    const selected = list.find(device => device.id === deviceId);
    if (!selected) throw new AndroidDeviceError('MIZAR_DEVICE_NOT_FOUND', '指定的设备不在当前清单中，请先检查设备连接。');
    if (selected.state !== 'device') throw unavailableDevice(selected);
    return selected;
  }
  if (!list.length) throw new AndroidDeviceError('MIZAR_NO_ANDROID_DEVICES', '未发现 Android 设备。');
  if (!list.some(device => device.state === 'device')) {
    throw new AndroidDeviceError('MIZAR_NO_AVAILABLE_ANDROID_DEVICES', '没有可运行的 Android 设备。请按清单提示完成授权或重新连接。');
  }
  if (!interactive) {
    throw new AndroidDeviceError('MIZAR_DEVICE_SELECTION_REQUIRED', '当前终端不支持交互选择。请传入 --device <完整设备 ID>，不会自动选择或操作设备。');
  }
  if (input.readableEnded || input.destroyed || signal?.aborted) throw cancelled('设备选择已结束，未向设备执行任何操作。');
  return new Promise((resolve, reject) => {
    const reader = createInterface({ input, output, terminal: Boolean(input.isTTY && output.isTTY), crlfDelay: Infinity });
    let settled = false;
    let completeInputLines = 0;
    const finish = (error, device) => {
      if (settled) return;
      settled = true;
      process.removeListener('SIGINT', onInterrupt);
      signal?.removeEventListener('abort', onInterrupt);
      reader.removeAllListeners('line');
      reader.removeAllListeners('close');
      reader.removeAllListeners('SIGINT');
      input.removeListener('error', onInputError);
      input.removeListener('data', onInputData);
      reader.close();
      error ? reject(error) : resolve(device);
    };
    const onInterrupt = () => finish(cancelled());
    const onInputError = () => finish(cancelled('无法读取设备选择，未向设备执行任何操作。'));
    // readline emits a final partial line on EOF. Only an explicit Enter confirms a choice.
    const onInputData = chunk => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString();
      completeInputLines += (text.match(/\r\n|\r|\n/g) || []).length;
      if (text.includes('\x03')) onInterrupt();
    };
    input.prependListener('data', onInputData);
    reader.on('SIGINT', onInterrupt);
    process.once('SIGINT', onInterrupt);
    signal?.addEventListener('abort', onInterrupt, { once: true });
    input.once('error', onInputError);
    reader.once('close', () => finish(cancelled('输入已结束，未选择设备。')));
    reader.once('line', line => {
      if (completeInputLines <= 0) { finish(cancelled('输入已结束，未确认选择设备。')); return; }
      completeInputLines -= 1;
      const choice = line.trim();
      if (!choice || /^(?:q|quit|cancel|exit)$/i.test(choice) || choice.includes('\x03')) {
        finish(cancelled());
        return;
      }
      const numeric = /^[1-9]\d*$/.test(choice) ? Number(choice) : null;
      const selected = list.find(device => device.id === choice) || (numeric !== null ? list[numeric - 1] : null);
      if (!selected) {
        finish(new AndroidDeviceError('MIZAR_INVALID_DEVICE_SELECTION', '选择无效，请重新运行并输入清单中的序号或完整设备 ID。'));
        return;
      }
      if (selected.state !== 'device') { finish(unavailableDevice(selected)); return; }
      finish(null, selected);
    });
    output.write('请选择设备（序号或完整设备 ID；q 取消）：');
  });
}
