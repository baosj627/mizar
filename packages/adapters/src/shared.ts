import { MizarError, normalizeMizarError } from '../../core/src/index.ts';
import type { MizarErrorCode, RequestOptions, RequestResponse, WindowInfo } from '../../core/src/index.ts';

export interface FetchResponseLike {
  status: number;
  text?(): Promise<string>;
  json?(): Promise<unknown>;
  headers: { forEach(callback: (value: string, key: string) => void): void } | Record<string, unknown>;
}
export type FetchLike = (input: string, init?: RequestInit) => Promise<FetchResponseLike>;
export interface RuntimeReply<T = unknown> { data?: T; error?: { code?: string; message?: string } }
export type RuntimeCallback<T = unknown> = (reply: RuntimeReply<T>) => void;
export interface RuntimeCapabilities { version: string; storage?: 'persistent' | 'ephemeral' | 'unavailable'; window?: boolean; operations?: string[]; nativeCatalog?: unknown; cryptoTasks?: unknown; socket?: {connect?:boolean;binary?:boolean;headers?:boolean}; editorContext?: {create?:boolean}; backgroundDownload?: {enabled?:boolean}; ar?: {supported?:boolean}; rendering?: {androidRoutePaintGate?:number;androidAttachedIntersection?:number} }
export interface RuntimeEventEmitter {
  addListener(event: string, listener: (value?: unknown) => void): void;
  removeListener(event: string, listener: (value?: unknown) => void): void;
}
/** All native modules use a callback packet; no engine-specific Promise crosses JSB. */
export interface MizarRuntimeBridge {
  getWindowInfo?(callback: RuntimeCallback<WindowInfo>): void;
  getStorage?(key: string, callback: RuntimeCallback<string | null>): void;
  setStorage?(key: string, json: string, callback: RuntimeCallback<null>): void;
  removeStorage?(key: string, callback: RuntimeCallback<null>): void;
  getCapabilities?(callback: RuntimeCallback<RuntimeCapabilities>): void;
  invoke?(action: string, payload: string, callback: RuntimeCallback): void;
}
declare const NativeModules: { MizarRuntime?: MizarRuntimeBridge } | undefined;
declare const lynx: { getJSModule?(name: string): RuntimeEventEmitter } | undefined;
export function getRuntimeEventEmitter(): RuntimeEventEmitter | undefined {
  // As with NativeModules, use the card-scoped lexical API before worker globals.
  const host = typeof lynx !== 'undefined' ? lynx : (globalThis as unknown as { lynx?: typeof lynx }).lynx;
  return host?.getJSModule?.('GlobalEventEmitter');
}
export function getRuntimeBridge(): MizarRuntimeBridge | undefined {
  // Lynx injects this identifier into its AMD factory. It is not necessarily a
  // property of globalThis, so preserve the official global access point.
  if (typeof NativeModules !== 'undefined') return NativeModules?.MizarRuntime;
  return (globalThis as unknown as { NativeModules?: { MizarRuntime?: MizarRuntimeBridge } }).NativeModules?.MizarRuntime;
}

function withQuery(url: string, data: unknown): string {
  if (data === undefined || data === null) return url;
  if (typeof data !== 'object' || Array.isArray(data)) throw new MizarError('INVALID_ARGUMENT', 'GET data must be a key/value object');
  const pairs = Object.entries(data).flatMap(([key, value]) => {
    if (value === undefined) return [];
    // GET/HEAD 数组沿用逗号分隔契约；需要 JSON 数组的接口由调用者显式 stringify。
    const encoded = Array.isArray(value) ? value.join(',') : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return [`${encodeURIComponent(key)}=${encodeURIComponent(encoded)}`];
  });
  if (!pairs.length) return url;
  const hashIndex = url.indexOf('#');
  const base = hashIndex < 0 ? url : url.slice(0, hashIndex);
  const hash = hashIndex < 0 ? '' : url.slice(hashIndex);
  return `${base}${base.includes('?') ? '&' : '?'}${pairs.join('&')}${hash}`;
}

/** Shared encoding keeps transport selection independent from request semantics. */
export function prepareRequest(options: RequestOptions): { url: string; method: string; headers: Record<string, string>; body: string | null; cookies?: 'include' | 'omit' } {
  if (options.effect !== undefined && options.effect !== 'read' && options.effect !== 'write') throw new MizarError('INVALID_ARGUMENT', 'Invalid request effect');
  if (options.method !== undefined && typeof options.method !== 'string') throw new MizarError('INVALID_ARGUMENT', 'Invalid HTTP method');
  if (options.timeout !== undefined && (!Number.isFinite(options.timeout) || options.timeout < 0 || options.timeout > 2147483647)) throw new MizarError('INVALID_ARGUMENT', 'Invalid request timeout');
  const method = (options.method ?? 'GET').toUpperCase();
  if (!/^[A-Z]+$/.test(method)) throw new MizarError('INVALID_ARGUMENT', 'Invalid HTTP method');
  if (options.responseType !== undefined && options.responseType !== 'json' && options.responseType !== 'text') throw new MizarError('INVALID_ARGUMENT', 'Unsupported response type');
  if (options.cookies !== undefined && options.cookies !== 'include' && options.cookies !== 'omit') throw new MizarError('INVALID_ARGUMENT', 'Invalid private Cookie mode');
  const headers = { ...options.headers };
  for (const [key, value] of Object.entries(headers)) {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof value !== 'string' || /[\r\n\0]/.test(value)) throw new MizarError('INVALID_ARGUMENT', 'Invalid HTTP header');
  }
  if (options.cookies === 'include' && Object.keys(headers).some(key => key.toLowerCase() === 'cookie')) throw new MizarError('INVALID_ARGUMENT', 'A private Cookie request cannot override its Cookie header');
  const url = method === 'GET' || method === 'HEAD' ? withQuery(options.url, options.data) : options.url;
  let body: string | null = null;
  if (options.data !== undefined && method !== 'GET' && method !== 'HEAD') {
    if (typeof options.data === 'string') body = options.data;
    else {
      try { body = JSON.stringify(options.data) ?? null; }
      catch (cause) { throw new MizarError('INVALID_ARGUMENT', 'Request data must be serializable', { cause }); }
      if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    }
  }
  return { url, method, headers, body, ...(options.cookies === undefined ? {} : { cookies: options.cookies }) };
}

/** Each call owns its timer and abort listeners; even a fetch ignoring abort settles. */
export function fetchRequest(fetcher: FetchLike, options: RequestOptions): Promise<RequestResponse<unknown>> {
  const { url, method, headers, body } = prepareRequest(options);
  if (options.cookies === 'include') return Promise.reject(new MizarError('UNSUPPORTED', 'The browser cannot access an application-private Cookie jar'));
  const controller = typeof globalThis.AbortController === 'function' ? new AbortController() : undefined;
  const timeout = options.timeout ?? 15000;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => { if (timer !== undefined) clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); };
    const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); controller?.abort(error); };
    const cancel = () => fail(new MizarError('CANCELLED', 'Request was cancelled', { operation: 'request' }));
    if (options.signal?.aborted) { cancel(); return; }
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', `Request exceeded ${timeout}ms`, { operation: 'request' })), timeout);
    Promise.resolve().then(() => settled ? undefined : fetcher(url, { method, headers, body: body ?? undefined, ...(options.cookies === 'omit' ? { credentials: 'omit' as const } : {}), signal: controller?.signal ?? options.signal }))
      .then(async response => {
        if (settled || !response) return;
        let data: unknown;
        if (typeof response.text === 'function') {
          const text = await response.text();
          data = text;
          if (options.responseType !== 'text') {
            if (!text) data = null;
            else { try { data = JSON.parse(text); } catch { /* Non-JSON responses remain usable text. */ } }
          }
        } else if (options.responseType !== 'text' && typeof response.json === 'function') data = await response.json();
        else throw new MizarError('UNSUPPORTED', 'Fetch response does not implement the requested body reader');
        const responseHeaders: Record<string, string> = {};
        if (!response.headers || typeof response.headers !== 'object') throw new MizarError('UNSUPPORTED', 'Fetch response headers are unavailable');
        const forEach = response.headers.forEach;
        if (typeof forEach === 'function') forEach.call(response.headers, (value: string, key: string) => { responseHeaders[key.toLowerCase()] = value; });
        else for (const [key, value] of Object.entries(response.headers)) responseHeaders[key.toLowerCase()] = String(value);
        if (!settled) { settled = true; cleanup(); resolve({ data, statusCode: response.status, headers: responseHeaders }); }
      }).catch(error => fail(normalizeMizarError(error, 'NETWORK_ERROR', 'request')));
  });
}

const errorCodes = new Set<MizarErrorCode>(['NOT_INITIALIZED', 'UNSUPPORTED', 'INVALID_ARGUMENT', 'NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'STORAGE_ERROR', 'NAVIGATION_ERROR', 'PLUGIN_ERROR', 'SYSTEM_ERROR', 'PERMISSION_DENIED', 'MEDIA_ERROR', 'RESOURCE_EXHAUSTED']);
export function createBridgeCaller(bridge: MizarRuntimeBridge, timeout: number) {
  const cancellations = new Set<() => void>();
  let disposed = false;
  return {
    call<T>(operation: keyof MizarRuntimeBridge, args: unknown[] = [], callTimeout = timeout, onLateData?: (data: T) => void, onReply?: (reply: RuntimeReply<T>) => void): Promise<T> {
      return new Promise((resolve, reject) => {
        if (disposed) { reject(new MizarError('CANCELLED', 'Bridge adapter has been disposed')); return; }
        const implementation = bridge[operation];
        if (typeof implementation !== 'function') { reject(new MizarError('UNSUPPORTED', `${operation} bridge method is absent`)); return; }
        let settled = false; let fulfilled = false;
        const timer = setTimeout(() => finish(undefined, new MizarError('TIMEOUT', `${operation} bridge did not respond`)), callTimeout);
        const cancel = () => finish(undefined, new MizarError('CANCELLED', 'Bridge adapter was disposed'));
        const finish = (data?: T, error?: unknown) => {
          if (settled) return;
          settled = true; clearTimeout(timer); cancellations.delete(cancel);
          if (error) reject(error); else { fulfilled = true; resolve(data as T); }
        };
        cancellations.add(cancel);
        const callback: RuntimeCallback<T> = reply => {
          // A duplicate successful callback must not release a still-owned result
          // or detach a live observer. Late cleanup is for abandoned calls only.
          if (settled) { if (!fulfilled && reply && !reply.error && onLateData) onLateData(reply.data as T); return; }
          if (!reply || typeof reply !== 'object') { finish(undefined, new MizarError('UNSUPPORTED', 'Malformed MizarRuntime reply')); return; }
          if (reply.error) {
            const code = errorCodes.has(reply.error.code as MizarErrorCode) ? reply.error.code as MizarErrorCode : operation === 'invoke' ? 'SYSTEM_ERROR' : operation === 'getWindowInfo' ? 'UNSUPPORTED' : 'STORAGE_ERROR';
            finish(undefined, new MizarError(code, reply.error.message ?? `${operation} bridge failed`, { operation }));
          } else {
            if (onReply) { try { onReply(reply); } catch (error) { finish(undefined, error); return; } }
            finish(reply.data as T);
          }
        };
        try { (implementation as (...values: unknown[]) => void).apply(bridge, [...args, callback]); }
        catch (error) { finish(undefined, normalizeMizarError(error, 'UNSUPPORTED', operation)); }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancellations]) cancel(); },
  };
}
