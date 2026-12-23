import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { snapshotWriteImagePixelWaitOptions, snapshotWriteImagePixels } from './image-pixel-contract.ts';
import type { ImagePixelData, ImagePixelRect, ReadImagePixelsOptions, WriteImagePixelsOptions, ImagePixelsWriteInput } from './image-pixel-contract.ts';
import type { ComposeImageOptions, ManagedImage } from './types.ts';
import type { ImageCompositionCapabilities } from './image-composition-features.ts';
import type { createCancellationController } from './cancellation.ts';
const IMAGE_PIXEL_BYTES = 2097152;
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded offscreen drawing command');
const fields = (input: unknown, keys: string[]) => { try { return sandboxFields(input, keys); } catch { throw invalid(); } };
export interface CanvasReadPixelsOptions { rect?: ImagePixelRect; timeout?: number; signal?: AbortSignal }
/** Packed or padded straight RGBA8. x/y use untransformed Canvas pixel coordinates. */
export interface CanvasWritePixelsOptions extends WriteImagePixelsOptions { x?: number; y?: number }
export interface CanvasPixelReaderPorts {
  composeImage(input: ComposeImageOptions): Promise<ManagedImage>; releaseFiles(input: { ids: string[] }): Promise<void>;
  getImageCompositionCapabilities?(): Promise<ImageCompositionCapabilities>;
  getImagePixelCapabilities?(): Promise<unknown>; readImagePixels?(input: ReadImagePixelsOptions): Promise<ImagePixelData>;
  writeImagePixels?(input: WriteImagePixelsOptions): Promise<ManagedImage>;
}
export interface CanvasPixelReaderSource {
  width: number; height: number; ports: CanvasPixelReaderPorts;
  registry: { owned: Set<string>; paths: Map<string, string> };
  mutable(): void; assertActive(): void; snapshot(timeout: number): ComposeImageOptions;
  begin(controller: ReturnType<typeof createCancellationController>): void;
  finish(controller: ReturnType<typeof createCancellationController>): void;
  clearCancellation(controller: ReturnType<typeof createCancellationController>): void;
}
export interface CanvasPixelReader { confirmed(): boolean; readPixels(options?: CanvasReadPixelsOptions): Promise<ImagePixelData> }
export interface CanvasPixelWriterSource extends CanvasPixelReaderSource {
  /** The old drawing is replaced only at this synchronous, active-owner commit. */
  replaceDrawing(): void;
  /** An old raster already retired during a failed commit cannot be rolled back. */
  retireDrawing(): void;
}
export interface CanvasPixelWriter {
  confirmed(): boolean;
  base(): ManagedImage | undefined;
  writePixels(options: CanvasWritePixelsOptions): Promise<void>;
  clear(): void;
  dispose(): void;
}
export function snapshotCanvasWritePixelWaitOptions(input: unknown, width: number, height: number) {
  if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw invalid();
  const raw = fields(input, ['x', 'y', 'data', 'width', 'height', 'rowStride', 'timeout', 'signal']);
  const x = raw.x === undefined ? 0 : raw.x, y = raw.y === undefined ? 0 : raw.y;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || Number(x) < 0 || Number(y) < 0 || !Number.isSafeInteger(raw.width) || !Number.isSafeInteger(raw.height) || Number(x) + Number(raw.width) > width || Number(y) + Number(raw.height) > height) throw invalid();
  // Reuse the canonical image-pixel shape, detached-buffer, padding, signal and
  // waiting rules. Unsupported targets do not read or clone caller pixels.
  const pixels = { data: raw.data, width: raw.width, height: raw.height, ...(raw.rowStride === undefined ? {} : { rowStride: raw.rowStride }), ...(raw.timeout === undefined ? {} : { timeout: raw.timeout }), ...(raw.signal === undefined ? {} : { signal: raw.signal }) };
  const wait = snapshotWriteImagePixelWaitOptions(pixels);
  snapshotCanvasReadPixelOptions({ timeout: wait.timeout, ...(wait.signal ? { signal: wait.signal } : {}) }, width, height);
  return { raw: pixels, x: Number(x), y: Number(y), width: Number(raw.width), height: Number(raw.height), ...wait };
}
export function snapshotCanvasWritePixelOptions(input: unknown, width: number, height: number): ImagePixelsWriteInput & { x: number; y: number } {
  const shape = snapshotCanvasWritePixelWaitOptions(input, width, height);
  return Object.freeze({ ...snapshotWriteImagePixels(shape.raw), x: shape.x, y: shape.y });
}
export function snapshotCanvasReadPixelOptions(input: unknown, width: number, height: number): CanvasReadPixelsOptions & { timeout: number; rect: ImagePixelRect } {
  if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw invalid();
  const raw = fields(input, ['rect', 'timeout', 'signal']), timeout = raw.timeout === undefined ? 30000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000) throw invalid();
  const area = raw.rect === undefined ? { x: 0, y: 0, width, height } : fields(raw.rect, ['x', 'y', 'width', 'height']);
  if (Object.keys(area).length !== 4 || !['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(area[key])) || Number(area.x) < 0 || Number(area.y) < 0 || Number(area.width) < 1 || Number(area.height) < 1 || Number(area.x) + Number(area.width) > width || Number(area.y) + Number(area.height) > height) throw invalid();
  if (width * height * 4 > IMAGE_PIXEL_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'The complete Canvas source must fit the original 2 MiB decoded pixel budget');
  const signal = raw.signal as AbortSignal | undefined;
  try { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw invalid(); } catch { throw invalid(); }
  const rect = Object.freeze({ x: Number(area.x), y: Number(area.y), width: Number(area.width), height: Number(area.height) });
  return Object.freeze({ rect, timeout: Number(timeout), ...(signal === undefined ? {} : { signal }) });
}
