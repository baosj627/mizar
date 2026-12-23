import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size, sandboxEncodeBytes, sandboxDecodeBytes } from './sandbox-files.mjs';
import { imageResult } from './image-processing.ts';
import type { ManagedImage, MizarErrorCode } from './types.ts';

export const IMAGE_PIXEL_BYTES = 2097152;
export const IMAGE_PIXEL_ENCODED_BYTES = 4194304;
export type ImagePixelSource = 'android-bitmap' | 'ios-coregraphics' | 'harmony-pixelmap';
export interface ImagePixelRect { x: number; y: number; width: number; height: number }
export interface ReadImagePixelsOptions { fileId: string; rect?: ImagePixelRect; timeout?: number; signal?: AbortSignal }
export interface WriteImagePixelsOptions { data: ArrayBuffer; width: number; height: number; rowStride?: number; timeout?: number; signal?: AbortSignal }
export interface ImagePixelData {
  data: ArrayBuffer; width: number; height: number; rowStride: number;
  pixelFormat: 'rgba8'; alphaMode: 'straight'; colorSpace: 'srgb'; origin: 'top-left'; source: ImagePixelSource;
}
export interface ImagePixelCapabilities {
  available: boolean; read: boolean; write: boolean; supportedFormats: ('png' | 'jpeg')[];
  maxBytes: 2097152; maxEncodedBytes: 4194304; maxSourcePixels: 524288; maxEdge: 4096; maxWorkingBytes: 16777216;
  pixelFormat: 'rgba8'; alphaMode: 'straight'; colorSpace: 'srgb'; origin: 'top-left'; source: ImagePixelSource;
}
export interface ImagePixelsAPI {
  getImagePixelCapabilities(): Promise<ImagePixelCapabilities>;
  readImagePixels(options: ReadImagePixelsOptions): Promise<ImagePixelData>;
  writeImagePixels(options: WriteImagePixelsOptions): Promise<ManagedImage>;
}
export type ImagePixelsReadInput = ReadImagePixelsOptions & { timeout: number };
export type ImagePixelsWriteInput = WriteImagePixelsOptions & { rowStride: number; timeout: number };
export interface ImagePixelsPort {
  getImagePixelCapabilities?(): Promise<unknown>;
  readImagePixels?(options: ImagePixelsReadInput): Promise<unknown>;
  writeImagePixels?(options: ImagePixelsWriteInput): Promise<unknown>;
  releaseFiles?(input: { ids: string[] }): Promise<unknown>;
}
export const imagePixelsOperations = ['getImagePixelCapabilities', 'readImagePixels', 'writeImagePixels'] as const;
export type ImagePixelsRunner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const invalid = (message = 'Invalid bounded owned RGBA pixels') => new MizarError('INVALID_ARGUMENT', message);
export const imagePixelInvalid = invalid;
function fields(input: unknown, allowed: string[], output = false) {
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; return sandboxFields(input, allowed); }
  catch { throw new MizarError(output ? 'MEDIA_ERROR' : 'INVALID_ARGUMENT', 'Invalid pixel fields'); }
}
function integer(input: unknown, low: number, high: number): number { if (!Number.isSafeInteger(input) || Number(input) < low || Number(input) > high) throw invalid(); return input as number; }
export function imagePixelFileId(input: unknown): string | undefined {
  try { if (typeof input === 'string' && input && sandboxUtf8Size(input) <= 256 && !/[\u0000-\u001f\u007f]/.test(input)) return input; } catch {} return undefined;
}
function waitOptions(raw: Record<string, unknown>) {
  const timeout = raw.timeout === undefined ? 30000 : integer(raw.timeout, 1, 120000), signal = raw.signal as AbortSignal | undefined;
  try { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw invalid('Pixels signal must be an AbortSignal'); } catch { throw invalid('Pixels signal must be an AbortSignal'); }
  return { timeout, ...(signal === undefined ? {} : { signal }) };
}
export function snapshotReadImagePixels(input: unknown): ImagePixelsReadInput {
  const raw = fields(input, ['fileId', 'rect', 'timeout', 'signal']), fileId = imagePixelFileId(raw.fileId);
  if (!fileId) throw invalid('Pixel reads require a live owned fileId');
  let rect: ImagePixelRect | undefined;
  if (raw.rect !== undefined) {
    const area = fields(raw.rect, ['x', 'y', 'width', 'height']);
    if (Object.keys(area).length !== 4) throw invalid();
    rect = { x: integer(area.x, 0, 4095), y: integer(area.y, 0, 4095), width: integer(area.width, 1, 4096), height: integer(area.height, 1, 4096) };
    if (rect.x + rect.width > 4096 || rect.y + rect.height > 4096 || rect.width * rect.height > 524288) throw invalid('Pixel rectangle exceeds the decoded RGBA budget');
    Object.freeze(rect);
  }
  return Object.freeze({ fileId, ...waitOptions(raw), ...(rect ? { rect } : {}) });
}
/** Snapshots before interception/awaiting. Padding and invisible RGB are not transported. */
function writeShape(input: unknown) {
  const raw = fields(input, ['data', 'width', 'height', 'rowStride', 'timeout', 'signal']);
  const width = integer(raw.width, 1, 4096), height = integer(raw.height, 1, 4096), stride = raw.rowStride === undefined ? width * 4 : integer(raw.rowStride, width * 4, IMAGE_PIXEL_BYTES);
  if (stride % 4 || stride * height > IMAGE_PIXEL_BYTES || width * height > 524288 || !(raw.data instanceof ArrayBuffer)) throw invalid('RGBA input/stride exceeds 2 MiB');
  let source: Uint8Array; try { source = new Uint8Array(raw.data); } catch { throw invalid('RGBA input is detached'); }
  if (source.byteLength !== stride * height) throw invalid('RGBA bytes must exactly cover the declared stride and height');
  return { raw, width, height, stride, source };
}
/** Unsupported targets validate the same input shape and waiting contract;
 * they neither clone/normalize/read pixel bytes nor retain caller buffers.
 */
export function snapshotWriteImagePixelWaitOptions(input: unknown): { timeout: number; signal?: AbortSignal } {
  const shape = writeShape(input); return Object.freeze(waitOptions(shape.raw));
}
export function snapshotWriteImagePixels(input: unknown): ImagePixelsWriteInput {
  const { raw, width, height, stride, source } = writeShape(input);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) { data.set(source.subarray(y * stride, y * stride + width * 4), y * width * 4); }
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) { data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; }
  return Object.freeze({ width, height, rowStride: width * 4, data: data.buffer, ...waitOptions(raw) });
}
export function validateImagePixelCapabilities(input: unknown): ImagePixelCapabilities {
  const raw = fields(input, ['available', 'read', 'write', 'supportedFormats', 'maxBytes', 'maxEncodedBytes', 'maxSourcePixels', 'maxEdge', 'maxWorkingBytes', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source'], true);
  if (typeof raw.available !== 'boolean' || typeof raw.read !== 'boolean' || typeof raw.write !== 'boolean' || raw.available !== (raw.read || raw.write)
      || raw.maxBytes !== IMAGE_PIXEL_BYTES || raw.maxEncodedBytes !== IMAGE_PIXEL_ENCODED_BYTES || raw.maxSourcePixels !== 524288 || raw.maxEdge !== 4096 || raw.maxWorkingBytes !== 16777216
      || raw.pixelFormat !== 'rgba8' || raw.alphaMode !== 'straight' || raw.colorSpace !== 'srgb' || raw.origin !== 'top-left'
      || !Array.isArray(raw.supportedFormats) || raw.supportedFormats.length !== (raw.read ? 2 : 0)) throw new MizarError('SYSTEM_ERROR', 'Pixel backend did not declare its actual format and memory bounds');
  const supportedFormats: ('png' | 'jpeg')[] = [];
  for (let i = 0; i < raw.supportedFormats.length; i++) { const d = Object.getOwnPropertyDescriptor(raw.supportedFormats, String(i)); if (!d || !('value' in d) || !['png', 'jpeg'].includes(d.value) || supportedFormats.includes(d.value)) throw new MizarError('SYSTEM_ERROR', 'Invalid real pixel image formats'); supportedFormats.push(d.value); }
  return { available: raw.available, read: raw.read, write: raw.write, supportedFormats, maxBytes: IMAGE_PIXEL_BYTES, maxEncodedBytes: IMAGE_PIXEL_ENCODED_BYTES, maxSourcePixels: 524288, maxEdge: 4096, maxWorkingBytes: 16777216, pixelFormat: 'rgba8', alphaMode: 'straight', colorSpace: 'srgb', origin: 'top-left', source: pixelSource(raw.source) };
}
function pixelSource(input: unknown): ImagePixelSource { if (typeof input !== 'string' || !['android-bitmap', 'ios-coregraphics', 'harmony-pixelmap'].includes(input)) throw new MizarError('MEDIA_ERROR', 'Pixel result did not come from a declared native image backend'); return input as ImagePixelSource; }
export function validateReadImagePixels(input: unknown, rect?: ImagePixelRect): ImagePixelData {
  const raw = fields(input, ['data', 'encoding', 'size', 'width', 'height', 'rowStride', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source'], true);
  let width: number, height: number, data: ArrayBuffer;
  try { width = integer(raw.width, 1, 4096); height = integer(raw.height, 1, 4096); if (width * height > 524288 || raw.rowStride !== width * 4 || raw.size !== width * height * 4 || rect && (rect.width !== width || rect.height !== height) || raw.encoding !== 'base64' || typeof raw.data !== 'string') throw 0; data = sandboxDecodeBytes(raw.data); if (data.byteLength !== raw.size) throw 0; }
  catch { throw new MizarError('MEDIA_ERROR', 'Pixel callback has invalid bounded geometry or bytes'); }
  if (raw.pixelFormat !== 'rgba8' || raw.alphaMode !== 'straight' || raw.colorSpace !== 'srgb' || raw.origin !== 'top-left') throw new MizarError('MEDIA_ERROR', 'Pixel callback must be top-left straight RGBA8 sRGB');
  const bytes = new Uint8Array(data); for (let i = 0; i < bytes.length; i += 4) if (bytes[i + 3] === 0 && (bytes[i] || bytes[i + 1] || bytes[i + 2])) throw new MizarError('MEDIA_ERROR', 'Native transparent RGB was not canonicalized');
  return { data, width, height, rowStride: width * 4, pixelFormat: 'rgba8', alphaMode: 'straight', colorSpace: 'srgb', origin: 'top-left', source: pixelSource(raw.source) };
}
export function validateWriteImagePixels(input: unknown, width: number, height: number): ManagedImage {
  const raw = fields(input, ['id', 'path', 'size', 'name', 'type', 'mimeType', 'width', 'height'], true);
  if (!imagePixelFileId(raw.id) || typeof raw.path !== 'string' || sandboxUtf8Size(raw.path) > 8192 || /[\u0000-\u001f\u007f]/.test(raw.path) || raw.name !== undefined && (typeof raw.name !== 'string' || sandboxUtf8Size(raw.name) > 255 || /[\u0000-\u001f\u007f]/.test(raw.name))) throw new MizarError('MEDIA_ERROR', 'Pixel export returned invalid owned-file metadata');
  const value = imageResult('compressImage', raw) as ManagedImage;
  if (value.mimeType !== 'image/png' || value.width !== width || value.height !== height || value.size > IMAGE_PIXEL_ENCODED_BYTES) throw new MizarError('MEDIA_ERROR', 'Actual pixel export must be a bounded matching PNG');
  return value;
}
export function imagePixelBytesBase64(input: ImagePixelsWriteInput): string { return sandboxEncodeBytes(input.data); }
