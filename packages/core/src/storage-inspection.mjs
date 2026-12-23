// Reuse Mizar's existing strict codec/field checks and original MMKV namespace
// convention. These are logical JSON metrics, never shared MMKV file statistics.
import { sandboxFields, sandboxUtf8Size, sandboxFailure } from './sandbox-files.mjs';
export const STORAGE_INSPECTION_KEYS = 4096;
export const STORAGE_INSPECTION_BYTES = 1024 * 1024;
const fail = (code = 'STORAGE_ERROR') => { throw sandboxFailure(code, 'Storage inspection could not complete'); };
const component = value => {
  try { return typeof value === 'string' && value.length > 0 && encodeURIComponent(decodeURIComponent(value)) === value; }
  catch { return false; }
};
export function storageInspectionNamespace(namespace) {
  if (typeof namespace !== 'string' || namespace.length > 1024 || !/^[\x20-\x7e]+$/.test(namespace)) fail('INVALID_ARGUMENT');
  const parts = namespace.split(':');
  if (parts.length !== 4 || parts[0] !== 'mizar' || parts[3] !== '' || !component(parts[1]) || !component(parts[2])) fail('INVALID_ARGUMENT');
  return namespace;
}
export function storageInspectionOptions(input, includeValues = true) {
  const value = sandboxFields(input, includeValues ? ['namespace', 'includeValues'] : ['namespace']);
  storageInspectionNamespace(value.namespace);
  if (includeValues && typeof value.includeValues !== 'boolean') fail('INVALID_ARGUMENT');
  return value;
}
export function storageInspectionKeys(keys, namespace) {
  storageInspectionNamespace(namespace);
  if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) fail();
  const matching = [], seen = new Set();
  for (const key of keys) {
    if (!key.startsWith(namespace)) continue;
    const suffix = key.slice(namespace.length);
    if (!component(suffix) || seen.has(key)) fail();
    seen.add(key); matching.push(key);
    if (matching.length > STORAGE_INSPECTION_KEYS) fail('RESOURCE_EXHAUSTED');
  }
  return matching.sort();
}
export function storageInspectionValueBytes(value) {
  if (typeof value !== 'string') fail();
  try { JSON.parse(value); return sandboxUtf8Size(value); } catch { return fail(); }
}
export function storageInspectionPacket(entries, backend) {
  const result = { backend, entries };
  if (sandboxUtf8Size(JSON.stringify(result)) > STORAGE_INSPECTION_BYTES) fail('RESOURCE_EXHAUSTED');
  return result;
}
export function storageInspectionResult(value, namespace, includeValues) {
  let packet;
  try { packet = sandboxFields(value, ['backend', 'entries']); } catch { return fail(); }
  if (!['mmkv', 'local-storage', 'taro-storage', 'memory'].includes(packet.backend) || !Array.isArray(packet.entries)) fail();
  if (packet.entries.length > STORAGE_INSPECTION_KEYS) fail('RESOURCE_EXHAUSTED');
  const entries = packet.entries.map(entry => {
    let record; try { record = sandboxFields(entry, ['key', 'valueBytes']); } catch { return fail(); }
    if (typeof record.key !== 'string' || !record.key.startsWith(namespace) || !component(record.key.slice(namespace.length))
      || (includeValues ? !Number.isSafeInteger(record.valueBytes) || record.valueBytes < 0 : record.valueBytes !== null)) fail();
    return { key: record.key, valueBytes: record.valueBytes };
  });
  storageInspectionKeys(entries.map(entry => entry.key), namespace);
  storageInspectionPacket(entries, packet.backend);
  const ordered = entries.map(entry => ({ ...entry, decoded: decodeURIComponent(entry.key.slice(namespace.length)) }))
    .sort((a, b) => a.decoded < b.decoded ? -1 : a.decoded > b.decoded ? 1 : 0);
  let keyBytes = 0, valueBytes = 0;
  for (const entry of ordered) { keyBytes += sandboxUtf8Size(entry.key); valueBytes += entry.valueBytes ?? 0; }
  if (!Number.isSafeInteger(keyBytes + valueBytes)) fail('RESOURCE_EXHAUSTED');
  return { keys: ordered.map(entry => entry.decoded), count: ordered.length, keyBytes, valueBytes,
    totalBytes: keyBytes + valueBytes, limitBytes: null, scope: 'namespace', backend: packet.backend };
}
