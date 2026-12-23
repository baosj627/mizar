import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectElf, compareElf, inspectAndroidProviderSet } from './lynx-elf-audit.mjs';
import { selectAndroidNativeArtifacts } from './native-module-scope.mjs';
import { assertLayoutReadyBuild } from './lynx-source-audit.mjs';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const upstream = path.join(root, '.cache/upstream/android');
export const lock = JSON.parse(fs.readFileSync(new URL('./native-lock.json', import.meta.url), 'utf8'));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const run = (tool, args, options = {}) => execFileSync(tool, args, { maxBuffer: 128 * 1024 * 1024, ...options });
const members = file => run('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
const member = (file, name) => run('unzip', ['-p', file, name]);

export function assertAndroidSourceBuildHost(platform = process.platform) {
  if (platform === 'win32') throw new Error('The pinned Android upstream source-rebuild and strict Release audit toolchain is not available on Windows. Use the documented Linux x86_64 builder for source-rebuild artifacts; ordinary Windows Debug development does not require this toolchain.');
}

export function versionedPom(pom, version) {
  if (!/^[0-9][A-Za-z0-9.+_-]*$/.test(version) || /<!DOCTYPE|<!ENTITY/.test(pom)) throw new Error('Invalid local POM');
  const tokens = /<!--[^]*?-->|<\?[^]*?\?>|<\/?([\w:.-]+)\b[^>]*>/g;
  let depth = 0, start = -1, end = -1;
  for (const match of pom.matchAll(tokens)) {
    if (!match[1]) continue;
    if (match[0].startsWith('</')) { if (depth === 2 && match[1] === 'version' && start >= 0) { end = match.index; break; } depth--; }
    else { if (depth === 1 && match[1] === 'version') start = match.index + match[0].length; if (!match[0].endsWith('/>')) depth++; }
  }
  if (start < 0 || end < start || !/^[\s\w.+_-]+$/.test(pom.slice(start, end))) throw new Error('Missing explicit project version in pinned POM');
  return pom.slice(0, start) + version + pom.slice(end);
}
export function validateMembers(names) {
  if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length) throw new Error('Invalid/duplicate AAR members');
  for (const name of names) if (typeof name !== 'string' || !name || name.startsWith('/') || name.includes('\\') || name.includes('\0') || name.includes('\n') || name.includes('\r') || name.replace(/\/$/, '').split('/').some(part => !part || part === '..' || part === '.') ) throw new Error('Unsafe AAR member');
}
const pomPins = JSON.parse(fs.readFileSync(new URL('./metadata-lock.json', import.meta.url), 'utf8'));
function findCached(coordinate, extension, cache, metadataDirectory = path.join(upstream, 'metadata')) {
  const [group, name, version] = coordinate.split(':');
  const directory = path.join(cache, group, name, version);
  if (extension === 'pom') {
    const downloaded = path.join(metadataDirectory, `${name}-${version}.pom`);
    if (fs.statSync(downloaded, { throwIfNoEntry: false })) {
      assert.equal(digest(fs.readFileSync(downloaded)), pomPins[coordinate], 'Unpinned Maven POM: ' + coordinate);
      return downloaded;
    }
  }
  if (!fs.statSync(directory, { throwIfNoEntry: false })) return;
  for (const hash of fs.readdirSync(directory)) {
    const file = path.join(directory, hash, `${name}-${version}.${extension}`);
    if (fs.statSync(file, { throwIfNoEntry: false })) {
      if (extension === 'pom') assert.equal(digest(fs.readFileSync(file)), pomPins[coordinate], 'Unpinned cached POM: ' + coordinate);
      return file;
    }
  }
}
export function cached(coordinate, extension, cache) {
  const file = findCached(coordinate, extension, cache);
  if (file) return file;
  throw new Error(`Missing original ${extension}: ${coordinate}`);
}
export function readOriginalPom(coordinate, cache, replacementPom, metadataDirectory) {
  const file = findCached(coordinate, 'pom', cache, metadataDirectory);
  if (file) return fs.readFileSync(file, 'utf8');
  // Publishing changes only project/version. Gradle may retain just the AAR;
  // accept the inverse only if the bytes match the independently pinned original.
  const original = versionedPom(replacementPom, coordinate.split(':')[2]);
  assert.equal(digest(Buffer.from(original)), pomPins[coordinate], 'Recovered Maven POM differs from the official pin: ' + coordinate);
  return original;
}
export function receiptContainsSha(report, sha, { family, abi, library } = {}) {
  if (!report || report.passed !== true || !lock.abis.includes(abi) || typeof library !== 'string') return false;
  const rows = family === 'fresco' ? report.reports : ['lynx', 'primjs'].includes(family) ? report.results : report.comparisons;
  if (!Array.isArray(rows)) return false;
  const candidates = rows.filter(row => row.abi === abi && (row.name ?? row.library ?? path.basename(row.compiled?.file ?? row.current?.file ?? '')) === library);
  if (candidates.length !== 1) return false;
  const compiled = family === 'fresco' ? candidates[0] : ['lynx', 'primjs'].includes(family) ? candidates[0].compiled : candidates[0].current;
  return compiled?.sha256 === sha;
}
function readyArtifact(spec) {
  const abis = spec.abis ?? lock.abis, directory = path.join(upstream, spec.jni), reportPath = path.join(upstream, spec.report);
  if (!fs.existsSync(reportPath) || abis.some(abi => spec.libraries.some(name => !fs.existsSync(path.join(directory, abi, name))))) return false;
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  return report.passed === true && abis.every(abi => spec.libraries.every(name => receiptContainsSha(report, digest(fs.readFileSync(path.join(directory, abi, name))), { family: spec.family, abi, library: name })));
}
function ready(spec) {
  // A family is one coherent rebuild, not a mixture of old/new linked DSOs
  // observed while a producer is still replacing compiler outputs.
  return lock.artifacts.filter(item => item.family === spec.family).every(readyArtifact);
}
/** Retained and rebuilt real package DSOs, not fabricated symbols or SDK names. */
function providerFiles(cache, staging) {
  const byAbi = new Map(lock.abis.map(abi => [abi, new Map()]));
  for (const spec of [...lock.artifacts, ...lock.retainedProviders]) {
    const aar = cached(spec.coordinate, 'aar', cache);
    assert.equal(digest(fs.readFileSync(aar)), spec.aarSha256, 'Unexpected provider AAR');
    const names = members(aar); validateMembers(names);
    for (const entry of names.filter(name => /^jni\/(arm64-v8a|x86_64)\/[^/]+\.so$/.test(name))) {
      const [, abi, name] = entry.split('/'), target = path.join(staging, abi, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const replacement = spec.jni && spec.libraries.includes(name) && (spec.abis ?? lock.abis).includes(abi) && ready(spec) ? path.join(upstream, spec.jni, abi, name) : null;
      const bytes = replacement ? fs.readFileSync(replacement) : member(aar, entry);
      const previous = byAbi.get(abi).get(name);
      if (previous && digest(fs.readFileSync(previous)) !== digest(bytes)) throw new Error('Ambiguous actual SDK provider: ' + abi + '/' + name);
      fs.writeFileSync(target, bytes); byAbi.get(abi).set(name, target);
    }
  }
  return byAbi;
}
export function assertReleaseReady(index, { plan } = {}) {
  const selected = plan ? selectAndroidNativeArtifacts(lock, plan) : lock.artifacts;
  const completeRequired = selected.length === lock.artifacts.length;
  if (!index || index.schema !== 1 || (completeRequired && (index.complete !== true || index.artifacts?.length !== lock.artifacts.length)) || !Array.isArray(index.artifacts) ||
      new Set(index.artifacts.map(record => record.coordinate)).size !== index.artifacts.length || index.artifacts.some(record => !lock.artifacts.some(spec => spec.coordinate === record.coordinate))) throw new Error('Strict Android release requires every selected pinned source-built SDK; run setup:android:upstream in the supported build environment');
  for (const spec of selected) {
    const record = index.artifacts.find(record => record.coordinate === spec.coordinate);
    const expectedEntries = (spec.abis ?? lock.abis).flatMap(abi => spec.libraries.map(name => `jni/${abi}/${name}`));
    if (!record || record.originalAarSha256 !== spec.aarSha256 || record.verified !== true || record.libraries?.length !== expectedEntries.length ||
        !new RegExp('^' + spec.coordinate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-mizar16k\\.[0-9a-f]{12}$').test(record.replacement ?? '') ||
        !expectedEntries.every(entry => { const matches = record.libraries.filter(value => value.entry === entry); return matches.length === 1 && /^[0-9a-f]{64}$/.test(matches[0].sha256) && matches[0].strict16KiB === true && matches[0].dependencyClosure?.compatible === true; })) throw new Error('Incomplete or mismatched source-built SDK: ' + spec.coordinate);
  }
}
/** Produce distinct local Maven coordinates; never overwrite the original cache. */
export function publishRepository({ partial = false, cache = path.join(os.homedir(), '.gradle/caches/modules-2/files-2.1'), readelf = process.env.MIZAR_LLVM_READELF || path.join(upstream, 'tools/android-ndk-r28b/toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf') } = {}) {
  assertAndroidSourceBuildHost();
  const repository = path.join(upstream, 'maven');
  fs.mkdirSync(repository, { recursive: true });
  const artifacts = [], unavailable = [];
  const providerStaging = fs.mkdtempSync(path.join(upstream, 'provider-staging-'));
  try {
  const files = providerFiles(cache, providerStaging), providerSets = new Map();
  const ndk = process.env.MIZAR_PROVIDER_NDK || path.join(os.homedir(), 'Library/Android/sdk/ndk/21.1.6352462');
  const providersFor = (abi, family) => {
    const minSdk = family === 'mediapipe' ? 24 : 23, key = abi + ':' + minSdk;
    if (!providerSets.has(key)) providerSets.set(key, inspectAndroidProviderSet([...files.get(abi).values()], readelf, { ndk, abi, minSdk, description: 'Exact packaged original/rebuilt DSOs and minimum-API system stubs; V8 uses its pinned optional SDK provider for static ABI only, not packaged activation' }));
    return providerSets.get(key);
  };
  for (const spec of lock.artifacts) {
    const abis = spec.abis ?? lock.abis, jni = path.join(upstream, spec.jni), reportPath = path.join(upstream, spec.report);
    if (!ready(spec)) { unavailable.push(spec.coordinate); continue; }
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    if (report.passed !== true) { unavailable.push(spec.coordinate); continue; }
    if (spec.family === 'lynx') assertLayoutReadyBuild(report);
    const original = cached(spec.coordinate, 'aar', cache), pom = cached(spec.coordinate, 'pom', cache);
    assert.equal(digest(fs.readFileSync(original)), spec.aarSha256, 'Original SDK AAR is not the pinned artifact');
    const entries = members(original); validateMembers(entries);
    const staging = fs.mkdtempSync(path.join(upstream, 'maven-staging-'));
    try {
      run('unzip', ['-q', original, '-d', staging]);
      const libraries = [];
      for (const abi of abis) for (const name of spec.libraries) {
        const entry = `jni/${abi}/${name}`, previous = path.join(staging, entry), current = path.join(jni, abi, name);
        const before = inspectElf(previous, readelf), after = inspectElf(current, readelf), comparison = compareElf(before, after, providersFor(abi, spec.family));
        if (!comparison.compatible) throw new Error(`SDK source ABI/alignment gate failed: ${spec.coordinate} ${entry}: ${JSON.stringify(comparison)}`);
        fs.copyFileSync(current, previous);
        libraries.push({ entry, originalSha256: before.sha256, sha256: after.sha256, strict16KiB: after.strict16KiB, soname: after.soname, needed: after.needed, missingExports: comparison.missingExports, changedExports: comparison.changedExports, addedExports: comparison.addedExports, dependencyClosure: { ...comparison.dependencyClosure, resolved: undefined } });
      }
      const changed = new Set(libraries.map(item => item.entry));
      for (const entry of entries.filter(name => !name.endsWith('/') && !changed.has(name))) assert.equal(digest(fs.readFileSync(path.join(staging, entry))), digest(member(original, entry)), 'Original Java/resources/unchanged ABI changed: ' + entry);
      const [group, name, originalVersion] = spec.coordinate.split(':');
      const originalPom = fs.readFileSync(pom, 'utf8');
      const notice = path.join(staging, 'META-INF/mizar/upstream'); fs.mkdirSync(notice, { recursive: true });
      fs.writeFileSync(path.join(notice, 'REBUILD-NOTICE.txt'), `Mizar same-version native rebuild. Original: ${spec.coordinate}\nOriginal AAR SHA256: ${spec.aarSha256}\nOnly listed 64-bit ELF libraries were replaced using pinned upstream source and 16384 max/common-page-size linker flags. Original Java, resources and legacy 32-bit contents are unchanged. ${spec.family === 'lynx' ? 'Lynx executes layout-ready hooks on the engine thread. No ELF-header patch.' : 'No ELF-header or runtime-algorithm patch.'}\nSee scripts/upstream/android in the Mizar source distribution for source pins, licenses, patches and build receipts.\n`);
      const licenseAssets = path.join(staging, 'assets/mizar-upstream'); fs.mkdirSync(licenseAssets, { recursive: true });
      const licenseSources = spec.family === 'fresco' ? [path.join(path.dirname(reportPath), 'mizar-fresco-native-notices.txt')]
        : spec.family === 'mmkv' ? [path.join(root, 'scripts/upstream/android/mmkv-camera-NOTICE.md'), path.join(upstream, 'mmkv/LICENSE.TXT')]
        : spec.family === 'camera' ? [path.join(root, 'scripts/upstream/android/mmkv-camera-NOTICE.md'), path.join(upstream, 'camera/LICENSE-Camera.txt'), path.join(upstream, 'camera/libyuv/LICENSE')]
        : spec.family === 'primjs' || spec.family === 'lynx' ? [path.join(root, 'scripts/upstream/android/lynx-primjs-NOTICE.txt'), path.join(root, 'scripts/upstream/android/LICENSE-Lynx-PrimJS-Apache-2.0.txt')]
        : spec.family === 'mediapipe' ? [path.join(upstream, 'mediapipe/output/THIRD-PARTY-NOTICES.txt')]
        : [path.join(upstream, 'cronet/output/THIRD-PARTY-NOTICES.txt'), path.join(root, 'plugins/request/native/android/LICENSE-CRONET.txt')];
      if (['mmkv', 'camera'].includes(spec.family)) licenseSources.push(path.join(spec.family === 'mmkv' ? upstream + '/tools/android-ndk-r28b' : os.homedir() + '/Library/Android/sdk/ndk/25.0.8775105', 'NOTICE'));
      const licenseText = licenseSources.map(file => { if (!fs.existsSync(file)) throw new Error('Missing source-build license: ' + file); return fs.readFileSync(file, 'utf8'); }).join('\n\n');
      fs.writeFileSync(path.join(licenseAssets, `${name}-rebuild-notices.txt`), fs.readFileSync(path.join(notice, 'REBUILD-NOTICE.txt'), 'utf8') + '\n' + licenseText);
      const assetText = fs.readFileSync(path.join(licenseAssets, `${name}-rebuild-notices.txt`));
      const fingerprint = digest(Buffer.from(JSON.stringify({ original: spec.aarSha256, pom: digest(Buffer.from(originalPom)), notices: digest(assetText), libraries: libraries.map(({ entry, sha256 }) => [entry, sha256]) })));
      const version = `${originalVersion}-mizar16k.${fingerprint.slice(0, 12)}`, relative = path.join(group.replaceAll('.', '/'), name, version), destination = path.join(repository, relative);
      fs.mkdirSync(destination, { recursive: true });
      const replacementPom = versionedPom(originalPom, version), target = path.join(destination, `${name}-${version}.aar`), temporary = path.join(staging, 'new.aar');
      // ZIP is a generated container. The native payload remains exactly the
      // compiler output: no ELF byte rewriting or ambiguous pickFirst order.
      const archiveFiles = [];
      const visit = directory => { for (const item of fs.readdirSync(directory, { withFileTypes: true })) { const file = path.join(directory, item.name); if (item.isDirectory()) visit(file); else { fs.utimesSync(file, 946684800, 946684800); archiveFiles.push(path.relative(staging, file)); } } };
      visit(staging); archiveFiles.sort();
      run('zip', ['-q', '-X', temporary, '-@'], { cwd: staging, input: archiveFiles.join('\n') + '\n', env: { ...process.env, TZ: 'UTC' } });
      if (fs.existsSync(target)) { assert.equal(digest(fs.readFileSync(target)), digest(fs.readFileSync(temporary)), 'Immutable local Maven coordinate changed'); fs.unlinkSync(temporary); }
      else fs.renameSync(temporary, target);
      const targetPom = path.join(destination, `${name}-${version}.pom`);
      if (fs.existsSync(targetPom)) assert.equal(fs.readFileSync(targetPom, 'utf8'), replacementPom, 'Immutable POM changed');
      else fs.writeFileSync(targetPom, replacementPom);
      for (const extension of ['aar', 'pom']) fs.writeFileSync(path.join(destination, `${name}-${version}.${extension}.sha256`), digest(fs.readFileSync(path.join(destination, `${name}-${version}.${extension}`))) + '\n');
      const record = { coordinate: spec.coordinate, replacement: `${group}:${name}:${version}`, originalAarSha256: spec.aarSha256, originalPomSha256: digest(Buffer.from(originalPom)), replacementPomSha256: digest(Buffer.from(replacementPom)), aar: path.relative(upstream, target), aarSha256: digest(fs.readFileSync(target)), report: spec.report, reportSha256: digest(fs.readFileSync(reportPath)), libraries, originalNonReplacedEntriesPreserved: true, verified: true };
      artifacts.push(record);
    } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  }
  const index = { schema: 1, complete: unavailable.length === 0, artifacts, unavailable, scope: 'compiler-output ABI/alignment and original-AAR/POM preservation; not device or store acceptance' };
  for (const record of artifacts) {
    const spec = lock.artifacts.find(item => item.coordinate === record.coordinate);
    assert.equal(digest(fs.readFileSync(path.join(upstream, spec.report))), record.reportSha256, 'Source producer changed its receipt during publication');
    for (const item of record.libraries) assert.equal(digest(fs.readFileSync(path.join(upstream, spec.jni, item.entry.split('/')[1], item.entry.split('/')[2]))), item.sha256, 'Source producer changed compiler output during publication');
  }
  if (!partial) assertReleaseReady(index);
  const temporary = path.join(upstream, 'maven-index.pending.json'); fs.writeFileSync(temporary, JSON.stringify(index, null, 2) + '\n'); fs.renameSync(temporary, path.join(upstream, 'maven-index.json'));
  return index;
  } finally { fs.rmSync(providerStaging, { recursive: true, force: true }); }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const partial = process.argv.slice(2).includes('--partial');
  if (process.argv.slice(2).some(flag => flag !== '--partial')) throw new Error('Usage: node scripts/upstream/android/repository.mjs [--partial]');
  const index = publishRepository({ partial }); console.log(JSON.stringify({ complete: index.complete, published: index.artifacts.length, unavailable: index.unavailable }, null, 2));
}
