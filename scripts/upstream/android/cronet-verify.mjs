// Read compiler output, never rewrite ELF bytes. Reuse the central production
// symbol/version/provider parser rather than a Cronet-specific fake allowlist.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectElf, compareElf, inspectAndroidProviderSet, auditDependencyClosure } from './lynx-elf-audit.mjs';
import { lock, digest } from './cronet-source.mjs';

const run = (tool, args, options = {}) => execFileSync(tool, args, { maxBuffer: 64 * 1024 * 1024, ...options });

export function assertPinnedAar(file) {
  if (digest(fs.readFileSync(file)) !== lock.aarSha256) throw new Error('Original Cronet Maven AAR SHA256 mismatch');
  const names = run('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  if (new Set(names).size !== names.length) throw new Error('Duplicate original AAR members');
  for (const abi of Object.keys(lock.originalLibraries)) {
    const entry = `jni/${abi}/${lock.library}`;
    if (names.filter(name => name === entry).length !== 1) throw new Error('Original Cronet ABI missing: ' + abi);
    if (digest(run('unzip', ['-p', file, entry])) !== lock.originalLibraries[abi]) throw new Error('Original Cronet ELF SHA256 mismatch: ' + abi);
  }
  return names;
}

export function elfMetadataDigest(elf) {
  const sorted = rows => [...rows].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return digest(Buffer.from(JSON.stringify({ machine: elf.machine, elfType: elf.elfType, soname: elf.soname, needed: [...elf.needed].sort(), bindNow: elf.bindNow, strict16KiB: elf.strict16KiB, exports: sorted(elf.exports), imports: sorted(elf.imports) })));
}

export function verifyOriginalReader({ originalAar, outputDirectory, ndk, readelf }) {
  assertPinnedAar(originalAar);
  const originalFile = path.join(outputDirectory, 'original/x86_64', lock.library);
  fs.mkdirSync(path.dirname(originalFile), { recursive: true });
  fs.writeFileSync(originalFile, run('unzip', ['-p', originalAar, `jni/x86_64/${lock.library}`]));
  const previous = inspectElf(originalFile, readelf);
  const metadataSha256 = elfMetadataDigest(previous);
  if (metadataSha256 !== lock.originalReaderMetadataSha256) throw new Error('Actual reader disagrees with fixed original Cronet LLVM-reader ABI metadata');
  const providerSet = inspectAndroidProviderSet([originalFile], readelf, { ndk, abi: 'x86_64', minSdk: 23, description: 'Original fixed Cronet Maven DSO plus actual Chromium CIPD NDK API23 stubs; validation-reader baseline, not a rebuild or strict alignment pass' });
  const closure = auditDependencyClosure(previous, providerSet.providers, providerSet.scope);
  if (!closure.checked || !closure.compatible || previous.machine !== 62 || previous.soname !== lock.library || previous.exports.length !== 260 || previous.strict16KiB !== false) throw new Error('Original Cronet actual reader/provider baseline failed');
  const result = { schema: 1, readerBaselinePassed: true, rebuilt: false, strict16KiB: false, originalSha256: previous.sha256, originalMetadataSha256: metadataSha256, reader: { path: readelf, sha256: digest(fs.readFileSync(readelf)), version: run(readelf, ['--version'], { encoding: 'utf8' }).trim() }, providerScope: providerSet.scope, dependencyClosure: { ...closure, resolved: undefined } };
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(outputDirectory, 'reader-baseline.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

export function assertCronetComparison(comparison, previous, current) {
  if (!comparison.compatible || comparison.abiCompatible !== true || comparison.dependencyClosure?.checked !== true || comparison.dependencyClosure?.compatible !== true || comparison.addedExports.length || !current.strict16KiB || !current.bindNow || current.machine !== 62 || current.soname !== lock.library) throw new Error('Cronet strict ELF/full export/provider ABI validation failed');
  const jni = value => value.exports.filter(symbol => symbol.baseName === 'JNI_OnLoad').map(({ name, type, binding, visibility }) => ({ name, type, binding, visibility }));
  if (jni(previous).length !== 1 || JSON.stringify(jni(previous)) !== JSON.stringify(jni(current))) throw new Error('Cronet JNI_OnLoad contract changed');
  // Weak SDK probes are permitted by Android, but a rebuild cannot silently add
  // unresolved weak probes compared with the original at the same minimum API.
  return true;
}

export function verifyBuiltLibrary({ file, originalAar, originalFile, ndk, readelf }) {
  assertPinnedAar(originalAar);
  fs.mkdirSync(path.dirname(originalFile), { recursive: true });
  fs.writeFileSync(originalFile, run('unzip', ['-p', originalAar, `jni/x86_64/${lock.library}`]));
  const previous = inspectElf(originalFile, readelf), current = inspectElf(file, readelf);
  const providerSet = inspectAndroidProviderSet([file], readelf, { ndk, abi: 'x86_64', minSdk: 23, description: 'This actual Cronet source-built DSO plus its exact Chromium DEPS NDK API 23 system stubs; static ELF symbols/versions only' });
  const comparison = compareElf(previous, current, providerSet);
  assertCronetComparison(comparison, previous, current);
  const oldProviderSet = inspectAndroidProviderSet([originalFile], readelf, { ndk, abi: 'x86_64', minSdk: 23, description: 'Original fixed Cronet Maven DSO plus the same actual NDK API 23 system stubs' });
  const originalClosure = compareElf(previous, previous, oldProviderSet).dependencyClosure;
  if (!originalClosure.checked || !originalClosure.compatible) throw new Error('Original minimum-API provider baseline cannot be verified');
  const weakKey = symbol => `${symbol.from}:${symbol.name}:${symbol.expectedProvider ?? ''}`;
  const originalWeak = new Set(originalClosure.weakUnresolved.map(weakKey));
  if (comparison.dependencyClosure.weakUnresolved.some(symbol => !originalWeak.has(weakKey(symbol)))) throw new Error('Rebuild introduced an unresolved weak import');
  return { abi: 'x86_64', path: file, sha256: current.sha256, originalSha256: previous.sha256, bytes: current.bytes, soname: current.soname, needed: current.needed, bindNow: current.bindNow, strict16KiB: current.strict16KiB, loads: current.loads, relro: current.relro, exports: current.exports, imports: current.imports, previous, current, comparison: { ...comparison, dependencyClosure: { ...comparison.dependencyClosure, resolved: undefined } }, providerScope: providerSet.scope };
}
