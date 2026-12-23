import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openZipArchive } from './zip-read.mjs';

const manifestDirectory = fileURLToPath(new URL('../toolchains/ios-device-tools/', import.meta.url));
export const iosDeviceToolsManifest = JSON.parse(await readFile(join(manifestDirectory, 'manifest.json'), 'utf8'));
const failure = message => new Error(`[Mizar] ${message}`);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const tell = (output, message) => typeof output === 'function' ? output(message) : output?.write?.(`${message}\n`);

function platformKey(platform, arch) {
  if (platform === 'win32' && arch === 'x64') return 'win32-x64';
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) return 'darwin-universal';
  throw failure(`iOS USB 工具暂不支持 ${platform}/${arch}；Windows 当前需要 x64。`);
}

async function ordinaryDirectory(path) {
  await mkdir(path, { recursive: true });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw failure('iOS 工具缓存目录必须是普通目录。');
}

async function fileHash(path, maximumBytes) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > maximumBytes) throw failure('iOS 工具缓存不是有效的普通文件。');
  const digest = createHash('sha256');
  let total = 0;
  for await (const chunk of createReadStream(path)) {
    total += chunk.length;
    if (total > maximumBytes) throw failure('iOS 工具文件超过预期大小。');
    digest.update(chunk);
  }
  const after = await stat(path);
  if (after.ino !== info.ino || after.dev !== info.dev || after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw failure('iOS 工具缓存读取期间发生变化。');
  return { sha256: digest.digest('hex'), size: total };
}

/** Bounded official downloads, injectable for offline tests. No remote script execution. */
export async function downloadIOSDeviceAsset(url, destination, { sha256, maximumBytes, expectedBytes, signal, fetch: fetcher = globalThis.fetch } = {}) {
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(300_000)]) : AbortSignal.timeout(300_000);
  const response = await fetcher(url, { signal: abort, redirect: 'follow' });
  if (!response.ok || !response.body) throw failure(`iOS 工具下载失败（HTTP ${response.status}）。请检查网络后重试同一条命令。`);
  const length = Number(response.headers.get('content-length') || 0);
  if (length > maximumBytes) throw failure('iOS 工具下载体积异常。');
  const file = await open(destination, 'wx', 0o600);
  const digest = createHash('sha256');
  let total = 0;
  try {
    for await (const value of response.body) {
      abort.throwIfAborted();
      const bytes = Buffer.from(value);
      total += bytes.length;
      if (total > maximumBytes) throw failure('iOS 工具下载体积超出限制。');
      digest.update(bytes);
      await file.writeFile(bytes);
    }
    await file.sync();
  } finally { await file.close(); }
  if (digest.digest('hex') !== sha256 || expectedBytes !== undefined && total !== expectedBytes) throw failure('iOS 工具下载校验失败，请重试；未执行下载内容。');
}

/** Downloads once into the project, then validates/reuses the executable offline. */
export async function ensureIOSDeviceTools({ root, platform = process.platform, arch = process.arch, signal, cacheOnly = false,
  output = process.stdout, manifest = iosDeviceToolsManifest, download = downloadIOSDeviceAsset } = {}) {
  if (typeof root !== 'string' || !root) throw failure('缺少项目目录。');
  const key = platformKey(platform, arch), asset = manifest.assets[key];
  const cache = resolve(root, '.cache', 'ios-device-tools');
  const directory = join(cache, `go-ios-${manifest.version}`, key), binary = join(directory, asset.binary);
  const validCache = async () => {
    try {
      const info = await fileHash(binary, asset.binaryBytes);
      if (info.sha256 !== asset.binarySha256 || info.size !== asset.binaryBytes) throw failure('iOS 工具缓存校验失败；请移除本项目对应的 .cache/ios-device-tools 版本目录后重试。');
      return true;
    } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  };
  if (await validCache()) return binary;
  signal?.throwIfAborted();
  if (cacheOnly) throw failure('未缓存 iOS USB 连接工具，请先运行 pnpm devices:ios。');
  await ordinaryDirectory(resolve(root, '.cache'));
  await ordinaryDirectory(cache);
  await ordinaryDirectory(dirname(directory));
  const staging = await mkdtemp(join(cache, '.prepare-'));
  try {
    tell(output, `[Mizar] 首次准备 iPhone 连接工具 ${manifest.version}，自动保存到项目缓存…`);
    const archive = join(staging, 'download.zip');
    await download(asset.url, archive, { sha256: asset.archiveSha256, maximumBytes: asset.archiveBytes, expectedBytes: asset.archiveBytes, signal });
    const verifiedArchive = await fileHash(archive, asset.archiveBytes);
    if (verifiedArchive.sha256 !== asset.archiveSha256 || verifiedArchive.size !== asset.archiveBytes) throw failure('iOS 工具压缩包校验失败。');
    const zip = openZipArchive(archive, { maxArchiveBytes: asset.archiveBytes, maxEntries: 8 });
    if (zip.entries.length !== 1 || zip.entries[0] !== asset.binary) throw failure('iOS 工具压缩包内容与固定版本不符。');
    const bytes = zip.read(asset.binary, { maxBytes: asset.binaryBytes });
    if (bytes.length !== asset.binaryBytes || hash(bytes) !== asset.binarySha256) throw failure('iOS 工具可执行文件校验失败。');
    if (platform === 'win32' ? bytes.readUInt16LE(0) !== 0x5a4d : bytes.readUInt32BE(0) !== 0xcafebabe) throw failure('iOS 工具可执行格式不正确。');
    const prepared = join(staging, 'prepared');
    await mkdir(prepared);
    await writeFile(join(prepared, asset.binary), bytes, { flag: 'wx', mode: 0o755 });
    if (platform !== 'win32') await chmod(join(prepared, asset.binary), 0o755);
    await copyFile(join(manifestDirectory, 'LICENSE.go-ios'), join(prepared, 'LICENSE.go-ios'));
    await copyFile(join(manifestDirectory, 'NOTICE.md'), join(prepared, 'NOTICE.md'));
    signal?.throwIfAborted();
    try { await rename(prepared, directory); } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code) || !await validCache()) throw error;
    }
    if (!await validCache()) throw failure('iOS 工具准备没有完成。');
    return binary;
  } finally { await rm(staging, { recursive: true, force: true }); }
}

export function probeAppleMobileDeviceService({ timeout = 1000 } = {}) {
  return new Promise(resolveProbe => {
    const socket = createConnection({ host: '127.0.0.1', port: 27015 });
    const done = value => { socket.destroy(); resolveProbe(value); };
    socket.setTimeout(timeout);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

export function runIOSDevicePowerShell(script, { signal, environment = process.env, timeout = 120_000,
  installerWindow = false, spawnProcess = spawn } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolveRun, reject) => {
    const child = spawnProcess('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: environment,
    });
    let pendingError;
    const interrupted = reason => failure(installerWindow
      ? `${reason}，已停止等待；苹果安装或 Windows 授权窗口可能仍在运行，请在该窗口完成或取消后再重试。`
      : reason);
    const stopWaiting = reason => {
      pendingError ??= interrupted(reason);
      // Only stop our PowerShell bridge. Never kill an elevated installer or
      // its process tree: Windows may have already started changing drivers.
      child.kill();
    };
    const timer = setTimeout(() => stopWaiting('等待苹果组件操作超时'), timeout);
    const onAbort = () => stopWaiting('已取消本次苹果组件操作');
    signal?.addEventListener('abort', onAbort, { once: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; if (stdout.length > 65536) stopWaiting('苹果组件操作输出异常'); });
    child.stderr.on('data', value => { stderr += value; if (stderr.length > 65536) stopWaiting('苹果组件操作输出异常'); });
    // A spawn/abort error can precede close. Do not hand the runner control
    // back while its child streams and process are still being shut down.
    child.once('error', error => { pendingError ??= error; });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (pendingError) reject(pendingError);
      else resolveRun({ code, stdout, stderr });
    });
    if (signal?.aborted) onAbort();
  });
}

const serviceStateScript = "$ErrorActionPreference='Stop'; $service=Get-Service -Name 'Apple Mobile Device Service' -ErrorAction SilentlyContinue; if($null -eq $service){'missing'}else{$service.Status.ToString()}";
const authenticateScript = "$ErrorActionPreference='Stop'; $signature=Get-AuthenticodeSignature -LiteralPath $env:MIZAR_APPLE_INSTALLER; if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Apple Inc.'){throw 'Apple installer signature invalid'}; 'verified'";
const installerScript = "$ErrorActionPreference='Stop'; $process=Start-Process -FilePath $env:MIZAR_APPLE_INSTALLER -Verb RunAs -Wait -PassThru; exit $process.ExitCode";
const startServiceScript = "$ErrorActionPreference='Stop'; $command=\"Start-Service -Name 'Apple Mobile Device Service' -ErrorAction Stop\"; $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command)); $process=Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList @('-NoLogo','-NoProfile','-EncodedCommand',$encoded) -Wait -PassThru; exit $process.ExitCode";

/** Existing Apple USB service is reused. First setup opens Apple's own installer. */
export async function ensureWindowsAppleDriver({ root, platform = process.platform, arch = process.arch, signal,
  output = process.stdout, manifest = iosDeviceToolsManifest, probe = probeAppleMobileDeviceService,
  run = runIOSDevicePowerShell, download = downloadIOSDeviceAsset, environment = process.env } = {}) {
  if (platform !== 'win32') return { required: false };
  platformKey(platform, arch);
  if (await probe()) return { required: true, ready: true, reused: true };
  const common = { signal, environment };
  const state = await run(serviceStateScript, common);
  if (state.code !== 0) throw failure('无法检查苹果 USB 服务。请确认 Windows 允许运行 PowerShell。');
  if (state.stdout.trim() !== 'missing') {
    tell(output, '[Mizar] 正在启动已安装的苹果 USB 服务；如出现 Windows 权限提示，请确认。');
    const started = await run(startServiceScript, { ...common, installerWindow: true });
    if (started.code !== 0 || !await probe()) throw failure('苹果 USB 服务未启动成功。请完成 Windows 权限提示后重试。');
    return { required: true, ready: true, reused: true };
  }
  if (typeof root !== 'string' || !root) throw failure('缺少项目目录。');
  const driver = manifest.appleDriver;
  const cache = resolve(root, '.cache', 'ios-device-tools', `apple-driver-${driver.version}`);
  await ordinaryDirectory(resolve(root, '.cache'));
  await ordinaryDirectory(resolve(root, '.cache', 'ios-device-tools'));
  await ordinaryDirectory(cache);
  const installer = join(cache, 'iTunes64Setup.exe');
  let cached = false;
  try { cached = (await fileHash(installer, driver.maximumBytes)).sha256 === driver.sha256; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!cached) {
    try { await lstat(installer); throw failure('苹果安装器缓存校验失败，请移除对应的 apple-driver 缓存目录后重试。'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    tell(output, '[Mizar] 首次准备苹果 USB 驱动，正在从 Apple 下载官方安装组件…');
    const staging = await mkdtemp(join(cache, '.download-'));
    try {
      const temporary = join(staging, 'iTunes64Setup.exe');
      await download(driver.url, temporary, { sha256: driver.sha256, maximumBytes: driver.maximumBytes, signal });
      if ((await fileHash(temporary, driver.maximumBytes)).sha256 !== driver.sha256) throw failure('苹果安装器下载校验失败。');
      await rename(temporary, installer);
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
  const installEnvironment = { ...environment, MIZAR_APPLE_INSTALLER: installer };
  const signature = await run(authenticateScript, { signal, environment: installEnvironment });
  if (signature.code !== 0 || signature.stdout.trim() !== 'verified') throw failure('苹果官方安装组件的数字签名验证失败，未启动安装。');
  tell(output, '[Mizar] 已打开苹果官方组件安装向导。按向导和 Windows 权限提示完成后，本命令会继续。');
  const installed = await run(installerScript, { signal, environment: installEnvironment, timeout: 30 * 60_000, installerWindow: true });
  if (installed.code === 3010 || installed.code === 1641) throw failure('苹果组件安装完成，需要重启 Windows 后重新运行本命令。');
  if (installed.code !== 0) throw failure('苹果组件安装未完成或已取消。重新运行本命令即可继续。');
  if (!await probe()) throw failure('苹果组件安装完成，但 USB 服务尚不可用。请按安装向导要求重启 Windows 后重试。');
  return { required: true, ready: true, reused: false };
}
