import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readModulePlan } from '../toolchains/modules/config.mjs';
import { enabledRustPlugins } from './rust-plugins.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

/** Public native sources only: never scan signing configs, certificates or caches.
 * LF normalization keeps a Windows checkout compatible with a Mac-built base.
 */
export async function readIOSDevBaseIdentity(root, { appId, environment = 'development', nativeConfiguration = {} }) {
  if (typeof appId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(appId)
      || !/^[a-z][a-z0-9-]{0,63}$/.test(environment)) throw new Error('iOS development base identity is invalid.');
  const sources = [];
  const rust = enabledRustPlugins(root, undefined, 'ios');
  if (rust.length) sources.push('scripts/rust-plugins.mjs', 'scripts/rust-prebuilt.mjs',
    'scripts/rust-toolchain.mjs', 'scripts/rust-paths.mjs', 'hosts/ios/MizarBuild.xcconfig');
  for (const id of rust.length ? ['rust-core', ...rust] : []) {
    const dir = 'plugins/' + id;
    for (const sdk of ['iphoneos', 'iphonesimulator']) {
      const manifest = dir + '/prebuilt/ios/' + sdk + '/manifest.json';
      if (await lstat(resolve(root, manifest)).catch(error => { if (error.code !== 'ENOENT') throw error; })) sources.push(manifest);
    }
    sources.push(dir + '/rust/Cargo.toml', dir + '/rust/Cargo.lock');
    for (const part of id === 'rust-core' ? ['rust/src'] : ['rust/src', 'rust/include', 'native/ios']) {
      const base = dir + '/' + part;
      for (const entry of await readdir(resolve(root, base), { recursive: true })) {
        if (/\.(?:rs|h|m|mm)$/.test(entry)) sources.push(base + '/' + entry.replaceAll('\\', '/'));
      }
    }
  }
  for (const directory of ['hosts/ios/Mizar', 'plugins/request/native/ios', 'plugins/tasks/native/ios']) {
    const folder = resolve(root, directory), info = await lstat(folder);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('iOS development sources must be ordinary workspace directories.');
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (/\.(?:m|h)$/.test(entry.name)) sources.push(`${directory}/${entry.name}`);
    }
  }
  sources.push('hosts/ios/Podfile', 'hosts/ios/Podfile.lock', 'hosts/ios/MizarLynxImageService.podspec',
    'hosts/ios/Mizar/Info.plist',
    'hosts/ios/Mizar/LaunchScreen.storyboard', 'hosts/ios/Mizar/PrivacyInfo.xcprivacy');
  const entitlements = 'hosts/ios/Mizar/Mizar.entitlements';
  if (await lstat(resolve(root, entitlements)).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; })) sources.push(entitlements);
  const entries = [];
  for (const path of sources.sort()) {
    const file = resolve(root, path), info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 4 * 1024 * 1024) throw new Error('iOS development source identity cannot read a nonordinary or oversized file.');
    entries.push([path, sha((await readFile(file, 'utf8')).replaceAll('\r\n', '\n'))]);
  }
  // iOS 不打包 Android/Harmony 专属配置和首次启动门禁；其余共享配置仍参与校验。
  const iosConfiguration = Object.fromEntries(Object.entries(nativeConfiguration).filter(
    ([key]) => key !== 'privacy' && key !== 'android' && key !== 'harmony',
  ));
  return Object.freeze({ schema: 1, platform: 'ios', appId, environment,
    moduleFingerprint: readModulePlan(root).fingerprint,
    nativeFingerprint: sha(JSON.stringify({ schema: 1, entries, native: canonical(iosConfiguration) })) });
}

// A fresh process reads config after an editor save; only public identity hashes
// leave this command. It never imports native-local/signing or stages any host.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { default: config } = await import(pathToFileURL(resolve(root, 'mizar.config.ts')).href);
  process.stdout.write(JSON.stringify(await readIOSDevBaseIdentity(root, {
    appId: config.appId, environment: process.env.MIZAR_ENVIRONMENT || 'development', nativeConfiguration: config.native,
  })) + '\n');
}
