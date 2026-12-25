import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { parseAndroidDevices, resolveAdb } from './android-devices.mjs';
import { requirePinnedAndroidDevice } from './android-device-reconnect.mjs';
import { parseInstalledAndroidApk, parseInstalledAndroidDigest } from './android-install.mjs';
import { resolveHdc, safeHarmonyConnectKey } from './harmony-devices.mjs';
import { resolveXcrun } from './ios-devices.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace } from './native-local.mjs';
import { parseDeviceControlResult } from './run-ios.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { enabledRustPlugins } from './rust-plugins.mjs';

const execute = promisify(execFile);
const hash = value => createHash('sha256').update(value).digest('hex');
const skipped = new Set(['.cache', '.generated', '.gradle', '.hvigor', '.idea', '.cxx', 'Pods',
  'node_modules', 'oh_modules', 'build', 'xcuserdata', 'tests', 'MizarResources']);
const ignored = /^(?:\.DS_Store|\.git.*|main\.lynx\.bundle.*|local\.properties|.*\.md)$/i;
const metadataOnly = /\.(?:local\.json|p12|p7b|pem|key|jks|keystore|mobileprovision|cer|p8|der|properties)$/i;

// 页面、编译缓存和宿主暂存资源不是原生输入。证书/本机配置只取文件元信息，不读取或记录内容。
export function nativeFingerprint(root, platform) {
  const digest = createHash('sha256');
  const add = value => digest.update(JSON.stringify(value) + '\n');
  add([1, platform, process.env.MIZAR_ENABLE_APK_INSTALL]);
  const rust = enabledRustPlugins(root, undefined, platform);
  if (rust.length) {
    add(['rust', rust]);
    for (const file of ['Cargo.toml', 'Cargo.lock', 'src']) scan('plugins/rust-core/rust/' + file);
    for (const name of ['plugins', 'prebuilt', 'toolchain', 'paths']) scan('scripts/rust-' + name + '.mjs');
    for (const id of rust) {
      scan('plugins/' + id + '/prebuilt/' + platform);
      for (const file of ['Cargo.toml', 'Cargo.lock', 'src', 'include']) scan('plugins/' + id + '/rust/' + file);
    }
  }
  function scan(path) {
    const file = resolve(root, path);
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (!entry) return;
    if (entry.isSymbolicLink()) throw new Error('无法为链接的原生输入创建基座回执。');
    if (entry.isDirectory()) {
      if (/\/(?:app\/src\/main\/assets|entry\/src\/main\/resources\/rawfile|Mizar\/Resources)$/.test(path)) return;
      for (const name of readdirSync(file).sort()) {
        if (!skipped.has(name) && !ignored.test(name)) scan(path + '/' + name);
      }
    } else if (entry.isFile()) {
      const meta = metadataOnly.test(path) || path.endsWith('/LocalSigning.xcconfig') || entry.size > 8 * 1024 * 1024;
      add([path, meta ? [entry.size, entry.mtimeMs, entry.ctimeMs] : hash(readFileSync(file))]);
    }
  }
  for (const name of readdirSync(root).sort()) {
    if (name === 'mizar.rust.json') continue; // The effective selection for this platform was hashed above.
    if (/^(?:mizar\..*|\.mizar\..*\.local\.json|package\.json|pnpm-lock\.yaml)$/.test(name)) scan(name);
  }
  for (const path of ['hosts/' + platform, 'scripts/native.mjs', 'scripts/native-plan.mjs', 'scripts/stage-hosts.mjs',
    'scripts/prepare-' + platform + '-modules.mjs', 'scripts/prepare-native-identities.mjs', 'toolchains/modules',
    'src/config/state.json']) scan(path);
  const plugins = resolve(root, 'plugins');
  if (lstatSync(plugins, { throwIfNoEntry: false })?.isDirectory()) {
    for (const item of readdirSync(plugins, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!item.isDirectory()) continue;
      for (const path of ['native/' + platform, 'build', 'vendor', 'package.json']) scan('plugins/' + item.name + '/' + path);
    }
  }
  return digest.digest('hex');
}

export function harmonyInstallIdentity(output, bundleId) {
  const start = output.indexOf('{');
  if (start < 0) return;
  const info = JSON.parse(output.slice(start));
  const updated = info.updateTime ?? info.lastUpdateTime;
  if ((info.name ?? info.bundleName) !== bundleId || !updated || !info.versionCode) return;
  return hash(JSON.stringify([bundleId, updated, info.installTime, info.versionCode, info.uid, info.appId]));
}

// 设备上真正的安装实例必须仍然匹配。只有包名或版本号不足以证明这是同一套 Debug 基座。
export async function installedIdentity({ root, device, bundleId, profile, signal, verifyArtifact = false, run = execute, environment = process.env }) {
  const env = toolEnvironment(root, environment);
  const command = async (binary, args) => (await run(binary, args, { env, signal, timeout: 25000, shell: false,
    maxBuffer: 4 * 1024 * 1024, windowsHide: true })).stdout.trim();
  if (device.platform === 'android') {
    const adb = await resolveAdb({ environment: env });
    const target = device.transport == null ? ['-s', device.id] : ['-t', device.transport];
    const verify = async () => requirePinnedAndroidDevice(device, parseAndroidDevices(await command(adb, ['devices', '-l'])));
    const apk = async () => parseInstalledAndroidApk(await command(adb, [...target, 'shell', 'pm', 'path', bundleId]), bundleId);
    await verify();
    const file = await apk();
    if (!file) return;
    const sha = parseInstalledAndroidDigest(await command(adb, [...target, 'shell', 'sha256sum', file]), file);
    if (verifyArtifact) {
      const digest = createHash('sha256');
      const apk = resolve(root, 'dist/native', profile, 'android/debug', 'app-' + profile + '-debug.apk');
      for await (const chunk of createReadStream(apk, { signal })) digest.update(chunk);
      if (sha !== digest.digest('hex')) return;
    }
    await verify();
    return file === await apk() ? sha : undefined;
  }
  if (device.platform === 'harmony') {
    if (!safeHarmonyConnectKey(device.id) || !/^[a-zA-Z][a-zA-Z0-9_.]+$/.test(bundleId)) return;
    const hdc = await resolveHdc({ environment: env });
    return harmonyInstallIdentity(await command(hdc, ['-t', device.id, 'shell', 'bm dump -n ' + bundleId]), bundleId);
  }
  if (device.route === 'prebuilt') return;
  const xcrun = await resolveXcrun({ environment: env });
  let path;
  if (device.kind === 'simulator') {
    path = await command(xcrun, ['simctl', 'get_app_container', device.id, bundleId, 'app']);
  } else {
    const receipt = parseDeviceControlResult(await command(xcrun, ['devicectl', 'device', 'info', 'apps',
      '--device', device.coreDeviceId, '--bundle-id', bundleId, '--json-output', '-', '--timeout', '15']));
    const found = receipt.apps?.filter(app => (app.bundleIdentifier ?? app.bundleID) === bundleId);
    if (found?.length === 1) path = found[0].url;
  }
  if (typeof path === 'string' && /\/Application\/[a-f0-9-]{36}\/[^/]+\.app\/?$/i.test(path)) return hash(path);
}

export function baseReceipts(root, profile, { inspect = installedIdentity, fingerprint = nativeFingerprint } = {}) {
  const workspace = loadNativeWorkspace(root);
  const folder = resolve(root, '.cache', 'devtools-bases');
  const record = (device, native, signal) => {
    const { platform, id, connection, route, coreDeviceId } = device;
    const bundleId = getNativeProduct(workspace, platform, profile).bundleId;
    // 同一包名覆盖另一个产品时，旧产品回执必须失效。
    const key = hash(JSON.stringify([root, platform, id, bundleId]));
    const file = resolve(folder, key + '.json');
    const identity = hash(JSON.stringify([key, profile, connection, route, coreDeviceId, native]));
    const read = async (verifyArtifact = false) => {
      try {
        const value = await inspect({ root, device, bundleId, profile, signal, verifyArtifact });
        return /^[a-f0-9]{64}$/.test(value || '') ? value : undefined;
      } catch { signal.throwIfAborted(); }
    };
    return {
      async matches() {
        if (!native) return false;
        try {
          const info = await lstat(file);
          if (!info.isFile() || info.nlink !== 1 || info.size > 512) return false;
          const saved = JSON.parse(await readFile(file, 'utf8'));
          return saved.identity === identity && !!saved.installed && saved.installed === await read();
        } catch { signal.throwIfAborted(); return false; }
      },
      async save() {
        if (!native) return false;
        const installed = await read(true);
        if (!installed) return false;
        for (const dir of [resolve(root, '.cache'), folder]) {
          await mkdir(dir, { recursive: true });
          if (!(await lstat(dir)).isDirectory()) throw new Error('回执目录无效。');
        }
        const temp = resolve(folder, randomUUID() + '.tmp');
        await writeFile(temp, JSON.stringify({ identity, installed }), { flag: 'wx', mode: 0o600, signal });
        await rename(temp, file);
        return true;
      },
    };
  };
  return { fingerprint: platform => fingerprint(root, platform), record };
}
