import { sandboxFields, sandboxBase64Size, sandboxFailure } from './sandbox-files.mjs';
export const CRYPTO_MESSAGE_BYTES = 2097152;
export const CRYPTO_KEY_BYTES = 4096;
export const CRYPTO_PHYSICAL_TASKS = 4;
const sizes = { 'SHA-384': 48, 'SHA-512': 64, 'HMAC-SHA256': 32 };
const sources = ['android-security', 'ios-security', 'harmony-crypto', 'browser-web-crypto'];
const fail = (code, message) => { throw sandboxFailure(code, message); };
function fields(input, allowed, code) {
  try { if (!input || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; return sandboxFields(input, allowed); }
  catch { fail(code, 'Invalid bounded crypto fields'); }
}
function algorithms(input, allowed) {
  if (!Array.isArray(input) || input.length > allowed.length || Reflect.ownKeys(input).length !== input.length + 1) fail('SYSTEM_ERROR', 'Invalid crypto algorithm table');
  const result = [];
  for (let index = 0; index < input.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index)), value = descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
    if (!allowed.includes(value) || result.includes(value)) fail('SYSTEM_ERROR', 'Invalid crypto algorithm table'); result.push(value);
  }
  return result;
}
export function validateCryptoTaskCapabilities(input) {
  const value = fields(input, ['digest', 'hmac', 'source', 'maxMessageBytes', 'maxKeyBytes', 'maxPhysicalTasks'], 'SYSTEM_ERROR');
  if (!sources.includes(value.source) || value.maxMessageBytes !== CRYPTO_MESSAGE_BYTES || value.maxKeyBytes !== CRYPTO_KEY_BYTES || value.maxPhysicalTasks !== CRYPTO_PHYSICAL_TASKS) fail('SYSTEM_ERROR', 'Invalid actual crypto backend limits');
  return Object.freeze({ digest: Object.freeze(algorithms(value.digest, ['SHA-384', 'SHA-512'])), hmac: Object.freeze(algorithms(value.hmac, ['HMAC-SHA256'])), source: value.source, maxMessageBytes: CRYPTO_MESSAGE_BYTES, maxKeyBytes: CRYPTO_KEY_BYTES, maxPhysicalTasks: CRYPTO_PHYSICAL_TASKS });
}
export function cryptoTaskOutputBytes(algorithm) { return typeof algorithm === 'string' && Object.prototype.hasOwnProperty.call(sizes, algorithm) ? sizes[algorithm] : fail('UNSUPPORTED', 'No registered crypto algorithm'); }
export function validateCryptoTaskReceipt(input, algorithm, size, source) {
  const value = fields(input, ['algorithm', 'hash', 'size', 'source'], 'SYSTEM_ERROR'), bytes = cryptoTaskOutputBytes(algorithm);
  if (value.algorithm !== algorithm || value.size !== size || value.source !== source || !sources.includes(source) || typeof value.hash !== 'string' || value.hash.length !== bytes * 2 || !/^[0-9a-f]+$/.test(value.hash)) fail('SYSTEM_ERROR', 'Crypto receipt does not match the original algorithm/message/backend');
  return value.hash;
}
export function cryptoTaskWire(input, hmac) {
  const value = fields(input, hmac ? ['algorithm', 'data', 'size', 'key', 'keySize', 'requestId', 'timeout'] : ['algorithm', 'data', 'size', 'requestId', 'timeout'], 'INVALID_ARGUMENT');
  if (!(hmac ? value.algorithm === 'HMAC-SHA256' : ['SHA-384', 'SHA-512'].includes(value.algorithm))) fail('UNSUPPORTED', 'No registered crypto algorithm');
  if (typeof value.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value.requestId) || !Number.isSafeInteger(value.timeout) || value.timeout < 1 || value.timeout > 120000 || !Number.isSafeInteger(value.size) || value.size < 0 || value.size > CRYPTO_MESSAGE_BYTES) fail('INVALID_ARGUMENT', 'Invalid crypto task identity/deadline/message');
  if (typeof value.data !== 'string' || sandboxBase64Size(value.data) !== value.size) fail('INVALID_ARGUMENT', 'Crypto message must be exact canonical base64');
  if (hmac && (!Number.isSafeInteger(value.keySize) || value.keySize < 1 || value.keySize > CRYPTO_KEY_BYTES || typeof value.key !== 'string' || sandboxBase64Size(value.key) !== value.keySize)) fail('INVALID_ARGUMENT', 'Crypto key must be 1..4096 exact canonical bytes');
  return Object.freeze(value);
}
export function cryptoCancelWire(input) { const value = fields(input, ['requestId'], 'INVALID_ARGUMENT'); if (typeof value.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value.requestId)) fail('INVALID_ARGUMENT', 'Invalid crypto cancellation identity'); return value.requestId; }
