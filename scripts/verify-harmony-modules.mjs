import { lstatSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import moduleConfig from '../toolchains/modules/config.cjs';
import { openZipArchive } from './zip-read.mjs';
import { enabledRustPlugins } from './rust-plugins.mjs';

const RECEIPT = 'resources/rawfile/mizar-modules.json';
const MAX_ABC = 67108864, MAX_TOTAL_ABC = 134217728;
const MAGIC = Buffer.from([80, 65, 78, 68, 65, 0, 0, 0]);
// Specific authored export/record identities only; unrelated shared Lynx,
// MMKV/font SDKs and system CoreVision APIs are not treated as removable.
const closure = Object.freeze({
  faceDetection: ['MizarFaceDetector', 'MizarFaceError', 'MizarFaceGeometry'],
  svga: ['MizarSvgaView', 'MizarSvgaAudio', 'MizarSvgaMatte', 'MizarSvgaRenderer', 'MizarRustSvga', 'libmizar_svga.so'],
  map: ['MizarMapOwner', 'MizarMapError', 'MizarMapSession', 'MizarMapPolicy', 'MizarMapContextChannel', 'MizarMapContextChannelError'],
  nativeTasks: ['MizarTaskDigest', 'executeNativeDigestTask', 'MizarRustFile', 'libmizar_file.so'],
  database: ['MizarTaskDatabase', 'databaseLocation'],
  audio: ['MizarAudioRouting', 'MizarAudioError', 'AudioSession'],
  videoPlayer: ['MizarVideoPlayer', 'MizarVideoError', 'MizarVideoSession', 'MizarVideoSurface', 'MizarVideoView', 'MizarVideoFullscreen', 'VideoPreview'],
  videoProcessing: ['MizarVideoProcessing', 'MizarVideoProcessingError', 'VideoJob'],
  camera: ['MizarCameraPreview', 'MizarCameraRecording', 'MizarCameraRegistry', 'MizarCameraView', 'MizarCameraGeometry'],
  scan: ['MizarScannerLayout', 'chooseScannerAlbum', 'openScanner', 'scanImageForCapture'],
  imageProcessing: ['MizarImagePixels', 'MizarImagePixelError', 'PixelJob', 'composeImageLayer', 'compositionArgs', 'MizarRustImage', 'libmizar_image.so'],
});
const taskSharedSymbols = ['MizarNativeTasks', 'MizarNativeTaskError', 'MizarTaskPolicy', 'MizarWorkerTask', 'MizarTasksWorker', 'MizarTaskContext'];
const fail = message => new Error(`Harmony module artifact audit failed: ${message}`);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function snapshotPlan(plan) {
  const actual = moduleConfig.resolveModulePlan({ schema: plan?.schema, modules: plan?.enabled });
  if (actual.fingerprint !== plan?.fingerprint) throw fail('invalid resolved module plan');
  return actual;
}
export function disabledHarmonySymbols(bytes, plan) {
  const actual = snapshotPlan(plan);
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_ABC) throw fail('unbounded ABC symbol input');
  const leaves = Object.entries(closure).flatMap(([module, names]) => actual.enabled[module] ? [] : names.filter(name => bytes.includes(Buffer.from(name))));
  if (!actual.enabled.database && !actual.enabled.nativeTasks) leaves.push(...taskSharedSymbols.filter(name => bytes.includes(Buffer.from(name))));
  return [...new Set(leaves)].sort();
}
export function validateHarmonyModuleReceipt(bytes, plan) {
  const actual = snapshotPlan(plan);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 65536) throw fail('missing/unbounded packaged module receipt');
  const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes)) throw fail('invalid module receipt encoding');
  let receipt; try { receipt = JSON.parse(text); } catch { throw fail('malformed packaged module receipt'); }
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)
    || Object.keys(receipt).sort().join(',') !== ['schema', 'enabled', 'enabledModules', 'disabledModules', 'fingerprint'].sort().join(',')
    || !receipt.enabled || typeof receipt.enabled !== 'object' || Array.isArray(receipt.enabled)
    || Object.keys(receipt.enabled).sort().join(',') !== Object.keys(actual.enabled).sort().join(',')
    || receipt.schema !== 1 || receipt.fingerprint !== actual.fingerprint
    || JSON.stringify(receipt.enabledModules) !== JSON.stringify(actual.enabledModules)
    || JSON.stringify(receipt.disabledModules) !== JSON.stringify(actual.disabledModules)) throw fail('packaged module receipt does not match selected plan');
  const packaged = moduleConfig.resolveModulePlan({ schema: receipt.schema, modules: receipt.enabled });
  if (packaged.fingerprint !== actual.fingerprint) throw fail('packaged flags do not match selected plan');
  return { entry: RECEIPT, sha256: sha(bytes), fingerprint: actual.fingerprint };
}
export function disabledHarmonyMembers(names, plan) {
  const actual = snapshotPlan(plan);
  return names.filter(name => !actual.enabled.svga && ['libsvga.so', 'libmizar_svga.so'].includes(basename(name))
    || !actual.enabled.nativeTasks && basename(name) === 'libmizar_file.so'
    || !actual.enabled.imageProcessing && basename(name) === 'libmizar_image.so'
    || !actual.enabled.map && /^resources\/rawfile\/local-map(?:\/|$)/.test(name)
    || !actual.enabled.faceDetection && /^resources\/rawfile\/mizar-face(?:\/|$)/.test(name)
    || !actual.enabled.nativeTasks && !actual.enabled.database && /^ets\/(?:.*\/)?MizarTasksWorker\.abc$/.test(name)
    || !actual.enabled.scan && /(?:^|\/)(?:Scanner|MizarScannerLayout)\.(?:abc|ets|ts)$/.test(name)
    || !actual.enabled.videoPlayer && /(?:^|\/)VideoPreview\.(?:abc|ets)$/.test(name));
}

/** Bounded actual HAP audit for known optional implementation closures.
 * It does not prove enabled hardware support, signatures or device behavior. */
export function verifyHarmonyModules(hap, plan, rustPlugins = []) {
  const actual = snapshotPlan(plan), file = resolve(hap), before = lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size < 1 || before.size > 1073741824) throw fail('an ordinary bounded HAP is required');
  let archive, names;
  try { archive = openZipArchive(file); names = archive.entries; }
  catch { throw fail('HAP member inventory unavailable'); }
  if (names.length > 8192 || new Set(names).size !== names.length || names.some(name => !name || name.length > 4096 || name.startsWith('/') || name.includes('\\') || /[\x00-\x1f\x7f]/.test(name) || name.split('/').some(part => part === '..' || part === '.'))) throw fail('invalid/duplicate HAP members');
  if (!names.includes(RECEIPT) || !names.includes('ets/modules.abc')) throw fail('missing packaged plan or actual main ABC');
  const forbidden = disabledHarmonyMembers(names, actual); if (forbidden.length) throw fail('disabled module member remains: ' + forbidden.join(', '));
  const read = (entry, maximum) => {
    try { return archive.read(entry, { maxBytes: maximum }); }
    catch { throw fail('bounded HAP member unavailable: ' + entry); }
  };
  const packagedReceipt = validateHarmonyModuleReceipt(read(RECEIPT, 65536), actual);
  const hosts = names.filter(name => /^libs\/[^/]+\/libmizarfontglue\.so$/.test(name));
  const bridges = [
    ['image', 'imageProcessing', ['OH_PixelmapNative_AccessPixels', 'OH_PixelmapNative_UnaccessPixels',
      'OH_PixelmapNative_CreateEmptyPixelmapUsingAllocator', 'OH_PixelmapNative_ConvertPixelmapNativeToNapi']],
    ['svga', 'svga', ['mizar_svga_decode']],
    ['file', 'nativeTasks', ['mizar_file_hash']],
    ['policy', 'nativeTasks', ['mizar_policy', 'network', 'segments', 'compare', 'cache']],
    ['decimal', 'nativeTasks', ['mizar_decimal', 'decimalBatch']],
    ['geo', 'nativeTasks', ['mizar_geo', 'geoBatch']],
  ];
  const libraries = {};
  for (const [kind, module, required] of bridges) {
    const enabled = rustPlugins.includes(kind === 'policy' ? 'runtime-policy' : kind + '-processing');
    const so = 'libmizar_' + kind + '.so';
    const packaged = names.filter(name => basename(name) === so);
    const expected = enabled ? hosts.map(name => name.replace('libmizarfontglue.so', so)) : [];
    if ((enabled && (!actual.enabled[module] || !expected.length)) ||
        expected.length !== packaged.length || expected.some(name => !packaged.includes(name)) ||
        names.some(name => basename(name) === 'libmizar_' + kind + '.a')) {
      throw fail('Rust ' + kind + ' library selection mismatch');
    }
    libraries[kind] = packaged.map(entry => {
      const bytes = read(entry, 33554432);
      if (bytes.length < 64 || bytes.readUInt32BE() !== 0x7f454c46 ||
          (kind === 'policy' ? required : ['napi_queue_async_work', ...required]).some(symbol => !bytes.includes(Buffer.from(symbol)))) {
        throw fail('invalid Rust ' + kind + ' bridge');
      }
      return { entry, bytes: bytes.length, sha256: sha(bytes) };
    });
  }
  const abcNames = names.filter(name => /^ets\/.*\.abc$/.test(name));
  if (!abcNames.length || abcNames.length > 32) throw fail('unbounded executable ABC inventory');
  let total = 0; const abc = [];
  for (const entry of abcNames) {
    const bytes = read(entry, MAX_ABC); total += bytes.length;
    if (bytes.length < 32 || !bytes.subarray(0, 8).equals(MAGIC) || total > MAX_TOTAL_ABC) throw fail('invalid/unbounded executable ABC');
    for (const [kind] of bridges) {
      const imported = bytes.includes(Buffer.from('libmizar_' + kind + '.so'));
      if (imported !== (libraries[kind].length > 0 && entry === 'ets/modules.abc')) {
        throw fail('Rust ' + kind + ' ArkTS import selection mismatch');
      }
    }
    const disabled = disabledHarmonySymbols(bytes, actual);
    if (disabled.length) throw fail(`disabled implementation identities in ${entry}: ${disabled.join(', ')}`);
    abc.push({ entry, bytes: bytes.length, sha256: sha(bytes), disabledImplementationIdentities: [] });
  }
  const after = statSync(file);
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw fail('HAP changed during audit');
  return { schema: 1, platform: 'harmony', moduleFingerprint: actual.fingerprint, disabledModules: actual.disabledModules,
    packagedReceipt, rustImageLibraries: libraries.image, rustSvgaLibraries: libraries.svga,
    rustFileLibraries: libraries.file, rustPolicyLibraries: libraries.policy,
    rustDecimalLibraries: libraries.decimal, rustGeoLibraries: libraries.geo,
    abcCount: abc.length, abc, knownDisabledImplementationIdentitiesAbsent: true,
    knownDisabledResourcesAndSvgaLibraryAbsent: true, scope: 'known-owned-module-closures',
    enabledCapabilitiesVerified: false, signatureVerified: false, deviceAcceptance: false };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error('Usage: verify-harmony-modules.mjs <generated.hap>');
  const root = fileURLToPath(new URL('..', import.meta.url));
  console.log(JSON.stringify(verifyHarmonyModules(process.argv[2], moduleConfig.readModulePlan(root), enabledRustPlugins(root, undefined, 'harmony')), null, 2));
}
