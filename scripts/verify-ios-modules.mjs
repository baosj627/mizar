import { openSync, closeSync, readSync, lstatSync, statSync, realpathSync, readdirSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { resolve, relative, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import moduleConfig from '../toolchains/modules/config.cjs';

const machOMagic = new Set([0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca]);
const scoped = (root, candidate) => { const path = relative(root, candidate); return !path || !path.startsWith('..' + sep) && path !== '..' && !path.startsWith(sep); };
const fail = message => new Error('iOS module artifact audit failed: ' + message);
function snapshotPlan(plan) {
  const actual = moduleConfig.resolveModulePlan({ schema: plan?.schema, modules: plan?.enabled });
  if (actual.fingerprint !== plan?.fingerprint) throw fail('invalid resolved module plan');
  return actual;
}
export function disabledIOSClasses(symbols, plan) {
  return disabledClasses([...symbols.matchAll(/_OBJC_(?:META)?CLASS_\$_([A-Za-z][A-Za-z0-9_]*)/g)].map(match => match[1]), plan);
}
function disabledClasses(classes, plan) {
  const actual = snapshotPlan(plan), found = new Set();
  for (const name of classes) {
    if (!actual.enabled.faceDetection && ['MizarFaceDetector', 'MizarFaceJob'].includes(name)
      || !actual.enabled.map && ['MizarMapOwner', 'MizarMapController'].includes(name)
      || !actual.enabled.nativeTasks && !actual.enabled.database && ['MizarNativeTasks', 'MTJob'].includes(name)
      || !actual.enabled.audio && ['MizarAudio', 'MizarAudioSession', 'MizarAudioRouting'].includes(name)
      || !actual.enabled.videoPlayer && ['MizarVideoPlayer', 'MizarVideoController', 'MizarVideoFullscreenController', 'MizarVideoUI', 'MizarVideoSurface'].includes(name)
      || !actual.enabled.videoProcessing && ['MizarVideoProcessing', 'VPJob'].includes(name)
      || !actual.enabled.camera && ['MizarCameraUI', 'MizarCameraPreview', 'MizarCameraLifecycle', 'MizarCameraPhotoFile'].includes(name)
      || !actual.enabled.scan && ['MizarScannerController', 'VNDetectBarcodesRequest'].includes(name)
      || !actual.enabled.imageProcessing && ['MizarImagePixels', 'PXJob'].includes(name)
      || !actual.enabled.svga && (/^(?:MizarSvga(?:UI|Player|Audio)|SVGA[A-Za-z0-9_]*|GPB[A-Za-z0-9_]*|SSZipArchive[A-Za-z0-9_]*)$/.test(name))) found.add(name);
  }
  return [...found].sort();
}

// Partial source leaves retain shared scheduler/file/metadata classes, so their
// real SQLite, task hashing, scan and rendering symbols are audited separately.
const implementationSymbol = /^(?:_sqlite3_[A-Za-z0-9_]+|_MT(?:Progress|Busy|Authorize|SQLKind|SQLPolicyViolation|LeadingTokens|ForbiddenWord|TailEmpty)|_Image(?:Color|ApplyColor|Composition(?:Affine|Stroke)?|ApplyStroke|DrawText|Write)|[-+]\[(?:MizarNativeTasks|MizarImageProcessor|MizarCaptureService) [^\]]+\])$/;
export function disabledIOSImplementationSymbols(symbols, plan) {
  const actual = snapshotPlan(plan);
  return [...new Set(symbols.filter(name =>
    !actual.enabled.database && (/^_sqlite3_/.test(name) || /^_MT(?:Progress|Busy|Authorize|SQLKind|SQLPolicyViolation|LeadingTokens|ForbiddenWord|TailEmpty)$/.test(name) || /^-\[MizarNativeTasks (?:execute:|path:code:|bind:statement:|value:column:code:)\]$/.test(name))
    || !actual.enabled.nativeTasks && name === '-[MizarNativeTasks hash:]'
    || !actual.enabled.scan && /^[-+]\[MizarImageProcessor (?:scan:image:orientation:error:|scanPickerImageURL:scanTypes:cancelled:error:)\]$/.test(name)
    || !actual.enabled.camera && /^-\[MizarCaptureService imagePickerController(?::didFinishPickingMediaWithInfo:|DidCancel:)\]$/.test(name)
    || !actual.enabled.imageProcessing && (/^_Image(?:Color|ApplyColor|Composition(?:Affine|Stroke)?|ApplyStroke|DrawText|Write)$/.test(name) || /^-\[MizarImageProcessor (?:invokeComposition:reply:|composeImageLayer:task:context:error:|compose:error:)\]$/.test(name))
  ))].sort();
}

// Debug/STABS output can exceed tens of MiB even for one application dylib.
// Preserve all architectures/symbols, but only retain the Objective-C class
// names needed for the closure audit. The synchronous public verifier calls
// this bounded streaming worker instead of buffering the entire nm output.
async function inspectSymbols(file) {
  return new Promise((resolveResult, reject) => {
    const process = spawn('/usr/bin/nm', ['-a', '-j', '--arch=all', file], { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    const classes = new Set(), implementationSymbols = new Set(); let carry = '', dropping = false, bytes = 0, stderr = '', failure;
    const stop = message => { if (!failure) { failure = fail(message); process.kill('SIGTERM'); } };
    const timer = setTimeout(() => stop('nm streaming inspection timed out'), 30000);
    const line = value => {
      const symbol = value.trim(), match = /^_OBJC_(?:META)?CLASS_\$_([A-Za-z][A-Za-z0-9_]*)$/.exec(symbol);
      if (match) { classes.add(match[1]); if (classes.size > 8192) stop('unbounded Objective-C class table'); }
      if (implementationSymbol.test(symbol)) { implementationSymbols.add(symbol); if (implementationSymbols.size > 8192) stop('unbounded owned implementation symbol table'); }
    };
    process.stdout.setEncoding('utf8');
    process.stdout.on('data', value => {
      bytes += Buffer.byteLength(value); if (bytes > 1073741824) { stop('nm symbol stream exceeded its byte limit'); return; }
      let remaining = value;
      while (remaining) {
        const end = remaining.indexOf('\n'), segment = end < 0 ? remaining : remaining.slice(0, end);
        if (!dropping) {
          if (carry.length + segment.length > 8192) {
            if ((carry + segment.slice(0, 64)).trimStart().startsWith('_OBJC_')) stop('unbounded Objective-C class symbol');
            carry = ''; dropping = true;
          } else carry += segment;
        }
        if (end < 0) break;
        if (!dropping) line(carry); carry = ''; dropping = false; remaining = remaining.slice(end + 1);
      }
    });
    process.stderr.setEncoding('utf8'); process.stderr.on('data', value => { if (stderr.length < 8192) stderr += value.slice(0, 8192 - stderr.length); });
    process.on('error', error => { clearTimeout(timer); reject(error); });
    process.on('close', code => {
      clearTimeout(timer);
      if (failure) { reject(failure); return; }
      if (code !== 0) { reject(fail('nm exited unsuccessfully')); return; }
      if (!dropping && carry) line(carry);
      if (failure) { reject(failure); return; }
      resolveResult({ classes: [...classes], implementationSymbols: [...implementationSymbols], symbolBytes: bytes });
    });
  });
}

/** Known owned module closures only. This is not signature/device acceptance or
 * an assertion that references to system frameworks are embedded SDK bytes. */
export function verifyIOSModules(app, plan) {
  const actual = snapshotPlan(plan), absolute = resolve(app), appInfo = lstatSync(absolute);
  if (!appInfo.isDirectory() || !basename(absolute).endsWith('.app')) throw fail('an ordinary generated .app is required');
  const root = realpathSync(absolute), visited = new Set(), binaries = [];
  let entries = 0, infoFound = false;
  function visit(path, depth = 0) {
    if (++entries > 32768 || depth > 64) throw fail('unbounded bundle tree');
    const canonical = realpathSync(path);
    if (!scoped(root, canonical)) throw fail('bundle entry points outside the application');
    const local = relative(root, path).split(sep), name = local.at(-1), info = statSync(canonical);
    if ((!actual.enabled.faceDetection && name === 'mizar-face') || (!actual.enabled.map && name === 'local-map')
      || (!actual.enabled.svga && name === 'Protobuf_Privacy.bundle')) throw fail('disabled module resource remains: ' + local.join('/'));
    if (visited.has(canonical)) return;
    visited.add(canonical);
    if (info.isDirectory()) { for (const name of readdirSync(canonical)) visit(resolve(canonical, name), depth + 1); return; }
    if (!info.isFile()) throw fail('unsupported bundle entry');
    if (canonical === resolve(root, 'Info.plist')) infoFound = true;
    if (info.size < 4) return;
    const fd = openSync(canonical, 'r'), bytes = Buffer.alloc(4);
    try { if (readSync(fd, bytes, 0, 4, 0) !== 4) throw fail('bundle entry changed while reading'); }
    finally { closeSync(fd); }
    if (!machOMagic.has(bytes.readUInt32BE())) return;
    if (info.size > 536870912 || binaries.length >= 256) throw fail('unbounded Mach-O');
    let symbols;
    try {
      symbols = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--inspect-symbols', canonical], { encoding: 'utf8', stdio: 'pipe', shell: false, timeout: 40000, maxBuffer: 4194304 }));
      if (!symbols || !Array.isArray(symbols.classes) || symbols.classes.length > 8192 || symbols.classes.some(name => typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,8191}$/.test(name)) || !Array.isArray(symbols.implementationSymbols) || symbols.implementationSymbols.length > 8192 || symbols.implementationSymbols.some(name => typeof name !== 'string' || !implementationSymbol.test(name)) || !Number.isSafeInteger(symbols.symbolBytes) || symbols.symbolBytes < 0 || symbols.symbolBytes > 1073741824) throw fail('invalid symbol worker receipt');
    }
    catch { throw fail('nm could not inspect every Mach-O: ' + relative(root, canonical)); }
    const after = statSync(canonical);
    if (info.dev !== after.dev || info.ino !== after.ino || info.size !== after.size || info.mtimeMs !== after.mtimeMs) throw fail('Mach-O changed during audit');
    const disabled = disabledClasses(symbols.classes, actual);
    if (disabled.length) throw fail('disabled Objective-C classes in ' + relative(root, canonical) + ': ' + disabled.join(', '));
    const implementations = disabledIOSImplementationSymbols(symbols.implementationSymbols, actual);
    if (implementations.length) throw fail('disabled implementation symbols in ' + relative(root, canonical) + ': ' + implementations.join(', '));
    if (!actual.enabled.database) {
      const linked = execFileSync('/usr/bin/otool', ['-L', canonical], { encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 });
      if (/\/libsqlite3(?:\.|\/)/.test(linked)) throw fail('disabled SQLite library remains linked in ' + relative(root, canonical));
    }
    binaries.push({ path: relative(root, canonical).split(sep).join('/'), bytes: info.size, symbolBytes: symbols.symbolBytes, disabledClassSymbols: [], disabledImplementationSymbols: [] });
  }
  visit(root);
  if (!infoFound || !binaries.length) throw fail('missing Info.plist or inspectable Mach-O');
  return { schema: 1, platform: 'ios', moduleFingerprint: actual.fingerprint, disabledModules: actual.disabledModules,
    machOCount: binaries.length, machOs: binaries, knownDisabledClassSymbolsAbsent: true, knownDisabledImplementationSymbolsAbsent: true, knownDisabledResourcesAbsent: true,
    scope: 'known-owned-module-closures', signatureVerified: false, deviceAcceptance: false };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length === 4 && process.argv[2] === '--inspect-symbols') console.log(JSON.stringify(await inspectSymbols(process.argv[3])));
  else {
    if (process.argv.length !== 3) throw new Error('Usage: verify-ios-modules.mjs <generated.app>');
    console.log(JSON.stringify(verifyIOSModules(process.argv[2], moduleConfig.readModulePlan(fileURLToPath(new URL('..', import.meta.url)))), null, 2));
  }
}
