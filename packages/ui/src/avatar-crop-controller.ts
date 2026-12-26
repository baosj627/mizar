import type { CompositionAffine, ManagedImage, ManagedMedia, Mizar, MizarErrorCode, TaskHandle } from '@mizar/core';
import { MizarError } from '../../core/src/errors.ts';
import type { MzAvatarCropError, MzAvatarCropReceipt, MzAvatarCropRect, MzAvatarCropSnapshot, MzAvatarCropStatus, MzAvatarCropperProps } from './avatar-cropper.ts';
import { centeredCrop, checkedCrop, moveCrop, zoomCrop } from './avatar-crop-geometry.ts';
type Services = Pick<Mizar, 'chooseMedia' | 'getImageInfo' | 'compressImage' | 'cropImage' | 'releaseMedia' | 'createTaskQueue'> & Partial<Pick<Mizar, 'composeImage' | 'getImageCompositionCapabilities'>>;
interface Events { change?(state: MzAvatarCropSnapshot): void; confirm?(receipt: MzAvatarCropReceipt): void; error?(event: MzAvatarCropError): void }
interface CropConfig extends MzAvatarCropperProps { aspectRatio?: number; maxWidth?: number; maxHeight?: number; outputWidth?: number; interactiveTransforms?: boolean }
type Rotation = 0 | 90 | 180 | 270;
interface EditState { rotation: Rotation; rect: MzAvatarCropRect }
const failure = (code: MizarErrorCode, message: string) => new MizarError(code, message);
const copy = <T extends object>(value: T | null): T | null => value ? { ...value } : null;
/** Private resource owner. All platform work is routed through the mz facade. */
export function createAvatarCropController(api: Services, config: () => CropConfig, events: Events = {}) {
  const queue = api.createTaskQueue({ concurrency: 1, maxPending: 1 });
  // The public facade is dynamic: never route old resource ids into a new runtime.
  const lifetime = api.createTaskQueue({ concurrency: 1, maxPending: 0 });
  const owned = new Set<string>(); const pendingRelease = new Set<string>(); const releases = new Map<string, Promise<void>>();
  let source: ManagedMedia | null = null; let info: { width: number; height: number } | null = null;
  let originalInfo: { width: number; height: number } | null = null, rotation: Rotation = 0;
  const history: EditState[] = []; let editing: EditState | undefined; let editEpoch = 0;
  let transformsAvailable = false, transformError: unknown, transformProbe: Promise<boolean> | undefined;
  let preview: ManagedImage | null = null; let rect: MzAvatarCropRect | null = null; let result: ManagedImage | null = null;
  let status: MzAvatarCropStatus = 'idle'; let disposed = false; let hidden = false; let revision = 0;
  let activeWork = 0; let lifetimeClosed = false; let retired = false; let task: TaskHandle<void> | undefined;
  const safely = (callback: () => void) => { try { callback(); } catch { /* Consumers cannot compromise ownership. */ } };
  function snapshot(): MzAvatarCropSnapshot { return { source: copy(source), info: copy(info), preview: copy(preview), rect: copy(rect), result: copy(result), status, hidden, disposed, cleanupPending: pendingRelease.size, ...(config().interactiveTransforms ? { rotation, canUndo: history.length > 0, canRotate: transformsAvailable } : {}) }; }
  function notify() { safely(() => events.change?.(snapshot())); }
  function report(operation: MzAvatarCropError['operation'], error: unknown) { safely(() => events.error?.({ operation, error })); }
  function runtimeAlive() {
    if (!lifetime.getStats().disposed) return true;
    if (!lifetimeClosed && !retired) {
      retired = true; disposed = true; hidden = true; revision++; source = preview = result = null; info = originalInfo = rect = null; rotation = 0; history.length = 0; editing = undefined; editEpoch++; status = 'idle'; owned.clear(); pendingRelease.clear();
      report('read', failure('CANCELLED', '裁切组件所属运行时已销毁，请重新挂载组件')); notify();
    }
    return false;
  }
  function closeLifetime() { if (disposed && activeWork === 0 && releases.size === 0 && pendingRelease.size === 0 && !lifetimeClosed) { lifetimeClosed = true; lifetime.dispose(); } }
  function releaseOne(id: string): Promise<void> {
    if (!runtimeAlive()) return Promise.resolve();
    const existing = releases.get(id); if (existing) return existing;
    if (!owned.has(id) && !pendingRelease.has(id)) return Promise.resolve();
    owned.delete(id); pendingRelease.add(id);
    const work = Promise.resolve().then(() => runtimeAlive() ? api.releaseMedia({ ids: [id] }) : undefined)
      .then(() => { pendingRelease.delete(id); }, error => report('release', error))
      .finally(() => { releases.delete(id); notify(); closeLifetime(); });
    releases.set(id, work); return work;
  }
  async function cleanup(ids: string[]) { await Promise.all([...new Set(ids)].map(releaseOne)); return ids.every(id => !pendingRelease.has(id)); }
  function invalidateResult() { const old = result; result = null; if (old) void releaseOne(old.id); }
  function cancel() {
    if (!runtimeAlive()) return;
    endEdit();
    revision++; task?.cancel(); task = undefined; status = preview ? 'ready' : source ? 'selected' : 'idle'; notify();
  }
  function clearState() { const ids = [...owned]; source = preview = result = null; info = originalInfo = rect = null; rotation = 0; history.length = 0; editing = undefined; editEpoch++; status = 'idle'; return ids; }
  function usable() { return runtimeAlive() && !disposed && !hidden && !config().disabled; }
  function current(version: number) { return runtimeAlive() && !disposed && version === revision; }
  async function probeTransforms() {
    if (!config().interactiveTransforms || !runtimeAlive() || disposed) return false;
    if (transformsAvailable) return true;
    if (transformProbe) return transformProbe;
    transformProbe = Promise.resolve().then(async () => {
      try {
        if (typeof api.getImageCompositionCapabilities !== 'function' || typeof api.composeImage !== 'function') throw failure('UNSUPPORTED', '当前平台不支持图片旋转');
        const capabilities = await api.getImageCompositionCapabilities();
        if (!runtimeAlive() || disposed) return false;
        if (capabilities.image !== true || capabilities.transform !== true) throw failure('UNSUPPORTED', '当前平台不支持图片旋转');
        transformsAvailable = true; transformError = undefined; notify(); return true;
      } catch (error) { if (runtimeAlive() && !disposed) { transformsAvailable = false; transformError = error; notify(); } return false; }
      finally { transformProbe = undefined; }
    });
    return transformProbe;
  }
  async function run(operation: 'choose' | 'read' | 'crop', work: (signal: Parameters<Services['getImageInfo']>[0]['signal'], valid: () => boolean) => Promise<void>) {
    const version = ++revision; status = operation === 'choose' ? 'choosing' : operation === 'read' ? 'reading' : 'cropping'; notify();
    try {
      if (!current(version)) return false;
      task = queue.submit(async context => {
        context.throwIfCancelled(); if (!current(version)) throw failure('CANCELLED', '裁切任务已取消');
        activeWork++;
        try {
          const valid = () => current(version) && !context.cancelled;
          // 小程序的旋转探测也独占画布。普通读图和裁剪只需等它结束，不要求支持旋转。
          if (operation !== 'choose' && transformProbe) {
            await transformProbe;
            if (!valid()) return;
          }
          await work(context.signal, valid);
        } finally { activeWork--; closeLifetime(); }
      });
      await task.result;
      return current(version);
    } catch (error) {
      if (current(version)) { status = 'error'; report(operation, error); }
      return false;
    } finally { runtimeAlive(); if (version === revision) { task = undefined; notify(); } }
  }
  async function load(): Promise<boolean> {
    if (!usable()) return false;
    if (!source && config().source) return setSource(config().source);
    if (!source || status === 'choosing' || status === 'reading' || status === 'cropping') return false;
    const input = source; invalidateResult(); if (preview) { void releaseOne(preview.id); preview = null; } info = originalInfo = rect = null; rotation = 0; history.length = 0; editing = undefined; editEpoch++;
    return run('read', async (signal, valid) => {
      const options = { fileId: input.id, signal, timeout: config().timeout };
      const details = await api.getImageInfo(options); if (!valid()) return;
      // Decode a bounded, orientation-normalized preview, but crop the original.
      const thumbnail = await api.compressImage({ ...options, maxWidth: 1024, maxHeight: 1024, format: 'png' });
      if (!runtimeAlive()) return;
      owned.add(thumbnail.id);
      if (!valid()) { await releaseOne(thumbnail.id); return; }
      info = originalInfo = { width: details.width, height: details.height }; rect = centeredCrop(info.width, info.height, config().aspectRatio); preview = { ...thumbnail }; status = 'ready'; notify();
      if (config().interactiveTransforms) void probeTransforms();
    });
  }
  async function setSource(value?: ManagedMedia): Promise<boolean> {
    if (!runtimeAlive() || disposed) return false;
    if (source?.id === value?.id) return true;
    cancel(); const ids = clearState();
    if (value) {
      if (value.type !== 'image' || !value.id || !value.path) { status = 'error'; report('read', failure('INVALID_ARGUMENT', '裁切仅接受当前运行时的 owned 图片')); }
      else { source = { ...value }; status = 'selected'; }
    }
    const version = revision; const expected = source;
    notify(); await cleanup(ids);
    if (!current(version) || source !== expected) return false;
    return source ? (hidden ? true : load()) : !value;
  }
  async function choose() {
    if (!usable() || config().source || ['choosing', 'reading', 'cropping'].includes(status)) return false;
    const choice = config().choose; const chooseOptions = { timeout: choice?.timeout, sourceType: [...(choice?.sourceType ?? ['album' as const])] };
    cancel(); const ids = clearState(); notify(); void cleanup(ids);
    const selected = await run('choose', async (signal, valid) => {
      const chosen = await api.chooseMedia({ ...chooseOptions, mediaType: ['image'], count: 1, signal });
      if (!runtimeAlive()) return;
      for (const file of chosen.files) {
        if (owned.has(file.id) || source?.id === file.id) continue;
        owned.add(file.id);
        if (!valid() || source || file.type !== 'image') { await releaseOne(file.id); continue; }
        source = { ...file }; status = 'selected';
      }
      if (valid()) { status = source ? 'selected' : 'idle'; notify(); }
    });
    return selected && source ? (hidden ? true : load()) : false;
  }
  const editState = (): EditState | undefined => rect ? { rotation, rect: { ...rect } } : undefined;
  const sameEdit = (first: EditState, second: EditState) => first.rotation === second.rotation && ['x', 'y', 'width', 'height'].every(key => first.rect[key as keyof MzAvatarCropRect] === second.rect[key as keyof MzAvatarCropRect]);
  function remember(before?: EditState) {
    const after = editState();
    if (!config().interactiveTransforms || !before || !after || sameEdit(before, after)) return;
    history.push({ rotation: before.rotation, rect: { ...before.rect } }); if (history.length > 32) history.shift();
  }
  function edit(next: MzAvatarCropRect) { const before = editState(); invalidateResult(); rect = next; editEpoch++; status = 'ready'; if (!editing) remember(before); notify(); return true; }
  function canEdit() { return usable() && !!preview && !!rect && !!info && !['reading', 'cropping', 'choosing'].includes(status); }
  function beginEdit() { if (!config().interactiveTransforms || !canEdit() || editing) return false; editing = editState(); return true; }
  function endEdit() { if (!editing) return false; const before = editing; editing = undefined; remember(before); notify(); return true; }
  function move(dx: number, dy: number) { if (!canEdit() || !Number.isFinite(dx) || !Number.isFinite(dy)) return false; return edit(moveCrop(rect!, info!.width, info!.height, dx, dy)); }
  function zoom(inward: boolean) { if (!canEdit()) return false; return edit(zoomCrop(rect!, info!.width, info!.height, inward, config().maxZoom, config().aspectRatio)); }
  function reset() {
    if (!canEdit()) return false;
    endEdit(); const before = editState();
    if (config().interactiveTransforms && originalInfo) { rotation = 0; info = { ...originalInfo }; }
    invalidateResult(); rect = centeredCrop(info!.width, info!.height, config().aspectRatio); editEpoch++; status = 'ready'; remember(before); notify(); return true;
  }
  function adjustRect(next: MzAvatarCropRect) { if (!canEdit()) return false; const valid = checkedCrop(next, info!.width, info!.height, config().maxZoom, config().aspectRatio); return valid ? edit(valid) : false; }
  async function rotate() {
    if (!config().interactiveTransforms || !canEdit() || !originalInfo) return false;
    endEdit(); const version = revision, epoch = editEpoch;
    if (!await probeTransforms()) { if (current(version)) report('rotate', transformError ?? failure('UNSUPPORTED', '当前平台不支持图片旋转')); return false; }
    if (!current(version) || epoch !== editEpoch || !canEdit() || !originalInfo) return false;
    const before = editState()!, old = info!, selected = rect!, maximum = centeredCrop(old.width, old.height, config().aspectRatio);
    const zoom = Math.min(selected.width / maximum.width, selected.height / maximum.height);
    const centerX = old.height - selected.y - selected.height / 2, centerY = selected.x + selected.width / 2;
    rotation = ((rotation + 90) % 360) as Rotation;
    info = rotation % 180 ? { width: originalInfo.height, height: originalInfo.width } : { ...originalInfo };
    const next = centeredCrop(info.width, info.height, config().aspectRatio), width = Math.max(1, Math.round(next.width * zoom)), height = Math.max(1, Math.round(next.height * zoom));
    rect = checkedCrop({ x: centerX - width / 2, y: centerY - height / 2, width, height }, info.width, info.height, config().maxZoom, config().aspectRatio) ?? next;
    invalidateResult(); editEpoch++; status = 'ready'; remember(before); notify(); return true;
  }
  function undo() {
    if (!config().interactiveTransforms || !canEdit() || !originalInfo) return false;
    endEdit(); const previous = history.pop(); if (!previous) return false;
    invalidateResult(); rotation = previous.rotation; info = rotation % 180 ? { width: originalInfo.height, height: originalInfo.width } : { ...originalInfo }; rect = { ...previous.rect }; editEpoch++; status = 'ready'; notify(); return true;
  }
  function take(expected = result): ManagedImage | null {
    if (!runtimeAlive() || disposed || !expected || result !== expected || !owned.has(expected.id)) return null;
    const taken = { ...expected }; owned.delete(expected.id); result = null; notify(); return taken;
  }
  async function crop() {
    if (!canEdit() || !source) return false;
    endEdit(); const input = source; const selectedRect = { ...rect! }; const options = { ...config() }, selectedRotation = rotation, original = { ...originalInfo! }; invalidateResult();
    return run('crop', async (signal, valid) => {
      const swapped = selectedRotation === 90 || selectedRotation === 270;
      const finalBounds = options.outputWidth === undefined ? { maxWidth: options.maxWidth ?? options.outputSize ?? 512, maxHeight: options.maxHeight ?? options.outputSize ?? 512 } : { maxWidth: options.outputWidth, maxHeight: undefined };
      let bounds = swapped ? { maxWidth: finalBounds.maxHeight, maxHeight: finalBounds.maxWidth } : finalBounds;
      let intermediate: ManagedImage | undefined;
      try {
        if (selectedRotation) {
          if (!await probeTransforms()) throw transformError ?? failure('UNSUPPORTED', '当前平台不支持图片旋转');
          if (!valid()) return;
          // outputWidth is an upper bound, never an upscaling promise. Fit the
          // original crop before encoding so rotation cannot allocate an
          // oversized intermediate or exceed the compositor's pixel budget.
          const requestedScale = Math.min(1, (finalBounds.maxWidth ?? selectedRect.width) / selectedRect.width, (finalBounds.maxHeight ?? selectedRect.height) / selectedRect.height);
          const budgetScale = Math.min(4096 / selectedRect.width, 4096 / selectedRect.height, Math.sqrt(8000000 / (selectedRect.width * selectedRect.height)));
          // Preserve a single requested axis when it already fits the budget.
          // Rounding and constraining both axes would shrink a normal 640px
          // request to 639px after the backend's own proportional floor.
          if (budgetScale < requestedScale) {
            const width = Math.max(1, Math.floor(selectedRect.width * budgetScale)), height = Math.max(1, Math.floor(selectedRect.height * budgetScale));
            bounds = swapped ? { maxWidth: height, maxHeight: width } : { maxWidth: width, maxHeight: height };
          }
        }
        const originalRect = selectedRotation === 90 ? { x: selectedRect.y, y: original.height - selectedRect.x - selectedRect.width, width: selectedRect.height, height: selectedRect.width }
          : selectedRotation === 180 ? { x: original.width - selectedRect.x - selectedRect.width, y: original.height - selectedRect.y - selectedRect.height, width: selectedRect.width, height: selectedRect.height }
          : selectedRotation === 270 ? { x: original.width - selectedRect.y - selectedRect.height, y: selectedRect.x, width: selectedRect.height, height: selectedRect.width } : selectedRect;
        // Keep the private intermediate lossless. The final composition alone
        // encodes the requested format/quality, avoiding a second JPEG loss.
        const image = await api.cropImage({ fileId: input.id, rect: originalRect, ...bounds, format: selectedRotation ? 'png' : options.format ?? 'png', quality: options.quality ?? 80, timeout: options.timeout, signal });
        if (!runtimeAlive()) return;
        owned.add(image.id); intermediate = selectedRotation ? image : undefined;
        if (!valid()) { await releaseOne(image.id); intermediate = undefined; return; }
        let finalImage = image;
        if (selectedRotation) {
          const width = swapped ? image.height : image.width, height = swapped ? image.width : image.height;
          if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 4096) || width * height > 8000000) throw failure('MEDIA_ERROR', '裁剪结果超出旋转画布范围');
          const transform: CompositionAffine = selectedRotation === 90 ? [0, 1, -1, 0, image.height, 0] : selectedRotation === 180 ? [-1, 0, 0, -1, image.width, image.height] : [0, -1, 1, 0, 0, image.width];
          finalImage = await api.composeImage!({ width, height, layers: [{ type: 'image', fileId: image.id, x: 0, y: 0, width: image.width, height: image.height, fit: 'stretch', transform }], format: options.format ?? 'png', quality: options.quality ?? 80, background: options.format === 'jpeg' ? '#ffffff' : '#00000000', timeout: options.timeout, signal });
          if (!runtimeAlive()) return;
          owned.add(finalImage.id);
          if (!valid()) { await releaseOne(finalImage.id); return; }
          await releaseOne(image.id); intermediate = undefined;
          if (pendingRelease.has(image.id)) { await releaseOne(finalImage.id); throw failure('MEDIA_ERROR', '旋转临时图片清理失败，请重试'); }
          if (!valid()) { await releaseOne(finalImage.id); return; }
        }
        const output = { ...finalImage }; result = output; status = 'ready'; notify();
        if (valid() && result === output) safely(() => events.confirm?.({ image: { ...output }, take: () => take(output) }));
      } finally { if (intermediate && runtimeAlive()) await releaseOne(intermediate.id); }
    });
  }
  function hide() { hidden = true; if (status !== 'choosing') cancel(); notify(); }
  function show() { if (!runtimeAlive() || disposed) return; hidden = false; notify(); }
  async function clear() { if (!runtimeAlive()) return false; cancel(); const ids = clearState(); notify(); return cleanup([...ids, ...pendingRelease]); }
  async function dispose() { if (!runtimeAlive()) return false; disposed = true; cancel(); queue.dispose(); const done = await clear(); closeLifetime(); return done; }
  return { snapshot: () => { runtimeAlive(); return snapshot(); }, setSource, choose, load, move, zoom, reset, adjustRect, rotate, undo, beginEdit, endEdit, crop, takeResult: () => take(), cancel, clear, retryCleanup: () => cleanup([...pendingRelease]), hide, show, dispose };
}
