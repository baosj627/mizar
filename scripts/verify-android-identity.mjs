import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { validateNativeBundleId } from './native-identity.mjs';

export function parseAndroidPackageIdentity(text, expected) {
  validateNativeBundleId(expected, 'android');
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024) throw new Error('Invalid bounded APK metadata');
  const lines = text.split(/\r?\n/).filter(line => line.startsWith('package:'));
  if (lines.length !== 1) throw new Error('APK must declare one package identity');
  const match = /^package: name='([^']+)'(?:\s|$)/.exec(lines[0]);
  if (!match || match[1] !== expected) throw new Error('Actual APK package differs from the selected workspace bundleId');
  return { bundleId: match[1], actualPackageIdentityVerified: true };
}
function androidBuildTool(environment, tool) {
  const sdk = environment.ANDROID_HOME || environment.ANDROID_SDK_ROOT || (process.platform === 'darwin' ? resolve(homedir(), 'Library/Android/sdk') : undefined);
  if (!sdk) throw new Error('Android identity verification requires the installed Android SDK');
  const folder = resolve(sdk, 'build-tools');
  const tools = readdirSync(folder).filter(name => /^\d+(?:\.\d+){1,2}$/.test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(name => resolve(folder, name, tool));
  const result = tools.find(existsSync);
  if (!result) throw new Error('Android identity verification requires SDK build-tools ' + tool);
  return result;
}
export function verifyAndroidSigners(apk, environment = process.env) {
  const jar = androidBuildTool(environment, 'lib/apksigner.jar');
  const java = environment.JAVA_HOME ? resolve(environment.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  const text = execFileSync(java, ['-jar', jar, 'verify', '--print-certs', apk],
    { encoding: 'utf8', env: environment, timeout: 60000, maxBuffer: 1024 * 1024, shell: false });
  return parseAndroidSigners(text);
}
export function parseAndroidSigners(text) {
  // Newer SDKs identify the signing scheme instead of numbering signers.
  const pattern = /^(?:Signer #\d+|V\d+(?:\.\d+)? Signer:) certificate SHA-256 digest: ([0-9a-f]{64})$/gim;
  const signers = [...new Set([...text.matchAll(pattern)].map(match => match[1].toLowerCase()))].sort();
  if (!signers.length) throw new Error('No verified APK certificate');
  return signers;
}
export function verifyAndroidIdentity(apk, expected, environment = process.env) {
  validateNativeBundleId(expected, 'android');
  const info = statSync(apk);
  if (!info.isFile() || info.size < 1 || info.size > 1024 * 1024 * 1024) throw new Error('Invalid bounded APK');
  const aapt = androidBuildTool(environment, process.platform === 'win32' ? 'aapt.exe' : 'aapt');
  const text = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8', env: environment, timeout: 30000, maxBuffer: 1024 * 1024, shell: false });
  return parseAndroidPackageIdentity(text, expected);
}
