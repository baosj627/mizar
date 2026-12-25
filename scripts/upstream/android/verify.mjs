import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { root, upstream, lock, cached, digest, readOriginalPom, versionedPom, validateMembers, receiptContainsSha, assertReleaseReady, assertAndroidSourceBuildHost } from './repository.mjs';
import { inspectElf, inspectAndroidProviderSet, auditDependencyClosure } from './lynx-elf-audit.mjs';
import { assertLayoutReadyBuild } from './lynx-source-audit.mjs';
import { readModulePlan } from '../../../toolchains/modules/config.cjs';
import { selectAndroidNativeArtifacts, assertDisabledAndroidPayloadAbsent } from './native-module-scope.mjs';
import { listZipEntries, readZipEntry } from '../../zip-read.mjs';
import { rustPluginPlan } from '../../rust-plugins.mjs';
import { validateAndroidRuntimeReceipt, runtimeProviders, assertAndroidRuntimePayload, androidApkAbis } from './runtime-inventory.mjs';
import { ANDROID_RUNTIME_ASSET, V8_NOTICE_ASSET } from '../../../toolchains/android-runtime/config.mjs';

const entries = file => { const names = listZipEntries(file); validateMembers(names); return names; };
const member = (file, name) => readZipEntry(file, name);
const sha = file => digest(fs.readFileSync(file));
const cache = path.join(os.homedir(), '.gradle/caches/modules-2/files-2.1');

export function readVerifiedIndex({ release = false, plan = readModulePlan(root) } = {}) {
  if (release) assertAndroidSourceBuildHost();
  const indexFile = path.join(upstream, 'maven-index.json');
  if (!fs.existsSync(indexFile)) throw new Error('Missing source rebuild index; run setup:android:upstream');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  if (index.schema !== 1 || !Array.isArray(index.artifacts) || new Set(index.artifacts.map(record => record.coordinate)).size !== index.artifacts.length) throw new Error('Invalid/duplicate source-built coordinates');
  if (release) assertReleaseReady(index, { plan });
  for (const record of index.artifacts) {
    const spec = lock.artifacts.find(item => item.coordinate === record.coordinate);
    if (!spec || spec.aarSha256 !== record.originalAarSha256 || record.verified !== true || record.report !== spec.report) throw new Error('Unpinned source-built coordinate');
    const [group, name] = spec.coordinate.split(':');
    if (!record.replacement?.startsWith(spec.coordinate + '-mizar16k.') || !/^[0-9a-f]{12}$/.test(record.replacement.split('.').at(-1))) throw new Error('Invalid immutable replacement version');
    const version = record.replacement.split(':')[2], aarRelative = `maven/${group.replaceAll('.', '/')}/${name}/${version}/${name}-${version}.aar`;
    assert.equal(record.aar, aarRelative, 'AAR must be confined to the expected repository coordinate');
    const aar = path.join(upstream, aarRelative), report = path.join(upstream, spec.report);
    assert.equal(sha(aar), record.aarSha256, 'Local source-built AAR bytes changed');
    assert.equal(sha(report), record.reportSha256, 'Source compilation receipt changed');
    const receipt = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(receipt.passed, true);
    if (spec.family === 'lynx') assertLayoutReadyBuild(receipt);
    const originalAar = cached(spec.coordinate, 'aar', cache);
    assert.equal(sha(originalAar), spec.aarSha256, 'Original AAR is not pinned');
    const replacementBytes = fs.readFileSync(aar.replace(/\.aar$/, '.pom'));
    assert.equal(digest(replacementBytes), record.replacementPomSha256, 'Replacement Maven dependency metadata changed');
    const replacementPom = replacementBytes.toString('utf8');
    const originalPom = readOriginalPom(spec.coordinate, cache, replacementPom);
    assert.equal(digest(Buffer.from(originalPom)), record.originalPomSha256);
    assert.equal(replacementPom, versionedPom(originalPom, version), 'Original POM dependencies changed');
    const originalNames = entries(originalAar), newNames = entries(aar), replaced = new Set();
    for (const item of record.libraries) {
      const expected = (spec.abis ?? lock.abis).some(abi => spec.libraries.some(name => item.entry === `jni/${abi}/${name}`));
      if (!expected || replaced.has(item.entry) || !item.strict16KiB || !item.dependencyClosure?.compatible || !receiptContainsSha(receipt, item.sha256, { family: spec.family, abi: item.entry.split('/')[1], library: item.entry.split('/')[2] })) throw new Error('Missing actual compiler/alignment/provider evidence');
      replaced.add(item.entry);
      assert.equal(digest(member(originalAar, item.entry)), item.originalSha256);
      assert.equal(digest(member(aar, item.entry)), item.sha256, 'AAR does not contain the actual verified compiler output');
    }
    for (const name of originalNames.filter(name => !name.endsWith('/') && !replaced.has(name))) {
      assert.ok(newNames.includes(name), 'Original AAR member dropped: ' + name);
      assert.equal(digest(member(originalAar, name)), digest(member(aar, name)), 'Original Java/resources/ABI changed: ' + name);
    }
    assert.ok(newNames.includes(`assets/mizar-upstream/${name}-rebuild-notices.txt`), 'Missing redistributed native licenses');
  }
  return index;
}

export function zipNativeOffsets(bytes) {
  let end = bytes.length - 22;
  for (; end >= Math.max(0, bytes.length - 65557); end--) if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
  if (end < 0 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) throw new Error('Invalid/unsupported APK ZIP');
  const count = bytes.readUInt16LE(end + 10), offset = bytes.readUInt32LE(end + 16), size = bytes.readUInt32LE(end + 12);
  if (count === 0xffff || offset + size !== end || count !== bytes.readUInt16LE(end + 8)) throw new Error('Invalid APK central directory');
  let cursor = offset; const results = new Map(), names = [];
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Invalid APK central member');
    const method = bytes.readUInt16LE(cursor + 10), nameSize = bytes.readUInt16LE(cursor + 28), extraSize = bytes.readUInt16LE(cursor + 30), commentSize = bytes.readUInt16LE(cursor + 32), local = bytes.readUInt32LE(cursor + 42);
    if ((bytes.readUInt16LE(cursor + 8) & 1) || ![0, 8].includes(method)) throw new Error('Encrypted/unsupported APK ZIP method');
    const next = cursor + 46 + nameSize + extraSize + commentSize;
    if (next > end || local + 30 > offset || bytes.readUInt32LE(local) !== 0x04034b50) throw new Error('Invalid APK local member');
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameSize).toString('utf8'); names.push(name);
    const localNameSize = bytes.readUInt16LE(local + 26), dataOffset = local + 30 + localNameSize + bytes.readUInt16LE(local + 28);
    if (bytes.subarray(local + 30, local + 30 + localNameSize).toString('utf8') !== name || dataOffset + bytes.readUInt32LE(cursor + 20) > offset || bytes.readUInt16LE(local + 8) !== method) throw new Error('Mismatched APK ZIP header');
    if (/^lib\/[^/]+\/[^/]+\.so$/.test(name)) results.set(name, { method, dataOffset, aligned16KiB: method === 0 ? dataOffset % 16384 === 0 : true });
    cursor = next;
  }
  validateMembers(names); if (cursor !== end) throw new Error('Unconsumed APK central directory'); return results;
}

// Only the expected inventory is narrowed. Never filter what the APK actually
// contains, or a mixed-ABI package would pass as a standalone ARM APK.
export function assertAndroidApkLibraries(actualOffsets, expected, abi) {
  const names = [...expected.keys()].filter(name => abi === undefined || name.startsWith('lib/' + abi + '/'));
  for (const target of androidApkAbis(abi)) {
    assert.ok(names.some(name => name.startsWith('lib/' + target + '/')), 'Missing native library inventory for ' + target);
  }
  assert.deepEqual([...actualOffsets.keys()].sort(), names.sort(), 'APK native ABIs/libraries differ from the requested inventory');
}

export function androidApkAlignment(details, abi, release) {
  const modern = details.filter(item => item.modern64);
  if (abi === 'armeabi-v7a') {
    assert.equal(modern.length, 0, '32-bit APK unexpectedly includes modern 64-bit libraries');
    return { modern64Libraries: 0, strict16KiB: null, remaining: [] };
  }
  assert.ok(modern.length, 'No 64-bit native libraries to verify');
  const remaining = modern.filter(item => !item.strict16KiB || !item.zip.aligned16KiB).map(item => item.entry);
  const strict16KiB = remaining.length === 0;
  if (release && !strict16KiB) throw new Error('Strict final APK 16 KiB release gate failed: ' + remaining.join(', '));
  return { modern64Libraries: modern.length, strict16KiB, remaining };
}

/** Inspect the final APK, including unchanged ABI bytes and real loader imports. */
export function auditAndroidApk(artifact, { release = false, abi, plan = readModulePlan(root), index = readVerifiedIndex({ release, plan }), readelf = process.env.MIZAR_LLVM_READELF || path.join(upstream, 'tools/android-ndk-r28b/toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf') } = {}) {
  assertAndroidSourceBuildHost();
  const modernAbis = androidApkAbis(abi).filter(target => lock.abis.includes(target));
  if (release) assertReleaseReady(index, { plan });
  const selectedArtifacts = selectAndroidNativeArtifacts(lock, plan);
  const actualOffsets = zipNativeOffsets(fs.readFileSync(artifact)), expected = new Map();
  const packagedEntries = entries(artifact), licenseAssets = [];
  const runtime = validateAndroidRuntimeReceipt(JSON.parse(member(artifact, 'assets/' + ANDROID_RUNTIME_ASSET).toString('utf8')));
  const stagedRuntime = fs.readFileSync(path.join(root, '.generated/native/android-runtime/assets', ANDROID_RUNTIME_ASSET));
  assert.equal(digest(member(artifact, 'assets/' + ANDROID_RUNTIME_ASSET)), digest(stagedRuntime), 'Actual APK runtime differs from build configuration');
  assertAndroidRuntimePayload(packagedEntries, runtime, abi);
  if (runtime.javascriptEngine === 'v8') {
    const entry = 'assets/' + V8_NOTICE_ASSET;
    const notice = fs.readFileSync(path.join(root, 'hosts/android/runtime-resources/v8', V8_NOTICE_ASSET));
    assert.equal(digest(member(artifact, entry)), digest(notice), 'V8 distribution notices changed');
    licenseAssets.push({ entry, sha256: digest(notice) });
  }
  assertDisabledAndroidPayloadAbsent(packagedEntries, packagedEntries.filter(name => /^classes(?:[0-9]+)?\.dex$/.test(name)).map(name => member(artifact, name)), plan);
  for (const record of index.artifacts.filter(record => selectedArtifacts.some(spec => spec.coordinate === record.coordinate))) {
    const [, name] = record.coordinate.split(':'), entry = `assets/mizar-upstream/${name}-rebuild-notices.txt`;
    assert.ok(packagedEntries.includes(entry), 'Actual APK lost native distribution notices: ' + entry);
    const hash = digest(member(path.join(upstream, record.aar), entry));
    assert.equal(digest(member(artifact, entry)), hash, 'Actual APK native notice text changed'); licenseAssets.push({ entry, sha256: hash });
  }
  const bundleEntry = 'assets/main.lynx.bundle', sourceBundleSha256 = sha(path.join(root, 'dist/app/main.lynx.bundle'));
  assert.ok(packagedEntries.includes(bundleEntry)); assert.equal(digest(member(artifact, bundleEntry)), sourceBundleSha256, 'Actual APK frontend differs from staged source bundle');
  for (const spec of [...selectedArtifacts, ...runtimeProviders(lock, runtime)]) {
    const original = spec.file ?? cached(spec.coordinate, 'aar', cache);
    if (spec.aarSha256) assert.equal(sha(original), spec.aarSha256, 'Native SDK input AAR changed: ' + spec.coordinate);
    const record = index.artifacts.find(record => record.coordinate === spec.coordinate), aar = record ? path.join(upstream, record.aar) : original;
    for (const name of entries(aar).filter(name => /^jni\/[^/]+\/[^/]+\.so$/.test(name))) {
      const apkName = name.replace(/^jni\//, 'lib/'), value = { coordinate: record?.replacement ?? spec.coordinate, sha256: digest(member(aar, name)), fromSourceBuild: !!record?.libraries.some(value => value.entry === name) };
      const old = expected.get(apkName); if (old && old.sha256 !== value.sha256) throw new Error('Ambiguous APK origin'); expected.set(apkName, value);
    }
  }
  for (const plugin of rustPluginPlan(root, 'android').filter(item => item.rust)) {
    for (const target of androidApkAbis(abi)) {
      const name = target + '/' + plugin.library;
      assert.ok(!expected.has('lib/' + name), 'Ambiguous Rust plugin library origin');
      const sha256 = sha(path.join(root, '.cache/mizar-rust/android/jniLibs', name));
      const manifest = path.join(root, 'plugins', plugin.id, 'prebuilt/android', target, 'manifest.json');
      const matchesPrebuilt = fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).sha256 === sha256;
      expected.set('lib/' + name, {
        coordinate: 'mizar-rust:' + plugin.id, plugin: plugin.id, sha256, matchesPrebuilt,
        fromSourceBuild: !matchesPrebuilt
      });
    }
  }
  assertAndroidApkLibraries(actualOffsets, expected, abi);
  const staging = fs.mkdtempSync(path.join(upstream, 'apk-audit-'));
  try {
    const details = [], files = new Map(modernAbis.map(target => [target, []]));
    for (const [entry, zip] of actualOffsets) {
      const bytes = member(artifact, entry), origin = expected.get(entry), abi = entry.split('/')[1]; assert.equal(digest(bytes), origin.sha256, 'APK has unverified native bytes: ' + entry);
      const file = path.join(staging, entry); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes);
      const modern = lock.abis.includes(abi), elf = modern ? inspectElf(file, readelf) : null;
      if (modern) files.get(abi).push(file);
      details.push({ entry, abi, sha256: origin.sha256, origin, modern64: modern,
        strict16KiB: modern ? elf.strict16KiB : null,
        zip, soname: elf?.soname, needed: elf?.needed });
    }
    // PrimJS-only builds retain a static provider solely to audit the dormant
    // bridge. V8 builds must resolve imports against the actual packaged DSO.
    const optional = lock.retainedProviders.find(item => !item.packaged), v8 = cached(optional.coordinate, 'aar', cache); assert.equal(sha(v8), optional.aarSha256);
    if (runtime.javascriptEngine !== 'v8') for (const abi of modernAbis) for (const entry of entries(v8).filter(name => name.startsWith(`jni/${abi}/`) && name.endsWith('.so'))) {
      const file = path.join(staging, 'optional', entry); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, member(v8, entry)); files.get(abi).push(file);
    }
    const providerSets = new Map(), ndk = process.env.MIZAR_PROVIDER_NDK || path.join(os.homedir(), 'Library/Android/sdk/ndk/21.1.6352462');
    for (const detail of details.filter(item => item.modern64)) {
      const minSdk = detail.entry.endsWith('/libmediapipe_tasks_vision_jni.so') ? 24 : 23, key = detail.abi + ':' + minSdk;
      if (!providerSets.has(key)) providerSets.set(key, inspectAndroidProviderSet(files.get(detail.abi), readelf, { ndk, abi: detail.abi, minSdk, description: runtime.javascriptEngine === 'v8' ? 'Final APK exact DSOs including packaged V8 plus NDK minimum-API stubs; static closure, not device acceptance' : 'Final APK exact DSOs plus NDK minimum-API stubs and optional V8 static provider for the dormant bridge; no V8 activation acceptance' }));
      const set = providerSets.get(key), current = set.providers.find(item => item.file === path.join(staging, detail.entry));
      const closure = auditDependencyClosure(current, set.providers, set.scope);
      detail.dependencyClosure = { ...closure, resolved: undefined };
      if (!closure.compatible) throw new Error('Final APK native provider closure failed: ' + detail.entry + ': ' + JSON.stringify({ missingLibraries: closure.missingLibraries, wrongMachine: closure.wrongMachine, unresolved: closure.unresolved }));
    }
    return {
      artifact, abi: abi ?? null, release, runtime, apkSha256: sha(artifact), apkBytes: fs.statSync(artifact).size,
      sourceBundleSha256, sourceRepositoryComplete: index.complete,
      modulePlan: { fingerprint: plan.fingerprint, enabledModules: plan.enabledModules, disabledModules: plan.disabledModules },
      requiredSourceCoordinates: selectedArtifacts.map(spec => spec.coordinate),
      licenseAssets, libraries: details.length, ...androidApkAlignment(details, abi, release), details,
      scope: 'Exact APK compiler/AAR bytes, module inventory for the requested ABIs; ELF, ZIP alignment and minimum-API static symbols/versions for modern 64-bit libraries only; not device/store acceptance',
      deviceAcceptance: false,
    };
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

export function parseAndroidAuditArguments(args) {
  const usage = 'Usage: verify.mjs [--release] [--apk <file> [--abi arm64-v8a|armeabi-v7a]]';
  let release = false, apk, abi;
  for (let i = 0; i < args.length; i++) {
    const option = args[i];
    if (option === '--release' && !release) { release = true; continue; }
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(usage);
    if (option === '--apk' && apk === undefined) apk = value;
    else if (option === '--abi' && abi === undefined) abi = value;
    else throw new Error(usage);
  }
  if (abi && !apk) throw new Error(usage);
  androidApkAbis(abi);
  return { release, apk, abi, report: abi ? `last-apk-audit-${abi}.json` : 'last-apk-audit.json' };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { release, apk, abi, report } = parseAndroidAuditArguments(process.argv.slice(2));
  const index = readVerifiedIndex({ release });
  const result = apk ? auditAndroidApk(path.resolve(apk), { release, index, abi }) : {};
  if (apk) fs.writeFileSync(path.join(upstream, report), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ complete: index.complete, artifacts: index.artifacts.length, abi, strict16KiB: result.strict16KiB, remaining: result.remaining ?? index.unavailable }, null, 2));
}
