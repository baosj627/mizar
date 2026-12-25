import { MizarError } from './errors.ts';
import { sandboxFields, sandboxEncodeBytes, sandboxDecodeBytes, sandboxBase64Size } from './sandbox-files.mjs';
import type { AdapterCapabilities, MizarAdapter, MizarErrorCode, NativeTaskAPI } from './types.ts';
import { createCryptoTaskAPI } from './crypto-tasks.ts';
import type { CryptoTaskPort, CryptoTaskCapabilities, ExpandedDigestOptions, HmacOptions } from './crypto-tasks.ts';
export type { CryptoTaskCapabilities, CryptoTaskSource, ExpandedDigestOptions, HmacOptions } from './crypto-tasks.ts';
export type DigestAlgorithm = 'SHA-256' | 'SHA-384' | 'SHA-512';
export type DigestOptions = { algorithm: 'SHA-256'; data: ArrayBuffer } | ExpandedDigestOptions;
export interface CryptoCapabilities { random: { available: boolean; maxLength: number | null }; digest: { algorithms: DigestAlgorithm[]; maxBytes: number | null }; hmac: { algorithms: 'HMAC-SHA256'[]; maxBytes: number | null; maxKeyBytes: number | null }; tasks: CryptoTaskCapabilities | null }
export interface CryptoAPI {
  getCryptoCapabilities(): CryptoCapabilities;
  getRandomValues(options: { length: number }): Promise<ArrayBuffer>;
  digest(options: DigestOptions): Promise<ArrayBuffer>;
  hmac(options: HmacOptions): Promise<ArrayBuffer>;
}
export interface CryptoPort extends CryptoTaskPort {
  getRandomValues?(options: { length: number }): Promise<{ data: string; length: number; source: 'android-security' | 'ios-security' | 'harmony-crypto' | 'browser-web-crypto' | 'mini-program' }>;
  digestSHA256?(options: { data: string; size: number }): Promise<{ hash: string; size: number; source: 'browser-web-crypto' }>;
}
const MAX_RANDOM = 65536, MAX_DIGEST = 2097152;
function bad() { return new MizarError('SYSTEM_ERROR', 'Invalid cryptographic provider receipt'); }
function fields(input: unknown, names: string[]) { try { return sandboxFields(input, names); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid cryptographic options'); } }
function reply(input: unknown, names: string[]) { try { return sandboxFields(input, names); } catch { throw bad(); } }
async function provider<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    const code = error instanceof MizarError ? error.code : (error as { code?: string })?.code;
    throw new MizarError(['UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED', 'INVALID_ARGUMENT'].includes(code ?? '') ? code as MizarErrorCode : 'SYSTEM_ERROR', 'The cryptographic provider did not complete');
  }
}
export function createCryptoAPI(adapter: MizarAdapter | undefined, native: Pick<NativeTaskAPI, 'runNativeTask'>, assertActive: () => void,
  run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>,
  readCapabilities: () => AdapterCapabilities | undefined = () => adapter?.getCapabilities?.()): CryptoAPI & { getCapabilities(): { random: boolean; sha256: boolean; sha384: boolean; sha512: boolean; hmacSha256: boolean }; dispose(): void } {
  const tasks = createCryptoTaskAPI(adapter, run, assertActive);
  const capabilities = (actual = tasks.capabilities()) => {
    assertActive(); const caps = readCapabilities();
    return { random: typeof adapter?.getRandomValues === 'function' && caps?.crypto?.random === true,
      sha256: typeof adapter?.digestSHA256 === 'function' && caps?.crypto?.sha256 === true || typeof adapter?.runNativeTask === 'function' && caps?.operations?.runNativeTask === true,
      sha384: typeof adapter?.cryptoDigest === 'function' && actual?.digest.includes('SHA-384') === true, sha512: typeof adapter?.cryptoDigest === 'function' && actual?.digest.includes('SHA-512') === true, hmacSha256: typeof adapter?.cryptoHmac === 'function' && actual?.hmac.includes('HMAC-SHA256') === true };
  };
  return {
    getCapabilities: capabilities,
    getCryptoCapabilities() { const actual = tasks.capabilities(), data = capabilities(actual), algorithms: DigestAlgorithm[] = []; if (data.sha256) algorithms.push('SHA-256'); if (data.sha384) algorithms.push('SHA-384'); if (data.sha512) algorithms.push('SHA-512'); return { random: { available: data.random, maxLength: data.random ? MAX_RANDOM : null }, digest: { algorithms, maxBytes: algorithms.length ? MAX_DIGEST : null }, hmac: { algorithms: data.hmacSha256 ? ['HMAC-SHA256'] : [], maxBytes: data.hmacSha256 ? MAX_DIGEST : null, maxKeyBytes: data.hmacSha256 ? 4096 : null }, tasks: actual }; },
    hmac: options => tasks.hmac(options),
    dispose: tasks.dispose,
    async getRandomValues(input) {
      assertActive(); const value = fields(input, ['length']);
      if (!Number.isInteger(value.length) || Number(value.length) < 1 || Number(value.length) > MAX_RANDOM) throw new MizarError('INVALID_ARGUMENT', 'Random length must be an integer in 1..65536');
      const length = value.length as number;
      return run('getRandomValues', 'SYSTEM_ERROR', async () => {
        if (typeof adapter?.getRandomValues !== 'function') throw new MizarError('UNSUPPORTED', 'A secure OS random provider is unavailable');
        const result = reply(await provider(() => adapter.getRandomValues!({ length })), ['data', 'length', 'source']);
        if (result.length !== length || !['android-security', 'ios-security', 'harmony-crypto', 'browser-web-crypto', 'mini-program'].includes(result.source as string)) throw bad();
        try { if (typeof result.data !== 'string' || result.data.length > 87384 || sandboxBase64Size(result.data) !== length) throw bad(); return sandboxDecodeBytes(result.data); } catch { throw bad(); }
      });
    },
    async digest(input) {
      assertActive(); const kind = fields(input, ['algorithm', 'data', 'timeout', 'signal']);
      if (kind.algorithm !== 'SHA-256') return tasks.digest(input as ExpandedDigestOptions);
      const value = fields(input, ['algorithm', 'data']);
      let data: string, size: number;
      try { data = sandboxEncodeBytes(value.data); size = sandboxBase64Size(data); } catch (error) { throw new MizarError((error as { code?: string }).code === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT', 'Digest requires a valid ArrayBuffer of at most 2 MiB'); }
      return run('digest', 'SYSTEM_ERROR', async () => {
        let hash: string;
        if (typeof adapter?.digestSHA256 === 'function' && adapter.getCapabilities?.().crypto?.sha256 === true) {
          const result = reply(await provider(() => adapter.digestSHA256!({ data, size })), ['hash', 'size', 'source']);
          if (result.size !== size || result.source !== 'browser-web-crypto' || typeof result.hash !== 'string') throw bad(); hash = result.hash;
        } else {
          // The same real native task queue, cancellation, quotas and SHA engine.
          const result = await native.runNativeTask({ type: 'sha256', data, encoding: 'base64' });
          if (result.size !== size) throw bad(); hash = result.hash;
        }
        if (!/^[0-9a-f]{64}$/.test(hash)) throw bad();
        const output = new Uint8Array(32); for (let index = 0; index < 32; index++) output[index] = parseInt(hash.slice(index * 2, index * 2 + 2), 16);
        return output.buffer;
      });
    },
  };
}
