import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { managedRust } from './rust-toolchain.mjs';
import { pluginDirectory } from './rust-paths.mjs';
import { inputHash, precompiled, publish } from './rust-prebuilt.mjs';
import { readModulePlan } from '../toolchains/modules/config.mjs';

// Trusted build definitions only. Project JSON selects IDs, never paths or commands.
const plugins = {
  'image-processing': {
    mode: 'enhancement', module: 'imageProcessing', crate: 'mizar_image',
    android: { source: 'mizar_image_jni.c', libs: ['jnigraphics'] },
    iosFlag: 'MIZAR_RUST_IMAGE'
  },
  'svga-processing': {
    mode: 'enhancement', module: 'svga', crate: 'mizar_svga',
    android: { source: 'mizar_svga_jni.c', libs: ['z'] }, iosFlag: 'MIZAR_RUST_SVGA'
  },
  'file-processing': {
    mode: 'enhancement', module: 'nativeTasks', crate: 'mizar_file',
    android: { source: 'mizar_file_jni.c', libs: ['z'] }, iosFlag: 'MIZAR_RUST_FILE'
  },
  'runtime-policy': {
    mode: 'enhancement', module: 'nativeTasks', crate: 'mizar_policy',
    android: { source: 'mizar_policy_jni.c', libs: [] }, iosFlag: 'MIZAR_RUST_POLICY'
  },
  'decimal-processing': {
    mode: 'enhancement', module: 'nativeTasks', crate: 'mizar_decimal',
    android: { source: 'mizar_decimal_jni.c', libs: [] }, iosFlag: 'MIZAR_RUST_DECIMAL'
  },
  'geo-processing': {
    mode: 'enhancement', module: 'nativeTasks', crate: 'mizar_geo',
    android: { source: 'mizar_geo_jni.c', libs: [] }, iosFlag: 'MIZAR_RUST_GEO'
  }
};
const targets = {
  android: {
    'arm64-v8a': ['aarch64-linux-android'], 'armeabi-v7a': ['armv7-linux-androideabi'],
    x86_64: ['x86_64-linux-android'], x86: ['i686-linux-android']
  },
  ios: { iphoneos: ['aarch64-apple-ios'], iphonesimulator: ['aarch64-apple-ios-sim', 'x86_64-apple-ios'] },
  harmony: { 'arm64-v8a': ['aarch64-unknown-linux-ohos'], x86_64: ['x86_64-unknown-linux-ohos'] }
};

function validPlugin(id) {
  if (!Object.hasOwn(plugins, id)) throw new Error('未知 Rust 插件：' + id);
  return plugins[id];
}

export function enabledRustPlugins(root, override = process.env.MIZAR_RUST_PLUGINS, platform) {
  if (platform !== undefined && !Object.hasOwn(targets, platform)) throw new Error('请选择 android、ios 或 harmony');
  let selected = [];
  if (override !== undefined) {
    selected = override === 'none' ? [] : override.split(',').map(id => id.trim());
  } else {
    const path = resolve(root, 'mizar.rust.json');
    if (!existsSync(path)) return [];
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 65536) throw new Error('mizar.rust.json 不是有效的本地配置文件');
    const config = JSON.parse(readFileSync(path, 'utf8'));
    if (config?.schema !== 1 || !config.plugins || typeof config.plugins !== 'object' ||
        Array.isArray(config.plugins) || Object.keys(config).some(k => !['schema', 'plugins'].includes(k))) {
      throw new Error('mizar.rust.json 需要 schema: 1 和 plugins 对象');
    }
    for (const [id, on] of Object.entries(config.plugins)) {
      validPlugin(id);
      if (typeof on === 'boolean') {
        if (on) selected.push(id);
      } else {
        if (!Array.isArray(on) || !on.length || on.some(p => typeof p !== 'string' || !Object.hasOwn(targets, p))) {
          throw new Error(id + ' 需要布尔值或非空平台列表（android、ios、harmony）');
        }
        // Without a platform the CLI reports whether any host uses this plugin.
        if (platform === undefined || on.includes(platform)) selected.push(id);
      }
    }
  }
  if (!selected.length) return [];
  const { enabled } = readModulePlan(root);
  return [...new Set(selected)].filter(id => enabled[validPlugin(id).module]);
}

export function rustPluginEnabled(root, id, platform) {
  validPlugin(id);
  return enabledRustPlugins(root, undefined, platform).includes(id);
}

// Native files are standalone implementation units, never bridge/registration code.
// List exact relative paths, not globs; replacement must not silently ship both.
export function implementationPlan(registry, selected, enabled, platform) {
  if (!Object.hasOwn(targets, platform)) throw new Error('请选择 android、ios 或 harmony');
  const result = [];
  const claimed = new Set();
  function claim(name) {
    if (claimed.has(name)) throw new Error('Rust 插件构建输入冲突：' + name);
    claimed.add(name);
  }
  for (const [id, plugin] of Object.entries(registry)) {
    if (!['enhancement', 'replacement'].includes(plugin.mode)) throw new Error('插件模式无效：' + id);
    if (!/^[a-z][a-z0-9-]*$/.test(id) || !/^[a-z][a-z0-9_]*$/.test(plugin.crate ?? '') ||
        !/^MIZAR_RUST_[A-Z0-9_]+$/.test(plugin.iosFlag ?? '')) throw new Error('插件注册无效：' + id);
    claim(plugin.crate);
    claim(plugin.iosFlag);
    if (!enabled[plugin.module]) continue;
    const rust = selected.includes(id);
    const native = !rust || plugin.mode === 'enhancement';
    const exclude = native ? [] : plugin.nativeSources?.[platform];
    const extension = { android: /\.java$/, ios: /^[\w-]+\.(?:m|mm|swift|c|cpp)$/, harmony: /^src\/main\/ets\/.+\.ets$/ }[platform];
    if (!Array.isArray(exclude) || (!native && !exclude.length) ||
        exclude.some(file => typeof file !== 'string' || !/^[\w-]+(?:\/[\w-]+)*\.\w+$/.test(file) || !extension.test(file))) {
      throw new Error('替代型插件必须声明独立的原生实现文件：' + id + '/' + platform);
    }
    exclude.forEach(claim);
    result.push({ id, module: plugin.module, mode: plugin.mode, rust, native, exclude,
      library: 'lib' + plugin.crate + (platform === 'android' ? '.so' : '.a') });
  }
  return result;
}

export function rustPluginPlan(root, platform) {
  return implementationPlan(plugins, enabledRustPlugins(root, undefined, platform), readModulePlan(root).enabled, platform);
}

export function excludeHarmonySources(writes, plugin) {
  for (const name of plugin.exclude) {
    if (!writes.delete(name)) throw new Error('未找到要替代的鸿蒙实现：' + name);
  }
}

export function rustIOSFlags(ids, registry = plugins, root) {
  const selected = ids.map(id => {
    if (!Object.hasOwn(registry, id)) throw new Error('未知 Rust 插件：' + id);
    return [id, registry[id]];
  });
  const plan = implementationPlan(Object.fromEntries(selected), ids,
    Object.fromEntries(selected.map(([, p]) => [p.module, true])), 'ios');
  // Retain the direct Xcode switch for image-processing. Other plugins are
  // linked from the trusted registry, without per-plugin xcconfig edits.
  const flags = ids.includes('image-processing') ? ['MIZAR_RUST_IMAGE=YES'] : [];
  const extra = plan.filter(p => p.id !== 'image-processing');
  if (extra.length) {
    flags.push('MIZAR_RUST_EXTRA_CPP=' + extra.map(p => registry[p.id].iosFlag + '=1').join(' '));
    flags.push('MIZAR_RUST_EXTRA_LIBS=' + extra.map(p =>
      '"$(SRCROOT)/../../.cache/mizar-rust/ios/$(PLATFORM_NAME)/' + p.library + '"').join(' ') +
      (ids.includes('file-processing') || ids.includes('svga-processing') ? ' -lz' : ''));
  }
  const exclude = plan.flatMap(p => p.exclude);
  if (root && exclude.length) {
    const pbx = readFileSync(resolve(root, 'hosts/ios/Mizar.xcodeproj/project.pbxproj'), 'utf8');
    for (const name of exclude) {
      const entries = pbx.split('\n').filter(line => line.includes('/* ' + name + ' in Sources */ ='));
      if (entries.length !== 1) throw new Error('iOS 替代实现必须对应唯一的编译源文件：' + name);
    }
  }
  if (exclude.length) flags.push('MIZAR_RUST_EXCLUDED=' + exclude.join(' '));
  return flags;
}

function run(root, command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' 执行失败，请核对上方工具链和目标架构提示');
}

function androidClang(workspace) {
  const env = process.env;
  const sdk = env.MIZAR_ANDROID_SDK || env.ANDROID_SDK_ROOT || env.ANDROID_HOME ||
    (process.platform === 'darwin' ? resolve(homedir(), 'Library/Android/sdk')
      : process.platform === 'win32' ? resolve(env.LOCALAPPDATA || homedir(), 'Android/Sdk') : resolve(homedir(), 'Android/Sdk'));
  const ndkDir = resolve(sdk, 'ndk');
  const ndk = env.MIZAR_ANDROID_NDK || env.ANDROID_NDK_HOME || env.ANDROID_NDK_ROOT;
  const installed = existsSync(ndkDir) ? readdirSync(ndkDir)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(id => resolve(ndkDir, id)) : [];
  const cached = ['android-ndk-r28c', 'android-ndk-r28b'].map(id => resolve(workspace, '.cache/upstream/android/tools', id));
  const roots = ndk ? [ndk] : [...cached, ...installed];
  const host = { darwin: 'darwin-x86_64', linux: 'linux-x86_64', win32: 'windows-x86_64' }[process.platform];
  for (const root of roots) {
    // Older linkers can emit a RELRO range outside the loadable segment;
    // Android 9 then rejects the library even though APK alignment checks pass.
    const meta = resolve(root, 'source.properties');
    if (!existsSync(meta) || !(Number(/^Pkg\.Revision\s*=\s*(\d+)/m.exec(readFileSync(meta, 'utf8'))?.[1]) >= 28)) continue;
    const path = resolve(root, 'toolchains/llvm/prebuilt', host, 'bin', process.platform === 'win32' ? 'clang.exe' : 'clang');
    if (existsSync(path)) return path;
  }
  throw new Error('Rust 插件需要 Android NDK r28 或更高版本，请配置 MIZAR_ANDROID_NDK');
}

function variants(platform, { abis, sdk }) {
  if (!Object.hasOwn(targets, platform)) throw new Error('请选择 android、ios 或 harmony');
  if (platform === 'ios' ? abis !== undefined : sdk !== undefined) throw new Error('iOS 使用 --sdk，其余平台使用 --abi');
  const list = sdk !== undefined ? [sdk] : abis ?? Object.keys(targets[platform]);
  if (!list.length || list.some(key => !Object.hasOwn(targets[platform], key))) {
    throw new Error('不支持的 ' + platform + ' 架构或 SDK：' + list.join(','));
  }
  return [...new Set(list)];
}

// A Rust staticlib includes compiler_builtins. On Apple platforms those can
// intercept another pod's arithmetic helpers before libSystem is linked.
// Keep only the crate's single LTO object and let the SDK supply its runtime.
function appleArchive(root, archive, crate) {
  const ar = (...args) => {
    const result = spawnSync('xcrun', ['ar', ...args], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw result.error || new Error(result.stderr.toString());
    return result.stdout;
  };
  const objects = ar('-t', archive).toString().split(/\r?\n/).filter(name =>
    name.startsWith(crate + '-') && name.endsWith('.o'));
  if (objects.length !== 1) throw new Error('iOS Rust 插件需要一个 LTO 目标文件：' + crate);
  const obj = resolve(dirname(archive), crate + '.o');
  publish(obj, temp => writeFileSync(temp, ar('-p', archive, objects[0])));
  const lib = resolve(dirname(archive), crate + '-ios.a');
  publish(lib, temp => run(root, 'xcrun', ['libtool', '-static', '-o', temp, obj]));
  return lib;
}

function withRustLock(root, action) {
  pluginDirectory(root, '.mizar/build-locks');
  pluginDirectory(root, '.cache/mizar-rust');
  const lock = acquireBuildOutputLock(root, 'rust-build', 'build');
  try { return action(); } finally { lock.release(); }
}

export function buildRustPlugins(root, platform, options = {}) {
  const keys = variants(platform, options);
  const plan = options.prebuild ? implementationPlan(plugins, Object.keys(plugins),
    Object.fromEntries(Object.values(plugins).map(p => [p.module, true])), platform) : rustPluginPlan(root, platform);
  const active = plan.filter(p => p.rust);
  const ids = active.map(p => p.id);
  if (!ids.length) return ids;
  return withRustLock(root, () => {
    const cache = resolve(root, '.cache/mizar-rust');
    const pending = [];
    for (const { id, library: binary } of active) {
      const plugin = plugins[id];
      const dir = pluginDirectory(root, 'plugins', id);
      if (platform === 'android') pluginDirectory(dir, 'native/android');
      for (const key of keys) {
        const output = resolve(pluginDirectory(cache, platform === 'android' ? 'android/jniLibs' : platform, key), binary);
        const hash = inputHash(dir, plugin, platform, targets[platform][key]);
        const job = { id, dir, binary, key, hash, platform, output };
        if (!options.prebuild && precompiled(job, false)) {
          console.log('[Mizar Rust] 预编译校验通过：' + [id, platform, key].join('/'));
        } else pending.push(job);
      }
    }
    if (pending.length) {
      if (process.env.MIZAR_RUST_PREBUILT_ONLY === '1') {
        throw new Error('缺少与源码匹配的预编译库：' + pending.map(j => j.id + '/' + platform + '/' + j.key).join(', '));
      }
      const clang = platform === 'android' ? androidClang(root) : undefined;
      const tools = managedRust(root, pending.flatMap(j => targets[platform][j.key]));
      for (const job of pending) {
        console.log('[Mizar Rust] 源码构建：' + [job.id, platform, job.key].join('/'));
        compile(root, job, tools, clang);
        if (job.hash !== inputHash(job.dir, plugins[job.id], platform, targets[platform][job.key])) {
          throw new Error('编译过程中插件源码已变化，请重新构建');
        }
        if (options.prebuild) precompiled(job, true);
      }
    }
    return ids;
  });
}

function compile(root, { id, dir, platform, key, output, binary, hash }, tools, clang) {
  const plugin = plugins[id];
  const manifest = resolve(dir, 'rust/Cargo.toml');
  // Do not trust old Cargo mtimes after switching branches/restoring caches.
  const cargo = pluginDirectory(root, '.cache/mizar-rust/cargo', id, hash.slice(0, 20));
  const libs = targets[platform][key].map(target => {
    run(root, tools.cargo, ['build', '--manifest-path', manifest, '--release', '--locked', '--offline',
      '--target-dir', cargo, '--target', target], tools.env);
    const archive = resolve(cargo, target, 'release', 'lib' + plugin.crate + '.a');
    return platform === 'ios' ? appleArchive(root, archive, plugin.crate) : archive;
  });
  if (platform === 'android') {
    const triple = targets.android[key][0].replace(/^armv7-/, 'armv7a-');
    publish(output, path => run(root, clang, [
      '--target=' + triple + '23', '-O3', '-shared', '-fPIC', '-s',
      '-Wl,-soname,' + binary + ',-z,max-page-size=16384,-z,common-page-size=16384,-z,relro,-z,now,--exclude-libs,ALL,--gc-sections,--no-undefined',
      '-I', resolve(dir, 'rust/include'), resolve(dir, 'native/android', plugin.android.source),
      ...libs, ...plugin.android.libs.map(lib => '-l' + lib), '-llog', '-landroid', '-lm', '-ldl', '-o', path
    ]));
  } else {
    publish(output, path => libs.length === 1
      ? copyFileSync(libs[0], path) : run(root, 'xcrun', ['lipo', '-create', ...libs, '-output', path]));
  }
}

function main(root, [command, name, ...args]) {
  if (command === 'plan' && !args.length) return console.log(JSON.stringify(rustPluginPlan(root, name)));
  if (command === 'enabled' && args.length <= 1) return console.log(rustPluginEnabled(root, name, args[0]));
  const options = {};
  if (args.length === 2 && args[0] === '--abi') options.abis = args[1].split(',');
  else if (args.length === 2 && args[0] === '--sdk') options.sdk = args[1];
  else if (args.length) throw new Error('参数无效，请使用 --abi 或 --sdk');
  if (command === 'build' || command === 'prebuild') return buildRustPlugins(root, name, { ...options, prebuild: command === 'prebuild' });
  if (command === 'setup') {
    const triples = variants(name, options).flatMap(key => targets[name][key]);
    return withRustLock(root, () => managedRust(root, triples));
  }
  if (command === 'test' && !name) {
    return withRustLock(root, () => {
      const { cargo, env } = managedRust(root);
      for (const id of ['rust-core', ...Object.keys(plugins)]) {
        run(root, cargo, ['test', '--lib', '--locked', '--offline', '--manifest-path',
          resolve(root, 'plugins', id, 'rust/Cargo.toml'), '--target-dir', resolve(root, '.cache/mizar-rust/tests', id)], env);
      }
    });
  }
  throw new Error('用法：node scripts/rust-plugins.mjs plan <平台> | enabled <插件名> [平台] | setup/build/prebuild <平台> [--abi 名称列表 | --sdk SDK] | test');
}

const file = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === file) {
  try { main(resolve(dirname(file), '..'), process.argv.slice(2)); }
  catch (error) { console.error('[Mizar Rust] ' + error.message); process.exitCode = 1; }
}
