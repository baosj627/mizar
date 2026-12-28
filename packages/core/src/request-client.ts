import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { createPersistentRequestCache } from './request-cache.ts';
import type { Mizar, RequestOptions, RequestResponse } from './types.ts';

export interface ClientRequestOptions extends RequestOptions {
  /** Must be explicit. Even GET can have a write effect on an application server. */
  effect: 'read' | 'write';
  owner?: string;
  cacheTtl?: number;
  dedupe?: boolean;
  /** Adapted from the reference request client's explicit leading/trailing merge. */
  dedupeMode?: 'reuse' | 'leading-trailing';
  /** Maximum absolute cache age in milliseconds; zero disallows stale reuse. */
  maxStale?: number;
  refreshProbability?: number;
  forceRefresh?: boolean;
  onCacheUpdate?: (response: RequestResponse, metadata: RequestCacheUpdateMeta) => void;
  /** Up to 3 additional reads sharing one timeout including backoff. HTTP responses are not retried. */
  retries?: number;
  retryDelay?: number;
}
export interface RequestLoadingState { pending: number; loading: boolean; slow: boolean }
export interface RequestCacheUpdateMeta {
  source: 'cache' | 'network'; changed: boolean; networkSkipped: boolean;
  skipReason: 'fresh' | 'probability' | 'max-stale' | 'force-refresh' | '';
  age: number; updatedAt: number;
}
export interface RequestClientContext { readonly scope: string; readonly owner: string; readonly effect: 'read' | 'write' }
export interface RequestClientOptions {
  /** Include account identity and API environment; do not put credentials in the scope. */
  getScope(): string;
  maxEntries?: number;
  loadingDelay?: number;
  slowAfter?: number;
  /** Explicit opt-in. The name identifies this client's cache, not an account or credential. */
  persistentCache?: { name: string; maxBytes?: number };
  onLoadingChange?: (owner: string, state: RequestLoadingState) => void;
  beforeRequest?: (request: RequestOptions, context: RequestClientContext) => RequestOptions | void | Promise<RequestOptions | void>;
  afterResponse?: (response: RequestResponse, context: RequestClientContext) => RequestResponse | void | Promise<RequestResponse | void>;
}
export interface RequestClient {
  request<T = unknown>(options: ClientRequestOptions): Promise<RequestResponse<T>>;
  clearCache(): Promise<void>;
  releaseOwner(owner: string): void;
  dispose(): void;
}
type Call = {
  context: RequestClientContext; active: boolean; visible: boolean; slow: boolean; cacheEpoch: number; ownerEpoch: number;
  resolve: (value: RequestResponse) => void; reject: (error: unknown) => void;
  timers: ReturnType<typeof setTimeout>[]; offAbort?: () => void; entry?: Entry; trailing?: Trailing;
  cacheKey?: string;
};
type Entry = {
  promise: Promise<RequestResponse>; calls: Set<Call>; stopped: boolean; pending: boolean;
  controller: ReturnType<typeof createCancellationController>; stopRetry?: () => void;
  trailing?: Trailing;
  sequence: number;
};
type Trailing = { calls: Set<Call>; request: RequestOptions; retries: number; retryDelay: number; key: string;
  promise: Promise<RequestResponse>; resolve: (response: RequestResponse) => void; reject: (error: unknown) => void };
type CacheEntry = { response: RequestResponse; created: number; expires: number };

const cancelled = (message: string) => new MizarError('CANCELLED', message, { operation: 'requestClient' });
const invalid = (message: string) => new MizarError('INVALID_ARGUMENT', message, { operation: 'requestClient' });
function duration(value: number | undefined, fallback: number, name: string): number {
  const result = value ?? fallback;
  if (!Number.isFinite(result) || result < 0) throw invalid(`${name} must be a finite non-negative number`);
  return result;
}
/** Deliberately JSON-only: do not equate FormData, instances, cycles or binary bodies. */
function stableKey(value: unknown, seen = new Set<object>()): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== 'object' || !value) throw invalid('Cache/dedupe request values must be JSON serializable');
  if (seen.has(value)) throw invalid('Cache/dedupe request values must not be circular');
  seen.add(value);
  try {
    if (Array.isArray(value)) return `[${Array.from(value, item => stableKey(item, seen)).join(',')}]`;
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw invalid('Cache/dedupe request values must be plain JSON objects');
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableKey((value as Record<string, unknown>)[key], seen)}`).join(',')}}`;
  } finally { seen.delete(value); }
}
function copyJSON<T>(value: T): T {
  if (value === undefined) return value;
  // Validate before JSON round-tripping, so opaque/custom instances are never silently changed.
  stableKey(value);
  return JSON.parse(JSON.stringify(value)) as T;
}
function copyResponse(response: RequestResponse): RequestResponse { return { data: copyJSON(response.data), statusCode: response.statusCode, headers: { ...response.headers }, ...(response.transport ? { transport: { ...response.transport } } : {}) }; }

/** Optional orchestration around mz.request; the base transport contract is unchanged. */
export function createRequestClient(api: Pick<Mizar, 'request'> & Partial<Pick<Mizar, 'getStorage' | 'setStorage' | 'removeStorage' | 'getNetworkPolicy'>>, options: RequestClientOptions): RequestClient {
  if (typeof api?.request !== 'function' || typeof options?.getScope !== 'function') throw invalid('request and getScope are required');
  const maxEntries = duration(options.maxEntries, 64, 'maxEntries');
  if (!Number.isInteger(maxEntries)) throw invalid('maxEntries must be an integer');
  const loadingDelay = duration(options.loadingDelay, 180, 'loadingDelay');
  const slowAfter = Math.max(loadingDelay, duration(options.slowAfter, 5000, 'slowAfter'));
  let persistent: ReturnType<typeof createPersistentRequestCache> | undefined;
  if (options.persistentCache !== undefined) {
    const name = options.persistentCache?.name;
    if (typeof name !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(name)) throw invalid('persistentCache.name must be a stable identifier of 1 to 128 characters');
    const bytes = duration(options.persistentCache.maxBytes, 1024 * 1024, 'persistentCache.maxBytes');
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > 2 * 1024 * 1024) throw invalid('persistentCache.maxBytes must be an integer from 1 to 2097152');
    if (typeof api.getStorage !== 'function' || typeof api.setStorage !== 'function' || typeof api.removeStorage !== 'function') throw invalid('persistentCache requires the mz storage capability');
    persistent = createPersistentRequestCache(api as Pick<Mizar, 'getStorage' | 'setStorage' | 'removeStorage'>, name, maxEntries, bytes, copyResponse);
  }
  const cache = new Map<string, CacheEntry>();
  const cacheSequences = new Map<string, number>();
  const inflight = new Map<string, Entry>();
  const entries = new Set<Entry>();
  const calls = new Set<Call>();
  const ownerStates = new Map<string, RequestLoadingState>();
  const ownerEpochs = new Map<string, number>();
  let scope: string | undefined;
  let cacheEpoch = 0;
  let disposed = false;
  let requestSequence = 0;

  function pruneSequences() {
    for (const key of cacheSequences.keys()) if (!cache.has(key) && ![...calls].some(call => call.active && call.cacheKey === key)) cacheSequences.delete(key);
  }

  function publish(owner: string) {
    const owned = [...calls].filter(call => call.active && call.context.owner === owner);
    const state = { pending: owned.length, loading: owned.some(call => call.visible), slow: owned.some(call => call.slow) };
    const previous = ownerStates.get(owner);
    if (previous && previous.pending === state.pending && previous.loading === state.loading && previous.slow === state.slow) return;
    if (state.pending) ownerStates.set(owner, state); else ownerStates.delete(owner);
    // Presentation observers cannot prevent request cleanup or alter transport semantics.
    try { options.onLoadingChange?.(owner, { ...state }); } catch { /* isolated observer */ }
  }
  function stopEntry(entry: Entry) {
    if (entry.stopped || !entry.pending) return;
    entry.stopped = true; entry.stopRetry?.(); entry.controller?.abort(); entries.delete(entry);
    for (const [key, value] of inflight) if (value === entry) inflight.delete(key);
  }
  function finish(call: Call, error?: unknown, response?: RequestResponse) {
    if (!call.active) return;
    call.active = false; calls.delete(call);
    for (const timer of call.timers) clearTimeout(timer);
    call.offAbort?.();
    if (call.trailing) { call.trailing.calls.delete(call); call.trailing = undefined; }
    if (call.entry) { call.entry.calls.delete(call); if (!call.entry.calls.size && !call.entry.trailing?.calls.size) stopEntry(call.entry); }
    publish(call.context.owner);
    pruneSequences();
    if (error !== undefined) call.reject(error); else call.resolve(response!);
  }
  function invalidateCache() {
    cache.clear(); cacheSequences.clear(); cacheEpoch += 1; inflight.clear();
    for (const call of [...calls]) if (call.trailing) finish(call, cancelled('Queued request cache generation changed'));
  }
  function clearCache(): Promise<void> { invalidateCache(); return persistent?.clear() ?? Promise.resolve(); }
  function currentScope(): string {
    const next = options.getScope();
    if (typeof next !== 'string' || !next.trim()) throw invalid('getScope must return a non-empty string');
    if (scope !== undefined && scope !== next) {
      void clearCache(); scope = next;
      for (const call of [...calls]) if (call.context.scope !== next) finish(call, cancelled('Request scope changed'));
    } else scope = next;
    return next;
  }
  function live(call: Call): boolean {
    if (!call.active || disposed) return false;
    try { return currentScope() === call.context.scope && call.active; }
    catch (error) { finish(call, normalizeMizarError(error, 'INVALID_ARGUMENT', 'requestClient')); return false; }
  }
  function cacheLive(call: Call): boolean {
    if (disposed || call.cacheEpoch !== cacheEpoch || call.ownerEpoch !== (ownerEpochs.get(call.context.owner) ?? 0)) return false;
    try { return currentScope() === call.context.scope && call.cacheEpoch === cacheEpoch; } catch { return false; }
  }
  function observe(call: Call, input: ClientRequestOptions, response: RequestResponse, metadata: RequestCacheUpdateMeta) {
    if (!live(call) || !cacheLive(call)) return;
    try { Promise.resolve(input.onCacheUpdate?.(copyResponse(response), { ...metadata })).catch(() => {}); } catch { /* isolated presentation observer */ }
  }
  function makeEntry(request: RequestOptions, retries: number, retryDelay: number, key?: string): Entry {
    const entry: Entry = { promise: undefined as unknown as Promise<RequestResponse>, calls: new Set(), stopped: false, pending: true, controller: createCancellationController(), sequence: ++requestSequence };
    entries.add(entry);
    entry.promise = Promise.resolve().then(async () => {
      const started = Date.now(), timeout = request.timeout ?? 15000;
      const elapsed = () => Math.max(0, Date.now() - started);
      for (let attempt = 0; ; attempt++) {
        if (entry.stopped || disposed) throw cancelled('Request has no active consumers');
        const remaining = attempt && timeout > 0 ? timeout - elapsed() : request.timeout;
        if (attempt && timeout > 0 && remaining! <= 0) throw new MizarError('TIMEOUT', 'Request retry deadline exceeded');
        try {
          const result = await api.request({ ...request, timeout: remaining, signal: entry.controller?.signal });
          if (!attempt || !result.transport) return result;
          return { ...result, transport: { ...result.transport, attempts: attempt + 1, elapsedMs: elapsed() } };
        }
        catch (error) {
          const code = error instanceof MizarError ? error.code : undefined;
          if (entry.stopped || disposed || attempt >= retries || (code !== 'NETWORK_ERROR' && code !== 'TIMEOUT')) throw error;
          if (api.getNetworkPolicy?.().snapshot().offline) throw error;
          const delay = Math.min(1500, retryDelay * 2 ** attempt);
          if (timeout > 0 && elapsed() + delay >= timeout) throw error;
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => { entry.stopRetry = undefined; resolve(); }, delay);
            entry.stopRetry = () => { clearTimeout(timer); entry.stopRetry = undefined; reject(cancelled('Retry was cancelled')); };
          });
          if (api.getNetworkPolicy?.().snapshot().offline) throw error;
        }
      }
    }).finally(() => {
      entry.pending = false; entries.delete(entry); if (key && inflight.get(key) === entry) inflight.delete(key);
      const trailing = entry.trailing;
      if (!trailing) return;
      entry.trailing = undefined;
      for (const call of [...trailing.calls]) if (!live(call) || !cacheLive(call)) {
        finish(call, cancelled('Queued request is no longer current')); trailing.calls.delete(call);
      }
      if (!trailing.calls.size || disposed) { trailing.reject(cancelled('Queued request has no active consumers')); return; }
      const next = makeEntry(trailing.request, trailing.retries, trailing.retryDelay, trailing.key);
      for (const call of trailing.calls) { call.trailing = undefined; call.entry = next; next.calls.add(call); }
      void next.promise.then(trailing.resolve, trailing.reject);
    });
    if (key) inflight.set(key, entry);
    return entry;
  }
  function queueTrailing(entry: Entry, call: Call, request: RequestOptions, retries: number, retryDelay: number, key: string): Promise<RequestResponse> {
    let trailing = entry.trailing;
    if (!trailing) {
      let resolve!: Trailing['resolve'], reject!: Trailing['reject'];
      const promise = new Promise<RequestResponse>((yes, no) => { resolve = yes; reject = no; });
      // Remove unhandled rejection if all queued consumers are cancelled first.
      void promise.catch(() => {});
      trailing = { request, retries, retryDelay, key, promise, resolve, reject, calls: new Set() };
      entry.trailing = trailing;
    } else trailing.request = request;
    call.entry = entry; call.trailing = trailing; trailing.calls.add(call);
    return trailing.promise;
  }
  async function run(call: Call, input: ClientRequestOptions) {
    if (!live(call)) return;
    const { effect, owner: _owner, cacheTtl: _ttl, dedupe, dedupeMode, maxStale: _stale, refreshProbability: _probability,
      forceRefresh: _force, onCacheUpdate: _observer, retries: _retries, retryDelay: _delay, signal: _signal, ...transport } = input;
    const ttl = duration(input.cacheTtl, 0, 'cacheTtl');
    const maxStale = duration(input.maxStale, 0, 'maxStale');
    const probability = duration(input.refreshProbability, 1, 'refreshProbability');
    if (probability > 1) throw invalid('refreshProbability must be between 0 and 1');
    if (input.forceRefresh !== undefined && typeof input.forceRefresh !== 'boolean') throw invalid('forceRefresh must be boolean');
    if (input.onCacheUpdate !== undefined && typeof input.onCacheUpdate !== 'function') throw invalid('onCacheUpdate must be a function');
    if (dedupeMode !== undefined && (dedupeMode !== 'reuse' && dedupeMode !== 'leading-trailing' || !dedupe)) throw invalid('dedupeMode requires dedupe=true and reuse or leading-trailing');
    const cacheEnabled = ttl > 0 || maxStale > 0;
    if ((probability < 1 || input.forceRefresh) && !cacheEnabled) throw invalid('Stale/force refresh policies require cacheTtl or maxStale');
    const retries = duration(input.retries, 0, 'retries');
    const retryDelay = duration(input.retryDelay, 150, 'retryDelay');
    if (!Number.isInteger(retries) || retries > 3) throw invalid('retries must be an integer between 0 and 3');
    let request: RequestOptions = { ...transport, effect, headers: transport.headers ? { ...transport.headers } : undefined };
    if (options.beforeRequest) request = await options.beforeRequest(request, call.context) || request;
    if (!live(call)) return;
    request = { ...request, effect, method: (request.method ?? 'GET').toUpperCase(), headers: request.headers ? { ...request.headers } : undefined, signal: undefined };
    if (request.cookies !== undefined && request.cookies !== 'include' && request.cookies !== 'omit') throw invalid('Invalid private Cookie mode');
    if (request.cookies === 'include' && (cacheEnabled || dedupe)) throw invalid('Private Cookie requests cannot be cached or deduplicated');
    const safeRead = effect === 'read' && ['GET', 'HEAD'].includes(request.method!);
    if (!safeRead && (cacheEnabled || dedupe || retries > 0 || input.forceRefresh || input.refreshProbability !== undefined)) throw invalid('Caching, deduplication and retry require effect=read with GET or HEAD');
    const key = cacheEnabled || dedupe ? stableKey({ scope: call.context.scope, effect, method: request.method, url: request.url, data: request.data, headers: request.headers, responseType: request.responseType ?? 'json', timeout: request.timeout ?? 15000 }) : undefined;
    call.cacheKey = key;
    if (key) request.data = copyJSON(request.data);
    let response: RequestResponse;
    let cached = key ? cache.get(key) : undefined;
    if (!cached && key && cacheEnabled && persistent && maxEntries > 0) {
      const sequence = cacheSequences.get(key);
      const stored = await persistent.read(call.context.scope, key, () => live(call) && cacheLive(call));
      if (!live(call)) return;
      // A refresh may have populated (or already evicted) a newer entry during the disk read.
      if (cacheLive(call)) {
        cached = cache.get(key);
        if (!cached && stored && cacheSequences.get(key) === sequence) {
          cached = stored;
          cache.set(key, cached);
          while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
        }
      }
    }
    const now = Date.now();
    const age = cached ? Math.max(0, now - cached.created) : 0;
    const fresh = !!cached && ttl > 0 && cached.expires > now && cached.created + ttl > now;
    const withinAge = !!cached && (maxStale > 0 ? age < maxStale : fresh);
    const skipReason: RequestCacheUpdateMeta['skipReason'] = input.forceRefresh ? 'force-refresh' : cached && maxStale > 0 && !withinAge ? 'max-stale' : fresh ? 'fresh' : withinAge && probability < 1 && Math.random() >= probability ? 'probability' : '';
    const skipNetwork = !!cached && withinAge && !input.forceRefresh && (skipReason === 'fresh' || skipReason === 'probability');
    if (cached && withinAge) observe(call, input, cached.response, { source: 'cache', changed: false, networkSkipped: skipNetwork, skipReason, age, updatedAt: cached.created });
    if (!live(call)) return;
    if (skipNetwork && cached) {
      // The cache observer may have synchronously invalidated this generation.
      if (key && cacheLive(call) && cache.get(key) === cached) { cache.delete(key); cache.set(key, cached); }
      response = copyResponse(cached.response);
    } else {
      // Policy and epoch are part of in-flight identity: one caller's timeout/retry or
      // invalidated generation must never silently control a later caller's request.
      const entryKey = dedupe ? `${call.cacheEpoch}:${key}:${retries}:${retryDelay}` : undefined;
      const existing = entryKey ? inflight.get(entryKey) : undefined;
      if (existing && dedupeMode === 'leading-trailing') response = await queueTrailing(existing, call, request, retries, retryDelay, entryKey!);
      else {
        const entry = existing ?? makeEntry(request, retries, retryDelay, entryKey);
        call.entry = entry; entry.calls.add(call); response = await entry.promise;
      }
      if (!live(call)) return;
    }
    // Read/dedupe consumers each receive an independent JSON snapshot.
    const raw = key ? copyResponse(response) : response;
    const responseSequence = call.entry?.sequence ?? 0;
    let result = key ? copyResponse(raw) : raw;
    if (options.afterResponse) result = await options.afterResponse(result, call.context) || result;
    if (!live(call)) return;
    if (key && !skipNetwork && cacheEnabled && maxEntries > 0 && cacheLive(call) && responseSequence >= (cacheSequences.get(key) ?? 0) && raw.statusCode >= 200 && raw.statusCode < 300 && result.statusCode >= 200 && result.statusCode < 300) {
      const created = Date.now(); const entry = { response: copyResponse(raw), created, expires: created + ttl };
      cacheSequences.set(key, responseSequence);
      cache.delete(key); cache.set(key, entry);
      while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
      if (persistent) void persistent.write(call.context.scope, key, entry, () => cacheLive(call) && cache.get(key) === entry).catch(() => {});
      const changed = !cached || stableKey({ data: cached.response.data, status: cached.response.statusCode }) !== stableKey({ data: raw.data, status: raw.statusCode });
      if (changed) observe(call, input, raw, { source: 'network', changed: true, networkSkipped: false, skipReason, age: 0, updatedAt: created });
    }
    if (!live(call)) return;
    finish(call, undefined, result);
  }
  return {
    request<T>(input: ClientRequestOptions): Promise<RequestResponse<T>> {
      return new Promise((resolve, reject) => {
        if (disposed) { reject(cancelled('Request client has been disposed')); return; }
        if (!input || (input.effect !== 'read' && input.effect !== 'write')) { reject(invalid('effect must be explicitly read or write')); return; }
        if (input.signal?.aborted) { reject(cancelled('Request was cancelled')); return; }
        let requestScope: string;
        try { requestScope = currentScope(); } catch (error) { reject(normalizeMizarError(error, 'INVALID_ARGUMENT', 'requestClient')); return; }
        const owner = input.owner ?? 'default';
        if (typeof owner !== 'string' || !owner.trim()) { reject(invalid('owner must be a non-empty string')); return; }
        const call: Call = { context: Object.freeze({ scope: requestScope, owner, effect: input.effect }), active: true, visible: false, slow: false, cacheEpoch, ownerEpoch: ownerEpochs.get(owner) ?? 0, resolve: value => resolve(value as RequestResponse<T>), reject, timers: [] };
        calls.add(call);
        const abort = () => finish(call, cancelled('Request was cancelled'));
        input.signal?.addEventListener('abort', abort, { once: true });
        call.offAbort = () => input.signal?.removeEventListener('abort', abort);
        if (input.signal?.aborted) { abort(); return; }
        call.timers.push(setTimeout(() => { if (live(call)) { call.visible = true; publish(owner); } }, loadingDelay));
        call.timers.push(setTimeout(() => { if (live(call)) { call.slow = true; publish(owner); } }, slowAfter));
        publish(owner);
        void run(call, input).catch(error => finish(call, normalizeMizarError(error, 'NETWORK_ERROR', 'requestClient')));
      });
    },
    clearCache,
    releaseOwner(owner) { ownerEpochs.set(owner, (ownerEpochs.get(owner) ?? 0) + 1); for (const call of [...calls]) if (call.context.owner === owner) finish(call, cancelled('Request owner was released')); },
    dispose() {
      if (disposed) return; disposed = true; invalidateCache();
      persistent?.close();
      for (const call of [...calls]) finish(call, cancelled('Request client has been disposed'));
      for (const entry of [...entries]) stopEntry(entry);
    },
  };
}
