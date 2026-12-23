import { MizarError } from '../../core/src/errors.ts';
import { normalizeRequestStreamOptions, requestStreamHeaders, requestStreamResult, MAX_REQUEST_STREAM_CHUNK } from '../../core/src/request-stream.ts';
import type { RequestStreamOptions, RequestStreamResult } from '../../core/src/request-stream.ts';
import { sandboxBase64Size, sandboxDecodeBytes, sandboxFields } from '../../core/src/sandbox-files.mjs';
import { prepareRequest } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let ownerSequence = 0;
/** Real engine events only; no buffered request-to-chunk fallback. */
export function createLynxRequestStream(bridge: MizarRuntimeBridge | undefined | null, events: RuntimeEventEmitter | undefined | null, ready: Promise<void>, operations: Set<string>) {
  const owner = `stream-${Date.now().toString(36)}-${++ownerSequence}-${Math.random().toString(36).slice(2)}`;
  let sequence = 0, disposed = false; const cancels = new Set<() => void>();
  const available = () => !disposed && operations.has('requestStream') && operations.has('cancelRequest') && typeof bridge?.invoke === 'function' && !!events?.addListener && !!events?.removeListener;
  return {
    available,
    requestStream(input: RequestStreamOptions): Promise<RequestStreamResult> {
      const options = normalizeRequestStreamOptions(input), wire = prepareRequest(options), requestId = `${owner}-${++sequence}`;
      if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Native stream adapter was disposed'));
      return new Promise((resolve, reject) => {
        let settled = false, submitted = false, subscribed = false;
        const stopNative = () => { if (submitted) try { bridge!.invoke!('cancelRequest', JSON.stringify({ requestId }), () => {}); } catch {} };
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); if (subscribed) events!.removeListener('MizarRequestStream', receive); subscribed = false; };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); stopNative(); reject(error); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Native response stream cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native response stream timed out')), options.timeout!);
        const receive = (packet?: unknown) => {
          if (settled) return; const raw = Array.isArray(packet) ? packet[0] : packet;
          const identity = raw && typeof raw === 'object' && Object.getOwnPropertyDescriptor(raw, 'requestId');
          if (!identity || !('value' in identity) || identity.value !== requestId) return;
          try {
            const value = sandboxFields(raw, ['requestId','kind','statusCode','headers','transport','sequence','receivedBytes','base64']);
            if (value.kind === 'headers') {
              if (Object.keys(value).some(key => !['requestId','kind','statusCode','headers','transport'].includes(key))) throw new Error();
              const data = requestStreamHeaders({ statusCode: value.statusCode, headers: value.headers, transport: value.transport });
              try { Promise.resolve(options.onHeaders?.(data)).catch(() => {}); } catch {}
            } else if (value.kind === 'chunk') {
              if (Object.keys(value).some(key => !['requestId','kind','sequence','receivedBytes','base64'].includes(key)) || typeof value.base64 !== 'string'
                || value.base64.length > Math.ceil(MAX_REQUEST_STREAM_CHUNK / 3) * 4 || sandboxBase64Size(value.base64) > MAX_REQUEST_STREAM_CHUNK) throw new Error();
              const data = new Uint8Array(sandboxDecodeBytes(value.base64));
              try { Promise.resolve(options.onChunk?.({ sequence: value.sequence as number, receivedBytes: value.receivedBytes as number, data })).catch(() => {}); } catch {}
            } else throw new Error();
          } catch { fail(new MizarError('NETWORK_ERROR', 'Malformed native response stream event')); }
        };
        cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        void ready.then(() => {
          if (settled) return; if (!available()) { fail(new MizarError('UNSUPPORTED', 'Native stream lifecycle is not declared')); return; }
          try {
            subscribed = true; events!.addListener('MizarRequestStream', receive); if (settled) return;
            submitted = true;
            bridge!.invoke!('requestStream', JSON.stringify({ requestId, ...wire, timeout: options.timeout, maxBytes: options.maxBytes, replaySafe: false }), reply => {
              if (settled) { stopNative(); return; }
              try {
                if (reply.error) throw new MizarError(['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED'].includes(reply.error.code ?? '') ? reply.error.code as 'NETWORK_ERROR' : 'NETWORK_ERROR', 'Native response stream did not complete');
                const result = requestStreamResult(reply.data); settled = true; cleanup(); resolve(result);
              } catch (error) { fail(error); }
            });
          } catch { fail(new MizarError('NETWORK_ERROR', 'Native stream could not start')); }
        }, () => fail(new MizarError('UNSUPPORTED', 'Native stream host was not ready')));
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
