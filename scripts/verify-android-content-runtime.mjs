import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ANDROID_RUNTIME_DEX_MAX_BYTES = 64 * 1024 * 1024;
export const ANDROID_CONTENT_RUNTIME_CLASSES = Object.freeze({
  refresh: 'Lcom/lynx/xelement/refresh/LynxUIRefresh;',
  refreshLayout: 'Lcom/scwang/smart/refresh/layout/SmartRefreshLayout;',
  refreshUtil: 'Lcom/scwang/smart/refresh/layout/util/SmartUtil;',
  pager: 'Lcom/lynx/xelement/viewpager/viewpager/LynxUIViewPager;',
  pagerWidget: 'Lcom/lynx/xelement/viewpager/viewpager/CustomViewPager;',
  androidPager: 'Landroidx/viewpager/widget/ViewPager;',
  androidPager2: 'Landroidx/viewpager2/widget/ViewPager2;',
});

/** Inspect real DEX class_defs, not strings/type references from absent classes.
 * No execution, extraction to disk, directory scans or private config access. */
export function readDexClassDefinitions(bytes) {
  const invalid = () => new Error('Invalid or oversized Android DEX class-definition tables');
  if (!Buffer.isBuffer(bytes) || bytes.length < 112 || bytes.length > ANDROID_RUNTIME_DEX_MAX_BYTES
      || !/^dex\n0(?:35|37|38|39|40|41)\x00$/.test(bytes.toString('latin1', 0, 8))
      || bytes.readUInt32LE(32) !== bytes.length || bytes.readUInt32LE(36) < 112
      || bytes.readUInt32LE(36) > bytes.length || bytes.readUInt32LE(40) !== 0x12345678) throw invalid();
  const table = (countOffset, offsetOffset, stride) => {
    const count = bytes.readUInt32LE(countOffset), offset = bytes.readUInt32LE(offsetOffset);
    if (offset > bytes.length || count > Math.floor((bytes.length - offset) / stride)
        || count > 0 && (offset < bytes.readUInt32LE(36) || offset % 4 !== 0)) throw invalid();
    return { count, offset };
  };
  const strings = table(56, 60, 4), types = table(64, 68, 4), classes = table(96, 100, 32);
  const descriptor = index => {
    if (index >= strings.count) throw invalid();
    let offset = bytes.readUInt32LE(strings.offset + index * 4);
    if (offset < bytes.readUInt32LE(36) || offset >= bytes.length) throw invalid();
    // Skip bounded ULEB128 UTF-16 length before the modified-UTF8 bytes.
    let terminated = false;
    for (let count = 0; count < 5; count++) {
      if (offset >= bytes.length) throw invalid();
      if (!(bytes[offset++] & 0x80)) { terminated = true; break; }
    }
    if (!terminated) throw invalid();
    const end = bytes.indexOf(0, offset);
    if (end < offset || end - offset > 4096) throw invalid();
    const name = bytes.toString('utf8', offset, end);
    if (!name.startsWith('L') || !name.endsWith(';') || /[\x00-\x20\x7f\ufffd]/.test(name)) throw invalid();
    return name;
  };
  const definitions = new Set();
  for (let index = 0; index < classes.count; index++) {
    const type = bytes.readUInt32LE(classes.offset + index * 32);
    if (type >= types.count) throw invalid();
    const name = descriptor(bytes.readUInt32LE(types.offset + type * 4));
    if (definitions.has(name)) throw invalid();
    definitions.add(name);
  }
  return definitions;
}

function unzip(args, maxBuffer) {
  try { return execFileSync('unzip', args, { maxBuffer, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch { throw new Error('Cannot read the selected APK ZIP entries within the verification budget'); }
}

export function verifyAndroidContentRuntime(apkPath) {
  if (typeof apkPath !== 'string' || !apkPath || apkPath.includes('\0')) throw new Error('Select one APK file to verify');
  const apk = resolve(apkPath);
  const stat = lstatSync(apk);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Select one regular APK file, not a directory or symlink');
  const names = unzip(['-Z1', apk], 1024 * 1024).toString('utf8').trim().split(/\r?\n/);
  const dexNames = names.filter(name => /^classes(?:[2-9]|[1-9]\d+)?\.dex$/.test(name));
  if (!dexNames.includes('classes.dex') || dexNames.length > 128 || new Set(dexNames).size !== dexNames.length) throw new Error('Invalid or unbounded APK DEX entry inventory');
  dexNames.sort((a, b) => Number(a.match(/\d+/)?.[0] || 1) - Number(b.match(/\d+/)?.[0] || 1));
  const required = Object.entries(ANDROID_CONTENT_RUNTIME_CLASSES).map(([capability, descriptor]) => ({ capability, descriptor, definedIn: [] }));
  for (const name of dexNames) {
    const definitions = readDexClassDefinitions(unzip(['-p', apk, name], ANDROID_RUNTIME_DEX_MAX_BYTES));
    for (const item of required) if (definitions.has(item.descriptor)) item.definedIn.push(name);
  }
  return { apk, dexCount: dexNames.length, passed: required.every(item => item.definedIn.length === 1), required };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3 || ['--help', '-h'].includes(process.argv[2])) {
    process.stdout.write('Usage: node scripts/verify-android-content-runtime.mjs <APK file>\nRead-only verification of actual Refresh / ViewPager / ViewPager2 DEX definitions.\n');
    if (process.argv.length !== 3) process.exitCode = 1;
  } else {
    try {
      const result = verifyAndroidContentRuntime(process.argv[2]);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      if (!result.passed) process.exitCode = 1;
    } catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = 1; }
  }
}
