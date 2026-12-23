import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseAndroidDevices, resolveAdb } from './android-devices.mjs';
import { privateIPv4 } from './dev-ios-lan.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { watchAndroidBonjour } from './wireless-android-bonjour.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const runFile = promisify(execFile);

async function androidCommand({ projectRoot = root, environment = process.env } = {}) {
  const env = toolEnvironment(projectRoot, environment);
  const adb = await resolveAdb({ environment: env });
  return async (args, { signal, input } = {}) => {
    signal?.throwIfAborted();
    const pending = runFile(adb, args, { cwd: projectRoot, env, signal, shell: false, windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024 });
    // adb pair 不传第二个参数时从 stdin 读口令，避免写进 argv、进程清单或异常消息。
    if (input) {
      pending.child.stdin?.on('error', () => {}); // 进程提前退出时按下方退出码和配对回执处理。
      pending.child.stdin?.end(input + '\n');
    }
    try { return (await pending).stdout; }
    catch {
      signal?.throwIfAborted();
      throw new Error('adb ' + args[0] + ' 执行失败，请检查 SDK Platform-Tools、无线调试和局域网连接。');
    }
  };
}

function validEndpoint(value) {
  const match = typeof value === 'string' && /^([\d.]+):([1-9]\d{0,4})$/.exec(value);
  return !!match && privateIPv4(match[1]) && Number(match[2]) <= 65535;
}

function services(text, type) {
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    // 实例名可能被 Android 改为「studio-… (3)」，从末尾识别类型和地址，不能按前三个词取列。
    const match = /^(\S+(?: \([1-9]\d*\))?)\s+(\S+)\s+(\S+)$/.exec(line.trim());
    if (!match) continue;
    const [, name, service, endpoint] = match;
    if ((service === type || service === type + '.') && validEndpoint(endpoint) && !endpoint.startsWith('127.')) {
      result.push({ name, endpoint });
    }
  }
  return result;
}

// DNS-SD 实例不区分大小写，仅允许系统的数字重名后缀。多个不同地址时不猜测目标。
async function serviceEndpoint(text, type, instance, bonjour, pairingEndpoint) {
  const endpoints = new Set(await bonjour?.endpoints());
  for (const { name, endpoint } of services(text, type)) {
    if (name.replace(/ \(\d+\)$/, '').toLowerCase() !== instance.toLowerCase()) continue;
    endpoints.add(endpoint);
  }
  for (const endpoint of endpoints) {
    if (!validEndpoint(endpoint) || endpoint.startsWith('127.') || (pairingEndpoint &&
        (endpoint === pairingEndpoint || endpoint.split(':')[0] !== pairingEndpoint.split(':')[0]))) endpoints.delete(endpoint);
  }
  if (endpoints.size === 1) return endpoints.values().next().value;
}

async function inventory(run, signal) {
  const devices = parseAndroidDevices(await run(['devices', '-l'], { signal }));
  return devices.filter(d => d.connection === 'wireless' && d.state === 'device').map(d => ({ ...d, name: d.label }));
}

export async function discoverAndroid({ connect = [], signal, run, ...options } = {}) {
  signal?.throwIfAborted();
  if (!Array.isArray(connect) || !connect.every(validEndpoint)) throw new Error('Android 连接地址应为私网 IPv4:端口（不是配对码）。');
  run ??= await androidCommand(options);
  for (const endpoint of new Set(connect)) {
    const reply = await run(['connect', endpoint], { signal });
    // adb connect 部分失败仍返回退出码 0。
    if (!/^(?:already )?connected to /m.test(reply)) throw new Error('ADB 无法连接 ' + endpoint + '，请确认已配对并使用无线调试连接端口。');
  }
  const devices = await inventory(run, signal);
  return deduplicateAndroidWireless(devices, { run, signal, connect });
}

export async function deduplicateAndroidWireless(devices, { run, signal, connect = [] }) {
  const online = devices.filter(d => d.connection === 'wireless' && d.state === 'device');
  if (!online.some(d => validEndpoint(d.id)) || !online.some(d => /\._adb-tls-connect\._tcp\.?$/.test(d.id))) return devices;
  // 显式 adb connect 和 mDNS 自动连接可能同时列出同一台手机。按真实端口去重，不能按型号合并。
  const aliases = services(await run(['mdns', 'services'], { signal }), '_adb-tls-connect._tcp');
  const hidden = new Set();
  for (const { name, endpoint } of aliases) {
    const id = name + '._adb-tls-connect._tcp';
    const mdns = online.find(d => d.id === id || d.id === id + '.');
    if (mdns && online.some(d => d.id === endpoint)) hidden.add(connect.includes(endpoint) ? mdns.id : endpoint);
  }
  return devices.filter(d => !hidden.has(d.id));
}

function pairingQR(code) {
  const qr = createRequire(new URL('../packages/ui/package.json', import.meta.url))('qrcode-generator');
  const symbol = qr(0, 'M');
  symbol.addData(code, 'Byte');
  symbol.make();
  return symbol;
}

// 每个字符展示两行，四周留白四个模块；强制白底黑码，兼容深浅终端。
function terminalQR(symbol) {
  const n = symbol.getModuleCount();
  const dark = (y, x) => y >= 0 && x >= 0 && y < n && x < n && symbol.isDark(y, x);
  const lines = [];
  for (let y = -4; y < n + 4; y += 2) {
    let line = '';
    for (let x = -4; x < n + 4; x++) line += ' ▀▄█'[Number(dark(y, x)) + 2 * Number(dark(y + 1, x))];
    lines.push('\x1b[30;107m' + line + '\x1b[0m');
  }
  return lines.join('\n') + '\n';
}

// macOS 上 ADB 有时只列出部分手机，通过 Bonjour 补查本次扫码的实例，不扫描子网或切换 USB 模式。
export async function pairAndroid({ signal, output = process.stdout, presentQR, run, timeoutMs = 120000,
  watch = !run && process.platform === 'darwin' ? watchAndroidBonjour : undefined, ...options } = {}) {
  signal?.throwIfAborted();
  if (!output.isTTY && typeof presentQR !== 'function') throw new Error('Android 系统配对码只允许在交互式终端显示。');
  run ??= await androidCommand(options);
  const timer = AbortSignal.timeout(timeoutMs);
  const active = signal ? AbortSignal.any([signal, timer]) : timer;
  const service = 'studio-' + randomBytes(9).toString('hex');
  const password = randomBytes(16).toString('base64url');
  const mdns = async () => {
    try { return await run(['mdns', 'services'], { signal: active }); }
    catch (error) {
      active.throwIfAborted();
      if (!watch) throw error;
      return '';
    }
  };
  let endpoint, bonjour, paired = false;
  try {
    active.throwIfAborted();
    await mdns();
    active.throwIfAborted();
    bonjour = watch?.('_adb-tls-pairing._tcp', service, active);
    const symbol = pairingQR('WIFI:T:ADB;S:' + service + ';P:' + password + ';;');
    if (presentQR) {
      // IDE 只接收一次性点阵；配对口令不进入命令参数、文本日志或临时文件。
      const length = symbol.getModuleCount();
      presentQR(Array.from({ length }, (_, y) =>
        Array.from({ length }, (_, x) => symbol.isDark(y, x) ? '1' : '0').join('')));
    } else {
      output.write('Android 11+：开发者选项 → 无线调试 → 使用二维码配对设备（仅在可信网络使用，勿分享）。\n');
      output.write(terminalQR(symbol));
    }
    while (!endpoint) {
      endpoint = await serviceEndpoint(await mdns(), '_adb-tls-pairing._tcp', service, bonjour);
      if (!endpoint) await delay(500, undefined, { signal: active });
    }
    bonjour?.close();
    bonjour = undefined;
    active.throwIfAborted();
    const reply = await run(['pair', endpoint], { signal: active, input: password });
    const success = /^(?:Enter pairing code: )?Successfully paired to (\S+) \[guid=([A-Za-z0-9_.-]+)\]\s*$/m.exec(reply);
    if (!success || success[1] !== endpoint) throw new Error('Android 系统配对未成功，请重新生成二维码。');
    paired = true;
    const guid = success[2];
    bonjour = watch?.('_adb-tls-connect._tcp', guid, active);
    let requested = false;
    // 系统配对端口与连接端口不同；只认回执里的 GUID 或其 mDNS 对应的在线设备。
    for (let attempt = 0; attempt < 20; attempt++) {
      const devices = await inventory(run, active);
      const id = guid + '._adb-tls-connect._tcp';
      if (devices.some(d => d.id.replace(/\.$/, '').toLowerCase() === id.toLowerCase())) return;
      const connection = await serviceEndpoint(await mdns(), '_adb-tls-connect._tcp', guid, bonjour, endpoint);
      active.throwIfAborted();
      if (connection && devices.some(d => d.id === connection)) return;
      // 先等 ADB 自动上线；只对同一手机的连接端口补连一次。connect 退出码为 0 也可能尚未上线。
      if (connection && attempt >= 2 && !requested) {
        requested = true;
        await run(['connect', connection], { signal: active });
      }
      await delay(500, undefined, { signal: active });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (!timer.aborted) throw error;
    if (!endpoint) {
      const expired = new Error('Android 本次扫码等待超时，二维码已过期。已有连接不受影响；若要新增设备，请检查同一 Wi-Fi 的 mDNS 发现并重新扫码。');
      expired.code = 'MIZAR_ANDROID_QR_EXPIRED';
      throw expired;
    }
    if (!paired) throw new Error('已发现手机，但 Android 系统配对超时，请重新扫码。');
  } finally {
    bonjour?.close();
  }
  throw new Error('Android 已配对但尚未上线，请用无线调试页的连接 IP:端口连接。');
}
