import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import { normalizeBinaryRequest, binaryResponse } from '../../core/src/binary-request.ts';
import type { BinaryRequestPort } from '../../core/src/binary-request.ts';
import { cookieOperations } from '../../core/src/request-cookies.ts';
import type { RequestCookiePort } from '../../core/src/request-cookies.ts';
import { sandboxDecodeBytes, sandboxEncodeBytes, sandboxFields } from '../../core/src/sandbox-files.mjs';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
let sequence = 0;
const nativeErrors = new Set(['NOT_INITIALIZED', 'INVALID_ARGUMENT', 'UNSUPPORTED', 'NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'RESOURCE_EXHAUSTED']);
export function decodeBinaryResponseBody(value: unknown, size: number, maximum: number): ArrayBuffer {
  if (typeof value !== 'string' || !Number.isSafeInteger(size) || size < 0 || size > maximum || value.length !== Math.ceil(size / 3) * 4 || value.length % 4) throw new MizarError('NETWORK_ERROR', 'Invalid native binary response');
  const output = new Uint8Array(size); let offset = 0;
  for (let index = 0; index < value.length; index += 65536) { const bytes = new Uint8Array(sandboxDecodeBytes(value.slice(index, index + 65536))); if (bytes.length > size - offset) throw new MizarError('NETWORK_ERROR', 'Native binary response size mismatch'); output.set(bytes, offset); offset += bytes.length; }
  if (offset !== size) throw new MizarError('NETWORK_ERROR', 'Native binary response size mismatch'); return output.buffer;
}
export function createLynxRequestExtensions(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): { binaryRequest: BinaryRequestPort; requestCookies: RequestCookiePort; dispose(): void } {
  let disposed = false; const cancels = new Set<() => void>(), caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Request extension runtime retired'); };
  const binaryAvailable = () => !disposed && !!bridge?.invoke && operations.has('requestBinary') && operations.has('cancelRequest');
  return {
    binaryRequest: {
      prepare: () => ready, available: binaryAvailable,
      async request(input) {
        active(); const options = normalizeBinaryRequest(input); await ready; active(); if (!binaryAvailable()) throw new MizarError('UNSUPPORTED', 'This host has no binary request contract');
        const requestId = `binary-${Date.now().toString(36)}-${++sequence}-${Math.random().toString(36).slice(2, 10)}`;
        return new Promise((resolve, reject) => {
          let submitted = false, settled = false;
          const clean = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
          const fail = (failure: unknown) => { if (settled) return; settled = true; clean(); reject(normalizeMizarError(failure, 'NETWORK_ERROR', 'requestBinary')); if (submitted) try { bridge?.invoke?.('cancelRequest', JSON.stringify({ requestId }), () => {}); } catch {} };
          const cancel = () => fail(new MizarError('CANCELLED', 'Binary request cancelled')), timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Binary request deadline exceeded')), options.timeout);
          cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true }); if (options.signal?.aborted) { cancel(); return; }
          try { const wire = { requestId, url: options.url, method: options.method, headers: options.headers, body: options.data === undefined ? null : sandboxEncodeBytes(options.data), bodyEncoding: 'base64', timeout: options.timeout, maxBytes: options.maxBytes, replaySafe: options.effect === 'read', cookies: options.cookies };
            submitted = true; bridge!.invoke!('requestBinary', JSON.stringify(wire), packet => { if (settled) return; try { if (packet?.error) throw new MizarError(nativeErrors.has(packet.error.code ?? '') ? packet.error.code as MizarError['code'] : 'NETWORK_ERROR', 'Native binary request failed'); const raw = sandboxFields(packet?.data, ['statusCode', 'body', 'headers', 'transport', 'receivedBytes']); const result = binaryResponse({ data: decodeBinaryResponseBody(raw.body, Number(raw.receivedBytes), options.maxBytes), statusCode: raw.statusCode, headers: raw.headers, transport: raw.transport, receivedBytes: raw.receivedBytes }, options.maxBytes); settled = true; clean(); resolve(result); } catch (failure) { fail(failure); } });
          } catch (failure) { fail(failure); }
        });
      },
    },
    requestCookies: { prepare: () => ready, available: () => !disposed && !!caller && cookieOperations.every(name => operations.has(name)), async invoke(action, input) { await ready; active(); if (!caller || !cookieOperations.every(name => operations.has(name)) || !cookieOperations.includes(action as typeof cookieOperations[number])) throw new MizarError('UNSUPPORTED', 'This host has no private Cookie contract'); return caller.call('invoke', [action, JSON.stringify(input)], 30000); } },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); caller?.dispose(); },
  };
}
