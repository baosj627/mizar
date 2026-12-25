import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { resolve, delimiter } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pluginDirectory } from './rust-paths.mjs';

export const rustVersion = '1.101.0';
const rustupVersion = '1.29.4';
// static.rust-lang.org/rustup/archive/<version>/<host>/rustup-init[.exe].sha256
const installers = {
  'aarch64-apple-darwin': '217d1f3386b158fa54c14e234bf59b060abfb955d511e2603e94ace0467796f8',
  'x86_64-apple-darwin': 'f97e49b1b02ec47930267463c8f1167971e1cef8b664ef98eabb891cdd420d40',
  'x86_64-unknown-linux-gnu': 'dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13',
  'aarch64-unknown-linux-gnu': '62688ed6e38d7331725d3d7d6029811188350be85d74f07f6edf22929a8a9125',
  'x86_64-pc-windows-msvc': '0dc87b5146cae6cc2f7dd73ba0c44d5937cdbb50b3937d6a5bb3b9a8f303876b',
  'aarch64-pc-windows-msvc': '0d1c9c7694cc96d5d578fbc014b0dad3ee9672759a8647e2db36198ba9fa8297'
};

function ensureManager(dir, host, suffix) {
  const bin = resolve(dir, 'rustup' + suffix);
  const check = file => createHash('sha256').update(readFileSync(file)).digest('hex') === installers[host];
  if (existsSync(bin) && check(bin)) return bin;
  mkdirSync(dir, { recursive: true });
  const dl = bin + '.' + randomUUID();
  try {
    execFileSync('curl' + suffix, ['-q', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
      '--connect-timeout', '15', '--max-time', '240', '--retry', '2', '--output', dl,
      'https://static.rust-lang.org/rustup/archive/' + rustupVersion + '/' + host + '/rustup-init' + suffix],
    { stdio: 'inherit' });
    if (!check(dl)) throw new Error('rustup 安装程序 SHA-256 校验失败');
    chmodSync(dl, 0o755);
    renameSync(dl, bin);
    return bin;
  } finally { rmSync(dl, { force: true }); }
}

// Run rustup itself, NOT rustup-init: no shims, login scripts, registry edits or global defaults.
export function managedRust(root, targets = []) {
  const arch = { arm64: 'aarch64', x64: 'x86_64' }[process.arch];
  const os = { darwin: 'apple-darwin', linux: 'unknown-linux-gnu', win32: 'pc-windows-msvc' }[process.platform];
  const host = arch + '-' + os;
  if (!Object.hasOwn(installers, host)) throw new Error('此主机不支持 Rust 源码构建，请使用预编译插件');
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const dir = pluginDirectory(root, '.cache/mizar-rust/toolchain', host);
  const toolchain = rustVersion + '-' + host;
  const env = { ...process.env, CARGO_HOME: resolve(dir, 'cargo'), RUSTUP_HOME: resolve(dir, 'rustup-home'),
    RUSTUP_TOOLCHAIN: toolchain, RUSTUP_DIST_SERVER: 'https://static.rust-lang.org', RUSTUP_AUTO_INSTALL: '0',
    CARGO_NET_OFFLINE: 'true', RUSTUP_DOWNLOAD_TIMEOUT: '180' };
  const tool = resolve(env.RUSTUP_HOME, 'toolchains', toolchain);
  const bin = pluginDirectory(root, tool, 'bin');
  pluginDirectory(root, env.CARGO_HOME);
  const cargo = resolve(bin, 'cargo' + suffix);
  const rustc = resolve(bin, 'rustc' + suffix);
  const ready = target => {
    const lib = resolve(tool, 'lib/rustlib', target, 'lib');
    return existsSync(lib) && readdirSync(lib).some(name => /^libcore-.*\.rlib$/.test(name));
  };
  const missing = [...new Set(targets)].filter(target => !ready(target));
  const installed = () => existsSync(cargo) && existsSync(rustc) && ready(host);
  if (!installed() || missing.length) {
    if (env.MIZAR_RUST_OFFLINE === '1') throw new Error('离线模式缺少 Rust ' + rustVersion + ' 或目标库，请联网执行 setup 或恢复匹配的预编译库');
    console.log('[Mizar Rust] 自动准备项目工具链 ' + rustVersion + ' ' + missing.join(', '));
    const manager = ensureManager(dir, host, suffix);
    const args = installed() ? ['target', 'add', '--toolchain', toolchain, ...missing]
      : ['toolchain', 'install', toolchain, '--profile', 'minimal', '--no-self-update',
        ...(missing.length ? ['--target', missing.join(',')] : [])];
    execFileSync(manager, args, { cwd: dir, env, stdio: 'inherit' });
    if (!installed() || !targets.every(ready)) throw new Error('Rust 工具链不完整，请重试 setup');
  }
  for (const key of ['RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER', 'RUSTFLAGS', 'CARGO_BUILD_RUSTFLAGS']) delete env[key];
  env.PATH = bin + delimiter + (process.env.PATH || '');
  env.RUSTC = rustc;
  env.CARGO_ENCODED_RUSTFLAGS = '--remap-path-prefix=' + root + '=/mizar';
  return { cargo, env };
}
