import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { inspectFrescoElf } from './fresco-elf.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const lock = JSON.parse(fs.readFileSync(new URL('./fresco-lock.json', import.meta.url), 'utf8'));
const cache = path.join(root, '.cache/upstream/android');
const archives = path.join(cache, 'fresco-archives'), source = path.join(cache, `fresco-${lock.fresco.version}`), output = path.join(cache, `fresco-output-${lock.fresco.version}`);
const ndk = process.env.MIZAR_FRESCO_NDK || path.join(cache, 'tools', lock.ndk.directory);
const tools = path.join(ndk, 'toolchains/llvm/prebuilt', process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64', 'bin');
const abis = (process.argv.find(v => v.startsWith('--abis='))?.slice(7) || 'arm64-v8a,x86_64').split(',');
if (!abis.length || new Set(abis).size !== abis.length || abis.some(v => !['arm64-v8a', 'x86_64', 'armeabi-v7a', 'x86'].includes(v))) throw new Error('Invalid ABI list');
const sharedFlags = '-Wl,--build-id -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.status !== 0) throw new Error(`${path.basename(command)} failed (${result.status}): ${result.stderr || result.error?.message || result.stdout}`);
  return result.stdout;
}
function obtain(row) {
  const target = path.join(archives, row.archive);
  if (!fs.existsSync(target)) run('curl', ['-fL', '--retry', '2', '--max-time', '120', row.url, '-o', target]);
  if (hash(fs.readFileSync(target)) !== row.sha256) throw new Error('Archive SHA-256 mismatch: ' + row.archive);
  return target;
}
function unpack(archive, directory) {
  fs.mkdirSync(directory, { recursive: true });
  // All inputs are immutable, hash-checked upstream source archives; no Git/NPM project is created.
  run('tar', ['-xzf', archive, '--strip-components=1', '-C', directory]);
}
function inventory(directory, base = directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return inventory(file, base);
    if (!entry.isFile()) throw new Error('Unexpected link/special file in SDK source: ' + file);
    return [{ file: path.relative(base, file), sha256: hash(fs.readFileSync(file)) }];
  }).sort((a, b) => a.file.localeCompare(b.file));
}
fs.mkdirSync(archives, { recursive: true }); fs.mkdirSync(output, { recursive: true });
if (!fs.existsSync(path.join(ndk, 'ndk-build'))) throw new Error('Provide an already installed NDK via MIZAR_FRESCO_NDK; this script does not accept SDK license terms');
const ndkVersion = fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8').match(/Pkg.Revision\s*=\s*([^\n]+)/)?.[1];
if (ndkVersion !== lock.ndk.version) throw new Error('Fresco requires fixed upstream NDK ' + lock.ndk.version + ' for its full dynamic ABI; alternate NDK trials are not distributable');
const upstreamArchive = obtain(lock.fresco);
if (!fs.existsSync(path.join(source, 'gradle.properties'))) unpack(upstreamArchive, source);
// Compare all actual JNI code/makefiles against a pristine pinned extraction.
const pristine = path.join(output, 'pristine');
if (!fs.existsSync(path.join(pristine, 'gradle.properties'))) unpack(upstreamArchive, pristine);
const sourceFiles = [];
for (const row of lock.targets) {
  const relative = `${row.module}/src/main/jni`;
  const expected = inventory(path.join(pristine, relative));
  const actual = inventory(path.join(source, relative));
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Fixed upstream JNI source has changed: ' + relative);
  sourceFiles.push(...expected.map(file => ({ ...file, file: relative + '/' + file.file })));
  fs.mkdirSync(path.join(source, row.module, 'nativedeps/merge'), { recursive: true });
}
const dependencies = [];
for (const row of lock.dependencies) {
  const archive = obtain(row), depSource = path.join(output, 'dependencies', row.directory);
  if (!fs.existsSync(depSource)) unpack(archive, depSource);
  const pristineDependency = path.join(output, 'pristine-dependencies', row.directory);
  if (!fs.existsSync(pristineDependency)) unpack(archive, pristineDependency);
  const dependencyFiles = inventory(depSource);
  if (JSON.stringify(dependencyFiles) !== JSON.stringify(inventory(pristineDependency))) throw new Error('Fixed decoder dependency source has changed: ' + row.directory);
  for (const module of row.modules) {
    const merge = path.join(source, module, 'nativedeps/merge', row.directory);
    fs.mkdirSync(merge, { recursive: true });
    fs.cpSync(depSource, merge, { recursive: true });
    // Same merge order as Fresco build.gradle: upstream then Fresco's exact Android.mk/config headers.
    fs.cpSync(path.join(source, module, 'src/main/jni/third-party', row.directory), merge, { recursive: true });
  }
  dependencies.push({ ...row, sourceFiles: dependencyFiles });
}
const reports = [];
for (const row of lock.targets) {
  // ndk-build removes unrelated installed libraries from NDK_LIBS_OUT. Each
  // target needs its own actual install root before collecting the five SOs.
  const installed = path.join(output, 'built', row.target);
  const args = ['NDK_PROJECT_PATH=null', 'NDK_APPLICATION_MK=../Application.mk', `NDK_OUT=${path.join(output, 'obj', row.target)}`, `NDK_LIBS_OUT=${installed}`, `APP_ABI=${abis.join(' ')}`, 'APP_PLATFORM=android-21', `APP_LDFLAGS=${sharedFlags}`, '-C', path.join(source, row.module, 'src/main/jni', row.target), '-j4'];
  console.log(`[Fresco ${lock.fresco.version}] source build ${row.target}: ${abis.join(', ')}`);
  const build = run(path.join(ndk, 'ndk-build'), args);
  fs.writeFileSync(path.join(output, row.target + '.build.log'), build);
  const aarName = `${row.artifact}-${lock.fresco.version}.aar`;
  const aar = obtain({ archive: aarName, sha256: row.aarSha256, url: `https://repo.maven.apache.org/maven2/com/facebook/fresco/${row.artifact}/${lock.fresco.version}/${aarName}` });
  for (const abi of abis) {
    const file = path.join(output, 'jni', abi, row.name);
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(path.join(installed, abi, row.name), file);
    const data = fs.readFileSync(file), elf = inspectFrescoElf(data);
    const original = spawnSync('unzip', ['-p', aar, `jni/${abi}/${row.name}`], { maxBuffer: 16 * 1024 * 1024 });
    if (original.status !== 0 || original.stdout.length === 0) throw new Error('Original AAR ABI member missing');
    const oldFile = path.join(output, 'original', abi, row.name);
    fs.mkdirSync(path.dirname(oldFile), { recursive: true }); fs.writeFileSync(oldFile, original.stdout);
    const old = inspectFrescoElf(original.stdout);
    const defined = file => run(path.join(tools, 'llvm-nm'), ['--dynamic', '--defined-only', '--format=posix', file]).trim().split('\n').filter(Boolean).map(line => line.split(/\s+/)[0]).sort();
    const exports = defined(file), oldExports = defined(oldFile), jni = exports.filter(v => v === 'JNI_OnLoad' || v.startsWith('Java_')), oldJni = oldExports.filter(v => v === 'JNI_OnLoad' || v.startsWith('Java_'));
    if (elf.soname !== old.soname || elf.machine !== old.machine || JSON.stringify(elf.needed.slice().sort()) !== JSON.stringify(old.needed.slice().sort()) || JSON.stringify(jni) !== JSON.stringify(oldJni) || jni.length === 0) throw new Error('Native linkage/JNI identity changed: ' + abi + '/' + row.name);
    const removedExports = oldExports.filter(v => !exports.includes(v));
    if (removedExports.length) throw new Error('Original SDK dynamic export was removed: ' + abi + '/' + row.name + ': ' + removedExports.join(', '));
    const abiChanges = old.exports.filter(before => {
      const after = elf.exports.find(symbol => symbol.name === before.name);
      return !after || after.type !== before.type || after.binding !== before.binding || after.visibility !== before.visibility || [1, 6].includes(before.type) && after.size !== before.size;
    });
    if (abiChanges.length) throw new Error('SDK symbol type/binding/visibility/object-TLS size changed: ' + abi + '/' + row.name);
    const versionedImports = file => run(path.join(tools, 'llvm-nm'), ['--dynamic', '--undefined-only', '--format=posix', file]).trim().split('\n').filter(Boolean).map(line => { const [name, binding] = line.split(/\s+/); return { name, binding }; }).sort((a, b) => a.name.localeCompare(b.name));
    const imported = versionedImports(file), oldImported = versionedImports(oldFile);
    if (JSON.stringify(imported) !== JSON.stringify(oldImported) || JSON.stringify(elf.imports) !== JSON.stringify(old.imports)) throw new Error('SDK import/version/binding changed; provider review is required: ' + abi + '/' + row.name);
    if (!elf.bindNow || elf.executableStack || !elf.loadAligned16KiB || !elf.relroEndAligned16KiB) throw new Error('Strict 16KiB/security validation failed: ' + abi + '/' + row.name);
    reports.push({ ...row, abi, path: file, bytes: data.length, sha256: hash(data), ...elf, original: { aarSha256: row.aarSha256, sha256: hash(original.stdout), ...old }, jniExports: jni, definedExports: exports, versionedImports: imported, importsUnchanged: true, exportDiff: { removed: removedExports, added: exports.filter(v => !oldExports.includes(v)), abiChanges } });
  }
}
// A successful report requires all actual collected outputs to still exist
// after every SDK install step, not merely successful per-target compilation.
for (const row of reports) if (hash(fs.readFileSync(row.path)) !== row.sha256) throw new Error('Collected SDK output disappeared or changed: ' + row.path);
// Full original license files, not a URL-only attribution, travel with native output.
const licenses = [['Fresco-MIT.txt', path.join(source, 'LICENSE')], ['GIF-COPYING.txt', path.join(output, 'dependencies/giflib/COPYING')], ['WebP-COPYING.txt', path.join(output, 'dependencies/libwebp-1.3.2/COPYING')], ['WebP-PATENTS.txt', path.join(output, 'dependencies/libwebp-1.3.2/PATENTS')], ['JPEG-LICENSE.md', path.join(output, 'dependencies/libjpeg-turbo-2.1.5.1/LICENSE.md')], ['JPEG-README.ijg', path.join(output, 'dependencies/libjpeg-turbo-2.1.5.1/README.ijg')], ['Android-NDK-NOTICE.txt', path.join(ndk, 'NOTICE')]];
let notice = fs.readFileSync(new URL('./fresco-notice.txt', import.meta.url), 'utf8');
for (const [name, file] of licenses) { const text = fs.readFileSync(file, 'utf8'); fs.mkdirSync(path.join(output, 'licenses'), { recursive: true }); fs.copyFileSync(file, path.join(output, 'licenses', name)); notice += `\n\n===== ${name} =====\n${text}`; }
fs.writeFileSync(path.join(output, 'mizar-fresco-native-notices.txt'), notice);
const report = { schema: 1, passed: true, verification: 'Actual pinned SDK source build and ELF/JNI inspection; not packaged or device acceptance', source: lock.fresco, sourceFiles, dependencies, abis, ndkVersion: fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8').match(/Pkg.Revision\s*=\s*([^\n]+)/)?.[1], compiler: run(path.join(tools, 'clang'), ['--version']).trim(), linker: run(path.join(tools, 'ld.lld'), ['--version']).trim(), flags: sharedFlags, androidAPI: 21, reports, notices: path.join(output, 'mizar-fresco-native-notices.txt') };
fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: true, libraries: reports.length, abis, report: path.join(output, 'report.json') }));
