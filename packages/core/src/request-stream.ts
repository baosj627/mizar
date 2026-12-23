import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { serializePortableJson } from './portable-json.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { validateTransferUrl } from './transfer.ts';
import type { RequestOptions } from './types.ts';

export const MAX_REQUEST_STREAM_BYTES = 16 * 1024 * 1024;
export const MAX_REQUEST_STREAM_CHUNK = 32 * 1024;
export interface RequestStreamHeaders {
  statusCode: number; headers: Record<string, string>;
  transport: { backend: 'cronet' | 'urlsession' | 'harmony-http'; protocol: string | null };
}
export interface RequestStreamChunk { sequence: number; receivedBytes: number; data: Uint8Array }
export interface RequestStreamResult extends RequestStreamHeaders { receivedBytes: number }
export interface RequestStreamOptions extends Omit<RequestOptions, 'responseType'> {
  maxBytes?: number; allowInsecureLocalhost?: boolean;
  onHeaders?: (value: RequestStreamHeaders) => void | Promise<void>;
  onChunk?: (value: RequestStreamChunk) => void | Promise<void>;
}
export interface RequestStreamPort { requestStream?(options: RequestStreamOptions): Promise<RequestStreamResult> }
const failure = (code: 'INVALID_ARGUMENT' | 'NETWORK_ERROR' | 'RESOURCE_EXHAUSTED', text: string) => new MizarError(code, text, { operation: 'requestStream' });
function fields(value: unknown, names: string[], code: 'INVALID_ARGUMENT' | 'NETWORK_ERROR') {
  try { return sandboxFields(value, names); } catch { throw failure(code, 'Invalid stream data fields'); }
}
function headers(value: unknown, code: 'INVALID_ARGUMENT' | 'NETWORK_ERROR'): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure(code, 'Invalid stream headers');
  const keys = Reflect.ownKeys(value); if (keys.length > 128) throw failure(code, 'Too many stream headers');
  const result: Record<string, string> = {}; let bytes = 0;
  for (const key of keys) {
    const item = typeof key === 'string' && Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !item || !('value' in item) || typeof item.value !== 'string'
      || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || /[\x00-\x1f\x7f]/.test(item.value)) throw failure(code, 'Invalid stream headers');
    try { bytes += sandboxUtf8Size(key) + sandboxUtf8Size(item.value); } catch { throw failure(code, 'Invalid stream header encoding'); }
    if (bytes > 32768) throw failure(code, 'Stream headers exceed 32 KiB');
    Object.defineProperty(result, key.toLowerCase(), { value: item.value, enumerable: true, configurable: true });
  }
  return result;
}
/** Public drafts are copied before interception; getters/toJSON never run. */
export function normalizeRequestStreamOptions(input: RequestStreamOptions): RequestStreamOptions {
  const value = fields(input, ['url','method','effect','data','headers','timeout','signal','maxBytes','onHeaders','onChunk','allowInsecureLocalhost'], 'INVALID_ARGUMENT');
  if (value.allowInsecureLocalhost !== undefined && typeof value.allowInsecureLocalhost !== 'boolean') throw failure('INVALID_ARGUMENT', 'Invalid stream development flag');
  const url = validateTransferUrl(value.url, value.allowInsecureLocalhost === true);
  const method = value.method ?? 'GET', timeout = value.timeout ?? 15000, maxBytes = value.maxBytes ?? MAX_REQUEST_STREAM_BYTES;
  if (typeof method !== 'string' || !['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(method.toUpperCase())) throw failure('INVALID_ARGUMENT', 'Unsupported stream method');
  if (value.effect !== undefined && value.effect !== 'read' && value.effect !== 'write') throw failure('INVALID_ARGUMENT', 'Invalid stream effect');
  if (!Number.isSafeInteger(timeout) || (timeout as number) < 1 || (timeout as number) > 600000 || !Number.isSafeInteger(maxBytes) || (maxBytes as number) < 1 || (maxBytes as number) > MAX_REQUEST_STREAM_BYTES) throw failure('INVALID_ARGUMENT', 'Invalid stream limits');
  if (value.signal !== undefined && (!value.signal || typeof (value.signal as AbortSignal).addEventListener !== 'function' || typeof (value.signal as AbortSignal).removeEventListener !== 'function' || typeof (value.signal as AbortSignal).aborted !== 'boolean')) throw failure('INVALID_ARGUMENT', 'Invalid stream cancellation signal');
  for (const name of ['onHeaders','onChunk']) if (value[name] !== undefined && typeof value[name] !== 'function') throw failure('INVALID_ARGUMENT', 'Invalid stream consumer');
  const inputHeaders = headers(value.headers ?? {}, 'INVALID_ARGUMENT');
  if (Object.keys(inputHeaders).some(name => ['host','content-length','connection','transfer-encoding'].includes(name))) throw failure('INVALID_ARGUMENT', 'Transport-owned stream header');
  const data = value.data === undefined ? undefined : JSON.parse(serializePortableJson(value.data, { bytes: 2 * 1024 * 1024, nodes: 4096, depth: 16, operation: 'requestStream' }));
  return Object.freeze({ ...value, url, method: method.toUpperCase(), timeout, maxBytes, headers: Object.freeze(inputHeaders), ...(data === undefined ? {} : { data }) }) as RequestStreamOptions;
}
export function requestStreamHeaders(input: unknown): RequestStreamHeaders {
  const value = fields(input, ['statusCode','headers','transport'], 'NETWORK_ERROR');
  const transport = fields(value.transport, ['backend','protocol'], 'NETWORK_ERROR');
  if (!Number.isInteger(value.statusCode) || (value.statusCode as number) < 100 || (value.statusCode as number) > 599
    || !['cronet','urlsession','harmony-http'].includes(transport.backend as string)
    || (transport.protocol !== null && (typeof transport.protocol !== 'string' || transport.protocol.length > 128 || /[\x00-\x1f\x7f]/.test(transport.protocol)))) throw failure('NETWORK_ERROR', 'Invalid stream response metadata');
  return { statusCode: value.statusCode as number, headers: headers(value.headers, 'NETWORK_ERROR'), transport: { backend: transport.backend as RequestStreamHeaders['transport']['backend'], protocol: transport.protocol as string | null } };
}
export function requestStreamResult(input: unknown): RequestStreamResult {
  const value = fields(input, ['statusCode','headers','transport','receivedBytes'], 'NETWORK_ERROR');
  if (!Number.isSafeInteger(value.receivedBytes) || (value.receivedBytes as number) < 0 || (value.receivedBytes as number) > MAX_REQUEST_STREAM_BYTES) throw failure('NETWORK_ERROR', 'Invalid received byte count');
  return { ...requestStreamHeaders({ statusCode: value.statusCode, headers: value.headers, transport: value.transport }), receivedBytes: value.receivedBytes as number };
}
export function createRequestStreamAPI(source: { port?: RequestStreamPort; declared?: () => boolean; development?: boolean }) {
  let disposed = false; const pending = new Set<() => void>();
  const available = () => !disposed && typeof source.port?.requestStream === 'function' && source.declared?.() === true;
  return {
    getCapabilities: () => ({ receive: available() }),
    requestStream(input: RequestStreamOptions): Promise<RequestStreamResult> {
      const options = normalizeRequestStreamOptions(input);
      if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Stream owner was disposed'));
      if (options.allowInsecureLocalhost && !source.development) return Promise.reject(failure('INVALID_ARGUMENT', 'Local stream HTTP requires explicit development mode'));
      // Capabilities stay false while an owning host handshake is pending.
      // The real private port may await it, then must enforce its declaration.
      if (typeof source.port?.requestStream !== 'function') return Promise.reject(new MizarError('UNSUPPORTED', 'Actual request stream transport is unavailable'));
      if (pending.size >= 4) return Promise.reject(failure('RESOURCE_EXHAUSTED', 'At most four response streams may run concurrently'));
      return new Promise((resolve, reject) => {
        let settled = false, sequence = 0, receivedBytes = 0, consumers = 0; let metadata: RequestStreamHeaders | undefined;
        const controller = createCancellationController();
        const cleanup = () => { clearTimeout(timer); pending.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); controller.abort(); reject(normalizeMizarError(error, 'NETWORK_ERROR', 'requestStream')); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Response stream was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Response stream timed out')), options.timeout!);
        const deliver = (callback: (() => unknown) | undefined) => {
          if (!callback || settled) return;
          if (consumers >= 64) { fail(failure('RESOURCE_EXHAUSTED', 'Too many pending stream consumers')); return; }
          consumers++;
          try { Promise.resolve(callback()).catch(() => {}).then(() => { consumers--; }); } catch { consumers--; }
        };
        pending.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        const onHeaders = (value: RequestStreamHeaders) => {
          if (settled) return;
          try { if (metadata) throw failure('NETWORK_ERROR', 'Duplicate response stream metadata'); metadata = requestStreamHeaders(value);
            deliver(options.onHeaders ? () => options.onHeaders!({ ...metadata!, headers: { ...metadata!.headers }, transport: { ...metadata!.transport } }) : undefined);
          } catch (error) { fail(error); }
        };
        const onChunk = (value: RequestStreamChunk) => {
          if (settled) return;
          try {
            const packet = fields(value, ['sequence','receivedBytes','data'], 'NETWORK_ERROR');
            if (!metadata || !(packet.data instanceof Uint8Array) || packet.data.byteLength < 1 || packet.data.byteLength > MAX_REQUEST_STREAM_CHUNK
              || packet.sequence !== sequence + 1 || packet.receivedBytes !== receivedBytes + packet.data.byteLength) throw failure('NETWORK_ERROR', 'Invalid stream chunk order or size');
            if ((packet.receivedBytes as number) > options.maxBytes!) throw failure('RESOURCE_EXHAUSTED', 'Response stream exceeds its byte quota');
            sequence++; receivedBytes = packet.receivedBytes as number;
            const chunk = { sequence, receivedBytes, data: packet.data.slice() };
            deliver(options.onChunk ? () => options.onChunk!(chunk) : undefined);
          } catch (error) { fail(error); }
        };
        Promise.resolve().then(() => settled ? undefined : source.port!.requestStream!({ ...options, signal: controller.signal, onHeaders, onChunk })).then(value => {
          if (settled) return;
          try {
            const result = requestStreamResult(value);
            if (!metadata || result.receivedBytes !== receivedBytes || result.statusCode !== metadata.statusCode || result.transport.backend !== metadata.transport.backend
              || JSON.stringify(Object.entries(result.headers).sort()) !== JSON.stringify(Object.entries(metadata.headers).sort())) throw failure('NETWORK_ERROR', 'Stream completion disagrees with observed bytes or headers');
            settled = true; cleanup(); resolve(result);
          } catch (error) { fail(error); }
        }, fail);
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); },
  };
}
