// Adapted from Mizar/src/services/request/cache.ts. Keeps versioned JSON
// envelopes and best-effort persistence; removes business StorageState/stores,
// adds asynchronous mz storage, bounded records, opaque identities and barriers.
import type { Mizar, RequestResponse } from './types.ts';
import { opaqueHash } from './opaque-hash.mjs';
import { sandboxUtf8Size } from './sandbox-files.mjs';
import { MizarError } from './errors.ts';

export type RequestCacheEntry = { response: RequestResponse; created: number; expires: number };
type StorageAPI = Pick<Mizar, 'getStorage' | 'setStorage' | 'removeStorage'>;
type RecordEntry = RequestCacheEntry & { key: string };
type Document = { version: 1; scope: string; records: RecordEntry[] };
const storageQueues = new WeakMap<object, Map<string, Promise<unknown>>>();
const storageLeases = new WeakMap<object, Set<string>>();

export function createPersistentRequestCache(api: StorageAPI, name: string, maxEntries: number, maxBytes: number,
  copy: (response: RequestResponse) => RequestResponse) {
  const storageKey = `request-cache:v1:${opaqueHash(name)}`;
  let leases = storageLeases.get(api);
  if (!leases) { leases = new Set(); storageLeases.set(api, leases); }
  if (leases.has(storageKey)) throw new MizarError('INVALID_ARGUMENT', 'persistentCache.name must be unique among active clients', { operation: 'requestClient' });
  leases.add(storageKey);
  let closed = false;
  let queues = storageQueues.get(api);
  if (!queues) { queues = new Map(); storageQueues.set(api, queues); }
  const queue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = (queues!.get(storageKey) ?? Promise.resolve()).then(operation);
    queues!.set(storageKey, result.catch(() => {})); return result;
  };
  const document = async (scope: string): Promise<Document> => {
    try {
      const stored = await api.getStorage<Document>(storageKey);
      if (!stored || stored.version !== 1 || stored.scope !== scope || !Array.isArray(stored.records) ||
          stored.records.length > maxEntries || sandboxUtf8Size(JSON.stringify(stored)) > maxBytes) return { version: 1, scope, records: [] };
      const records: RecordEntry[] = [];
      for (const entry of stored.records) {
        if (!entry || typeof entry.key !== 'string' || !/^[0-9a-f]{64}$/.test(entry.key) ||
            !Number.isFinite(entry.created) || entry.created < 0 || entry.created > Date.now() ||
            !Number.isFinite(entry.expires) || entry.expires < entry.created || !entry.response ||
            !Number.isInteger(entry.response.statusCode) || entry.response.statusCode < 200 || entry.response.statusCode >= 300 ||
            !entry.response.headers || typeof entry.response.headers !== 'object' || Array.isArray(entry.response.headers) ||
            Object.values(entry.response.headers).some(value => typeof value !== 'string')) continue;
        try { records.push({ key: entry.key, created: entry.created, expires: entry.expires, response: copy(entry.response) }); } catch { /* corrupt/opaque record is a miss */ }
      }
      return { version: 1, scope, records };
    } catch { return { version: 1, scope, records: [] }; }
  };
  return {
    read(scope: string, key: string, valid: () => boolean): Promise<RequestCacheEntry | undefined> {
      return queue(async () => {
        if (closed || !valid()) return undefined;
        const stored = await document(opaqueHash(scope));
        if (closed || !valid()) return undefined;
        const entry = stored.records.find(record => record.key === opaqueHash(key));
        return entry && { created: entry.created, expires: entry.expires, response: copy(entry.response) };
      });
    },
    write(scope: string, key: string, entry: RequestCacheEntry, valid: () => boolean): Promise<void> {
      const snapshot = { created: entry.created, expires: entry.expires, response: copy(entry.response), key: opaqueHash(key) };
      return queue(async () => {
        if (closed || !valid()) return;
        const stored = await document(opaqueHash(scope));
        if (closed || !valid()) return;
        stored.records = [...stored.records.filter(record => record.key !== snapshot.key), snapshot].slice(-maxEntries);
        while (stored.records.length && sandboxUtf8Size(JSON.stringify(stored)) > maxBytes) stored.records.shift();
        if (closed || !valid()) return;
        try {
          await api.setStorage(storageKey, stored);
          // A native write already started cannot be revoked. Serialized cleanup
          // is best effort: a disposed framework storage port may reject cleanup.
          if (closed || !valid()) await api.removeStorage(storageKey);
        } catch { /* Cache failure never converts a successful transport to failure. */ }
      });
    },
    clear(): Promise<void> { return closed ? Promise.resolve() : queue(async () => { try { await api.removeStorage(storageKey); } catch { /* best effort */ } }); },
    close() { closed = true; leases!.delete(storageKey); },
  };
}
