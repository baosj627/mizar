import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { ManagedImage, ManagedMedia } from './types.ts';

export const videoProcessingOperations = ['getVideoInfo', 'getVideoThumbnail', 'compressVideo'] as const;
export interface VideoInfoOptions { fileId: string; timeout?: number; signal?: AbortSignal }
export interface VideoInfo { width: number; height: number; encodedWidth: number; encodedHeight: number; orientation: 0 | 90 | 180 | 270; duration: number; size: number; mimeType: string; hasAudio: boolean }
export interface VideoThumbnailOptions extends VideoInfoOptions { time?: number; maxWidth?: number; maxHeight?: number; quality?: number }
export interface CompressVideoOptions extends VideoInfoOptions { quality?: 'low' | 'medium'; maxInputBytes?: number }
export interface ManagedVideo extends ManagedMedia { type: 'video'; width: number; height: number; duration: number; mimeType: 'video/mp4'; compressed: true }
export type VideoProcessingInput = Required<Omit<VideoInfoOptions, 'signal'>> & { signal?: AbortSignal; maxInputBytes?: number; time?: number; maxWidth?: number; maxHeight?: number; quality?: number | 'low' | 'medium' };
export interface VideoProcessingPort {
  capabilities(): Record<typeof videoProcessingOperations[number], boolean>;
  prepare?(): Promise<void>;
  getVideoInfo?(input: VideoProcessingInput): Promise<unknown>;
  getVideoThumbnail?(input: VideoProcessingInput): Promise<unknown>;
  compressVideo?(input: VideoProcessingInput): Promise<unknown>;
  releaseFiles?(input: { ids: string[] }): Promise<unknown>;
}
const fail = (code: MizarError['code']) => new MizarError(code, 'Owned video processing did not complete');
export const videoFileId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(value);
function number(value: unknown, low: number, high: number, integer = false): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high && (!integer || Number.isInteger(value)); }
export function snapshotVideoProcessing(operation: typeof videoProcessingOperations[number], input: VideoInfoOptions | VideoThumbnailOptions | CompressVideoOptions): VideoProcessingInput {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['fileId', 'timeout', 'signal', ...(operation === 'getVideoThumbnail' ? ['time', 'maxWidth', 'maxHeight', 'quality'] : operation === 'compressVideo' ? ['quality', 'maxInputBytes'] : [])]); } catch { throw fail('INVALID_ARGUMENT'); }
  if (!videoFileId(raw.fileId) || raw.timeout !== undefined && !number(raw.timeout, 1, 600000, true) || raw.signal !== undefined && (!raw.signal || typeof raw.signal !== 'object' || typeof (raw.signal as AbortSignal).addEventListener !== 'function' || typeof (raw.signal as AbortSignal).removeEventListener !== 'function')) throw fail('INVALID_ARGUMENT');
  const result: VideoProcessingInput = { fileId: raw.fileId, timeout: raw.timeout as number ?? (operation === 'compressVideo' ? 120000 : 30000), signal: raw.signal as AbortSignal | undefined };
  if (operation === 'getVideoThumbnail') {
    const time = raw.time ?? 0, maxWidth = raw.maxWidth ?? 512, maxHeight = raw.maxHeight ?? 512, quality = raw.quality ?? 85;
    if (!number(time, 0, 86400) || !number(maxWidth, 1, 1024, true) || !number(maxHeight, 1, 1024, true) || !number(quality, 1, 100, true)) throw fail('INVALID_ARGUMENT');
    Object.assign(result, { time, maxWidth, maxHeight, quality });
  } else if (operation === 'compressVideo') {
    if (raw.quality !== undefined && !['low', 'medium'].includes(raw.quality as string)) throw fail('INVALID_ARGUMENT');
    result.quality = raw.quality as 'low' | 'medium' ?? 'medium';
    if (raw.maxInputBytes !== undefined) {
      if (!number(raw.maxInputBytes, 1, 100 * 1024 * 1024, true)) throw fail('INVALID_ARGUMENT');
      result.maxInputBytes = raw.maxInputBytes as number;
    }
  }
  return Object.freeze(result);
}
export function validateVideoInfo(value: unknown): VideoInfo {
  let v: Record<string, unknown>; try { v = sandboxFields(value, ['width', 'height', 'encodedWidth', 'encodedHeight', 'orientation', 'duration', 'size', 'mimeType', 'hasAudio']); } catch { throw fail('MEDIA_ERROR'); }
  if (Object.keys(v).length !== 9 || !number(v.width, 1, 8192, true) || !number(v.height, 1, 8192, true) || !number(v.encodedWidth, 1, 8192, true) || !number(v.encodedHeight, 1, 8192, true) || v.encodedWidth * v.encodedHeight > 24000000 || ![0, 90, 180, 270].includes(v.orientation as number) || !number(v.duration, 0.001, 86400) || !number(v.size, 1, 52428800, true) || typeof v.mimeType !== 'string' || !/^video\/[a-z0-9.+-]{1,64}$/.test(v.mimeType) || typeof v.hasAudio !== 'boolean') throw fail('MEDIA_ERROR');
  const swap = v.orientation === 90 || v.orientation === 270;
  if (v.width !== (swap ? v.encodedHeight : v.encodedWidth) || v.height !== (swap ? v.encodedWidth : v.encodedHeight)) throw fail('MEDIA_ERROR');
  return Object.freeze(v) as unknown as VideoInfo;
}
export function validateProcessedVideo(value: unknown, image: boolean): ManagedImage | ManagedVideo {
  let v: Record<string, unknown>; try { v = sandboxFields(value, ['id', 'path', 'name', 'size', 'type', 'mimeType', 'width', 'height', ...(image ? [] : ['duration', 'compressed'])]); } catch { throw fail('MEDIA_ERROR'); }
  if (!videoFileId(v.id) || typeof v.path !== 'string' || !v.path || typeof v.name !== 'string' || !v.name || !number(v.size, 1, image ? 4194304 : 52428800, true) || !number(v.width, 1, image ? 1024 : 8192, true) || !number(v.height, 1, image ? 1024 : 8192, true) || v.type !== (image ? 'image' : 'video') || v.mimeType !== (image ? 'image/jpeg' : 'video/mp4') || !image && (!number(v.duration, 0.001, 600) || v.compressed !== true)) throw fail('MEDIA_ERROR');
  return Object.freeze(v) as unknown as ManagedImage | ManagedVideo;
}
export function createVideoProcessingAPI(port: VideoProcessingPort | undefined, assertActive: () => void) {
  let disposed = false;
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  async function invoke(operation: typeof videoProcessingOperations[number], input: VideoInfoOptions | VideoThumbnailOptions | CompressVideoOptions) {
    active(); const options = snapshotVideoProcessing(operation, input); if (options.signal?.aborted) throw fail('CANCELLED');
    if (!port?.[operation]) throw fail('UNSUPPORTED'); const deadline = Date.now() + options.timeout;
    let timer: ReturnType<typeof setTimeout> | undefined, abort: (() => void) | undefined;
    try { await Promise.race([port.prepare?.() ?? Promise.resolve(), new Promise<void>((_, reject) => { abort = () => reject(fail('CANCELLED')); options.signal?.addEventListener('abort', abort, { once: true }); if (options.signal?.aborted) abort(); timer = setTimeout(() => reject(fail('TIMEOUT')), options.timeout); })]); }
    finally { if (timer) clearTimeout(timer); if (abort) options.signal?.removeEventListener('abort', abort); }
    active(); if (!port.capabilities()[operation]) throw fail('UNSUPPORTED'); if (options.signal?.aborted) throw fail('CANCELLED'); if (Date.now() >= deadline) throw fail('TIMEOUT');
    const value = await port[operation]!({ ...options, timeout: Math.max(1, deadline - Date.now()) });
    try { active(); if (options.signal?.aborted) throw fail('CANCELLED'); return operation === 'getVideoInfo' ? validateVideoInfo(value) : validateProcessedVideo(value, operation === 'getVideoThumbnail'); }
    catch (error) { if (operation !== 'getVideoInfo') { const d = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; if (d && 'value' in d && videoFileId(d.value)) await port.releaseFiles?.({ ids: [d.value] }).catch(() => {}); } throw error; }
  }
  return { getVideoInfo: (input: VideoInfoOptions) => invoke('getVideoInfo', input) as Promise<VideoInfo>, getVideoThumbnail: (input: VideoThumbnailOptions) => invoke('getVideoThumbnail', input) as Promise<ManagedImage>, compressVideo: (input: CompressVideoOptions) => invoke('compressVideo', input) as Promise<ManagedVideo>, dispose() { disposed = true; } };
}
