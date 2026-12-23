import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';

const runFile = promisify(execFile);
const unsafeControl = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const unsafePath = /[\p{Cc}\p{Cf}]/u;
const states = new Set(['Connected', 'Ready', 'Offline', 'Unauthorized', 'Unknown']);
const links = new Set(['USB', 'TCP', 'UART']);
const stateLabels = { Connected: '可运行', Ready: '连接就绪，尚未完成握手', Offline: '离线：请检查连接', Unauthorized: '未授权：请在设备确认调试授权', Unknown: '连接状态未知' };

export class HarmonyDeviceError extends Error {
  constructor(code, message, options) { super(message, options); this.name = 'HarmonyDeviceError'; this.code = code; }
}
export const safeHarmonyConnectKey = key => typeof key === 'string' && key.length > 0 && key.length <= 256 && /^[A-Za-z0-9\[][A-Za-z0-9._:\[\]%-]*$/.test(key);
const invalid = () => new HarmonyDeviceError('MIZAR_INVALID_HDC_OUTPUT', 'HDC 返回了无效的设备清单。');
function validateDevices(devices) {
  if (!Array.isArray(devices) || devices.length > 256) throw invalid();
  const ids = new Set();
  return devices.map(device => {
    if (!safeHarmonyConnectKey(device?.id) || ids.has(device.id) || !states.has(device.state) || !links.has(device.link)
      || typeof device.name !== 'string' || device.name.length > 128 || !/^[\p{L}\p{N}_.+() -]*$/u.test(device.name)) throw invalid();
    ids.add(device.id);
    // TCP loopback is also used by DevEco emulators; do not infer that every
    // network connection is a physical phone or mutate its connection mode.
    const emulator = device.link === 'TCP' && /^(?:127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(device.id);
    const connection = emulator ? 'emulator' : device.link === 'TCP' ? 'wireless' : device.link === 'USB' ? 'usb' : 'uart';
    const name = device.name === 'localhost' ? '' : device.name;
    return { id: device.id, state: device.state, link: device.link, name: device.name,
      label: name ? `${name} (${device.id})` : device.id, connection, kind: emulator ? 'emulator' : 'device' };
  });
}

/** The documented verbose inventory exposes connection/state, not a guessed online list. */
export function parseHarmonyDevices(stdout) {
  if (typeof stdout !== 'string' || Buffer.byteLength(stdout) > 1024 * 1024 || unsafeControl.test(stdout)) throw invalid();
  const devices = [];
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    // Verbose HDC can append the tool column after a carriage return: "[Empty]\r\thdc".
    if (!line || /^\[Empty\](?:\r?[ \t]+hdc)?$/.test(line)) continue;
    const [id, link, state, ...details] = line.split(/\s+/);
    if (!links.has(link) || !states.has(state)) throw invalid();
    if (details.at(-1) === 'hdc') details.pop();
    devices.push({ id, link, state, name: details.join(' ') });
  }
  return validateDevices(devices);
}

/** Only existing tools are discovered; no installation, daemon restart or settings change. */
export async function resolveHdc({ environment = process.env, platform = process.platform, home = homedir(), probeExecutable } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const executable = platform === 'win32' ? 'hdc.exe' : 'hdc';
  const safePath = value => typeof value === 'string' && value.length > 0 && !unsafePath.test(value) && p.isAbsolute(value);
  const probe = probeExecutable || (async candidate => {
    try { if (!(await stat(candidate)).isFile()) return false; await access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK); return true; } catch { return false; }
  });
  if (environment.MIZAR_HDC) {
    if (!safePath(environment.MIZAR_HDC) || !(await probe(environment.MIZAR_HDC))) throw new HarmonyDeviceError('MIZAR_INVALID_HDC_PATH', 'MIZAR_HDC 必须指向存在且可执行的 HDC 完整路径。');
    return environment.MIZAR_HDC;
  }
  const sdkRoots = [environment.DEVECO_SDK_HOME, environment.HARMONY_HOME, environment.OHOS_SDK_HOME];
  const ideRoots = [environment.MIZAR_DEVECO_HOME, environment.DEVECO_STUDIO_HOME];
  if (platform === 'darwin') ideRoots.push('/Applications/DevEco-Studio.app/Contents');
  else if (platform === 'win32') ideRoots.push('C:\\Program Files\\Huawei\\DevEco Studio');
  else ideRoots.push(p.join(home, 'deveco-studio'), '/opt/deveco-studio');
  for (const ide of ideRoots.filter(safePath)) {
    sdkRoots.push(p.join(ide, 'sdk'), p.join(ide, 'Contents', 'sdk'));
  }
  const candidates = sdkRoots.filter(safePath).flatMap(sdk => [p.join(sdk, 'default', 'openharmony', 'toolchains', executable), p.join(sdk, 'openharmony', 'toolchains', executable), p.join(sdk, 'toolchains', executable)]);
  for (const folder of (environment.PATH ?? environment.Path ?? '').split(platform === 'win32' ? ';' : ':')) {
    const directory = folder.replace(/^"(.*)"$/, '$1'); if (safePath(directory)) candidates.push(p.join(directory, executable));
  }
  for (const candidate of new Set(candidates)) if (await probe(candidate)) return candidate;
  throw new HarmonyDeviceError('MIZAR_HDC_NOT_FOUND', '未找到 HDC。请安装 DevEco Studio / HarmonyOS SDK，或配置 MIZAR_HDC / DEVECO_SDK_HOME。');
}

export async function discoverHarmonyDevices(hdc, { run = runFile } = {}) {
  let result;
  try { result = await run(hdc, ['list', 'targets', '-v'], { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, windowsHide: true, shell: false }); }
  catch (cause) { throw new HarmonyDeviceError('MIZAR_HDC_DISCOVERY_FAILED', '无法读取 Harmony 设备清单。请检查 HDC 与设备调试连接。', { cause }); }
  return parseHarmonyDevices(typeof result === 'string' ? result : result.stdout);
}
export function formatHarmonyDevices(devices) {
  const list = validateDevices(devices);
  if (!list.length) return 'Harmony 设备：未发现设备。请连接并授权手机调试，或先在 DevEco Studio 启动模拟器。\n';
  const labels = { usb: 'USB', wireless: '无线调试', emulator: '本机 TCP / 模拟器', uart: 'UART' };
  return 'Harmony 设备：\n' + list.map((device, index) => `  ${index + 1}. ${device.label} · ${labels[device.connection]} · ${stateLabels[device.state]}`).join('\n') + '\n';
}
const cancelled = () => new HarmonyDeviceError('MIZAR_DEVICE_SELECTION_CANCELLED', '已取消选择设备，未向设备执行任何操作。');
export async function selectHarmonyDevice(devices, { deviceId, input = process.stdin, output = process.stdout, interactive = Boolean(input?.isTTY && output?.isTTY), signal } = {}) {
  const list = validateDevices(devices); output.write(formatHarmonyDevices(list));
  const select = id => {
    if (!safeHarmonyConnectKey(id)) throw new HarmonyDeviceError('MIZAR_INVALID_DEVICE_ID', '--device 必须是清单中的完整 Harmony 设备 ID。');
    const device = list.find(item => item.id === id);
    if (!device) throw new HarmonyDeviceError('MIZAR_DEVICE_NOT_FOUND', '指定的 Harmony 设备不在当前清单中。');
    if (device.state !== 'Connected') throw new HarmonyDeviceError('MIZAR_DEVICE_UNAVAILABLE', `所选设备不可运行：${stateLabels[device.state]}。`);
    return device;
  };
  if (signal?.aborted) throw cancelled();
  if (deviceId !== undefined) return select(deviceId);
  if (!list.some(device => device.state === 'Connected')) throw new HarmonyDeviceError('MIZAR_NO_AVAILABLE_HARMONY_DEVICES', '没有可运行的 Harmony 设备，请按清单提示检查连接与授权。');
  if (!interactive) throw new HarmonyDeviceError('MIZAR_DEVICE_SELECTION_REQUIRED', '当前终端不支持交互选择。请传入 --device <完整设备 ID>，不会自动选择设备。');
  if (input.readableEnded || input.destroyed) throw cancelled();
  return new Promise((resolveChoice, reject) => {
    const reader = createInterface({ input, output, terminal: Boolean(input.isTTY && output.isTTY), crlfDelay: Infinity });
    let settled = false, completeLines = 0;
    const finish = (error, device) => {
      if (settled) return; settled = true;
      process.removeListener('SIGINT', interrupt); signal?.removeEventListener('abort', interrupt);
      input.removeListener('data', onData); input.removeListener('error', interrupt);
      reader.removeAllListeners('line'); reader.removeAllListeners('close'); reader.removeAllListeners('SIGINT'); reader.close();
      error ? reject(error) : resolveChoice(device);
    };
    const interrupt = () => finish(cancelled());
    const onData = chunk => { const text = chunk.toString(); completeLines += (text.match(/\r\n|\r|\n/g) || []).length; if (text.includes('\x03')) interrupt(); };
    input.prependListener('data', onData); input.once('error', interrupt);
    signal?.addEventListener('abort', interrupt, { once: true }); process.once('SIGINT', interrupt);
    reader.on('SIGINT', interrupt); reader.once('close', interrupt);
    reader.once('line', line => {
      if (completeLines <= 0) { interrupt(); return; }
      const choice = line.trim();
      if (!choice || /^(?:q|quit|cancel|exit)$/i.test(choice)) { interrupt(); return; }
      try {
        const numeric = /^[1-9]\d*$/.test(choice) ? Number(choice) : null;
        const id = list.find(item => item.id === choice)?.id ?? (numeric !== null ? list[numeric - 1]?.id : undefined);
        if (!id) throw new HarmonyDeviceError('MIZAR_INVALID_DEVICE_SELECTION', '选择无效，请重新运行并输入设备序号或完整 ID。');
        finish(undefined, select(id));
      } catch (error) { finish(error); }
    });
    output.write('请选择设备序号或完整设备 ID（q 取消）：');
  });
}
