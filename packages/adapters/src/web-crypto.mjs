import { sandboxFields, sandboxEncodeBytes, sandboxDecodeBytes, sandboxBase64Size, sandboxFailure } from './sandbox-files.mjs';
import { createWebCryptoTasks } from './web-crypto-tasks.mjs';
export function createWebCrypto(browser) {
  const tasks = createWebCryptoTasks(browser);
  let crypto; try { crypto = browser?.isSecureContext === true ? browser.crypto : undefined; } catch {}
  let disposed = false;
  const fail = code => { throw sandboxFailure(code, 'Secure browser crypto did not complete'); };
  const active = () => { if (disposed) fail('CANCELLED'); };
  return {
    getCryptoTaskCapabilitiesSnapshot: tasks.getCryptoTaskCapabilitiesSnapshot, prepareCryptoTasks: tasks.prepareCryptoTasks,
    cryptoDigest: tasks.cryptoDigest, cryptoHmac: tasks.cryptoHmac, cancelCryptoTask: tasks.cancelCryptoTask,
    capabilities: () => ({ random: !disposed && typeof crypto?.getRandomValues === 'function', sha256: !disposed && typeof crypto?.subtle?.digest === 'function' }),
    async getRandomValues(input) {
      active(); const value = sandboxFields(input, ['length']);
      if (!Number.isInteger(value.length) || value.length < 1 || value.length > 65536) fail('INVALID_ARGUMENT');
      if (typeof crypto?.getRandomValues !== 'function') fail('UNSUPPORTED');
      const bytes = new Uint8Array(value.length); try { crypto.getRandomValues(bytes); } catch { fail('SYSTEM_ERROR'); } active();
      return { data: sandboxEncodeBytes(bytes.buffer), length: bytes.length, source: 'browser-web-crypto' };
    },
    async digestSHA256(input) {
      active(); const value = sandboxFields(input, ['data', 'size']);
      if (!Number.isInteger(value.size) || value.size < 0 || value.size > 2097152 || sandboxBase64Size(value.data) !== value.size) fail('INVALID_ARGUMENT');
      if (typeof crypto?.subtle?.digest !== 'function') fail('UNSUPPORTED');
      let buffer; try { buffer = await crypto.subtle.digest('SHA-256', sandboxDecodeBytes(value.data)); } catch { fail('SYSTEM_ERROR'); } active();
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== 32) fail('SYSTEM_ERROR');
      const hash = Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
      return { hash, size: value.size, source: 'browser-web-crypto' };
    },
    dispose() { disposed = true; crypto = undefined; tasks.dispose(); },
  };
}
