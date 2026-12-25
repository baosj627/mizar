import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import type { MizarErrorCode, RequestOptions, RequestResponse } from '../../core/src/types.ts';
import { prepareRequest } from './shared.ts';
import { createRequestRecovery } from './lynx-request-recovery.ts';
import type { MizarRuntimeBridge, RuntimeReply } from './shared.ts';
import type { NativeRequestPayload, NativeRequestResponse } from '../../../plugins/request/src/native-contract.ts';

// Native engines are adapted from the legacy quic-request transports. This
// module owns only the Mizar contract, renderer boundary and cancellation.
const errors = new Set<MizarErrorCode>(['NOT_INITIALIZED', 'INVALID_ARGUMENT', 'UNSUPPORTED', 'NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'RESOURCE_EXHAUSTED']);
const backends = new Set(['cronet', 'urlsession', 'harmony-http']);
let runtimeSequence = 0;

function response(packet: RuntimeReply, type: RequestOptions['responseType']): RequestResponse {
  if (!packet || typeof packet !== 'object') throw new MizarError('NETWORK_ERROR', 'Malformed native request reply');
  if (packet.error) throw new MizarError(errors.has(packet.error.code as MizarErrorCode) ? packet.error.code as MizarErrorCode : 'NETWORK_ERROR', packet.error.message ?? 'Native request failed', { operation: 'request' });
  const value = packet.data as NativeRequestResponse | undefined;
  if (!value || !Number.isInteger(value.statusCode) || value.statusCode < 100 || value.statusCode > 599 || typeof value.body !== 'string'
    || !value.headers || typeof value.headers !== 'object' || Array.isArray(value.headers)
    || !value.transport || !backends.has(value.transport.backend) || (value.transport.protocol !== null && typeof value.transport.protocol !== 'string')) {
    throw new MizarError('NETWORK_ERROR', 'Malformed native request response');
  }
  const headers: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value.headers)) {
    if (typeof entry !== 'string') throw new MizarError('NETWORK_ERROR', 'Malformed native response header');
    Object.defineProperty(headers, key.toLowerCase(), { value: entry, enumerable: true, configurable: true, writable: true });
  }
  let data: unknown = value.body;
  if (type !== 'text') {
    if (!value.body) data = null;
    else { try { data = JSON.parse(value.body); } catch { /* Preserve non-JSON HTTP bodies. */ } }
  }
  const { backend, protocol, conservative, fallbackUsed, connectMs } = value.transport;
  const transport: NonNullable<RequestResponse['transport']> = { backend, protocol };
  if (conservative === true) transport.conservative = true;
  if (fallbackUsed === true) transport.fallbackUsed = true;
  if (typeof connectMs === 'number' && Number.isFinite(connectMs) && connectMs >= 0) transport.connectMs = connectMs;
  return { data, statusCode: value.statusCode, headers, transport };
}

export function createLynxRequest(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>,
  subscribe?: Parameters<typeof createRequestRecovery>[0]) {
  const recovery = createRequestRecovery(subscribe);
  const owner = `request-${Date.now().toString(36)}-${++runtimeSequence}-${Math.random().toString(36).slice(2)}`;
  let sequence = 0; let disposed = false;
  const pending = new Set<() => void>();
  return {
    available() { return !disposed && operations.has('request') && operations.has('cancelRequest') && typeof bridge?.invoke === 'function'; },
    request(options: RequestOptions): Promise<RequestResponse> {
      const wire = prepareRequest(options); // Snapshot before asynchronous capabilities.
      if (!/^https?:\/\//i.test(wire.url)) return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Native requests require an absolute HTTP(S) URL'));
      if (Object.keys(wire.headers).length > 128 || Object.entries(wire.headers).some(([name, value]) =>
        ['host', 'content-length', 'transfer-encoding', 'connection'].includes(name.toLowerCase()) || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value))) {
        return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Invalid native request headers'));
      }
      // Fragments are client-side identifiers, never part of an HTTP target.
      wire.url = wire.url.split('#', 1)[0]!;
      const requestId = `${owner}-${++sequence}`;
      const timeout = options.timeout ?? 15000;
      const responseType = options.responseType;
      const signal = options.signal;
      const replaySafe = options.effect === 'read';
      const started = Date.now();
      return new Promise((resolve, reject) => {
        let settled = false; let submitted = false;
        let sample: ReturnType<typeof recovery.begin>;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const cleanup = () => { if (timer !== undefined) clearTimeout(timer); pending.delete(cancel); signal?.removeEventListener('abort', cancel); };
        const stop = (error: MizarError) => {
          if (!submitted) return;
          // The core deadline can fire before the native timer. Do not send error details or signal.reason.
          const expired = replaySafe && (error.code === 'TIMEOUT' ||
            (error.code === 'CANCELLED' && signal?.reason instanceof MizarError && signal.reason.code === 'TIMEOUT'));
          if (expired) sample?.finish(true);
          try { bridge?.invoke?.('cancelRequest', JSON.stringify(expired ? { requestId, deadlineExceeded: true } : { requestId }), () => undefined); } catch { /* Host destruction is the final cleanup. */ }
        };
        const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); stop(error); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Request was cancelled', { operation: 'request' }));
        if (disposed || signal?.aborted) { cancel(); return; }
        pending.add(cancel); signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) { cancel(); return; }
        if (timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native request deadline exceeded', { operation: 'request' })), timeout);
        void ready.then(() => {
          if (settled) return;
          if (disposed) { cancel(); return; }
          if (!operations.has('request') || !operations.has('cancelRequest') || typeof bridge?.invoke !== 'function') {
            fail(new MizarError('UNSUPPORTED', 'Native request transport is not declared by this host', { operation: 'request' })); return;
          }
          submitted = true;
          try {
            if (replaySafe && (wire.method === 'GET' || wire.method === 'HEAD') && wire.cookies !== 'include') {
              sample = recovery.begin(wire.url);
            }
            const payload: NativeRequestPayload = { requestId, ...wire, timeout: Math.ceil(timeout), replaySafe,
              ...(sample?.conservative ? { conservativeTransport: true } : {}) };
            bridge.invoke('request', JSON.stringify(payload), packet => {
              if (settled) return;
              // A native read error is already terminal. Only cancel requests still owned by the host.
              if (replaySafe && packet?.error) submitted = false;
              if (packet?.error?.code === 'NETWORK_ERROR' || packet?.error?.code === 'TIMEOUT') sample?.finish(true);
              try {
                const result = response(packet, responseType);
                sample?.finish(result.transport?.fallbackUsed === true);
                if (result.transport) result.transport.elapsedMs = Math.max(0, Date.now() - started);
                settled = true; cleanup(); resolve(result);
              }
              catch (error) { fail(normalizeMizarError(error, 'NETWORK_ERROR', 'request')); }
            });
          } catch (error) { fail(normalizeMizarError(error, 'NETWORK_ERROR', 'request')); }
        }).catch(error => fail(normalizeMizarError(error, 'UNSUPPORTED', 'request')));
      });
    },
    dispose() { if (disposed) return; disposed = true; recovery.dispose(); for (const cancel of [...pending]) cancel(); },
  };
}
