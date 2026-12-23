import { sandboxDecodeBytes, sandboxFailure } from './sandbox-files.mjs';
import { cryptoTaskWire, cryptoCancelWire, validateCryptoTaskCapabilities, CRYPTO_MESSAGE_BYTES, CRYPTO_KEY_BYTES, CRYPTO_PHYSICAL_TASKS } from './crypto-task-contract.mjs';
const physical = new Set();
const fail = code => { throw sandboxFailure(code, 'The secure browser crypto task did not complete'); };
/** Actual W3C SubtleCrypto only. Non-extractable CryptoKey is dropped after
 * completion; the API has no explicit OS-key destroy. Owned raw copies zero. */
export function createWebCryptoTasks(browser) {
  let crypto; try { crypto = browser?.isSecureContext === true ? browser.crypto : undefined; } catch {}
  let disposed = false; const jobs = new Map(), active = () => { if (disposed) fail('CANCELLED'); };
  const snapshot = () => { active(); const subtle = crypto?.subtle, digest = typeof subtle?.digest === 'function' ? ['SHA-384', 'SHA-512'] : [], hmac = typeof subtle?.importKey === 'function' && typeof subtle?.sign === 'function' ? ['HMAC-SHA256'] : []; return digest.length || hmac.length ? validateCryptoTaskCapabilities({ digest, hmac, source: 'browser-web-crypto', maxMessageBytes: CRYPTO_MESSAGE_BYTES, maxKeyBytes: CRYPTO_KEY_BYTES, maxPhysicalTasks: CRYPTO_PHYSICAL_TASKS }) : null; };
  const check = job => { active(); if (Date.now() >= job.deadline) fail('TIMEOUT'); if (job.cancelled) fail('CANCELLED'); };
  async function task(input, hmac) {
    const entered = Date.now(); active(); const wire = cryptoTaskWire(input, hmac), declared = snapshot(), expected = hmac ? 32 : wire.algorithm === 'SHA-384' ? 48 : 64;
    if (!declared || !(hmac ? declared.hmac : declared.digest).includes(wire.algorithm)) fail('UNSUPPORTED'); if (physical.size >= CRYPTO_PHYSICAL_TASKS || jobs.has(wire.requestId)) fail('RESOURCE_EXHAUSTED');
    const job = { requestId: wire.requestId, deadline: entered + wire.timeout, cancelled: false, data: undefined, key: undefined, nativeKey: undefined }; physical.add(job); jobs.set(wire.requestId, job);
    try {
      job.data = sandboxDecodeBytes(wire.data); if (hmac) job.key = sandboxDecodeBytes(wire.key); check(job); const subtle = crypto.subtle; let result;
      if (hmac) { job.nativeKey = await subtle.importKey('raw', job.key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); check(job); result = await subtle.sign('HMAC', job.nativeKey, job.data); } else result = await subtle.digest(wire.algorithm, job.data);
      check(job); let size; try { size = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get.call(result); } catch { fail('SYSTEM_ERROR'); } if (size !== expected) fail('SYSTEM_ERROR');
      return { algorithm: wire.algorithm, hash: Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join(''), size: wire.size, source: 'browser-web-crypto' };
    } catch (error) { let code = 'SYSTEM_ERROR'; try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && Object.prototype.hasOwnProperty.call(d, 'value') && ['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED','SYSTEM_ERROR'].includes(d.value)) code = d.value; else if (error?.name === 'NotSupportedError') code = 'UNSUPPORTED'; } catch {} fail(code); }
    finally { if (job.key) new Uint8Array(job.key).fill(0); if (job.data) new Uint8Array(job.data).fill(0); job.key = undefined; job.data = undefined; job.nativeKey = undefined; jobs.delete(wire.requestId); physical.delete(job); }
  }
  return { getCryptoTaskCapabilitiesSnapshot: snapshot, prepareCryptoTasks: async () => { active(); }, cryptoDigest: input => task(input, false), cryptoHmac: input => task(input, true), async cancelCryptoTask(input) { const job = jobs.get(cryptoCancelWire(input)); if (job) job.cancelled = true; return { requested: !!job }; }, dispose() { if (disposed) return; disposed = true; for (const job of jobs.values()) job.cancelled = true; } };
}
