// Reuses the migrated VM-portable sandbox UTF-8/base64 validation; no WFC SDK.
import { sandboxFields, sandboxUtf8Size, sandboxBase64Size } from './sandbox-files.mjs';
export const SOCKET_MESSAGE_BYTES = 1024 * 1024;
export const SOCKET_PENDING_BYTES = 4 * 1024 * 1024;
export const SOCKET_PENDING_COUNT = 16;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const token = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const failure = (code, message) => Object.assign(new Error(message), { code });
const invalid = () => { throw failure('INVALID_ARGUMENT', 'Invalid WebSocket options'); };
export function socketFields(input, allowed) {
  try { return sandboxFields(input, allowed); } catch { invalid(); }
}
export function socketTextBytes(value, limit = SOCKET_MESSAGE_BYTES) {
  if (typeof value === 'string' && value.length > limit) throw failure('RESOURCE_EXHAUSTED', 'WebSocket byte limit exceeded');
  let size; try { size = sandboxUtf8Size(value); } catch { invalid(); }
  if (size > limit) throw failure('RESOURCE_EXHAUSTED', 'WebSocket byte limit exceeded');
  return size;
}
export function socketURL(value, development = false) {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\\x00-\x1f\x7f]/.test(value)) invalid();
  const match = /^(wss?):\/\/([^/?#]+)([/?][^#]*)?$/.exec(value);
  if (!match || match[2].includes('@')) invalid();
  const authority = /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(match[2]);
  if (!authority) invalid();
  const host = authority[1].toLowerCase();
  if (authority[2] && (+authority[2] < 1 || +authority[2] > 65535)) invalid();
  if (host[0] === '[') {
    const address=host.slice(1,-1),halves=address.split('::');
    if(halves.length>2||host.length>41)invalid();
    const parts=halves.flatMap(part=>part?part.split(':'):[]);
    if(parts.some(part=>!/^[0-9a-f]{1,4}$/.test(part))||halves.length===1&&parts.length!==8||halves.length===2&&parts.length>=8)invalid();
  }
  else if (host.length > 253 || host.split('.').some(label => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) invalid();
  if (match[1] === 'ws' && (!development || !['localhost', '127.0.0.1', '[::1]'].includes(host))) invalid();
  // Scheme/authority spelling is preserved; no redirects or credential injection.
  return value;
}
export function socketProtocols(value = []) {
  if (!Array.isArray(value) || value.length > 8) invalid();
  if(Reflect.ownKeys(value).some(key=>key!=='length'&&(typeof key!=='string'||!/^\d+$/.test(key)||+key>=value.length)))invalid();
  const result=[];
  for(let i=0;i<value.length;i++) {
    const descriptor=Object.getOwnPropertyDescriptor(value,String(i));
    if(!descriptor||!Object.prototype.hasOwnProperty.call(descriptor,'value'))invalid();
    const item=descriptor.value;if (typeof item !== 'string' || !item || item.length > 128 || !token.test(item)) invalid();result.push(item);
  }
  if (new Set(result).size !== result.length) invalid();
  return result;
}
export function socketWire(input) {
  const value = socketFields(input, ['socketId','url','protocols','headers','timeout']);
  if (typeof value.socketId !== 'string' || !/^socket-[A-Za-z0-9-]{1,120}$/.test(value.socketId) || !Number.isInteger(value.timeout) || value.timeout < 1 || value.timeout > 120000) invalid();
  return { socketId:value.socketId,url:socketURL(value.url,true),protocols:socketProtocols(value.protocols),headers:socketHeaders(value.headers),timeout:value.timeout };
}
export function socketHeaders(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const result = {}, names = new Set(); let bytes = 0;
  const keys = Reflect.ownKeys(value); if (keys.length > 32) invalid();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') || key.length > 128 || !token.test(key)) invalid();
    const name = key.toLowerCase(), item = descriptor.value;
    if (names.has(name) || ['host', 'connection', 'upgrade', 'content-length', 'transfer-encoding', 'referer'].includes(name) || name.startsWith('sec-websocket-')) invalid();
    if (typeof item !== 'string' || /[^\x09\x20-\x7e]/.test(item) || socketTextBytes(item, 8192) > 8192) invalid();
    bytes += key.length + socketTextBytes(item, 8192); if (bytes > 16384) invalid();
    names.add(name); Object.defineProperty(result, key, { value: item, enumerable: true, writable: true, configurable: true });
  }
  return result;
}
export function socketCloseOptions(input = {}) {
  const value = socketFields(input, ['code', 'reason']);
  const code = value.code === undefined ? 1000 : value.code, reason = value.reason === undefined ? '' : value.reason;
  if (!Number.isInteger(code) || code !== 1000 && (code < 3000 || code > 4999)) invalid();
  try { if (typeof reason !== 'string' || socketTextBytes(reason, 123) > 123) invalid(); } catch { invalid(); }
  return { code, reason };
}
export function socketEncodeBytes(buffer) {
  try { Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get.call(buffer); } catch { invalid(); }
  let bytes; try { bytes = new Uint8Array(buffer); } catch { invalid(); }
  if (bytes.byteLength > SOCKET_MESSAGE_BYTES) throw failure('RESOURCE_EXHAUSTED', 'WebSocket message exceeds 1 MiB');
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const bits = bytes[i] << 16 | (bytes[i + 1] || 0) << 8 | (bytes[i + 2] || 0);
    result += BASE64[bits >>> 18 & 63] + BASE64[bits >>> 12 & 63] + (i + 1 < bytes.length ? BASE64[bits >>> 6 & 63] : '=') + (i + 2 < bytes.length ? BASE64[bits & 63] : '=');
  }
  return result;
}
export function socketDecodeBytes(data) {
  let size; try { size = sandboxBase64Size(data); } catch { invalid(); }
  if (size > SOCKET_MESSAGE_BYTES) throw failure('RESOURCE_EXHAUSTED', 'WebSocket message exceeds 1 MiB');
  const bytes = new Uint8Array(size); let offset = 0;
  for (let i = 0; i < data.length; i += 4) {
    const bits = BASE64.indexOf(data[i]) << 18 | BASE64.indexOf(data[i + 1]) << 12 | Math.max(0, BASE64.indexOf(data[i + 2])) << 6 | Math.max(0, BASE64.indexOf(data[i + 3]));
    for (let part = 0; part < 3 && offset < size; part++) bytes[offset++] = bits >>> (16 - part * 8) & 255;
  }
  return bytes.buffer;
}
export function socketData(input) {
  const value = socketFields(input, ['data']);
  if (typeof value.data === 'string') { const bytes = socketTextBytes(value.data); return { dataType: 'text', data: value.data, bytes }; }
  const data = socketEncodeBytes(value.data); return { dataType: 'base64', data, bytes: socketDecodeBytes(data).byteLength };
}
/** Bridge/backend validation. Wrong owners are ignored; malformed owned packets fail. */
export function socketEvent(input, socketId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw failure('NETWORK_ERROR', 'Malformed WebSocket event');
  const id = Object.getOwnPropertyDescriptor(input, 'socketId');
  if (!id || !Object.prototype.hasOwnProperty.call(id, 'value') || id.value !== socketId) return null;
  let value; try { value = socketFields(input, ['socketId', 'type', 'protocol', 'dataType', 'data', 'code', 'reason', 'wasClean', 'errorCode']); } catch { throw failure('NETWORK_ERROR', 'Malformed WebSocket event'); }
  if (value.type === 'open') {
    if (typeof value.protocol !== 'string' || value.protocol.length > 128 || value.protocol && !token.test(value.protocol)) throw failure('NETWORK_ERROR', 'Malformed WebSocket open event');
    return { socketId, type: 'open', protocol: value.protocol };
  }
  if (value.type === 'message') {
    if (value.dataType === 'text') socketTextBytes(value.data);
    else if (value.dataType === 'base64') socketDecodeBytes(value.data);
    else throw failure('NETWORK_ERROR', 'Malformed WebSocket message');
    return { socketId, type: 'message', dataType: value.dataType, data: value.data };
  }
  if (value.type === 'close') {
    if (!Number.isInteger(value.code) || value.code < 1000 || value.code > 4999 || typeof value.wasClean !== 'boolean' || typeof value.reason !== 'string') throw failure('NETWORK_ERROR', 'Malformed WebSocket close event');
    socketTextBytes(value.reason, 123);
    return { socketId, type: 'close', code: value.code, reason: value.reason, wasClean: value.wasClean };
  }
  if (value.type === 'error') {
    const codes = ['NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED'];
    return { socketId, type: 'error', errorCode: codes.includes(value.errorCode) ? value.errorCode : 'NETWORK_ERROR' };
  }
  throw failure('NETWORK_ERROR', 'Malformed WebSocket event');
}
