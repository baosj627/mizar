import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { validateTransferUrl } from './transfer.ts';

export const BINARY_REQUEST_BYTES = 2 * 1024 * 1024;
export const BINARY_RESPONSE_BYTES = 16 * 1024 * 1024;
export interface BinaryRequestOptions { url: string; method?: string; data?: ArrayBuffer; headers?: Record<string, string>; timeout?: number; signal?: AbortSignal; effect?: 'read' | 'write'; cookies?: 'include' | 'omit'; maxBytes?: number; allowInsecureLocalhost?: boolean }
export interface BinaryRequestResponse { data: ArrayBuffer; statusCode: number; headers: Record<string, string>; receivedBytes: number; transport?: { backend: 'cronet' | 'urlsession' | 'harmony-http'; protocol: string | null } }
export interface BinaryRequestPort { available(): boolean; prepare?(): Promise<void>; request(input: BinaryRequestOptions): Promise<BinaryRequestResponse> }
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded binary request');
export function binaryBytes(input: unknown, maximum: number, response = false): ArrayBuffer {
  let size: number; try { size = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(input); new Uint8Array(input as ArrayBuffer); } catch { throw new MizarError(response ? 'NETWORK_ERROR' : 'INVALID_ARGUMENT', 'Binary request requires an attached ArrayBuffer'); }
  if (size > maximum) throw new MizarError('RESOURCE_EXHAUSTED', 'Binary bytes exceed the requested limit');
  return ArrayBuffer.prototype.slice.call(input, 0);
}
export function binaryHeaders(input: unknown, response = false): Record<string, string> {
  const bad = () => new MizarError(response ? 'NETWORK_ERROR' : 'INVALID_ARGUMENT', 'Invalid binary request headers');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad(); const keys = Reflect.ownKeys(input); if (keys.length > 128) throw bad();
  let size = 0; const result: Record<string, string> = {};
  for (const key of keys) { const descriptor = typeof key === 'string' && Object.getOwnPropertyDescriptor(input, key); if (typeof key !== 'string' || !descriptor || !('value' in descriptor) || typeof descriptor.value !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || /[\x00-\x1f\x7f]/.test(descriptor.value) || !response && ['host', 'content-length', 'connection', 'transfer-encoding', 'cookie', 'referer', 'origin'].includes(key.toLowerCase())) throw bad();
    size += sandboxUtf8Size(key) + sandboxUtf8Size(descriptor.value); if (size > 32768) throw bad(); Object.defineProperty(result, key.toLowerCase(), { value: descriptor.value, enumerable: true }); }
  return result;
}
export function normalizeBinaryRequest(input: BinaryRequestOptions): BinaryRequestOptions & { method: string; timeout: number; maxBytes: number; cookies: 'include' | 'omit'; headers: Record<string, string> } {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['url', 'method', 'data', 'headers', 'timeout', 'signal', 'effect', 'cookies', 'maxBytes', 'allowInsecureLocalhost']); } catch { throw invalid(); }
  if (raw.allowInsecureLocalhost !== undefined && typeof raw.allowInsecureLocalhost !== 'boolean') throw invalid();
  const url = validateTransferUrl(raw.url, raw.allowInsecureLocalhost === true), method = raw.method ?? 'GET', timeout = raw.timeout ?? 15000, maxBytes = raw.maxBytes ?? BINARY_REQUEST_BYTES, cookies = raw.cookies ?? 'omit';
  if (typeof method !== 'string' || !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method.toUpperCase()) || !Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000 || !Number.isSafeInteger(maxBytes) || Number(maxBytes) < 1 || Number(maxBytes) > BINARY_RESPONSE_BYTES || typeof cookies !== 'string' || !['include', 'omit'].includes(cookies) || raw.effect !== undefined && (typeof raw.effect !== 'string' || !['read', 'write'].includes(raw.effect))) throw invalid();
  const signal = raw.signal as AbortSignal | undefined; if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw invalid();
  const data = raw.data === undefined ? undefined : binaryBytes(raw.data, BINARY_REQUEST_BYTES); if (data !== undefined && ['GET', 'HEAD'].includes(method.toUpperCase())) throw invalid();
  return Object.freeze({ ...raw, url, method: method.toUpperCase(), timeout: Number(timeout), maxBytes: Number(maxBytes), cookies: cookies as 'include' | 'omit', headers: Object.freeze(binaryHeaders(raw.headers ?? {})), ...(data === undefined ? {} : { data }) }) as ReturnType<typeof normalizeBinaryRequest>;
}
export function binaryResponse(input: unknown, maximum: number): BinaryRequestResponse {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['data', 'statusCode', 'headers', 'receivedBytes', 'transport']); } catch { throw new MizarError('NETWORK_ERROR', 'Invalid binary response'); }
  if (!Number.isInteger(raw.statusCode) || Number(raw.statusCode) < 100 || Number(raw.statusCode) > 599 || !Number.isSafeInteger(raw.receivedBytes) || Number(raw.receivedBytes) < 0 || Number(raw.receivedBytes) > maximum) throw new MizarError('NETWORK_ERROR', 'Invalid binary response metadata');
  const data = binaryBytes(raw.data, maximum, true); if (data.byteLength !== raw.receivedBytes) throw new MizarError('NETWORK_ERROR', 'Binary response byte count disagrees with its payload');
  let transport: BinaryRequestResponse['transport']; if (raw.transport !== undefined) { const value = sandboxFields(raw.transport, ['backend', 'protocol']); if (typeof value.backend !== 'string' || !['cronet', 'urlsession', 'harmony-http'].includes(value.backend) || value.protocol !== null && (typeof value.protocol !== 'string' || value.protocol.length > 128 || /[\x00-\x1f\x7f]/.test(value.protocol))) throw new MizarError('NETWORK_ERROR', 'Invalid binary transport observation'); transport = value as unknown as BinaryRequestResponse['transport']; }
  return { data, statusCode: Number(raw.statusCode), receivedBytes: data.byteLength, headers: binaryHeaders(raw.headers, true), ...(transport ? { transport } : {}) };
}
export function createBinaryRequestAPI(port: BinaryRequestPort | undefined, assertActive: () => void, development = false) {
  let disposed = false; const pending = new Set<() => void>();
  return {
    getBinaryRequestCapabilities() { assertActive(); return { request: !disposed && port?.available() === true, requestBytes: BINARY_REQUEST_BYTES, responseBytes: BINARY_RESPONSE_BYTES }; },
    async requestBinary(input: BinaryRequestOptions): Promise<BinaryRequestResponse> {
      assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Binary request runtime retired'); const options = normalizeBinaryRequest(input);
      if (options.allowInsecureLocalhost && !development) throw invalid(); if (!port) throw new MizarError('UNSUPPORTED', 'This target has no binary request transport'); if (pending.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'At most four binary requests may wait in this runtime');
      return new Promise((resolve, reject) => {
        const controller = createCancellationController(); let settled = false;
        const finish = (failure?: unknown, value?: BinaryRequestResponse) => { if (settled) return; settled = true; clearTimeout(timer); pending.delete(cancel); options.signal?.removeEventListener('abort', cancel); failure ? reject(normalizeMizarError(failure, 'NETWORK_ERROR', 'requestBinary')) : resolve(value!); };
        const cancel = () => { controller.abort(); finish(new MizarError('CANCELLED', 'Binary request cancelled')); }, timer = setTimeout(() => { controller.abort(); finish(new MizarError('TIMEOUT', 'Binary request deadline exceeded')); }, options.timeout);
        pending.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true }); if (options.signal?.aborted) { cancel(); return; }
        Promise.resolve().then(async () => { await port.prepare?.(); assertActive(); if (settled || disposed) throw new MizarError('CANCELLED', 'Binary request runtime retired'); if (!port.available()) throw new MizarError('UNSUPPORTED', 'Binary request transport is not declared'); return port.request({ ...options, signal: controller.signal }); }).then(value => { if (!settled) { try { finish(undefined, binaryResponse(value, options.maxBytes)); } catch (failure) { controller.abort(); finish(failure); } } }, failure => finish(failure));
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); },
  };
}
export type BinaryRequestAPI = Pick<ReturnType<typeof createBinaryRequestAPI>, 'getBinaryRequestCapabilities' | 'requestBinary'>;
