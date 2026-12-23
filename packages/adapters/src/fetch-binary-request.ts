import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import { normalizeBinaryRequest, binaryHeaders } from '../../core/src/binary-request.ts';
import type { BinaryRequestPort } from '../../core/src/binary-request.ts';
/** Reuses the injected browser fetch, with raw body bytes and incremental response admission. */
export function createFetchBinaryRequest(fetcher: typeof fetch | null | undefined): BinaryRequestPort {
  return {
    available: () => typeof fetcher === 'function',
    async request(input) {
      const options = normalizeBinaryRequest(input); if (!fetcher) throw new MizarError('UNSUPPORTED', 'Browser fetch is unavailable');
      if (options.cookies === 'include') throw new MizarError('UNSUPPORTED', 'Browser binary requests do not access an application-private Cookie store');
      try {
        const response = await fetcher(options.url, { method: options.method, headers: options.headers, body: options.data, signal: options.signal, credentials: 'omit', redirect: 'error' });
        if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Binary request cancelled');
        const headers: Record<string, string> = {}; response.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
        const stated = headers['content-length']; if (options.method !== 'HEAD' && stated !== undefined && /^[0-9]+$/.test(stated) && Number(stated) > options.maxBytes) { await response.body?.cancel().catch(() => {}); throw new MizarError('RESOURCE_EXHAUSTED', 'Binary response exceeds its limit'); }
        let data: ArrayBuffer;
        if (response.body?.getReader) {
          const reader = response.body.getReader(), chunks: Uint8Array[] = []; let received = 0;
          try { for (;;) { const item = await reader.read(); if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Binary request cancelled'); if (item.done) break; if (!(item.value instanceof Uint8Array) || item.value.byteLength > options.maxBytes - received || chunks.length >= 2048) throw new MizarError('RESOURCE_EXHAUSTED', 'Binary response exceeds its limit'); received += item.value.byteLength; chunks.push(item.value.slice()); } const bytes = new Uint8Array(received); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; } data = bytes.buffer; }
          catch (failure) { await reader.cancel().catch(() => {}); throw failure; } finally { reader.releaseLock(); chunks.length = 0; }
        } else { if (typeof response.arrayBuffer !== 'function') throw new MizarError('UNSUPPORTED', 'Fetch response has no real ArrayBuffer reader'); data = await response.arrayBuffer(); if (data.byteLength > options.maxBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Binary response exceeds its limit'); }
        return { data, statusCode: response.status, headers: binaryHeaders(headers, true), receivedBytes: data.byteLength };
      } catch (failure) { if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Binary request cancelled'); throw normalizeMizarError(failure, 'NETWORK_ERROR', 'requestBinary'); }
    },
  };
}
