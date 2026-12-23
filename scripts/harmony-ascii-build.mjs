import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import JSON5 from 'json5';
import { spawnTool } from './tool-process.mjs';

const OWNER = 'mizar-harmony-ascii-build-v1';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = message => { throw new Error(`Harmony build projection: ${message}`); };
export const harmonyAcceptsProjectPath = value => typeof value === 'string' && /^[A-Za-z0-9_@(). /:\\-]+$/.test(value);
function within(root, file) { const name = path.relative(root, file); return !!name && !path.isAbsolute(name) && name !== '..' && !name.startsWith('..' + path.sep); }
function ordinary(file, maximum = 1024 * 1024 * 1024) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maximum) fail('input/output must be a bounded ordinary file');
  return fs.readFileSync(file);
}
function member(base, name) {
  if (typeof name !== 'string' || name.includes('\\') || name.split('/').some(part => !part || part === '.' || part === '..')) fail('invalid input member');
  const result = path.resolve(base, name);
  if (!within(base, result)) fail('input member escaped project');
  let directory = path.dirname(result);
  while (directory !== base) { if (fs.lstatSync(directory).isSymbolicLink()) fail('input directory cannot be a symlink'); directory = path.dirname(directory); }
  return result;
}
function files(directory, prefix = '') {
  if (fs.lstatSync(directory).isSymbolicLink()) fail('input directory cannot be a symlink');
  return fs.readdirSync(directory).sort().flatMap(name => {
    const file = path.join(directory, name), stat = fs.lstatSync(file), relative = prefix + name;
    if (stat.isSymbolicLink()) fail('input cannot be a symlink');
    if (stat.isDirectory()) return files(file, relative + '/');
    if (!stat.isFile()) fail('input must be an ordinary file');
    return [relative];
  });
}

/** Freeze the already validated module projection. No source checkout is moved,
 * linked, or used as a dependency. Only declared project inputs are copied;
 * signing keys/local config stay at their original paths and are resolved by
 * this project's existing identity hook in memory, exactly as in a normal build.
 * Every invocation owns a fresh cache, isolated by identity and input digest. */
export function prepareHarmonyAsciiBuild(root, plan, options = {}) {
  root = fs.realpathSync(root);
  const host = fs.realpathSync(plan.cwd);
  if (plan.platform !== 'harmony' || !within(root, host)) fail('expected this project\'s Harmony host');
  const artifactPaths = options.artifactPaths || path;
  const nativeExpected = artifactPaths.relative(artifactPaths.resolve(plan.cwd), artifactPaths.resolve(plan.source));
  if (!nativeExpected || nativeExpected === '..' || nativeExpected.startsWith('..' + artifactPaths.sep) || artifactPaths.isAbsolute(nativeExpected)) fail('artifact does not belong to selected host');
  // 先按宿主路径规则检查归属，再转成逻辑成员；Windows 的反斜杠不能直接传给 member。
  let expected = nativeExpected.split(artifactPaths.sep).join('/');
  // DevTools 自选材料由外层签名工具使用，Hvigor 只能提供本轮同一产品的未签名中间包。
  const direct = plan.devtoolsDirect === true;
  if (direct) {
    if (plan.harmonyEmulator || !['app', 'explorer'].includes(plan.profile)) fail('invalid direct signing product');
    expected = expected.replace(/-signed\.hap$/, '-unsigned.hap');
    if (expected !== '.generated/mizar-entry/build/' + plan.profile + '/outputs/' + plan.profile + '/entry-' + plan.profile + '-unsigned.hap') {
      fail('unexpected unsigned HAP path');
    }
  }
  const projected = path.join(host, '.generated/mizar-entry');
  const receiptFile = path.join(projected, '.mizar-projection.json');
  const receiptBytes = ordinary(receiptFile, 2 * 1024 * 1024), receipt = JSON.parse(receiptBytes);
  if (receipt.owner !== 'mizar-harmony-entry-projection-v1' || !Array.isArray(receipt.files)
      || receipt.files.length > 8192 || new Set(receipt.files).size !== receipt.files.length) fail('module ownership receipt is invalid');
  const inputs = new Map(), originals = new Map([[receiptFile, sha(receiptBytes)]]);
  const input = (file, destination) => { const bytes = ordinary(file); inputs.set(destination, bytes); originals.set(file, sha(bytes)); return bytes; };
  for (const name of receipt.files) {
    const bytes = input(member(projected, name), '.generated/mizar-entry/' + name);
    if (sha(bytes) !== receipt.fileHashes?.[name]) fail('prepared module changed; prepare it again before building');
  }
  for (const name of files(path.join(host, 'AppScope'))) input(member(path.join(host, 'AppScope'), name), 'AppScope/' + name);
  for (const name of ['oh-package.json5', 'oh-package-lock.json5', 'hvigor/hvigor-config.json5']) {
    if (fs.existsSync(path.join(host, name))) input(member(host, name), name);
  }
  // Do not duplicate certificates, passwords or a local native-signing file.
  // The original identity hook reapplies signing only to Hvigor's in-memory model.
  const profile = JSON5.parse(input(path.join(host, 'build-profile.json5'), 'build-profile.json5').toString());
  profile.app.signingConfigs = [];
  for (const product of profile.app.products) {
    delete product.signingConfig;
    // 模拟器及显式指定本机 SDK 的 Debug 调试仅在临时工程跟随 DevEco，保留兼容和目标 API。
    if (plan.harmonyEmulator || (plan.localDebugSdk && plan.configuration === 'debug')) delete product.compileSdkVersion;
  }
  inputs.set('build-profile.json5', Buffer.from(JSON.stringify(profile, null, 2)));
  for (const relative of ['mizar.workspace.json', '.mizar.native.local.json', 'hosts/harmony/hvigor/mizar-native-identity.cjs',
    'scripts/native-identity.cjs', 'scripts/native-local.cjs', 'scripts/harmony-local-signing.cjs',
    'scripts/harmony-profile-verification.cjs', 'scripts/harmony-signing-tools.cjs']) {
    if (direct && relative === '.mizar.native.local.json') continue;
    const file = path.join(root, relative);
    if (fs.existsSync(file)) originals.set(file, sha(ordinary(file)));
  }
  input(path.join(root, 'mizar.workspace.json'), 'mizar.workspace.json');
  // The real font-glue CMake deliberately resolves its canonical database guard
  // from the owning workspace. Preserve that exact source closure in the mirror.
  const nativeGuard = 'plugins/tasks/native/harmony/cpp';
  if (fs.existsSync(path.join(root, nativeGuard))) {
    for (const name of files(path.join(root, nativeGuard))) input(member(path.join(root, nativeGuard), name), nativeGuard + '/' + name);
  }
  // A licensed HAR or native type package is copied only when this projected
  // module explicitly declares it, and only from inside this application.
  const depName = '.generated/mizar-entry/oh-package.json5';
  const declaration = JSON5.parse(inputs.get(depName).toString());
  for (const group of ['dependencies', 'devDependencies']) for (const [name, value] of Object.entries(declaration[group] || {})) {
    if (typeof value !== 'string' || !value.startsWith('file:')) continue;
    const source = path.resolve(projected, value.slice(5));
    if (within(projected, source)) continue; // Already copied from its owned receipt.
    if (!within(root, source) || !within(root, fs.realpathSync(source))) fail('file dependency must belong to this application');
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) fail('file dependency cannot be a symlink');
    const stem = sha(Buffer.from(name)).slice(0, 16), destination = 'dependencies/' + stem + (stat.isFile() ? path.extname(source) : '');
    if (stat.isDirectory()) for (const relative of files(source)) input(member(source, relative), destination + '/' + relative);
    else input(source, destination);
    declaration[group][name] = 'file:../../' + destination;
  }
  inputs.set(depName, Buffer.from(JSON.stringify(declaration, null, 2)));
  const identity = sha(Buffer.from(JSON.stringify({ root, bundleId: plan.bundleId, profile: plan.profile, configuration: plan.configuration, harmonyEmulator: plan.harmonyEmulator,
    devtoolsDirect: direct || undefined, inputs: [...inputs].map(([name, bytes]) => [name, sha(bytes)]), originals: [...originals] })));
  const base = options.tempDirectory || os.tmpdir();
  if (!harmonyAcceptsProjectPath(base)) fail('system temporary directory must have an ASCII path; configure TMPDIR to an ASCII directory');
  const directory = fs.mkdtempSync(path.join(base, 'mizar-harmony-' + identity.slice(0, 16) + '-'));
  fs.chmodSync(directory, 0o700);
  const token = `${OWNER}:${identity}`;
  fs.writeFileSync(path.join(directory, '.mizar-build-owner'), token, { mode: 0o600 });
  const write = (name, bytes) => { const target = path.join(directory, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes, { mode: 0o600 }); };
  try {
    for (const [name, bytes] of inputs) write(name, bytes);
    const guards = [...originals].map(([file, digest]) => ({ file, digest }));
    write('mizar-input-guard.cjs', `'use strict';\nconst fs=require('node:fs'),crypto=require('node:crypto');\nmodule.exports=()=>{for(const entry of ${JSON.stringify(guards)}){const stat=fs.lstatSync(entry.file);if(!stat.isFile()||stat.isSymbolicLink()||crypto.createHash('sha256').update(fs.readFileSync(entry.file)).digest('hex')!==entry.digest)throw new Error('Harmony build input changed during compilation');}};\n`);
    const identityOptions = direct
      ? JSON.stringify({ devtoolsDirect: { profile: plan.profile, bundleId: plan.bundleId } })
      : '{ emulator: ' + (plan.harmonyEmulator === true) + ' }';
    write('hvigorfile.ts', `import { hvigor } from '@ohos/hvigor';\nimport { appTasks, OhosPluginId, OhosAppContext } from '@ohos/hvigor-ohos-plugin';\nconst verify = require('./mizar-input-guard.cjs');\nverify();\nconst { configureHarmonyWorkspaceIdentity } = require(${JSON.stringify(path.join(host, 'hvigor/mizar-native-identity.cjs'))});\nhvigor.getRootNode().afterNodeEvaluate(node => { verify(); const context = node.getContext(OhosPluginId.OHOS_APP_PLUGIN) as OhosAppContext; configureHarmonyWorkspaceIdentity(context, ${JSON.stringify(host)}, ${identityOptions}); });\nexport default { system: appTasks, plugins: [] };\n`);
  } catch (error) { fs.rmSync(directory, { recursive: true, force: true }); throw error; }
  const verify = () => { for (const [file, digest] of originals) if (sha(ordinary(file)) !== digest) fail('input changed during compilation; previous archived artifact preserved'); };
  return {
    directory, identity, source: path.join(directory, expected), verify,
    recover() {
      verify();
      const name = !direct && plan.signing === 'configured-harmony-signature' && !fs.existsSync(path.join(directory, expected)) ? expected.replace(/-signed\.hap$/, '-unsigned.hap') : expected;
      const source = member(directory, name), bytes = ordinary(source);
      if (!bytes.length) fail('build returned an empty artifact');
      const destination = path.join(host, name); fs.mkdirSync(path.dirname(destination), { recursive: true });
      const pending = destination + '.ascii-pending-' + identity.slice(0, 16);
      fs.writeFileSync(pending, bytes, { flag: 'wx', mode: 0o600 });
      fs.renameSync(pending, destination);
      return destination;
    },
    cleanup() {
      if (fs.readFileSync(path.join(directory, '.mizar-build-owner'), 'utf8') !== token || path.dirname(directory) !== path.resolve(base)) fail('temporary directory ownership changed');
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** Log only native compiler/install output; no argv/environment or signing data.
 * Retain failure diagnostics in the real project, never in the removed mirror. */
export async function runHarmonyAsciiBuild(root, plan, { signal, spawn = spawnTool } = {}) {
  const projection = prepareHarmonyAsciiBuild(root, plan);
  const logs = path.resolve(root, '.cache/native-logs/harmony'); fs.mkdirSync(logs, { recursive: true });
  const log = path.join(logs, `${plan.profile}-${plan.configuration}-${projection.identity.slice(0, 16)}-${Date.now()}.log`);
  const descriptor = fs.openSync(log, 'wx', 0o600);
  const run = (command, args) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Native build interrupted'));
    const child = spawn(command, args, { cwd: projection.directory, env: plan.environment, stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    const abort = () => child.kill('SIGTERM'); signal?.addEventListener('abort', abort, { once: true });
    for (const [stream, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) stream?.on('data', bytes => { fs.writeSync(descriptor, bytes); output.write(bytes); });
    let problem; child.once('error', error => { problem = error; });
    child.once('close', code => { signal?.removeEventListener('abort', abort); code === 0 && !problem && !signal?.aborted ? resolve() : reject(new Error(`Harmony native command failed (${code ?? 'launch'}); diagnostics: ${log}`)); });
  });
  try {
    console.log('[Mizar] Harmony 使用隔离的 ASCII 原生构建目录；项目保持原位置。');
    if (!plan.environment.MIZAR_OHPM) fail('OHPM is required for the isolated build');
    await run(plan.environment.MIZAR_OHPM, ['install', '--all']);
    await run(plan.command, plan.args);
    projection.recover();
    return { identity: projection.identity, log, isolated: true };
  } finally { fs.closeSync(descriptor); projection.cleanup(); }
}
