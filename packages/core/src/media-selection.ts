import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { chooseMediaOptions } from './capture.ts';
import { imageResult } from './image-processing.ts';
import { actionSheetResult } from './interaction.ts';
import type { createCaptureAPI } from './capture.ts';
import type { createImageProcessingAPI } from './image-processing.ts';
import type { MapContextOwner } from './map-context.ts';
import type { ChooseMediaOptions, ChooseMediaResult, ManagedImage, MediaCropPresentationOptions, MizarAdapter, OverlayProvider } from './types.ts';

/** Selection, optional presentation and encoding form one caller-owned operation. */
export function createMediaSelectionAPI(options: {
  adapter?: MizarAdapter;
  capture: ReturnType<typeof createCaptureAPI>;
  images: ReturnType<typeof createImageProcessingAPI>;
  overlay?: OverlayProvider;
  owner?: () => MapContextOwner | undefined;
}) {
  const { adapter, capture, images, overlay } = options;
  const stops = new Set<() => void>(), orphaned = new Set<string>();
  let disposed = false, busy = false;
  const cancelled = () => new MizarError('CANCELLED', '媒体选择已取消');
  async function release(ids: Iterable<string>) {
    let failure: unknown;
    // One malformed presentation receipt must not prevent releasing the
    // legitimate selected source in the same cleanup pass.
    for (const id of new Set(ids)) {
      try {
        if (adapter?.releaseFiles) await adapter.releaseFiles({ ids: [id] });
        else if (adapter?.releaseMedia) await adapter.releaseMedia({ ids: [id] });
        else throw new MizarError('UNSUPPORTED', 'Managed image cleanup is unavailable');
        orphaned.delete(id);
      } catch (cause) { orphaned.add(id); failure ??= cause; }
    }
    if (failure) throw failure;
  }
  function capabilities(crop: boolean) {
    if (!adapter?.getImageInfo || !adapter.compressImage || !adapter.releaseFiles && !adapter.releaseMedia
      || crop && (!adapter.cropImage || !overlay?.showMediaCrop)) {
      throw new MizarError('UNSUPPORTED', 'This runtime cannot complete image selection with the requested processing');
    }
  }
  function chooseMedia(input?: ChooseMediaOptions, owner = options.owner?.()): Promise<ChooseMediaResult> {
    const normalized = chooseMediaOptions(input);
    if (disposed) return Promise.reject(cancelled());
    if (busy) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', '已有媒体选择流程正在进行'));
    const { crop, width, requireMetadata, ...picker } = normalized;
    const processing = !!crop || width !== undefined;
    // 非安全 H5 等环境不能直拍。只有调用方也允许相册时，才改走系统选图。
    if (adapter?.target === 'web' && picker.sourceType.length > 1
      && picker.mediaType.length === 1 && picker.mediaType[0] === 'image') {
      const caps = adapter.getCapabilities?.();
      if (caps?.operations?.chooseMedia && caps.capture?.photo === false) picker.sourceType = ['album'];
    }
    const selectSource = picker.sourceType.length > 1;
    const selectCameraMedia = picker.sourceType.includes('camera') && picker.mediaType.length > 1;
    const { maxDuration, ...basePicker } = picker;
    // count 是选择上限；现拍只产生一个文件，录像参数不能进入相册或拍照入口。
    const captureOptions = (source: 'album' | 'camera', mediaType = picker.mediaType) => ({
      ...basePicker, count: source === 'camera' ? 1 : picker.count, sourceType: [source], mediaType,
      ...(source === 'camera' && mediaType.length === 1 && mediaType[0] === 'video' ? { maxDuration } : {}),
    });
    const direct = !requireMetadata && !processing && !selectSource && !selectCameraMedia;
    if (direct && !owner) return capture.chooseMedia(captureOptions(picker.sourceType[0]));
    if (processing) capabilities(!!crop);
    if (requireMetadata && (!adapter?.releaseFiles && !adapter?.releaseMedia || picker.mediaType[0] === 'image' && !adapter?.getImageInfo)) {
      throw new MizarError('UNSUPPORTED', '当前环境无法读取并回收所选媒体');
    }
    if ((selectSource || selectCameraMedia) && !overlay?.showActionSheet) throw new MizarError('UNSUPPORTED', '当前环境不支持媒体来源选择');
    if (normalized.signal?.aborted) return Promise.reject(cancelled());
    const controller = createCancellationController(), owned = new Set<string>();
    const deadline = Date.now() + normalized.timeout;
    let rejectWaiting!: (error: MizarError) => void, reason: MizarError | undefined, finished = false;
    let stopOwner: (() => void) | undefined;
    const waiting = new Promise<never>((_, reject) => { rejectWaiting = reject; });
    const cancel = (error = cancelled()) => {
      if (finished || reason) return;
      reason = error; controller.abort(error); rejectWaiting(error);
    };
    const aborted = () => cancel();
    const guard = () => {
      if (disposed || controller.signal.aborted || owner && !owner.active()) throw reason ?? cancelled();
      if (Date.now() >= deadline) throw new MizarError('TIMEOUT', '媒体选择超时');
    };
    const remaining = () => { guard(); return Math.max(1, deadline - Date.now()); };
    // A third-party presentation port cannot strand files after ignoring an
    // abort: its late result is released through this captured adapter only.
    function present(presentation: MediaCropPresentationOptions): Promise<ManagedImage> {
      return new Promise((resolve, reject) => {
        let settled = false;
        const onAbort = () => { if (!settled) { settled = true; reject(reason ?? cancelled()); } };
        controller.signal.addEventListener('abort', onAbort, { once: true });
        if (controller.signal.aborted) onAbort();
        Promise.resolve().then(() => { guard(); return overlay!.showMediaCrop!(presentation); }).then(value => {
          controller.signal.removeEventListener('abort', onAbort);
          if (settled) {
            if (typeof value?.id === 'string' && value.id && value.id !== presentation.source.id) void release([value.id]).catch(() => {});
            return;
          }
          settled = true; resolve(value);
        }, error => { controller.signal.removeEventListener('abort', onAbort); if (!settled) { settled = true; reject(error); } });
      });
    }
    // 单来源选择也随页面取消，但并发仍由选择器本身管理，不占用裁剪/来源菜单锁。
    if (!direct) busy = true;
    stops.add(aborted);
    normalized.signal?.addEventListener('abort', aborted, { once: true });
    const timer = setTimeout(() => cancel(new MizarError('TIMEOUT', '媒体选择超时')), normalized.timeout);
    try {
      stopOwner = owner?.onRetire(aborted);
      if (normalized.signal?.aborted || owner && !owner.active()) cancel();
    } catch { cancel(new MizarError('CANCELLED', '媒体选择所属页面已不可用')); }
    const actual = Promise.resolve().then(async () => {
      try {
        guard();
        if (!direct) { await release([...orphaned]); guard(); }
        async function chooseAction(title: string, itemList: string[]) {
          const response = await Promise.race([
            Promise.resolve().then(() => { guard(); return overlay!.showActionSheet!({ title, itemList, cancelText: '取消' }, controller.signal); }),
            waiting,
          ]);
          guard();
          const choice = actionSheetResult(response, itemList.length);
          if (choice.cancel) throw cancelled();
          return choice.tapIndex;
        }
        // 框架先明确来源，避免每个页面重复菜单或把双来源交给严格原生契约。
        let sourceKind = picker.sourceType[0], mediaType = picker.mediaType;
        if (selectSource) {
          const kind = mediaType.length > 1 ? '媒体' : mediaType[0] === 'video' ? '视频' : '图片';
          const cameraLabel = mediaType.length > 1 ? '拍照或录制视频' : mediaType[0] === 'video' ? '录制视频' : '拍照';
          sourceKind = await chooseAction(`选择${kind}来源`, ['从相册选择', cameraLabel]) === 0 ? 'album' : 'camera';
        }
        if (sourceKind === 'camera' && mediaType.length > 1) {
          mediaType = [await chooseAction('选择拍摄类型', ['拍照', '录制视频']) === 0 ? 'image' : 'video'];
        }
        const selected = await capture.chooseMedia({ ...captureOptions(sourceKind, mediaType), timeout: remaining(), signal: controller.signal });
        for (const file of selected.files) owned.add(file.id);
        guard();
        const source = selected.files[0];
        if (requireMetadata && source.type === 'video' && !source.duration) {
          throw new MizarError('MEDIA_ERROR', '无法读取视频时长，请重新选择');
        }
        if (!processing && !(requireMetadata && source.type === 'image')) { finished = true; owned.clear(); return selected; }
        const info = await images.getImageInfo({ fileId: source.id, signal: controller.signal, timeout: Math.min(30000, remaining()) });
        guard();
        if (!processing) {
          // 只探测受管原图，不经裁剪或转码，不信任扩展名或选择器提供的 MIME。
          finished = true; owned.clear();
          return { files: [{ ...source, mimeType: info.mimeType, size: info.size, width: info.width, height: info.height }] };
        }
        const outputWidth = width ?? 1280, format = crop?.format ?? (info.mimeType === 'image/png' ? 'png' : 'jpeg');
        const value = crop
          ? await present({ source: { ...source, width: info.width, height: info.height, mimeType: info.mimeType, size: info.size }, aspectRatio: crop.aspectRatio, outputWidth, quality: 80, format, signal: controller.signal })
          : await images.compressImage({ fileId: source.id, maxWidth: outputWidth, quality: 80, format, signal: controller.signal, timeout: Math.min(30000, remaining()) });
        if (typeof value?.id === 'string' && value.id) owned.add(value.id);
        guard();
        const image = imageResult('compressImage', value) as ManagedImage;
        const fitsSource = image.width <= info.width && image.height <= info.height;
        const fitsQuarterTurn = !!crop && image.width <= info.height && image.height <= info.width;
        if (image.id === source.id || image.width > outputWidth || !fitsSource && !fitsQuarterTurn || image.mimeType !== `image/${format}`) {
          throw new MizarError('MEDIA_ERROR', 'Image processing did not return the requested owned output');
        }
        await release([...owned].filter(id => id !== image.id));
        for (const id of [...owned]) if (id !== image.id) owned.delete(id);
        guard(); finished = true; owned.delete(image.id);
        return { files: [{ ...image }] };
      } finally {
        await release(owned).catch(() => {});
        if (!direct) busy = false;
        finished = true; stops.delete(aborted); clearTimeout(timer);
        normalized.signal?.removeEventListener('abort', aborted);
        try { stopOwner?.(); } catch { /* Observer cleanup cannot change a resource receipt. */ }
      }
    });
    return Promise.race([actual, waiting]);
  }
  return {
    chooseMedia,
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) stop(); stops.clear(); void release([...orphaned]).catch(() => {}); },
  };
}
