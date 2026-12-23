// Shared public input policy only. No OS-vault receipt, protected-record,
// provider-source, persistent path or authenticated ownership is inferred here.
import { sandboxFields, sandboxUtf8Size, sandboxBase64Size } from './sandbox-files.mjs';
export const CHECKPOINT_DEFAULT_TTL = 15 * 60 * 1000;
export const CHECKPOINT_MAX_TTL = 60 * 60 * 1000;
const fail = (code, message = 'Invalid bounded owned download checkpoint data') => { throw Object.assign(new Error(message), { code }); };
const own = (value, names, code = 'INVALID_ARGUMENT') => { try { return sandboxFields(value, names); } catch { return fail(code); } };
const integer = (value, low, high, code = 'INVALID_ARGUMENT') => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < low || value > high) fail(code); return value; };
export function checkpointBindingId(input) {
  if (typeof input !== 'string' || !input.trim() || input.length > 256 || /[\u0000-\u001f\u007f-\u009f]/.test(input)) fail('INVALID_ARGUMENT');
  try { if (sandboxUtf8Size(input) > 256) fail('INVALID_ARGUMENT'); } catch { fail('INVALID_ARGUMENT'); }
  return input;
}
export function checkpointToken(input, code = 'INVALID_ARGUMENT') {
  if (typeof input !== 'string' || !/^dc1\.[A-Za-z0-9_-]{43}$/.test(input)) fail(code);
  try { if (sandboxBase64Size(input.slice(4).replace(/-/g, '+').replace(/_/g, '/') + '=') !== 32) fail(code); } catch { fail(code); }
  return input;
}
export function checkpointSignal(input) {
  try { if (input !== undefined && (!input || typeof input.aborted !== 'boolean' || typeof input.addEventListener !== 'function' || typeof input.removeEventListener !== 'function')) fail('INVALID_ARGUMENT'); } catch { fail('INVALID_ARGUMENT'); }
  return input;
}
export function snapshotSaveDownloadCheckpointOptions(input) {
  const raw = own(input, ['bindingId', 'ttlMs', 'timeout', 'signal']);
  return Object.freeze({ bindingId: checkpointBindingId(raw.bindingId), ttlMs: raw.ttlMs === undefined ? CHECKPOINT_DEFAULT_TTL : integer(raw.ttlMs, 1000, CHECKPOINT_MAX_TTL), timeout: raw.timeout === undefined ? 30000 : integer(raw.timeout, 1, 120000), ...(raw.signal === undefined ? {} : { signal: checkpointSignal(raw.signal) }) });
}
export function snapshotReleaseDownloadCheckpointOptions(input) {
  const raw = own(input, ['token', 'timeout', 'signal']);
  return Object.freeze({ token: checkpointToken(raw.token), timeout: raw.timeout === undefined ? 30000 : integer(raw.timeout, 1, 120000), ...(raw.signal === undefined ? {} : { signal: checkpointSignal(raw.signal) }) });
}
function checkpointHeaderPairs(headers) {
  if (!headers || typeof headers !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(headers))) fail('INVALID_ARGUMENT');
  const pairs = [];
  for (const name of Reflect.ownKeys(headers)) {
    const descriptor = Object.getOwnPropertyDescriptor(headers, name);
    if (typeof name !== 'string' || !descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') || !descriptor.enumerable || typeof descriptor.value !== 'string') fail('INVALID_ARGUMENT');
    pairs.push([name.toLowerCase(), descriptor.value]);
  }
  const names = new Set(); for (const [name] of pairs) { if (names.has(name)) fail('INVALID_ARGUMENT'); names.add(name); }
  return pairs;
}
export function checkpointHasCredentials(headers) { return checkpointHeaderPairs(headers).some(([name]) => ['authorization', 'proxy-authorization'].includes(name)); }
export function checkpointNonCredentialHeaders(headers) {
  const pairs = checkpointHeaderPairs(headers).filter(([name]) => !['authorization', 'proxy-authorization'].includes(name));
  pairs.sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0);
  const names = new Set(); for (const [name] of pairs) { if (names.has(name)) fail('INVALID_ARGUMENT'); names.add(name); }
  return pairs;
}
export function checkpointRestoreEnvelope(input) {
  const raw = own(input, ['token', 'bindingId', 'request', 'refreshCredentials', 'timeout', 'signal', 'onProgress']);
  const refreshCredentials = raw.refreshCredentials === undefined ? false : raw.refreshCredentials;
  if (typeof refreshCredentials !== 'boolean' || raw.onProgress !== undefined && typeof raw.onProgress !== 'function') fail('INVALID_ARGUMENT');
  return { token: checkpointToken(raw.token), bindingId: checkpointBindingId(raw.bindingId), request: raw.request, refreshCredentials, timeout: raw.timeout === undefined ? 30000 : integer(raw.timeout, 1, 120000), ...(raw.signal === undefined ? {} : { signal: checkpointSignal(raw.signal) }), ...(raw.onProgress === undefined ? {} : { onProgress: raw.onProgress }) };
}
