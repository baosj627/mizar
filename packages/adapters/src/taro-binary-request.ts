import { MizarError } from '../../core/src/errors.ts';
import { binaryResponse, normalizeBinaryRequest } from '../../core/src/binary-request.ts';
import type { BinaryRequestPort } from '../../core/src/binary-request.ts';
import type { TaroRuntime } from './taro.ts';
/** Official request ArrayBuffer path; no file download or body text reinterpretation. */
export function createTaroBinaryRequest(taro: TaroRuntime): BinaryRequestPort {
  return {
    available: () => typeof taro.request === 'function' && taro.canIUse?.('request.object.responseType.arraybuffer') === true,
    async request(input) {
      const options = normalizeBinaryRequest(input); if (!taro.request || taro.canIUse?.('request.object.responseType.arraybuffer') !== true) throw new MizarError('UNSUPPORTED', 'This mini-program has no ArrayBuffer request provider');
      if (options.cookies === 'include') throw new MizarError('UNSUPPORTED', 'Mini-program binary requests have no admitted private Cookie store');
      return new Promise((resolve, reject) => {
        let settled = false, task: ReturnType<NonNullable<TaroRuntime['request']>> | undefined;
        const clean = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); };
        const fail = (failure: unknown) => { if (settled) return; settled = true; clean(); reject(failure); task?.abort?.(); }, cancel = () => fail(new MizarError('CANCELLED', 'Binary request cancelled')), timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Binary request deadline exceeded')), options.timeout);
        options.signal?.addEventListener('abort', cancel, { once: true }); if (options.signal?.aborted) { cancel(); return; }
        const success = (value: { data: unknown; statusCode: number; header?: Record<string, unknown> }) => { if (settled) return; try { const headers = Object.fromEntries(Object.entries(value.header ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)])), data = value.data as ArrayBuffer; const result = binaryResponse({ data, statusCode: value.statusCode, headers, receivedBytes: data?.byteLength }, options.maxBytes); settled = true; clean(); resolve(result); } catch (failure) { fail(failure); } };
        const failure = (value: unknown) => { const message = String((value as { errMsg?: string })?.errMsg); fail(new MizarError(/timeout/i.test(message) ? 'TIMEOUT' : /abort|cancel/i.test(message) ? 'CANCELLED' : 'NETWORK_ERROR', 'Mini-program binary request failed')); };
        try { task = taro.request!({ url: options.url, method: options.method as never, data: options.data, header: options.headers, timeout: options.timeout, dataType: 'text', responseType: 'arraybuffer', success, fail: failure }); if (typeof task.then === 'function') void Promise.resolve(task).then(success, failure); } catch (error) { failure(error); }
      });
    },
  };
}
