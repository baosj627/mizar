import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';

const maximumPlistBytes = 2 * 1024 * 1024;
const maximumIdentityBytes = 16 * 1024;
const arm64 = 0x0100000c;
const failure = (detail = 'validation failed') => Object.assign(new Error(`iOS development IPA ${detail}.`), { code: 'MIZAR_IOS_IPA' });
const cancelled = () => Object.assign(failure('export cancelled; the previous IPA was retained'), { name: 'AbortError', exitCode: 130 });
const checkAbort = signal => { if (signal?.aborted) throw cancelled(); };
const within = (root, path) => { const part = relative(root, path); return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const version = value => typeof value === 'string' && /^\d{1,2}(?:\.\d{1,3}){0,2}$/.test(value)
  ? value.split('.').reduce((number, part, index) => number + Number(part) / 1000 ** index, 0) : NaN;

export function runIOSIPAExportCommand(executable, args, input, {
  maximum = maximumPlistBytes, timeoutMs = 120000, signal, spawnChild = spawn,
} = {}) {
  checkAbort(signal);
  return new Promise((accept, reject) => {
    let child, pendingError, closed = false, timer, forceTimer;
    const chunks = []; let length = 0;
    const terminate = cause => {
      pendingError ??= cause;
      if (closed) return;
      child.kill('SIGTERM');
      forceTimer ??= setTimeout(() => { if (!closed) child.kill('SIGKILL'); }, 1000);
    };
    const fail = () => terminate(failure('official tool failed; verify signing and provisioning'));
    try { child = spawnChild(executable, args, { shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch { reject(failure('official tool failed; verify signing and provisioning')); return; }
    const abort = () => terminate(cancelled());
    child.once('error', fail); child.stdin.on('error', fail);
    child.stderr.resume(); // Signing diagnostics may contain private team/profile/device values.
    child.stdout.on('data', chunk => { length += chunk.length; if (length > maximum) fail(); else if (!pendingError) chunks.push(chunk); });
    // A kill request or spawn/stdin error is not process termination. Only close
    // permits caller cleanup of the temporary Payload or release of its lock.
    child.once('close', code => {
      closed = true; clearTimeout(timer); clearTimeout(forceTimer); signal?.removeEventListener('abort', abort);
      if (pendingError) reject(pendingError);
      else if (code !== 0) reject(failure('official tool failed; verify signing and provisioning'));
      else accept(Buffer.concat(chunks));
    });
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(fail, timeoutMs);
    if (signal?.aborted) abort();
    child.stdin.end(input);
  });
}

function bytes(output, maximum = maximumPlistBytes) {
  if ((!Buffer.isBuffer(output) && typeof output !== 'string') || Buffer.byteLength(output) > maximum) throw failure();
  return Buffer.from(output);
}

async function plistField(xml, field, format, run) {
  const output = bytes(await run('/usr/bin/plutil', ['-extract', field, format, '-o', '-', '-'], xml));
  if (format === 'raw') return output.toString().trim();
  try { return JSON.parse(output.toString()); } catch { throw failure('contains an invalid property list'); }
}

function developmentProfile(profile, entitlements, bundleId, now) {
  const expiry = Date.parse(profile.expiry);
  const permitted = profile.entitlements?.['application-identifier'];
  const actual = entitlements?.['application-identifier'];
  const prefix = Array.isArray(profile.prefixes) && profile.prefixes.length === 1 && profile.prefixes[0];
  const team = Array.isArray(profile.teams) && profile.teams.length === 1 && profile.teams[0];
  if (!/^[A-Za-z0-9]{10}$/.test(prefix) || !/^[A-Za-z0-9]{10}$/.test(team)
      || !Array.isArray(profile.platforms) || !profile.platforms.includes('iOS')
      || !object(profile.entitlements) || !object(entitlements)
      || profile.entitlements['get-task-allow'] !== true || entitlements['get-task-allow'] !== true
      || profile.entitlements['com.apple.developer.team-identifier'] !== team
      || entitlements['com.apple.developer.team-identifier'] !== team
      || actual !== `${prefix}.${bundleId}` || typeof permitted !== 'string'
      || !Array.isArray(profile.devices) || profile.devices.length === 0 || profile.devices.length > 10000
      || profile.devices.some(value => typeof value !== 'string' || !/^[A-Za-z0-9-]{8,128}$/.test(value))
      || new Set(profile.devices).size !== profile.devices.length
      || !Number.isFinite(expiry) || expiry <= now) throw failure('requires a valid device-bound development profile and Debug signature');
  // A wildcard profile may authorize the exact signed App ID; a wildcard is not
  // permission to install on devices absent from ProvisionedDevices.
  const wildcard = permitted.endsWith('.*') && permitted.indexOf('*') === permitted.length - 1;
  if (permitted !== actual && !(wildcard && actual.startsWith(permitted.slice(0, -1)))) throw failure('profile does not authorize this application');
  return { type: 'development', deviceCount: profile.devices.length, expiresAt: new Date(expiry).toISOString() };
}

function readNumber(buffer, offset, little, width = 4) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset + width > buffer.length) throw failure('contains a malformed native binary');
  if (width === 8) {
    const value = little ? buffer.readBigUInt64LE(offset) : buffer.readBigUInt64BE(offset);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw failure('contains a malformed native binary');
    return Number(value);
  }
  return little ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
}

function inspectThin(buffer) {
  const magic = buffer.length >= 4 && buffer.readUInt32BE(0);
  const little = magic === 0xcffaedfe || magic === 0xcefaedfe;
  const is64 = magic === 0xcffaedfe || magic === 0xfeedfacf;
  if (![0xcffaedfe, 0xcefaedfe, 0xfeedfacf, 0xfeedface].includes(magic)) throw failure('contains a malformed native binary');
  const header = is64 ? 32 : 28;
  if (buffer.length < header || readNumber(buffer, 4, little) !== arm64 || !is64
      || (readNumber(buffer, 8, little) & 0x00ffffff) > 1) throw failure('contains a binary without baseline arm64 device support');
  const count = readNumber(buffer, 16, little), commandBytes = readNumber(buffer, 20, little);
  if (!count || count > 65536 || header + commandBytes > buffer.length) throw failure('contains malformed native load commands');
  let cursor = header, deployment;
  for (let index = 0; index < count; index++) {
    const type = readNumber(buffer, cursor, little), size = readNumber(buffer, cursor + 4, little);
    if (size < 8 || size % 4 !== 0 || cursor + size > header + commandBytes) throw failure('contains malformed native load commands');
    if ([0x24, 0x25, 0x2f, 0x30, 0x32].includes(type)) {
      if (deployment !== undefined || size < (type === 0x32 ? 24 : 16)) throw failure('contains ambiguous native deployment metadata');
      if (type !== 0x25 && (type !== 0x32 || readNumber(buffer, cursor + 8, little) !== 2)) throw failure('contains a Simulator or non-iOS native binary');
      const packed = readNumber(buffer, cursor + (type === 0x32 ? 12 : 8), little);
      deployment = `${packed >>> 16}.${packed >>> 8 & 255}.${packed & 255}`;
    }
    cursor += size;
  }
  if (cursor !== header + commandBytes || deployment === undefined || version(deployment) > 15 || version(deployment) < 1) throw failure('requires all native binaries to support iOS 15');
  return deployment;
}

/** Validate every device slice, not just the executable's Info.plist target. */
export function inspectIOSDeviceMachO(buffer) {
  const magic = buffer.length >= 4 && buffer.readUInt32BE(0);
  if ([0xcffaedfe, 0xcefaedfe, 0xfeedfacf, 0xfeedface].includes(magic)) return { architectures: ['arm64'], minimumOS: inspectThin(buffer) };
  if (![0xcafebabe, 0xcafebabf, 0xbebafeca, 0xbfbafeca].includes(magic)) return undefined;
  const little = magic === 0xbebafeca || magic === 0xbfbafeca;
  const is64 = magic === 0xcafebabf || magic === 0xbfbafeca;
  const count = readNumber(buffer, 4, little), stride = is64 ? 32 : 20;
  if (!count || count > 32 || 8 + count * stride > buffer.length) throw failure('contains a malformed universal native binary');
  let minimumOS = '0'; const ranges = [];
  for (let index = 0; index < count; index++) {
    const position = 8 + index * stride;
    const offset = readNumber(buffer, position + 8, little, is64 ? 8 : 4);
    const size = readNumber(buffer, position + (is64 ? 16 : 12), little, is64 ? 8 : 4);
    if (readNumber(buffer, position, little) !== arm64 || offset < 8 + count * stride || size < 32
        || offset + size > buffer.length || ranges.some(([start, end]) => offset < end && offset + size > start)) throw failure('contains an invalid or non-arm64 universal slice');
    ranges.push([offset, offset + size]);
    const current = inspectThin(buffer.subarray(offset, offset + size));
    if (version(current) > version(minimumOS)) minimumOS = current;
  }
  return { architectures: ['arm64'], minimumOS };
}

async function regular(path, maximum = Infinity) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > maximum) throw failure('requires ordinary unlinked package files');
  return info;
}

async function inspectBinaries(directory, executable, signal) {
  let count = 0, executableFound = false, minimumOS = '0';
  async function visit(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      checkAbort(signal);
      const path = resolve(folder, entry.name);
      if (entry.isSymbolicLink()) throw failure('does not accept symlinks in the device app');
      if (entry.isDirectory()) { await visit(path); continue; }
      if (!entry.isFile()) throw failure('contains a non-ordinary app resource');
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      let magic;
      try { const prefix = Buffer.alloc(4); const read = await file.read(prefix, 0, 4, 0); magic = read.bytesRead === 4 && prefix.readUInt32BE(0); }
      finally { await file.close(); }
      if (![0xcffaedfe, 0xcefaedfe, 0xfeedfacf, 0xfeedface, 0xcafebabe, 0xcafebabf, 0xbebafeca, 0xbfbafeca].includes(magic)) continue;
      const result = inspectIOSDeviceMachO(await readFile(path));
      checkAbort(signal);
      count++;
      if (path === executable) executableFound = true;
      if (version(result.minimumOS) > version(minimumOS)) minimumOS = result.minimumOS;
    }
  }
  await visit(directory);
  if (!executableFound || count === 0) throw failure('does not contain a supported device executable');
  return { binaries: count, architectures: ['arm64'], minimumOS };
}

async function developmentBaseIdentity(stagedApp) {
  const path = resolve(stagedApp, 'MizarResources/mizar-ios-dev-base.json');
  await regular(path, maximumIdentityBytes);
  let value;
  try { value = JSON.parse(await readFile(path, 'utf8')); } catch { throw failure('requires a valid LAN development base resource'); }
  if (!object(value) || value.schema !== 1 || value.platform !== 'ios' || value.environment !== 'development'
      || typeof value.appId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(value.appId)
      || typeof value.moduleFingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(value.moduleFingerprint)
      || typeof value.nativeFingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(value.nativeFingerprint)) {
    throw failure('requires an iOS development LAN identity with native/module fingerprints');
  }
  // Whitelist public identity fields; do not propagate arbitrary bundled JSON.
  return { schema: 1, platform: 'ios', appId: value.appId, environment: 'development',
    moduleFingerprint: value.moduleFingerprint, nativeFingerprint: value.nativeFingerprint };
}

async function safeDestination(path) {
  try { await regular(path); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

/** Export an existing signed physical Debug app; never re-sign or contact a device/account. */
export async function exportIOSDevelopmentIPA(appPath, outputDir, { bundleId, now = Date.now(), command: runCommand, signal } = {}) {
  const invoke = runCommand ?? ((file, args, input) => runIOSIPAExportCommand(file, args, input, { signal }));
  if (!isAbsolute(appPath) || !isAbsolute(outputDir) || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.app$/.test(basename(appPath))
      || typeof bundleId !== 'string' || !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleId)
      || !Number.isFinite(now) || typeof invoke !== 'function'
      || signal !== undefined && !(signal instanceof AbortSignal)) throw failure('arguments are invalid');
  checkAbort(signal);
  const run = async (...args) => {
    checkAbort(signal);
    let result;
    try { result = await invoke(...args); } catch (error) { checkAbort(signal); throw error; }
    checkAbort(signal);
    return result;
  };
  const sourceInfo = await lstat(appPath);
  if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink()) throw failure('requires a physical device app directory');
  const source = await realpath(appPath);
  checkAbort(signal);
  if (within(source, resolve(outputDir))) throw failure('output cannot be inside the source app');
  await mkdir(outputDir, { recursive: true });
  const outputInfo = await lstat(outputDir);
  if (!outputInfo.isDirectory() || outputInfo.isSymbolicLink()) throw failure('output must be an ordinary directory');
  const output = await realpath(outputDir);
  checkAbort(signal);
  if (within(source, output)) throw failure('output cannot be inside the source app');
  const artifact = resolve(output, `${basename(appPath, '.app')}-development.ipa`);
  const receipt = `${artifact}.json`;
  await safeDestination(artifact); await safeDestination(receipt);
  checkAbort(signal);
  const staging = await mkdtemp(resolve(output, '.mizar-ios-ipa-'));
  let receiptPublished = false, previousReceipt;
  try {
    const payload = resolve(staging, 'Payload'), stagedApp = resolve(payload, basename(appPath));
    await mkdir(payload);
    await run('/usr/bin/ditto', ['--noqtn', '--norsrc', source, stagedApp]);
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', stagedApp]);
    const developmentBase = await developmentBaseIdentity(stagedApp);
    checkAbort(signal);
    const infoPath = resolve(stagedApp, 'Info.plist'); await regular(infoPath, maximumPlistBytes);
    const info = await readFile(infoPath);
    const identifier = await plistField(info, 'CFBundleIdentifier', 'raw', run);
    const minimumOS = await plistField(info, 'MinimumOSVersion', 'raw', run);
    const families = await plistField(info, 'UIDeviceFamily', 'json', run);
    const executable = await plistField(info, 'CFBundleExecutable', 'raw', run);
    if (identifier !== bundleId || !Number.isFinite(version(minimumOS)) || version(minimumOS) < 1 || version(minimumOS) > 15
        || !Array.isArray(families) || !families.includes(1) || !families.includes(2)
        || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(executable)) throw failure('requires the configured universal iPhone/iPad app with an iOS 15 deployment target');
    const profilePath = resolve(stagedApp, 'embedded.mobileprovision'); await regular(profilePath, maximumPlistBytes);
    const xml = bytes(await run('/usr/bin/security', ['cms', '-D'], await readFile(profilePath)));
    const profile = {};
    for (const [key, field, format] of [
      ['expiry', 'ExpirationDate', 'raw'], ['devices', 'ProvisionedDevices', 'json'],
      ['entitlements', 'Entitlements', 'json'], ['prefixes', 'ApplicationIdentifierPrefix', 'json'],
      ['teams', 'TeamIdentifier', 'json'], ['platforms', 'Platform', 'json'],
    ]) profile[key] = await plistField(xml, field, format, run);
    const signedXML = bytes(await run('/usr/bin/codesign', ['--display', '--entitlements', ':-', stagedApp]));
    // Convert only the small signed entitlement dictionary, never the full profile.
    let signedEntitlements;
    try { signedEntitlements = JSON.parse(bytes(await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], signedXML)).toString()); }
    catch { checkAbort(signal); throw failure('contains invalid signed entitlements'); }
    const provisioning = developmentProfile(profile, signedEntitlements, bundleId, now);
    const native = await inspectBinaries(stagedApp, resolve(stagedApp, executable), signal);
    checkAbort(signal);
    const packagePath = resolve(staging, 'development.ipa');
    await run('/usr/bin/ditto', ['-c', '-k', '--keepParent', '--norsrc', '--noextattr', payload, packagePath]);
    await regular(packagePath);
    await run('/usr/bin/unzip', ['-tq', packagePath]);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(packagePath)) { checkAbort(signal); hash.update(chunk); }
    checkAbort(signal);
    const sha256 = hash.digest('hex');
    const result = { artifact, receipt, sha256, minimumOS, nativeMinimumOS: native.minimumOS,
      binaries: native.binaries, architectures: native.architectures, provisioning, developmentBase };
    // These are installation constraints, not claims of real-device acceptance.
    const record = { schema: 1, kind: 'ios-development-base', file: basename(artifact), sha256, bundleId,
      minimumOS, nativeMinimumOS: native.minimumOS, architectures: native.architectures, binaries: native.binaries,
      provisioning, developmentBase, installation: { registeredDevicesOnly: true, developerModeRequiredFromIOS: 16, resigned: false },
      validation: { codesign: true, embeddedProvision: true, developmentIdentity: true, allMachO: true, zip: true, deviceTested: false } };
    const stagedReceipt = resolve(staging, 'receipt.json');
    await writeFile(stagedReceipt, JSON.stringify(record, null, 2) + '\n', { mode: 0o644 });
    try { previousReceipt = await readFile(receipt); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    // The IPA itself is replaced by one atomic rename only after every check.
    checkAbort(signal);
    await rename(stagedReceipt, receipt); receiptPublished = true;
    checkAbort(signal);
    await rename(packagePath, artifact); receiptPublished = false;
    return result;
  } catch (error) {
    if (receiptPublished) {
      if (previousReceipt !== undefined) { const restore = resolve(staging, 'previous-receipt.json'); await writeFile(restore, previousReceipt); await rename(restore, receipt); }
      else await rm(receipt, { force: true });
    }
    if (error.code === 'MIZAR_IOS_IPA') throw error;
    throw failure('export failed; the previous IPA was retained');
  } finally { await rm(staging, { recursive: true, force: true }); }
}
