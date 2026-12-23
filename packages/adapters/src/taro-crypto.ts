import { MizarError } from '../../core/src/errors.ts';
import { sandboxEncodeBytes, sandboxFields } from '../../core/src/sandbox-files.mjs';
import type { TaroRuntime } from './taro.ts';
import type { CryptoPort } from '../../core/src/crypto.ts';
export function createTaroCrypto(taro: TaroRuntime) {
  let disposed = false; const pending = new Set<() => void>();
  const supported = () => !disposed && typeof taro.getRandomValues === 'function' && taro.canIUse?.('getRandomValues') === true;
  return {
    // The mini-program SDK currently exposes secure entropy, not these SHA/HMAC
    // engines. Do not borrow browser globals or advertise a JS emulation.
    getCryptoTaskCapabilitiesSnapshot: () => null,
    capabilities: () => ({ random: supported(), sha256: false }),
    getRandomValues(input: { length: number }): ReturnType<NonNullable<CryptoPort['getRandomValues']>> {
      const value = sandboxFields(input, ['length']);
      if (!Number.isInteger(value.length) || Number(value.length) < 1 || Number(value.length) > 65536) return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Invalid random length'));
      if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Crypto adapter was disposed'));
      if (!supported()) return Promise.reject(new MizarError('UNSUPPORTED', 'Secure mini-program random values are unavailable'));
      if (pending.size >= 64) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Crypto pending quota exhausted'));
      return new Promise((resolve, reject) => {
        let settled = false;
        const close = () => { settled = true; clearTimeout(timer); pending.delete(cancel); };
        const fail = (code: 'CANCELLED' | 'SYSTEM_ERROR' | 'TIMEOUT') => { if (settled) return; close(); reject(new MizarError(code, 'Secure mini-program random request did not complete')); };
        const cancel = () => fail('CANCELLED'), timer = setTimeout(() => fail('TIMEOUT'), 5000); pending.add(cancel);
        const success = (result: { randomValues: ArrayBuffer }) => { if (settled || disposed) return; try { const data = sandboxEncodeBytes(result?.randomValues); if (result.randomValues.byteLength !== value.length) throw new Error(); close(); resolve({ data, length: value.length as number, source: 'mini-program' }); } catch { fail('SYSTEM_ERROR'); } };
        try { const result = taro.getRandomValues!({ length: value.length as number, success, fail: () => fail('SYSTEM_ERROR') }); void Promise.resolve(result).then(success, () => fail('SYSTEM_ERROR')); } catch { fail('SYSTEM_ERROR'); }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); },
  };
}
