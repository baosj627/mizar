import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename, extname, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export const iosIPAInstallHelp = `Mizar iOS 基座 IPA 安装（Windows / macOS / Linux）

  npm run install:ios -- --list
  npm run install:ios -- --ipa PATH --device UDID
  npm run install:ios -- --ipa PATH --device UDID --python PATH

先由 Mac 导出有效签名的 Debug 基座 IPA；本命令不编译、不重签、不登录 Apple ID。
请自行安装 Python 与 pymobiledevice3；Windows 还需 iTunes 的 Apple Mobile Device Service。
Python 可用 --python 或 MIZAR_IOS_PYTHON 指定；Windows 默认 py -3，其它平台默认 python3。
安装前仅列出和核对 USB 设备，必须明确指定完整 UDID；请自行确认“信任此电脑”。
上游按 UDID 安装；若该设备同时通过无线可见，传输方式由上游选择，不会改装其它设备。
手机必须已包含在签名描述文件内，且签名未过期；iOS 16 起还需自行启用开发者模式。
本入口已作命令模拟测试，不代表已经通过 Windows 真机验收。
`;

const udidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{8}-[0-9a-f]{16})$/i;
const controls = /[\p{Cc}\p{Cf}]/u;
const maxIPASize = 2 * 1024 * 1024 * 1024;
const error = (message, exitCode = 1) => Object.assign(new Error(message), { exitCode });

export function parseIOSIPAInstallArguments(args) {
  const result = { help: false, list: false };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (seen.has(argument)) throw error(`重复参数：${argument}`);
    seen.add(argument);
    if (argument === '--help' || argument === '-h') result.help = true;
    else if (argument === '--list') result.list = true;
    else if (['--ipa', '--device', '--python'].includes(argument)) {
      const value = args[++index];
      if (!value || value.startsWith('--') || controls.test(value)) throw error(`${argument} 需要有效的值`);
      result[argument.slice(2)] = value;
    } else throw error(`不支持的参数：${argument}`);
  }
  if (result.help) return result;
  if (result.list && (result.ipa || result.device)) throw error('--list 不与 --ipa / --device 混用');
  if (!result.list && (!result.ipa || !result.device)) throw error('安装需要 --ipa PATH 和 --device 完整UDID；先用 --list 查看 USB 设备');
  if (result.device && !udidPattern.test(result.device)) throw error('--device 必须是完整 iPhone / iPad UDID，不是序号、名称或 CoreDevice UUID');
  return result;
}

export function resolveIOSIPAPython({ python, environment = process.env, platform = process.platform } = {}) {
  const selected = python ?? environment.MIZAR_IOS_PYTHON ?? (platform === 'win32' ? 'py' : 'python3');
  // This is one executable, never a shell command such as "py -3".
  if (typeof selected !== 'string' || !selected || controls.test(selected)
      || (!resolveExecutablePath(selected, platform) && !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(selected))) {
    throw error('Python 需为一个可执行文件路径或名称，不能包含命令参数');
  }
  const launcher = (platform === 'win32' ? win32.basename(selected) : basename(selected)).toLowerCase();
  return { command: selected, prefixArgs: [...(launcher === 'py' || launcher === 'py.exe' ? ['-3'] : []), '-m', 'pymobiledevice3', '--no-color'] };
}
function resolveExecutablePath(value, platform) {
  return platform === 'win32' ? win32.isAbsolute(value) : value.startsWith('/');
}

/** Read the explicitly selected file without extracting or modifying the signed payload. */
export async function inspectIOSIPA(file) {
  const path = resolve(file);
  if (extname(path).toLowerCase() !== '.ipa') throw error('--ipa 必须指向 .ipa 文件');
  const before = await lstat(path);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size < 22 || before.size > maxIPASize) {
    throw error('IPA 必须是 22 字节至 2 GiB 的普通文件，不能是链接或目录');
  }
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const info = await handle.stat();
    if (info.dev !== before.dev || info.ino !== before.ino || info.size !== before.size || info.nlink !== 1) throw error('IPA 在打开时发生变化');
    const header = Buffer.alloc(4);
    await handle.read(header, 0, header.length, 0);
    if (!header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) throw error('IPA 不是有效的 ZIP 包头');
    const hash = createHash('sha256');
    for await (const bytes of handle.createReadStream({ start: 0, autoClose: false })) hash.update(bytes);
    const after = await handle.stat();
    if (after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs) throw error('IPA 在读取时发生变化');
    return { path, size: info.size, sha256: hash.digest('hex') };
  } finally { await handle.close(); }
}

export function parseIOSIPAUSBDevices(stdout) {
  let value;
  try { value = JSON.parse(stdout); } catch { throw error('无法解析 USB 设备列表；请检查 pymobiledevice3 版本与 Apple Mobile Device Service'); }
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !udidPattern.test(item))) throw error('USB 设备列表格式不符，未进行安装');
  // 比较时忽略大小写，实际安装仍使用 USB 服务返回的原始标识。
  const devices = new Map();
  for (const item of value) if (!devices.has(item.toLowerCase())) devices.set(item.toLowerCase(), item);
  return [...devices.values()];
}

function childEnvironment(environment) {
  const result = { ...environment, PYTHONIOENCODING: 'utf-8', NO_COLOR: '1' };
  // Do not let an unrelated shell's tunnel / remote usbmux / device selection redirect installation.
  for (const key of Object.keys(result)) if (/^PYMOBILEDEVICE3_/i.test(key) || key.toUpperCase() === 'USBMUXD_SOCKET_ADDRESS') delete result[key];
  return result;
}

export async function runIOSIPAInstall(options, { platform = process.platform, environment = process.env,
  output = process.stdout, errorOutput = process.stderr, runCommand = runIOSIPAPythonCommand, inspectIPA = inspectIOSIPA, signal } = {}) {
  if (options.help) { output.write(iosIPAInstallHelp); return { help: true }; }
  if (!options.list && (!options.device || !udidPattern.test(options.device) || !options.ipa)) throw error('安装需要显式 IPA 文件和完整 UDID');
  const python = resolveIOSIPAPython({ python: options.python, environment, platform });
  const env = childEnvironment(environment);
  const ipa = options.list ? undefined : await inspectIPA(options.ipa);
  const invoke = async (args, timeoutMs) => {
    if (signal?.aborted) throw error('安装已取消', 130);
    let result;
    try { result = await runCommand(python.command, [...python.prefixArgs, ...args], { environment: env, timeoutMs, signal }); }
    catch (cause) {
      if (signal?.aborted || cause.name === 'AbortError') throw error('安装已取消', 130);
      if (cause.code === 'ENOENT') throw error('未找到 Python；请安装 Python 和 pymobiledevice3，或指定 --python / MIZAR_IOS_PYTHON');
      throw cause;
    }
    if (result.code !== 0) {
      const detail = String(result.stderr || result.stdout || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').slice(-8192).trim();
      if (detail) errorOutput.write(`${detail}\n`);
      const code = Number.isInteger(result.code) && result.code > 0 && result.code <= 255 ? result.code : result.signal === 'SIGINT' ? 130 : 1;
      throw error('pymobiledevice3 执行失败；未重签、卸载或更改权限。请检查依赖、手机信任、签名和描述文件', code);
    }
    return result;
  };
  // --simple never opens lockdownd or pairs devices while listing (upstream contract).
  const listed = await invoke(['usbmux', 'list', '--usb', '--simple'], 20000);
  const devices = parseIOSIPAUSBDevices(listed.stdout);
  if (options.list) {
    output.write(devices.length ? `USB 设备 UDID：\n${devices.map(item => `  ${item}`).join('\n')}\n` : '没有发现 USB 设备。请连接并解锁 iPhone，检查 Apple Mobile Device Service。\n');
    return { devices };
  }
  const device = devices.find(item => item.toLowerCase() === options.device.toLowerCase());
  if (!device) throw error('指定 UDID 不在当前 USB 列表中；未选择其它设备，也未进行安装');
  output.write(`[Mizar] IPA：${basename(ipa.path)} · ${(ipa.size / 1024 / 1024).toFixed(1)} MiB\n[Mizar] SHA-256：${ipa.sha256}\n`);
  output.write('[Mizar] USB 目标已核对，正在按该 UDID 安装。请自行确认手机信任；不重签、不登录账号、不自动授权。\n');
  // Recheck the immutable file identity immediately before handing its path to the installer.
  const current = await inspectIPA(options.ipa);
  if (current.path !== ipa.path || current.size !== ipa.size || current.sha256 !== ipa.sha256) throw error('IPA 在安装前发生变化，已取消');
  const installed = await invoke(['apps', 'install', '--udid', device, '--developer', ipa.path], 15 * 60 * 1000);
  if (installed.stdout?.trim()) output.write(`${installed.stdout.trim()}\n`);
  if (installed.stderr?.trim()) errorOutput.write(`${installed.stderr.trim()}\n`);
  output.write('[Mizar] 安装工具已报告成功；请在手机打开 Mizar，连接 Windows 的 dev:ios:lan 地址。Windows 真机兼容性仍以实际运行结果为准。\n');
  return { device, ipa };
}

/** One owned process, no shell, no installers/downloads and no automatic retry on another device. */
export async function runIOSIPAPythonCommand(command, args, { environment, timeoutMs, signal, spawnChild = spawn }) {
  if (signal?.aborted) throw error('安装已取消', 130);
  return new Promise((done, reject) => {
    let child, stdout = Buffer.alloc(0), stderr = Buffer.alloc(0), pendingError, closed = false, timer, forceTimer;
    const terminate = cause => {
      pendingError ??= cause;
      if (closed) return;
      child.kill('SIGTERM');
      forceTimer ??= setTimeout(() => { if (!closed) child.kill('SIGKILL'); }, 1000);
    };
    try { child = spawnChild(command, args, { env: environment, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], signal }); }
    catch (cause) { reject(cause); return; }
    // Keep a bounded tail per stream. Stopping capture does not mean the installer has stopped.
    const capture = key => bytes => {
      const tail = Buffer.concat([key === 'stdout' ? stdout : stderr, bytes]).subarray(-512 * 1024);
      if (key === 'stdout') stdout = Buffer.from(tail); else stderr = Buffer.from(tail);
    };
    child.stdout.on('data', capture('stdout')); child.stderr.on('data', capture('stderr'));
    // Node emits close after error (including failed spawn and AbortSignal). Only close confirms
    // that this owned process and its output streams are finished; never acknowledge early.
    child.once('error', cause => terminate(cause));
    child.once('close', (code, terminatedBy) => {
      closed = true; clearTimeout(timer); clearTimeout(forceTimer);
      if (pendingError) reject(pendingError);
      else done({ code, signal: terminatedBy, stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8') });
    });
    timer = setTimeout(() => terminate(error('安装工具超时，已停止本次子进程；请确认手机端状态')), timeoutMs);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try { await runIOSIPAInstall(parseIOSIPAInstallArguments(process.argv.slice(2)), { signal: abort.signal }); }
  catch (cause) { process.stderr.write(`[Mizar] ${cause.message}\n`); process.exitCode = abort.signal.aborted ? 130 : cause.exitCode || 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
