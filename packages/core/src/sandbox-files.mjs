// Migrated from Mizar/src/plugins/wfc-client/quote.ts (utf8Base64 /
// decodeWfcTextQuote) and mizar-mmkv/adapter.ts (utf8Bytes / replacement quota).
// Keeps their VM-portable codec; removes WFC/store envelopes and adds strict
// Unicode, canonical pad-bit validation and bounded sandbox contracts.
export const SANDBOX_FILE_BYTES = 2 * 1024 * 1024;
// Renderer input is not a sandbox file. Only a specifically marked, owned
// SVGA read can use this larger transport budget; public file APIs stay at 2 MiB.
export const SVGA_INPUT_BYTES = 8 * 1024 * 1024;
export function validManagedReadBudget(payload) {
  if (!payload || typeof payload.fileId !== 'string' || !payload.fileId || payload.fileId.length > 256) return false;
  const keys = Object.keys(payload);
  if (!keys.includes('fileId') || !keys.includes('maxBytes')) return false;
  return keys.length === 2 && payload.maxBytes === SANDBOX_FILE_BYTES
    || keys.length === 3 && keys.includes('purpose') && payload.purpose === 'svga' && payload.maxBytes === SVGA_INPUT_BYTES;
}
export const SANDBOX_TOTAL_BYTES = 32 * 1024 * 1024;
export const SANDBOX_COUNT = 128;
export const sandboxOperations = ['writeFile', 'appendFile', 'readFile', 'getFileInfo', 'listFiles', 'removeFile','createDirectory','listDirectory','removeDirectory','fileExists','copyFile','renameFile'];
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_ASCII = Array.from(BASE64, c => c.charCodeAt(0));
export const sandboxFailure = (code, message) => Object.assign(new Error(message), { code });
const invalid = message => { throw sandboxFailure('INVALID_ARGUMENT', message); };
export function sandboxFields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Sandbox options must be an object');
  const result = {};
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) invalid('Unsupported sandbox option');
    result[key] = descriptor.value;
  }
  return result;
}
export function sandboxUtf8Size(value) {
  if (typeof value !== 'string') invalid('Expected a string');
  let size = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x80) size++;
    else if (code < 0x800) size += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(++index);
      if (!(low >= 0xdc00 && low <= 0xdfff)) invalid('Unpaired UTF-16 surrogate');
      size += 4;
    } else if (code >= 0xdc00 && code <= 0xdfff) invalid('Unpaired UTF-16 surrogate');
    else size += 3;
  }
  return size;
}
export function sandboxPath(path) {
  if (typeof path !== 'string' || !path || path.length > 240 || /[\\\u0000-\u001f\u007f-\u009f]/.test(path) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) invalid('Invalid relative sandbox path');
  if (sandboxUtf8Size(path) > 240 || path.split('/').some(part => !part || part === '.' || part === '..' || part.trim() !== part || sandboxUtf8Size(part) > 80)) invalid('Invalid sandbox path segment or byte length');
  return path;
}
export function sandboxNamespace(value) {
  if (typeof value !== 'string' || !value || value.length > 1024 || /[^\x20-\x7e]/.test(value)) invalid('Invalid sandbox namespace');
  return value;
}
export function sandboxBase64Size(value) {
  return boundedBase64Size(value, SANDBOX_FILE_BYTES, 'Sandbox file exceeds 2 MiB');
}
export function svgaInputBase64Size(value) {
  return boundedBase64Size(value, SVGA_INPUT_BYTES, 'SVGA source exceeds 8 MiB');
}
function boundedBase64Size(value, limit, exceeded) {
  if (typeof value !== 'string' || value.length % 4) invalid('Expected canonical base64');
  if (value.length > Math.ceil(limit / 3) * 4) throw sandboxFailure('RESOURCE_EXHAUSTED', exceeded);
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  if (/[^A-Za-z0-9+/=]/.test(value) || value.indexOf('=') !== (padding ? value.length - padding : -1)) invalid('Expected canonical base64');
  if (padding && (value.length < 4 || (BASE64.indexOf(value[value.length - padding - 1]) & (padding === 2 ? 15 : 3)))) invalid('Noncanonical base64 pad bits');
  const size = value.length / 4 * 3 - padding;
  if (size > limit) throw sandboxFailure('RESOURCE_EXHAUSTED', exceeded);
  return size;
}
export function sandboxUtf8Bytes(value) {
  if (typeof value !== 'string') invalid('File data must be a string');
  const size = value.length > SANDBOX_FILE_BYTES ? value.length : sandboxUtf8Size(value);
  if (size > SANDBOX_FILE_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Sandbox file exceeds 2 MiB');
  const bytes = new Uint8Array(size);
  writeValidatedUtf8(value, bytes, 0);
  return bytes;
}
/** Internal: the caller must validate UTF-16 and reserve sandboxUtf8Size(value) bytes first. */
export function writeValidatedUtf8(value, bytes, offset) {
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) code = 0x10000 + ((code - 0xd800) << 10) + value.charCodeAt(++i) - 0xdc00;
    if (code < 0x80) bytes[offset++] = code;
    else if (code < 0x800) { bytes[offset++] = 0xc0 | code >>> 6; bytes[offset++] = 0x80 | code & 63; }
    else if (code < 0x10000) { bytes[offset++] = 0xe0 | code >>> 12; bytes[offset++] = 0x80 | code >>> 6 & 63; bytes[offset++] = 0x80 | code & 63; }
    else { bytes[offset++] = 0xf0 | code >>> 18; bytes[offset++] = 0x80 | code >>> 12 & 63; bytes[offset++] = 0x80 | code >>> 6 & 63; bytes[offset++] = 0x80 | code & 63; }
  }
  return offset;
}
export function sandboxEncodeUtf8(value) {
  return sandboxEncodeBytes(sandboxUtf8Bytes(value).buffer);
}
/** Shared owned binary codec, also used by the public facade. */
export function sandboxEncodeBytes(buffer) {
  let size, bytes;
  try { size = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get.call(buffer); }
  catch { invalid('Expected an ArrayBuffer'); }
  if (size > SANDBOX_FILE_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Binary data exceeds 2 MiB');
  try { bytes = new Uint8Array(buffer); } catch { invalid('Detached ArrayBuffer'); }
  // Avoid one temporary string per three bytes for large binary jobs. Keep
  // the argument list bounded even on embedded JS engines with small stacks.
  const chunk = new Uint8Array(Math.min(1024, Math.ceil(size / 3) * 4));
  let pos = 0;
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const bits = (bytes[index] << 16) | ((bytes[index + 1] || 0) << 8) | (bytes[index + 2] || 0);
    chunk[pos++] = BASE64_ASCII[bits >>> 18];
    chunk[pos++] = BASE64_ASCII[(bits >>> 12) & 63];
    chunk[pos++] = index + 1 < size ? BASE64_ASCII[(bits >>> 6) & 63] : 61;
    chunk[pos++] = index + 2 < size ? BASE64_ASCII[bits & 63] : 61;
    if (pos === chunk.length) {
      result += String.fromCharCode.apply(null, chunk);
      pos = 0;
    }
  }
  return pos ? result + String.fromCharCode.apply(null, chunk.subarray(0, pos)) : result;
}
export function sandboxDecodeBytes(binary) {
  const bytes = new Uint8Array(sandboxBase64Size(binary)); let offset = 0;
  for (let index = 0; index < binary.length; index += 4) {
    const bits = (BASE64.indexOf(binary[index]) << 18) | (BASE64.indexOf(binary[index + 1]) << 12) |
      (Math.max(0, BASE64.indexOf(binary[index + 2])) << 6) | Math.max(0, BASE64.indexOf(binary[index + 3]));
    for (let part = 0; part < 3; part++) {
      if (part > 0 && binary[index + part + 1] === '=') break;
      bytes[offset++] = (bits >>> (16 - part * 8)) & 255;
    }
  }
  return bytes.buffer;
}
export function sandboxDecodeUtf8(binary) {
  const bytes = new Uint8Array(sandboxDecodeBytes(binary));
  const bad = () => { throw sandboxFailure('STORAGE_ERROR', 'File bytes are not valid UTF-8; request base64 to read binary'); };
  let result = '', units = [];
  for (let i = 0; i < bytes.length;) {
    let code = bytes[i++], count = code < 0x80 ? 0 : code >= 0xc2 && code <= 0xdf ? 1 : code >= 0xe0 && code <= 0xef ? 2 : code >= 0xf0 && code <= 0xf4 ? 3 : -1;
    if (count < 0 || i + count > bytes.length) bad();
    const minimum = [0, 0x80, 0x800, 0x10000][count];
    code &= [0x7f, 0x1f, 0x0f, 0x07][count];
    for (let n = 0; n < count; n++) { const next = bytes[i++]; if ((next & 0xc0) !== 0x80) bad(); code = code << 6 | next & 63; }
    if (code < minimum || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff) bad();
    if (code <= 0xffff) units.push(code); else { code -= 0x10000; units.push(0xd800 | code >>> 10, 0xdc00 | code & 1023); }
    if (units.length >= 4096) { result += String.fromCharCode(...units); units = []; }
  }
  return result + String.fromCharCode(...units);
}
/** Reuse the portable codec; base64 strings cannot be appended by concatenation. */
export function sandboxAppendBase64(previous, incoming) {
  const total = sandboxBase64Size(previous) + sandboxBase64Size(incoming);
  if (total > SANDBOX_FILE_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Sandbox file exceeds 2 MiB');
  const bytes = new Uint8Array(total); let offset = 0;
  for (const data of [previous, incoming]) for (let index = 0; index < data.length; index += 4) {
    const bits = (BASE64.indexOf(data[index]) << 18) | (BASE64.indexOf(data[index + 1]) << 12) |
      (Math.max(0, BASE64.indexOf(data[index + 2])) << 6) | Math.max(0, BASE64.indexOf(data[index + 3]));
    for (let part = 0; part < 3; part++) { if (part > 0 && data[index + part + 1] === '=') break; bytes[offset++] = (bits >>> (16 - part * 8)) & 255; }
  }
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const bits = (bytes[index] << 16) | ((bytes[index + 1] || 0) << 8) | (bytes[index + 2] || 0);
    result += BASE64[(bits >>> 18) & 63] + BASE64[(bits >>> 12) & 63] + (index + 1 < bytes.length ? BASE64[(bits >>> 6) & 63] : '=') + (index + 2 < bytes.length ? BASE64[bits & 63] : '=');
  }
  return result;
}
export function sandboxWire(operation, input) {
  if (operation === 'copyFile' || operation === 'renameFile') {
    const value = sandboxFields(input, ['namespace', 'sourcePath', 'destinationPath', 'overwrite']);
    return { namespace: sandboxNamespace(value.namespace), ...sandboxTransferFields(value) };
  }
  const writing = operation === 'writeFile' || operation === 'appendFile';
  const allowed = operation === 'listFiles' ? ['namespace'] : writing ? ['namespace', 'path', 'data', 'encoding'] : operation === 'readFile' ? ['namespace', 'path', 'encoding'] : ['namespace', 'path'];
  const value = sandboxFields(input, allowed); const namespace = sandboxNamespace(value.namespace);
  if (!sandboxOperations.includes(operation)) invalid('Unknown sandbox operation');
  if (operation === 'listFiles') return { namespace };
  if (operation === 'listDirectory' && value.path === undefined) return {namespace};
  const path = sandboxPath(value.path);
  if (writing || operation === 'readFile') {
    if (value.encoding !== 'base64') invalid('Sandbox wire encoding must be base64');
    if (writing) { sandboxBase64Size(value.data); return { namespace, path, encoding: 'base64', data: value.data }; }
    return { namespace, path, encoding: 'base64' };
  }
  return { namespace, path };
}
export function sandboxTransferFields(value) {
  const sourcePath = sandboxPath(value.sourcePath), destinationPath = sandboxPath(value.destinationPath);
  if (sourcePath === destinationPath || value.overwrite !== undefined && typeof value.overwrite !== 'boolean') invalid('Invalid sandbox file transfer');
  return { sourcePath, destinationPath, overwrite: value.overwrite === true };
}
export function sandboxFileExists(files, directories, path) {
  const type = files.some(file => file.path === path) ? 'file'
    : directories.some(directory => directory.path === path) || files.concat(directories).some(record => record.path.startsWith(path + '/')) ? 'directory' : null;
  return { exists: type !== null, type };
}
export function sandboxExistsResult(input) {
  try {
    const value = sandboxFields(input, ['exists', 'type']);
    if (typeof value.exists !== 'boolean' || !['file', 'directory', null].includes(value.type) || value.exists !== (value.type !== null)) throw Error();
    return { exists: value.exists, type: value.type };
  } catch { throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox existence receipt'); }
}
// IDB can remove the source in the same transaction. Filesystem moves reserve
// copy capacity so an interrupted destination commit leaves a valid namespace.
export function sandboxTransferRecord(files, value, atomicMove = false) {
  const source = files.find(file => file.path === value.sourcePath);
  if (!source) throw sandboxFailure('STORAGE_ERROR', 'Sandbox source file does not exist');
  if (!value.overwrite && files.some(file => file.path === value.destinationPath)) throw sandboxFailure('STORAGE_ERROR', 'Sandbox destination file already exists');
  sandboxQuota(atomicMove ? files.filter(file => file.path !== value.sourcePath) : files, value.destinationPath, source.size);
  return { ...source, path: value.destinationPath, lastModified: Date.now() };
}
export function sandboxInfo(value) {
  try {
    const path = sandboxPath(value?.path);
    if (!Number.isSafeInteger(value.size) || value.size < 0 || value.size > SANDBOX_FILE_BYTES || !Number.isSafeInteger(value.lastModified) || value.lastModified < 0) throw new Error();
    return { path, size: value.size, lastModified: value.lastModified };
  } catch { throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox file metadata'); }
}
export function sandboxRecord(value) {
  const info = sandboxInfo(value);
  try { if (sandboxBase64Size(value.data) !== info.size) throw new Error(); }
  catch { throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox file content'); }
  return { ...info, data: value.data };
}
export function sandboxQuota(records, path, size) {
  const previous = records.find(file => file.path === path);
  // Replacement quota accounting is inherited from the legacy MMKV adapter.
  if (records.length + (previous ? 0 : 1) > SANDBOX_COUNT || records.reduce((sum, file) => sum + file.size, 0) - (previous?.size ?? 0) + size > SANDBOX_TOTAL_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Sandbox namespace quota exceeded');
}
