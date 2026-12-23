import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
const fields = ['kind', 'source', 'sequence', 'timestamp', 'url', 'action', 'path', 'scene', 'parameters', 'parametersComplete'];
const fail = (code, message) => Object.assign(new Error(message), { code });
const invalidReceipt = () => { throw fail('SYSTEM_ERROR', 'Invalid application entry receipt'); };
const safeNumber = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
const plain = value => { const prototype = Object.getPrototypeOf(value); return prototype === null || Object.getPrototypeOf(prototype) === null; };
function text(value, characters, bytes) {
  if (value === null) return true;
  try { return typeof value === 'string' && value.length <= characters && sandboxUtf8Size(value) <= bytes; } catch { return false; }
}
export function validateAppEnter(input) {
  let value;
  try { value = sandboxFields(input, fields); } catch { invalidReceipt(); }
  if (fields.some(key => !Object.prototype.hasOwnProperty.call(value, key))
    || !['launch', 'reenter'].includes(value.kind)
    || !['android-activity', 'ios-scene', 'harmony-ability', 'document', 'mini-program'].includes(value.source)
    || !Number.isSafeInteger(value.sequence) || value.sequence < 0 || !Number.isSafeInteger(value.timestamp) || value.timestamp < 0
    || !text(value.url, 8192, 8192) || !text(value.path, 8192, 8192) || !text(value.action, 1024, 4096)
    || !(text(value.scene, 1024, 4096) || safeNumber(value.scene)) || typeof value.parametersComplete !== 'boolean') invalidReceipt();
  let parameters = null;
  if (value.parameters !== null) {
    if (!value.parameters || typeof value.parameters !== 'object' || Array.isArray(value.parameters) || !plain(value.parameters)) invalidReceipt();
    const keys = Reflect.ownKeys(value.parameters); if (keys.length > 64) invalidReceipt();
    parameters = Object.create(null);
    for (const key of keys) {
      if (typeof key !== 'string' || !text(key, 64, 256)) invalidReceipt();
      const descriptor = Object.getOwnPropertyDescriptor(value.parameters, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) invalidReceipt();
      const item = descriptor.value;
      if (!(item === null || typeof item === 'boolean' || safeNumber(item) || typeof item === 'string' && text(item, 1024, 4096))) invalidReceipt();
      parameters[key] = item;
    }
    try { if (sandboxUtf8Size(JSON.stringify(parameters)) > 16384) invalidReceipt(); } catch { invalidReceipt(); }
  }
  return { kind: value.kind, source: value.source, sequence: value.sequence, timestamp: value.timestamp,
    url: value.url, action: value.action, path: value.path, scene: value.scene, parameters, parametersComplete: value.parametersComplete };
}
export function copyAppEnter(value) { return { ...value, parameters: value.parameters === null ? null : { ...value.parameters } }; }
export function appEnterKey(value) { return `${value.source}:${value.sequence}`; }
export function appEnterInput(action, input) {
  const bad = () => { throw fail('INVALID_ARGUMENT', 'Invalid application entry arguments'); };
  let value;
  try { value = sandboxFields(input, ['subscriptionId']); } catch { bad(); }
  if (action === 'getLaunchOptions' || action === 'getEnterOptions') { if (Reflect.ownKeys(value).length) bad(); return {}; }
  if (!['startAppEnterListener', 'stopAppEnterListener'].includes(action)) throw fail('UNSUPPORTED', 'Unknown application entry action');
  if (Reflect.ownKeys(value).length !== 1 || typeof value.subscriptionId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.subscriptionId)) bad();
  return { subscriptionId: value.subscriptionId };
}
/** Provider-only scalar projection. Invalid/oversized source fields are omitted, never read via getters. */
export function projectAppEnterParameters(input) {
  if (input === null || input === undefined) return { parameters: null, parametersComplete: false };
  if (typeof input !== 'object' || Array.isArray(input) || !plain(input)) return { parameters: null, parametersComplete: false };
  const keys = Reflect.ownKeys(input); if (keys.length > 64) return { parameters: null, parametersComplete: false };
  const parameters = Object.create(null); let parametersComplete = true;
  for (const key of keys) {
    if (typeof key !== 'string' || !text(key, 64, 256)) { parametersComplete = false; continue; }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) { parametersComplete = false; continue; }
    const value = descriptor.value;
    if (!(value === null || typeof value === 'boolean' || safeNumber(value) || typeof value === 'string' && text(value, 1024, 4096))) { parametersComplete = false; continue; }
    parameters[key] = value;
    if (sandboxUtf8Size(JSON.stringify(parameters)) > 16384) { delete parameters[key]; parametersComplete = false; }
  }
  return { parameters, parametersComplete };
}
