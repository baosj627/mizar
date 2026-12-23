import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PAGE = 16384n;
const U64_MAX = (1n << 64n) - 1n;
export const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hex = value => '0x' + value.toString(16);
const powerOfTwo = value => value > 0n && (value & (value - 1n)) === 0n;

// A large p_align alone is not proof: offset/address mapping and actual ranges
// must be valid. The same production parser is exercised by corrupt ELF tests.
export function inspectProgramHeaders(data) {
  if (data.length < 64 || data.readUInt32LE(0) !== 0x464c457f || data[4] !== 2 || data[5] !== 1 || data[6] !== 1 || data.readUInt32LE(20) !== 1) throw new Error('Expected ELF64 little-endian');
  const offset = data.readBigUInt64LE(32), stride = data.readUInt16LE(54), count = data.readUInt16LE(56);
  if (data.readUInt16LE(52) < 64 || stride < 56 || count === 0 || count === 0xffff || offset < 64n || offset + BigInt(stride) * BigInt(count) > BigInt(data.length)) throw new Error('Invalid ELF program-header table');
  const loads = [], relro = [], segments = [];
  for (let index = 0; index < count; index++) {
    const at = Number(offset) + index * stride;
    const type = data.readUInt32LE(at), flags = data.readUInt32LE(at + 4);
    const fileOffset = data.readBigUInt64LE(at + 8), address = data.readBigUInt64LE(at + 16);
    const fileSize = data.readBigUInt64LE(at + 32), memorySize = data.readBigUInt64LE(at + 40), align = data.readBigUInt64LE(at + 48);
    const fileBounded = fileOffset <= BigInt(data.length) && fileOffset + fileSize <= BigInt(data.length);
    const memoryBounded = address + memorySize <= U64_MAX;
    const sizesValid = fileSize <= memorySize;
    const validAlignment = align <= 1n || powerOfTwo(align);
    const congruent = align <= 1n || (address % align === fileOffset % align);
    const segment = { type, flags, offset: hex(fileOffset), address: hex(address), fileSize: hex(fileSize), memorySize: hex(memorySize), alignment: Number(align), fileBounded, memoryBounded, sizesValid, validAlignment, congruent };
    segments.push(segment);
    if (type === 1) {
      const wx = (flags & 3) === 3;
      loads.push({ ...segment, aligned: align >= PAGE && validAlignment && congruent && fileBounded && memoryBounded && sizesValid, wx, rwe: (flags & 7) === 7 });
    }
    if (type === 0x6474e552) relro.push({ ...segment, end: hex(address + memorySize), aligned: memorySize > 0n && memoryBounded && (address + memorySize) % PAGE === 0n });
  }
  for (const range of relro) {
    const start = BigInt(range.address), end = BigInt(range.end);
    // LLD intentionally pads RELRO p_memsz to its page boundary; the final
    // partial LOAD page is mapped too. Do not reject that legitimate padding.
    range.coveredByWritableLoad = loads.some(load => (load.flags & 2) !== 0 && start >= BigInt(load.address) && end <= ((BigInt(load.address) + BigInt(load.memorySize) + PAGE - 1n) / PAGE) * PAGE);
  }
  const executableStack = segments.some(segment => segment.type === 0x6474e551 && (segment.flags & 1) !== 0);
  const elfType = data.readUInt16LE(16);
  const headers = { elfType, machine: data.readUInt16LE(18), loads, relro, executableStack };
  return { ...headers, strict16KiB: validLayout(headers) && relro.every(range => range.aligned) };
}

function validLayout({ elfType, loads, relro, executableStack }) {
  return elfType === 3 && !executableStack && loads.length > 0 && loads.every(load => load.aligned && !load.wx)
    && relro.length > 0 && relro.every(range => range.coveredByWritableLoad && range.fileBounded && range.sizesValid);
}

// Android 允许 RELRO 独占 LOAD：页末向上取整后也不能保护到其他段。
// https://developer.android.com/guide/practices/page-sizes#example_4_gnu_relro_in_its_own_load_segment_compliant
// 只用于最终 APK 的原版 SDK；源码重编仍要求实际末端对齐。
export function isolatedPluginRelro(elf) {
  if (!elf.bindNow || !validLayout(elf) || elf.relro.length !== 1) return null;
  const [range] = elf.relro;
  if (range.aligned || !range.validAlignment || !range.congruent || range.flags !== 4 || BigInt(range.fileSize) === 0n) return null;
  const start = BigInt(range.address), end = BigInt(range.end);
  const pageStart = start / PAGE * PAGE, pageEnd = (end + PAGE - 1n) / PAGE * PAGE;
  if (pageEnd > U64_MAX) return null;
  const mapped = elf.loads.filter(load => {
    const address = BigInt(load.address);
    return address < pageEnd && address + BigInt(load.memorySize) > pageStart;
  });
  if (mapped.length !== 1 || mapped[0].flags !== 6 ||
      !['address', 'offset', 'fileSize', 'memorySize'].every(field => mapped[0][field] === range[field])) return null;
  return { start: range.address, end: range.end, pageStart: hex(pageStart), pageEnd: hex(pageEnd) };
}

export function parseDynamic(dynamic) {
  return {
    needed: [...dynamic.matchAll(/\(NEEDED\).*?\[([^\]]+)\]/g)].map(value => value[1]).sort(),
    soname: dynamic.match(/\(SONAME\).*?\[([^\]]+)\]/)?.[1] ?? null,
    bindNow: /\(BIND_NOW\)/.test(dynamic) || /\(FLAGS\).*\bBIND_NOW\b/.test(dynamic) || /\(FLAGS_1\).*\bNOW\b/.test(dynamic)
  };
}

export function parseDynamicSymbols(symbols, versions = '') {
  const indices = new Map(), requirements = new Map();
  let provider = null;
  for (const line of versions.split('\n')) {
    const row = line.match(/^\s*([0-9a-f]+):\s+(.+)$/i);
    if (row && !line.includes('0x')) {
      let index = Number.parseInt(row[1], 16);
      for (const entry of row[2].matchAll(/(\d+)(h?)\s+\(([^)]+)\)/g)) indices.set(index++, { index: Number(entry[1]), hidden: entry[2] === 'h' });
    }
    const file = line.match(/\bFile:\s*(\S+)\s+Cnt:/);
    if (file) provider = file[1];
    const requirement = line.match(/\bName:\s*(\S+)\s+Flags:.*?\bVersion:\s*(\d+)/);
    if (requirement && provider) requirements.set(Number(requirement[2]), { version: requirement[1], provider });
  }
  const exports = [], imports = [];
  for (const line of symbols.split('\n')) {
    const row = line.match(/^\s*(\d+):\s+[0-9a-f]+\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/i);
    if (!row || !['GLOBAL', 'WEAK'].includes(row[4])) continue;
    const rawName = row[7], name = rawName.split('@')[0], undefinedSymbol = row[6] === 'UND';
    if (!name) continue;
    const version = rawName.includes('@') ? rawName.slice(rawName.lastIndexOf('@') + 1) : null;
    const versionIndex = indices.get(Number(row[1]));
    const required = versionIndex && versionIndex.index > 1 ? requirements.get(versionIndex.index) : null;
    const symbol = { name: rawName, baseName: name, type: row[3], binding: row[4], visibility: row[5], size: Number(row[2]), version, defaultVersion: rawName.includes('@@'), provider: undefinedSymbol ? required?.provider ?? null : null, versionResolved: !undefinedSymbol || !version || (required?.version === version) };
    if (undefinedSymbol) imports.push(symbol);
    else if (['DEFAULT', 'PROTECTED'].includes(row[5])) exports.push(symbol);
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  return { exports: exports.sort(byName), imports: imports.sort(byName) };
}

export function inspectElf(file, readelf) {
  const data = fs.readFileSync(file), headers = inspectProgramHeaders(data);
  const options = { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 };
  const dynamic = execFileSync(readelf, ['-d', file], options);
  const symbols = execFileSync(readelf, ['--dyn-syms', '--wide', file], options);
  const versions = execFileSync(readelf, ['--version-info', file], options);
  return { file, bytes: data.length, sha256: sha256(file), ...headers, ...parseDynamic(dynamic), ...parseDynamicSymbols(symbols, versions) };
}

export function stripElfForDistribution(file, symbolDirectory, strip, readelf) {
  const sections = execFileSync(readelf, ['--sections', '--wide', file], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  const symbolFile = path.join(symbolDirectory, path.basename(file));
  const before = fs.readFileSync(file), offset = Number(before.readBigUInt64LE(32));
  const bytes = before.readUInt16LE(54) * before.readUInt16LE(56), headers = before.subarray(offset, offset + bytes);
  // Keep complete debug symbols outside the candidate JNI directory. This is
  // normal llvm-strip, not program-header modification or keepDebugSymbols.
  const hadSymbols = /\.(symtab|debug_info)\b/.test(sections);
  if (hadSymbols) { fs.mkdirSync(symbolDirectory, { recursive: true }); fs.copyFileSync(file, symbolFile); }
  execFileSync(strip, ['--strip-unneeded', file], { stdio: 'pipe' });
  const after = fs.readFileSync(file), afterOffset = Number(after.readBigUInt64LE(32));
  if (after.readUInt16LE(54) !== before.readUInt16LE(54) || after.readUInt16LE(56) !== before.readUInt16LE(56) || !headers.equals(after.subarray(afterOffset, afterOffset + bytes))) throw new Error('Toolchain strip changed ELF program headers');
  const finalSections = execFileSync(readelf, ['--sections', '--wide', file], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (/\.(symtab|debug_info)\b/.test(finalSections)) throw new Error('Distribution ELF still contains unneeded debug/symbol sections');
  return { tool: strip, operation: '--strip-unneeded', programHeadersUnchanged: true, strippedBytes: after.length, strippedSha256: sha256(file), symbols: fs.existsSync(symbolFile) ? { file: symbolFile, bytes: fs.statSync(symbolFile).size, sha256: sha256(symbolFile) } : null };
}

export function androidNdkHostTag(value, platform = process.platform) {
  const selected = value ?? ({ darwin: 'darwin-x86_64', linux: 'linux-x86_64' }[platform]);
  if (!['darwin-x86_64', 'linux-x86_64'].includes(selected)) throw new Error('Unsupported explicit Android NDK host tag');
  return selected;
}
export function readAndroidNdkRevision(ndk) {
  let properties;
  try { properties = fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  return properties.match(/^Pkg.Revision\s*=\s*(.+)$/m)?.[1] ?? null;
}
export function inspectAndroidProviderSet(files, readelf, { ndk, abi, minSdk = 23, description, hostTag }) {
  const triple = { 'arm64-v8a': 'aarch64-linux-android', x86_64: 'x86_64-linux-android' }[abi];
  if (!triple || !Number.isInteger(minSdk) || minSdk < 21 || typeof description !== 'string' || !description.trim()) throw new Error('Explicit Android ABI/minimum SDK/provider scope required');
  const resolvedHostTag = androidNdkHostTag(hostTag);
  const stubDirectory = path.join(ndk, 'toolchains/llvm/prebuilt', resolvedHostTag, 'sysroot/usr/lib', triple, String(minSdk));
  if (!fs.statSync(stubDirectory).isDirectory()) throw new Error('Missing fixed minimum-API NDK stubs');
  const providers = files.map(file => inspectElf(file, readelf)), names = new Set(providers.map(value => value.soname));
  for (let index = 0; index < providers.length; index++) for (const needed of providers[index].needed) {
    if (names.has(needed)) continue;
    const candidate = path.join(stubDirectory, needed);
    if (path.basename(needed) !== needed || !fs.existsSync(candidate)) continue; // Remains an explicit unresolved library in the closure report.
    const provider = inspectElf(candidate, readelf);
    if (provider.soname !== needed) throw new Error('Unexpected NDK stub SONAME');
    providers.push(provider); names.add(needed);
  }
  return { providers, scope: { description, abi, minSdk, hostTag: resolvedHostTag, ndkRevision: readAndroidNdkRevision(ndk), stubDirectory, scopeLimit: 'Static symbols/versions against these exact package libraries and NDK minimum-API stubs; not device, Android loader namespace, optional-engine activation or release certification' } };
}

// Actual package libraries plus an explicitly named minimum-API NDK stub set
// prove only that static ABI closure. This is not device/namespace/release QA.
export function auditDependencyClosure(current, providers, scope) {
  if (!Array.isArray(providers) || !scope || typeof scope.description !== 'string' || !scope.description.trim()) return { checked: false, scope: null, compatible: false, reason: 'Actual providers and an explicit audit scope are required' };
  const bySoname = new Map(), duplicateProviders = [];
  for (const item of providers) {
    if (!item.soname) continue;
    const previous = bySoname.get(item.soname);
    if (previous && previous.sha256 !== item.sha256) duplicateProviders.push(item.soname);
    else bySoname.set(item.soname, item);
  }
  bySoname.set(current.soname, current);
  const closure = [], missingLibraries = [], wrongMachine = [], seen = new Set();
  function visit(library) {
    const identity = library.soname ?? library.file;
    if (seen.has(identity)) return;
    seen.add(identity); closure.push(library);
    if (library.machine !== current.machine) wrongMachine.push(identity);
    for (const name of library.needed) {
      const provider = bySoname.get(name);
      if (provider) visit(provider);
      else missingLibraries.push({ from: identity, needed: name });
    }
  }
  visit(current);
  const unresolved = [], weakUnresolved = [], resolved = [];
  const publicSymbols = new Map();
  for (const provider of closure) for (const value of provider.exports) {
    const base = value.baseName ?? value.name.split('@')[0], bucket = publicSymbols.get(base) ?? [];
    bucket.push({ provider, value }); publicSymbols.set(base, bucket);
  }
  for (const library of closure) for (const symbol of library.imports ?? []) {
    let candidates = publicSymbols.get(symbol.baseName ?? symbol.name.split('@')[0]) ?? [];
    if (!['DEFAULT', 'PROTECTED'].includes(symbol.visibility)) candidates = [];
    if (symbol.version) candidates = symbol.versionResolved && symbol.provider && library.needed.includes(symbol.provider) ? candidates.filter(({ provider }) => provider.soname === symbol.provider) : [];
    const match = candidates.find(({ value }) => {
      if (symbol.version ? value.version !== symbol.version : value.version && !value.defaultVersion) return false;
      return symbol.type === 'NOTYPE' || value.type === 'NOTYPE' || symbol.type === value.type || (symbol.type === 'FUNC' && value.type === 'IFUNC');
    });
    const item = { from: library.soname, name: symbol.name, binding: symbol.binding, expectedProvider: symbol.provider, resolvedProvider: match?.provider.soname ?? null };
    if (match) resolved.push(item);
    else if (symbol.binding === 'WEAK') weakUnresolved.push(item);
    else unresolved.push(item);
  }
  return { checked: true, scope, providers: closure.map(value => ({ soname: value.soname, file: value.file, sha256: value.sha256 })), duplicateProviders: [...new Set(duplicateProviders)], missingLibraries, wrongMachine, unresolved, weakUnresolved, resolved, compatible: duplicateProviders.length === 0 && missingLibraries.length === 0 && wrongMachine.length === 0 && unresolved.length === 0 };
}

export function compareElf(previous, current, options = {}) {
  const oldSymbols = new Map(previous.exports.map(value => [value.name, value])), newSymbols = new Map(current.exports.map(value => [value.name, value]));
  const missingExports = [], changedExports = [];
  for (const [name, old] of oldSymbols) {
    const next = newSymbols.get(name);
    if (!next || next.type !== old.type) missingExports.push({ name, type: old.type, current: next?.type ?? null });
    else {
      const changes = {};
      for (const key of ['binding', 'visibility', 'defaultVersion']) if (next[key] !== old[key]) changes[key] = { previous: old[key], current: next[key] };
      if (['OBJECT', 'TLS'].includes(old.type) && next.size !== old.size) changes.size = { previous: old.size, current: next.size };
      if (Object.keys(changes).length) changedExports.push({ name, type: old.type, changes });
    }
  }
  const dependencyClosure = auditDependencyClosure(current, options.providers, options.scope);
  const machineEqual = current.machine === previous.machine, sonameEqual = current.soname === previous.soname;
  const neededEqual = JSON.stringify(current.needed) === JSON.stringify(previous.needed), bindNowPreserved = !previous.bindNow || current.bindNow;
  const abiCompatible = current.strict16KiB && machineEqual && sonameEqual && neededEqual && bindNowPreserved && missingExports.length === 0 && changedExports.length === 0;
  return { strict16KiB: current.strict16KiB, machineEqual, sonameEqual, neededEqual, bindNowPreserved, missingExports, changedExports, addedExports: current.exports.filter(value => !oldSymbols.has(value.name)), abiCompatible, dependencyClosure, compatible: abiCompatible && dependencyClosure.compatible };
}
