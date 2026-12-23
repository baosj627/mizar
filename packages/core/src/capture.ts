import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { AdapterCapabilities, CaptureOptions, ChooseMediaOptions, ChooseMediaResult, MizarAdapter, ScanCodeOptions, ScanCodeResult } from './types.ts';

export const barcodeFormats = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e'];
function invalid(message: string): never { throw new MizarError('INVALID_ARGUMENT', message); }
function common(input: CaptureOptions) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Capture options must be an object');
  const timeout = input.timeout ?? 120000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) invalid('timeout must be an integer between 1 and 600000 milliseconds');
  if (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function')) invalid('signal must support cancellation events');
  return { timeout, ...(input.signal ? { signal: input.signal } : {}) };
}
export function chooseMediaOptions(input: ChooseMediaOptions = {}) {
  input = sandboxFields(input, ['count', 'mediaType', 'sourceType', 'maxDuration', 'maxVideoBytes', 'requireMetadata', 'timeout', 'signal', 'crop', 'width']) as ChooseMediaOptions;
  const base = common(input); const count = input.count ?? 1;
  const mediaType = input.mediaType ?? ['image']; const sourceType = input.sourceType ?? ['album'];
  if (!Number.isInteger(count) || count < 1 || count > 9) invalid('count must be an integer between 1 and 9');
  if (!Array.isArray(mediaType) || !mediaType.length || mediaType.some(type => type !== 'image' && type !== 'video')) invalid('Invalid mediaType');
  if (!Array.isArray(sourceType) || !sourceType.length || sourceType.some(type => type !== 'album' && type !== 'camera')) invalid('Invalid sourceType');
  const { maxVideoBytes, requireMetadata } = input;
  if (requireMetadata !== undefined && typeof requireMetadata !== 'boolean') invalid('requireMetadata must be a boolean');
  if (requireMetadata && (count !== 1 || mediaType.length !== 1 || (mediaType[0] === 'video' && maxVideoBytes === undefined))) invalid('读取媒体信息仅支持单张图片或指定 maxVideoBytes 的单个视频');
  if (maxVideoBytes !== undefined && (!Number.isSafeInteger(maxVideoBytes) || maxVideoBytes < 1 || maxVideoBytes > 100 * 1024 * 1024 || count !== 1 || mediaType.length !== 1 || mediaType[0] !== 'video')) invalid('视频预算仅用于单个视频，最大 100 MiB');
  const cameraVideo = sourceType.includes('camera') && mediaType.includes('video');
  const maxDuration = cameraVideo ? input.maxDuration ?? 10 : undefined;
  if (input.maxDuration !== undefined && (!cameraVideo || typeof input.maxDuration !== 'number') || maxDuration !== undefined && (!Number.isInteger(maxDuration) || maxDuration < 3 || maxDuration > 60)) invalid('maxDuration requires camera video and must be an integer between 3 and 60 seconds');
  if (input.width !== undefined && (!Number.isInteger(input.width) || input.width < 1 || input.width > 8192)) invalid('width must be integer pixels between 1 and 8192');
  let crop: { aspectRatio: number; format?: 'jpeg' | 'png' } | undefined;
  if (input.crop !== undefined) {
    const value = sandboxFields(input.crop, ['aspectRatio', 'format']);
    const aspectRatio = value.aspectRatio === undefined ? 1 : value.aspectRatio;
    if (typeof aspectRatio !== 'number' || !Number.isFinite(aspectRatio) || aspectRatio < 1 / 8192 || aspectRatio > 8192) invalid('crop.aspectRatio must be a bounded positive width/height ratio');
    const format = value.format;
    if (format !== undefined && format !== 'jpeg' && format !== 'png') invalid('crop.format 必须为 jpeg 或 png');
    crop = { aspectRatio, ...(format === undefined ? {} : { format }) };
  }
  if ((crop || input.width !== undefined) && (count !== 1 || mediaType.length !== 1 || mediaType[0] !== 'image')) invalid('Image crop/width requires count=1 and image-only mediaType');
  return { ...base, ...(requireMetadata ? { requireMetadata } : {}), ...(maxVideoBytes === undefined ? {} : {maxVideoBytes}), count, mediaType: [...new Set(mediaType)], sourceType: [...new Set(sourceType)], ...(maxDuration === undefined ? {} : { maxDuration }), ...(crop ? { crop } : {}), ...(input.width === undefined ? {} : { width: input.width }) };
}
export function scanCodeOptions(input: ScanCodeOptions = {}) {
  const base = common(input); const scanType = input.scanType ?? ['qrCode', 'barCode'];
  if (!Array.isArray(scanType) || !scanType.length || scanType.some(type => type !== 'qrCode' && type !== 'barCode')) invalid('scanType must contain qrCode or barCode');
  if (input.onlyFromCamera !== undefined && typeof input.onlyFromCamera !== 'boolean') invalid('onlyFromCamera must be a boolean');
  return { ...base, scanType: [...new Set(scanType)], onlyFromCamera: input.onlyFromCamera ?? false };
}
export function scanCodeResult(value: unknown, options: ScanCodeOptions): ScanCodeResult {
  const result = value as ScanCodeResult;
  if (!result || typeof result.result !== 'string' || !result.result.length || result.result.length > 65536 || typeof result.format !== 'string'
    || (result.scanType !== 'qrCode' && result.scanType !== 'barCode') || !options.scanType?.includes(result.scanType)
    || (result.scanType === 'qrCode' ? result.format !== 'qr_code' : !barcodeFormats.includes(result.format))) {
    throw new MizarError('MEDIA_ERROR', 'Scanner returned invalid or unrequested code data');
  }
  return { result: result.result, scanType: result.scanType, format: result.format };
}
export function chooseMediaResult(value: unknown, options: ChooseMediaOptions): ChooseMediaResult {
  const result = value as ChooseMediaResult;
  if (!result || !Array.isArray(result.files) || !result.files.length || result.files.length > options.count!
    || result.files.some(file => !file || typeof file.id !== 'string' || !file.id || typeof file.path !== 'string' || !file.path || !options.mediaType?.includes(file.type) || !Number.isSafeInteger(file.size) || file.size < 0
      || file.duration !== undefined && (typeof file.duration !== 'number' || !Number.isFinite(file.duration) || file.duration <= 0)
      || [file.width, file.height].some(value => value !== undefined && (!Number.isSafeInteger(value) || value <= 0))
      || file.hasAudio !== undefined && file.hasAudio !== null && typeof file.hasAudio !== 'boolean')
    || new Set(result.files.map(file => file.id)).size !== result.files.length) throw new MizarError('MEDIA_ERROR', 'Picker returned invalid media data');
  if (options.maxVideoBytes !== undefined && result.files.some(file => file.size <= 0 || file.size > options.maxVideoBytes!)) throw new MizarError('RESOURCE_EXHAUSTED', '录像大小超出本次预算');
  return { files: result.files.map(file => ({ ...file })) };
}
export function mediaIds(value: unknown): string[] {
  const files = (value as ChooseMediaResult)?.files;
  return Array.isArray(files) ? files.flatMap(file => typeof file?.id === 'string' && file.id ? [file.id] : []) : [];
}
export function createCaptureAPI(adapter: MizarAdapter | undefined, readCapabilities: () => AdapterCapabilities | undefined = () => adapter?.getCapabilities?.()) {
  let disposed = false; const cancels = new Set<() => void>();
  const release = (value: unknown) => { const ids = mediaIds(value); if (ids.length) { try { Promise.resolve(adapter?.releaseMedia?.({ ids })).catch(() => {}); } catch { /* Preserve the capture error. Native destroy also owns cleanup. */ } } };
  function run<T>(operation: 'chooseMedia' | 'scanCode', options: ReturnType<typeof chooseMediaOptions> | ReturnType<typeof scanCodeOptions>, validate: (value: unknown) => T): Promise<T> {
    if (disposed || options.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Capture was cancelled'));
    if (!adapter?.[operation]) return Promise.reject(new MizarError('UNSUPPORTED', `${operation} is unavailable`));
    const controller = createCancellationController();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); controller.abort(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Capture was cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Capture timed out')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      Promise.resolve().then(() => settled ? undefined : (adapter[operation] as (options: CaptureOptions) => Promise<unknown>)({ ...options, signal: controller.signal })).then(value => {
        if (settled) { if (operation === 'chooseMedia') release(value); return; }
        try { const result = validate(value); settled = true; cleanup(); resolve(result); }
        catch (error) { if (operation === 'chooseMedia') release(value); fail(normalizeMizarError(error, 'MEDIA_ERROR', operation)); }
      }, error => fail(normalizeMizarError(error, 'MEDIA_ERROR', operation)));
    });
  }
  return {
    getCapabilities() {
      if (disposed) throw new MizarError('CANCELLED', 'Capture runtime was disposed');
      const caps = readCapabilities();
      return { photo: typeof adapter?.chooseMedia === 'function' && caps?.capture?.photo === true,
        video: typeof adapter?.chooseMedia === 'function' && caps?.capture?.video === true,
        scan: typeof adapter?.scanCode === 'function' && caps?.operations?.scanCode === true,
        embeddedPreview: typeof adapter?.createCameraView === 'function' && caps?.capture?.embeddedPreview === true };
    },
    chooseMedia(input?: ChooseMediaOptions) { const options = chooseMediaOptions(input); return run('chooseMedia', options, value => chooseMediaResult(value, options)); },
    scanCode(input?: ScanCodeOptions) { const options = scanCodeOptions(input); return run('scanCode', options, value => scanCodeResult(value, options)); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
