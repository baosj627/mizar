// Shared by the facade and DOM host; no browser globals or path authority.
function fail(code, message) { throw Object.assign(new Error(message), { code }); }
export function chooseFileOptions(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_ARGUMENT', 'chooseFile options must be an object');
  const count = input.count === undefined ? 1 : input.count, maxBytes = input.maxBytes === undefined ? 50 * 1024 * 1024 : input.maxBytes, timeout = input.timeout === undefined ? 120000 : input.timeout;
  if (!Number.isInteger(count) || count < 1 || count > 9) fail('INVALID_ARGUMENT', 'count must be an integer between 1 and 9');
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 50 * 1024 * 1024) fail('INVALID_ARGUMENT', 'maxBytes must be an integer between 1 and 50 MiB');
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) fail('INVALID_ARGUMENT', 'timeout must be an integer between 1 and 600000 milliseconds');
  if (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function')) fail('INVALID_ARGUMENT', 'signal must support cancellation events');
  const extensions = input.extensions;
  if (extensions !== undefined && (!Array.isArray(extensions) || !extensions.length || extensions.length > 20 || extensions.some(extension => typeof extension !== 'string' || !/^[a-z0-9]{1,16}$/.test(extension) || /[^a-z0-9]/.test(extension)))) fail('INVALID_ARGUMENT', 'extensions must contain 1 to 20 dot-free lowercase ASCII suffixes of 1 to 16 characters');
  return { count, maxBytes, timeout, ...(extensions ? { extensions: [...new Set(extensions)] } : {}), ...(input.signal ? { signal: input.signal } : {}) };
}
export function filePickerIds(value) {
  return Array.isArray(value?.files) ? [...new Set(value.files.flatMap(file => typeof file?.id === 'string' && file.id.length > 0 && file.id.length <= 256 && !/[\u0000-\u001f\u007f]/.test(file.id) ? [file.id] : []))] : [];
}
export function chooseFileResult(value, options) {
  if (!value || !['system', 'message'].includes(value.source) || !Array.isArray(value.files) || !value.files.length || value.files.length > options.count) fail('MEDIA_ERROR', 'Picker returned an invalid file batch or source');
  if (value.files.some(file => !file || typeof file.id !== 'string' || !file.id || file.id.length > 256 || /[\u0000-\u001f\u007f]/.test(file.id) || typeof file.path !== 'string' || !file.path || !Number.isSafeInteger(file.size) || file.size < 0 || file.name !== undefined && typeof file.name !== 'string' || file.mimeType !== undefined && typeof file.mimeType !== 'string') || filePickerIds(value).length !== value.files.length) fail('MEDIA_ERROR', 'Picker returned invalid or duplicate file metadata');
  if (value.files.some(file => file.size > options.maxBytes)) fail('RESOURCE_EXHAUSTED', 'A selected file exceeds maxBytes');
  if (options.extensions && value.files.some(file => {
    const name = file.name;
    if (typeof name !== 'string' || /[\u0000-\u001f\u007f]/.test(name)) return true;
    const extension = /\.([a-z0-9]{1,16})$/i.exec(name)?.[1]?.toLowerCase();
    return !extension || !options.extensions.includes(extension);
  })) fail('MEDIA_ERROR', 'A selected filename does not match the requested suffixes');
  return { source: value.source, files: value.files.map(file => ({ id: file.id, path: file.path, size: file.size, ...(file.name !== undefined ? { name: file.name } : {}), ...(file.mimeType !== undefined ? { mimeType: file.mimeType } : {}) })) };
}
