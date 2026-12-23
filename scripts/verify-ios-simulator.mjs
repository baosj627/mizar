import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const fail = () => { throw new Error('The simulator artifact lacks a bounded SDK-generated application identity'); };
const fixedName = (bytes, offset) => bytes.subarray(offset, offset + 16).toString('ascii').split('\0')[0];

/** Mach-O framing only; a parsed section is not a signing or device verdict. */
export function simulatorEntitlementSections(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 32 || bytes.length > 536870912) fail();
  const slices = [], magic = bytes.readUInt32BE(0);
  if (magic === 0xcafebabe || magic === 0xcafebabf) {
    const count = bytes.readUInt32BE(4), width = magic === 0xcafebabf ? 32 : 20;
    if (!count || count > 8 || 8 + count * width > bytes.length) fail();
    for (let index = 0; index < count; index++) {
      const start = 8 + index * width, cpu = bytes.readUInt32BE(start), offset = magic === 0xcafebabf ? Number(bytes.readBigUInt64BE(start + 8)) : bytes.readUInt32BE(start + 8), size = magic === 0xcafebabf ? Number(bytes.readBigUInt64BE(start + 16)) : bytes.readUInt32BE(start + 12);
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 8 + count * width || size < 32 || offset + size > bytes.length || slices.some(value => offset < value.offset + value.size && value.offset < offset + size)) fail();
      slices.push({ offset, size, cpu });
    }
  } else slices.push({ offset: 0, size: bytes.length, cpu: bytes.readUInt32LE(4) });
  const result = [];
  for (const slice of slices) {
    const thin = bytes.subarray(slice.offset, slice.offset + slice.size);
    if (thin.readUInt32LE(0) !== 0xfeedfacf || thin.readUInt32LE(4) !== slice.cpu || ![0x0100000c, 0x01000007].includes(slice.cpu)) fail();
    const architecture = slice.cpu === 0x0100000c ? 'arm64' : 'x86_64';
    if (result.some(value => value.architecture === architecture)) fail();
    const commands = thin.readUInt32LE(16), total = thin.readUInt32LE(20); if (!commands || commands > 8192 || total > 4194304 || total + 32 > thin.length) fail();
    let cursor = 32, found;
    for (let index = 0; index < commands; index++) {
      if (cursor + 8 > 32 + total) fail(); const kind = thin.readUInt32LE(cursor), length = thin.readUInt32LE(cursor + 4);
      if (length < 8 || length % 4 || cursor + length > 32 + total) fail();
      if (kind === 0x19) {
        if (length < 72) fail(); const count = thin.readUInt32LE(cursor + 64); if (count > 4096 || length !== 72 + count * 80) fail();
        for (let item = 0; item < count; item++) {
          const section = cursor + 72 + item * 80;
          if (fixedName(thin, section) !== '__entitlements' || fixedName(thin, section + 16) !== '__TEXT') continue;
          const size = Number(thin.readBigUInt64LE(section + 40)), offset = thin.readUInt32LE(section + 48);
          if (found || !Number.isSafeInteger(size) || size < 1 || size > 65536 || offset < 32 + total || offset + size > thin.length) fail();
          found = Buffer.from(thin.subarray(offset, offset + size));
        }
      }
      cursor += length;
    }
    if (cursor !== 32 + total || !found) fail(); result.push({ architecture, bytes: found });
  }
  return result;
}
export function verifyIOSSimulatorBundle(appPath, expectedId) {
  if (typeof expectedId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/.test(expectedId)) fail();
  const info = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', resolve(appPath, 'Info.plist')], { encoding: 'utf8' }));
  const executable = info.CFBundleExecutable;
  if (info.CFBundleIdentifier !== expectedId || typeof executable !== 'string' || executable !== basename(executable) || /[/\\\0]/.test(executable) || !executable) fail();
  // Verification only: never re-sign/repair an artifact or vendor framework.
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'pipe' });
  const binary = resolve(appPath, executable); if (statSync(binary).size > 536870912) fail();
  const sections = simulatorEntitlementSections(readFileSync(binary));
  for (const section of sections) {
    const virtual = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input: section.bytes, encoding: 'utf8' })), identity = virtual['application-identifier'];
    if (typeof identity !== 'string' || !(identity === expectedId || identity.endsWith('.' + expectedId))) fail();
  }
  return { bundleId: expectedId, localSignatureVerified: true, simulatedIdentityVerified: true, architectures: sections.map(value => value.architecture) };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) throw new Error('Usage: verify-ios-simulator.mjs <app> <bundleId>');
  console.log('[Mizar] simulator signature/virtual identity verified: ' + JSON.stringify(verifyIOSSimulatorBundle(process.argv[2], process.argv[3])));
}
