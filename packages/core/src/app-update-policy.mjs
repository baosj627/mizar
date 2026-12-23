// Keep original upgrade's explicit external handoff policy, but do not migrate
// its echo-only check, permissive numeric version comparison or unsafe loader.
// Existing Mizar URL/codec validation and the existing request engine are reused.
import { sandboxFields, sandboxUtf8Size, sandboxFailure } from './sandbox-files.mjs';
import { validateOpenURL } from './system-validation.mjs';
export const UPDATE_MANIFEST_BYTES = 65536;
const invalid = () => { throw sandboxFailure('INVALID_ARGUMENT', 'Invalid update options'); };
export function parseUpdateVersion(value) {
  if (typeof value !== 'string' || value.length > 128) invalid();
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value);
  if (!match || match[0] !== value) invalid();
  const prerelease = match[4]?.split('.') ?? [];
  if (prerelease.some(part => /^[0-9]+$/.test(part) && part.length > 1 && part.startsWith('0'))) invalid();
  return { numbers: match.slice(1, 4), prerelease };
}
const numberOrder = (left, right) => left.length !== right.length ? left.length < right.length ? -1 : 1 : left < right ? -1 : left > right ? 1 : 0;
export function compareUpdateVersions(left, right) {
  const a = parseUpdateVersion(left), b = parseUpdateVersion(right);
  for (let index = 0; index < 3; index++) { const order = numberOrder(a.numbers[index], b.numbers[index]); if (order) return order; }
  if (!a.prerelease.length || !b.prerelease.length) return !a.prerelease.length && !b.prerelease.length ? 0 : !a.prerelease.length ? 1 : -1;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const l = a.prerelease[index], r = b.prerelease[index]; if (l === undefined || r === undefined) return l === undefined ? -1 : 1;
    const ln = /^[0-9]+$/.test(l), rn = /^[0-9]+$/.test(r);
    const order = ln && rn ? numberOrder(l, r) : ln !== rn ? ln ? -1 : 1 : l < r ? -1 : l > r ? 1 : 0; if (order) return order;
  }
  return 0;
}
export function checkAppUpdateOptions(input) {
  const value = sandboxFields(input, ['url', 'currentVersion', 'timeout', 'signal']);
  const url = validateOpenURL({ url: value.url, allowedSchemes: ['https'] }).url;
  if (value.currentVersion !== undefined) parseUpdateVersion(value.currentVersion);
  const timeout = value.timeout ?? 15000;
  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 2147483647) invalid();
  const signal = value.signal;
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) invalid();
  return { url, currentVersion: value.currentVersion, timeout, signal };
}
export function appUpdateManifest(input, appId, environment, currentVersion) {
  const value = sandboxFields(input, ['schema', 'appId', 'environment', 'version', 'url', 'description', 'mandatory']);
  if (value.schema !== 1 || value.appId !== appId || value.environment !== environment
    || value.description !== undefined && typeof value.description !== 'string'
    || value.mandatory !== undefined && typeof value.mandatory !== 'boolean') invalid();
  parseUpdateVersion(value.version); validateOpenURL({ url: value.url, allowedSchemes: ['https'] });
  if (value.description !== undefined) sandboxUtf8Size(value.description);
  if (sandboxUtf8Size(JSON.stringify(value)) > UPDATE_MANIFEST_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Update manifest exceeds 64 KiB');
  const updateAvailable = compareUpdateVersions(value.version, currentVersion) > 0;
  return { currentVersion, version: value.version, url: value.url, updateAvailable,
    description: value.description ?? '', mandatory: updateAvailable && (value.mandatory ?? false) };
}
