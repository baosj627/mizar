import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import { chooseMediaOptions, chooseMediaResult, scanCodeOptions, scanCodeResult } from '../../core/src/capture.ts';
import type { ChooseMediaOptions, ChooseMediaResult, ManagedMedia, ScanCodeOptions, ScanCodeResult } from '../../core/src/types.ts';
import type { TaroRuntime } from './taro.ts';
import { beginTaroPickerLifecycle } from './taro-picker-lifecycle.ts';
import { authorizationError } from './taro-authorization-error.ts';
import { isAlipayRuntime } from './taro-platform.ts';

export const taroCaptureSessions = new WeakMap<object, object>();
const sessions = taroCaptureSessions;
const formats: Record<string, string> = { QR_CODE: 'qr_code', CODE_128: 'code_128', CODE_39: 'code_39', CODE_93: 'code_93', CODABAR: 'codabar', EAN_13: 'ean_13', EAN_8: 'ean_8', ITF: 'itf', UPC_A: 'upc_a', UPC_E: 'upc_e' };
export function createTaroCapture(taro: TaroRuntime, registry: { register(file: Omit<ManagedMedia, 'id'>, check: () => void): Promise<ManagedMedia>; discard(paths: string[]): Promise<void>; release(ids: string[]): Promise<void> }) {
  let disposed = false; const cancels = new Set<() => void>();
  const failure = (error: unknown) => {
    if (error instanceof MizarError) return error;
    const message = String((error as { errMsg?: string; errorMessage?: string })?.errMsg ?? (error as { errorMessage?: string })?.errorMessage ?? error);
    return new MizarError(authorizationError(message) ?? (/not support|not implemented/i.test(message) ? 'UNSUPPORTED' : 'MEDIA_ERROR'), message);
  };
  async function run(input: ChooseMediaOptions | ScanCodeOptions | undefined, scan: boolean) {
    const options = scan ? scanCodeOptions(input as ScanCodeOptions) : chooseMediaOptions(input as ChooseMediaOptions);
    const media = options as ChooseMediaOptions;
    const alipay = isAlipayRuntime(taro);
    if (scan && alipay && !(options as ScanCodeOptions).scanType?.includes('qrCode')) throw new MizarError('UNSUPPORTED', 'Alipay scanning currently supports QR codes only');
    const cameraVideo = !scan && media.sourceType?.length === 1 && media.sourceType[0] === 'camera'
      && media.mediaType?.length === 1 && media.mediaType[0] === 'video';
    if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Capture was cancelled');
    if (!(scan ? taro.scanCode : taro.chooseMedia)) throw new MizarError('UNSUPPORTED', 'This mini-program runtime does not implement capture');
    if (cameraVideo && taro.canIUse?.('chooseMedia') !== true) throw new MizarError('UNSUPPORTED', 'This mini-program runtime does not declare camera video capture');
    if (sessions.has(taro)) throw new MizarError('RESOURCE_EXHAUSTED', 'A media picker or scanner is already open');
    const token = {}; sessions.set(taro, token);
    const deadline = Date.now() + options.timeout;
    return new Promise<ChooseMediaResult | ScanCodeResult>((resolve, reject) => {
      let settled = false;
      let lifecycle: ReturnType<typeof beginTaroPickerLifecycle>;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); const cause = failure(error); lifecycle?.cancel(cause); reject(cause); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Capture was cancelled; the mini-program system UI must be closed by the user'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Capture timed out; the mini-program system UI must be closed by the user')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); sessions.delete(taro); return; }
      const { signal: _signal, timeout: _timeout, maxVideoBytes: _budget, ...params } = options as typeof options & {maxVideoBytes?:number};
      const releaseSession = () => { if (sessions.get(taro) === token) sessions.delete(taro); lifecycle?.finish(); };
      // wx.scanCode/chooseMedia expose no abort task. Keep the shared lock until
      // their actual callback, even after logical timeout/cancellation.
      const work = async () => {
        if (settled || disposed) return undefined;
        if (scan) {
          const value = await taro.scanCode!((alipay ? { ...params, scanType: ['qrCode'] } : params) as Parameters<NonNullable<TaroRuntime['scanCode']>>[0]);
          // Taro 4.3 maps my.scan code -> result but does not add scanType.
          // The requested native type is QR-only, so never invent a barcode format.
          if (alipay) return scanCodeResult({ result: value.result, format: 'qr_code', scanType: 'qrCode' }, options as ScanCodeOptions);
          const format = formats[value.scanType];
          return scanCodeResult({ result: value.result, format, scanType: format === 'qr_code' ? 'qrCode' : 'barCode' }, options as ScanCodeOptions);
        }
        lifecycle = beginTaroPickerLifecycle(taro, token, () => sessions.get(taro) === token, deadline, options.signal);
        const value = await taro.chooseMedia!(params as Parameters<NonNullable<TaroRuntime['chooseMedia']>>[0]);
        const files: ManagedMedia[] = [];
        const paths = Array.isArray(value.tempFiles) ? value.tempFiles.flatMap(file => typeof file?.tempFilePath === 'string' && file.tempFilePath ? [file.tempFilePath] : []) : [];
        try {
          if (settled || disposed) { await registry.discard(paths); return undefined; }
          await lifecycle?.waitForReturn();
          if (settled || disposed) { await registry.discard(paths); return undefined; }
          if (!Array.isArray(value.tempFiles) || value.tempFiles.some(file => !file || typeof file.tempFilePath !== 'string' || !file.tempFilePath || !Number.isFinite(file.size) || file.size < 0 || !['image', 'video'].includes(file.fileType || value.type))) throw new MizarError('MEDIA_ERROR', 'Picker returned invalid media metadata');
          const selected = chooseMediaResult({ files: value.tempFiles.map((file, index) => ({ id: `pending-${index}`, path: file.tempFilePath, size: file.size, type: (file.fileType || value.type) as 'image' | 'video',
            ...((file.fileType || value.type) === 'video' ? { ...(file.duration === undefined ? {} : { duration: file.duration }), ...(file.width === undefined ? {} : { width: file.width }), ...(file.height === undefined ? {} : { height: file.height }) } : {}) })) }, options as ChooseMediaOptions);
          if (cameraVideo && selected.files.some(file => file.size <= 0 || file.size > (media.maxVideoBytes ?? 50 * 1024 * 1024))) throw new MizarError('RESOURCE_EXHAUSTED', 'Camera video exceeds its byte budget');
          if (cameraVideo && selected.files.some(file => file.duration !== undefined && file.duration > media.maxDuration! + 1
            || file.width !== undefined && file.width > 8192 || file.height !== undefined && file.height > 8192
            || file.width !== undefined && file.height !== undefined && file.width > 24000000 / file.height)) throw new MizarError('RESOURCE_EXHAUSTED', 'Camera video metadata exceeds the capture budget');
          const check = () => { if (settled || disposed) throw new MizarError('CANCELLED', 'Media ownership copy was cancelled'); };
          for (const file of selected.files) {
            check(); const owned = await registry.register(file, check); files.push(owned);
            if (cameraVideo && (owned.size <= 0 || owned.size > (media.maxVideoBytes ?? 50 * 1024 * 1024))) throw new MizarError('RESOURCE_EXHAUSTED', 'Owned camera video exceeds its byte budget');
          }
          return chooseMediaResult({ files }, options as ChooseMediaOptions);
        } catch (error) {
          await registry.release(files.map(file => file.id)).catch(() => {});
          await registry.discard(paths).catch(() => {});
          // The user already picked the file. A sandbox copy failure is not
          // evidence of an album/camera authorization denial.
          if (failure(error).code === 'PERMISSION_DENIED') throw new MizarError('MEDIA_ERROR', 'Could not import the selected media');
          throw error;
        }
      };
      Promise.resolve().then(work).then(value => {
        releaseSession();
        if (settled) { if (!scan && value) void registry.release((value as ChooseMediaResult).files.map(file => file.id)).catch(() => {}); return; }
        settled = true; cleanup(); resolve(value as ChooseMediaResult | ScanCodeResult);
      }, async error => {
        const cause = failure(error);
        if (!settled && cause.code === 'PERMISSION_DENIED') await lifecycle?.waitForReturn();
        fail(cause); releaseSession();
      }).catch(error => { fail(normalizeMizarError(error, 'MEDIA_ERROR', scan ? 'scanCode' : 'chooseMedia')); releaseSession(); });
    });
  }
  return {
    chooseMedia: (options?: ChooseMediaOptions) => run(options, false) as Promise<ChooseMediaResult>,
    scanCode: (options?: ScanCodeOptions) => run(options, true) as Promise<ScanCodeResult>,
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
