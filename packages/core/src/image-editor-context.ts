import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { imageOptions, imageResult, compositionOptions } from './image-processing.ts';
import { validateImageCompositionCapabilities, requiredImageCompositionFeatures } from './image-composition-features.ts';
import type { CompositionAffine } from './image-composition-features.ts';
import { validateImagePixelCapabilities } from './image-pixels.ts';
import type { ImagePixelData, ReadImagePixelsOptions, WriteImagePixelsOptions } from './image-pixels.ts';
import { filterOwnedImagePixels, imageEditorFilterNames, snapshotImageEditorFilter } from './image-editor-filter.ts';
import type { ImageEditorFilterName } from './image-editor-filter.ts';
import { imageEditorRotationGeometry } from './image-editor-rotation.ts';
import type { CaptureOptions, ComposeImageOptions, CropImageOptions, ImageInfo, ImageInfoOptions, ImageCompositionLayer, ManagedImage, MizarErrorCode } from './types.ts';

export interface ImageEditorContextOptions extends CaptureOptions { fileId: string; historyLimit?: number; maxHistoryBytes?: number }
export interface ImageEditorCropOptions extends CaptureOptions { rect: CropImageOptions['rect']; format?: 'png' | 'jpeg'; quality?: number }
/** Existing compositor overlays over the current normalized raster, not a new canvas. */
export interface ImageEditorComposeOptions extends CaptureOptions { layers: readonly ImageCompositionLayer[]; background?: string; format?: 'png' | 'jpeg'; quality?: number }
export interface ImageEditorExportOptions extends CaptureOptions { format?: 'png' | 'jpeg'; quality?: number }
/** Clockwise degrees in -360..360; transparent full bounds, exact quarters. */
export interface ImageEditorRotateOptions extends CaptureOptions { degrees: number }
/** Reflects the normalized owned raster without changing output dimensions. */
export interface ImageEditorFlipOptions extends CaptureOptions { direction: 'horizontal' | 'vertical' | 'both' }
export interface ImageEditorFilterOptions extends CaptureOptions { name: ImageEditorFilterName; amount?: number }
export interface ImageEditorState {
  /** Context-owned metadata borrow for preview; do not release this handle. */
  image: ManagedImage | null;
  width: number; height: number; revision: number; canUndo: boolean; canRedo: boolean;
  historyEntries: number; retainedBytes: number; busy: boolean; disposed: boolean;
  cleanupPending: boolean; physical: 'idle' | 'running' | 'unknown';
}
export interface ImageEditorCapabilities { backend: 'owned-image-operations'; crop: true; compose: true; undo: true; redo: true; exportImage: true; rotate: boolean; flip: boolean; filters: boolean; filterNames: readonly ImageEditorFilterName[]; maxUndoSteps: 8; maxHistoryBytes: 67108864 }
export interface ImageEditorContext {
  getState(): ImageEditorState;
  getCapabilities(): ImageEditorCapabilities;
  crop(options: ImageEditorCropOptions): Promise<ImageEditorState>;
  compose(options: ImageEditorComposeOptions): Promise<ImageEditorState>;
  rotate(options: ImageEditorRotateOptions): Promise<ImageEditorState>;
  flip(options: ImageEditorFlipOptions): Promise<ImageEditorState>;
  filter(options: ImageEditorFilterOptions): Promise<ImageEditorState>;
  undo(): ImageEditorState;
  redo(): ImageEditorState;
  /** A new owned copy transferred to caller, never an alias of a history frame. */
  exportImage(options?: ImageEditorExportOptions): Promise<ManagedImage>;
  /** Rejects if physical end/owned cleanup has not been acknowledged. */
  dispose(): Promise<void>;
}
export interface ImageEditorOwner { active(): boolean; onRetire(listener: () => void): () => void }
export interface ImageEditorCaptured { deadline: number; owner?: ImageEditorOwner }
export interface ImageEditorPorts {
  prepare?(): Promise<void>;
  getImageInfo(input: ImageInfoOptions): Promise<ImageInfo>;
  cropImage(input: CropImageOptions): Promise<ManagedImage>;
  composeImage(input: ComposeImageOptions): Promise<ManagedImage>;
  /** Advanced overlays, rotation and reflection need this actual fine receipt. */
  getImageCompositionCapabilities?(): Promise<unknown>;
  getImagePixelCapabilities?(): Promise<unknown>;
  readImagePixels?(input: ReadImagePixelsOptions): Promise<ImagePixelData>;
  writeImagePixels?(input: WriteImagePixelsOptions): Promise<ManagedImage>;
  filterImagePixels?(input: { fileId: string; width: number; height: number; filter: ImageEditorFilterName; amount?: number; timeout: number }): Promise<ManagedImage>;
  /** Exact original adapter/runtime cleanup, usable after public owner retirement. */
  releaseFiles(input: { ids: string[] }): Promise<void>;
}
const MB = 1024 * 1024, ORIGINAL_TIMEOUT = 600000;
function fail(code: MizarErrorCode, message = 'Owned image editor operation did not complete'): never { throw new MizarError(code, message); }
function fields(value: unknown, allowed: string[]) { try { return sandboxFields(value, allowed); } catch { return fail('INVALID_ARGUMENT', 'Invalid image editor fields'); } }
const integer = (value: unknown, minimum: number, maximum: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
function waiting(raw: Record<string, unknown>): { timeout: number; signal?: AbortSignal } {
  const timeout = raw.timeout === undefined ? 30000 : raw.timeout;
  if (!integer(timeout, 1, ORIGINAL_TIMEOUT)) fail('INVALID_ARGUMENT', 'Image editor timeout is 1..600000ms');
  if (raw.signal !== undefined) { try { const signal = raw.signal as AbortSignal; if (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function') fail('INVALID_ARGUMENT'); } catch { fail('INVALID_ARGUMENT', 'Invalid image editor cancellation signal'); } }
  return { timeout, ...(raw.signal === undefined ? {} : { signal: raw.signal as AbortSignal }) };
}
export function snapshotImageEditorContextOptions(input: unknown): ImageEditorContextOptions & { historyLimit: number; maxHistoryBytes: number; timeout: number } {
  const raw = fields(input, ['fileId', 'historyLimit', 'maxHistoryBytes', 'timeout', 'signal']);
  const historyLimit = raw.historyLimit === undefined ? 4 : raw.historyLimit, maxHistoryBytes = raw.maxHistoryBytes === undefined ? 32 * MB : raw.maxHistoryBytes;
  if (!id(raw.fileId) || !integer(historyLimit, 1, 8) || !integer(maxHistoryBytes, 1, 64 * MB)) fail('INVALID_ARGUMENT', 'Image editor history bounds are invalid');
  return Object.freeze({ fileId: raw.fileId, historyLimit, maxHistoryBytes, ...waiting(raw) });
}
function imageSnapshot(input: unknown): ManagedImage {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['id', 'path', 'size', 'type', 'mimeType', 'width', 'height', 'name']); } catch { return fail('MEDIA_ERROR', 'Malformed managed editor image'); }
  if (!id(raw.id) || typeof raw.path !== 'string' || !raw.path || raw.path.length > 4096 || /[\u0000-\u001f\u007f]/.test(raw.path)) fail('MEDIA_ERROR', 'Malformed managed editor identity');
  return Object.freeze(imageResult('cropImage', raw) as ManagedImage);
}
function privateCode(error: unknown): MizarErrorCode { try { const property = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (property && 'value' in property && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'MEDIA_ERROR', 'SYSTEM_ERROR'].includes(property.value)) return property.value; } catch {} return 'MEDIA_ERROR'; }
type Job = { cancelled: boolean; deadline: number; outputs: Set<string>; actual?: Promise<void>; cancel(code: 'CANCELLED' | 'TIMEOUT'): void };
type Entry = { close(): Promise<void> };
/** Reuses existing actual image ports. Public cancellation does not abort those
 * ports or release their original physical job. No native codec, album or IO
 * store is added. Provider-side unknown retirement quarantines this context.
 */
export function createOwnedImageEditorFactory(ports: ImageEditorPorts, available: () => boolean, assertActive: () => void, ownerSource?: () => ImageEditorOwner | undefined) {
  let disposed = false; const contexts = new Set<Entry>(), factoryOwned = new Set<string>(), factoryPaths = new Map<string, string>();
  return {
    available: () => !disposed && available(),
    async createImageEditorContext(input: ImageEditorContextOptions, captured?: ImageEditorCaptured): Promise<ImageEditorContext> {
      assertActive(); const initial = snapshotImageEditorContextOptions(input), deadline = captured?.deadline ?? Date.now() + initial.timeout, owner = captured ? captured.owner : ownerSource?.();
      if (disposed || owner && !owner.active() || initial.signal?.aborted) fail('CANCELLED');
      if (!Number.isSafeInteger(deadline) || Date.now() >= deadline) fail('TIMEOUT', 'Image editor creation deadline expired before preparation');
      if (!available()) fail('UNSUPPORTED'); if (contexts.size >= 8) fail('RESOURCE_EXHAUSTED', 'At most eight preparing/retained image editors per runtime');
      let dead = false, unknown = false, cleanupFailed = false, rotationSupported = false, flipSupported = false, filterSupported = false, revision = 0, cursor = 0, history: ManagedImage[] = [], pending: Job | undefined, closing: Promise<void> | undefined, cleaning:Promise<void>|undefined, offOwner: (() => void) | undefined;
      const owned = new Map<string, ManagedImage>(), cleanup = new Set<string>();
      const entry: Entry = { close };
      contexts.add(entry);
      const live = () => { assertActive(); if (disposed || dead || owner && !owner.active()) fail('CANCELLED'); };
      const mutable = () => { live(); if (pending || unknown || cleanup.size) fail('RESOURCE_EXHAUSTED', 'Original image processing or owned cleanup remains pending'); };
      const state = (): ImageEditorState => {
        const current = history[cursor], busy = !!pending || unknown || cleanup.size > 0;
        return Object.freeze({ image: current ? Object.freeze({ ...current }) : null, width: current?.width ?? 0, height: current?.height ?? 0, revision, canUndo: !dead && !busy && cursor > 0, canRedo: !dead && !busy && cursor + 1 < history.length, historyEntries: history.length, retainedBytes: [...owned.values()].reduce((sum, value) => sum + value.size, 0), busy, disposed: dead || disposed, cleanupPending: cleanup.size > 0 || cleanupFailed, physical: unknown || cleanupFailed ? 'unknown' : pending ? 'running' : 'idle' });
      };
      function forget(imageId: string) { const image = owned.get(imageId); if (image && factoryPaths.get(image.path) === imageId) factoryPaths.delete(image.path); owned.delete(imageId); factoryOwned.delete(imageId); cleanup.delete(imageId); }
      function clean():Promise<void> {
        if(cleaning)return cleaning;
        // Exact ledger IDs can be retried; native FD/PixelMap cleanup cannot.
        // Finalization/disposal may overlap after logical delivery. Share the
        // actual retirement barrier, attempting each ID once in this round.
        let actual:Promise<void>;
        actual=Promise.resolve().then(async()=>{
          const attempted=new Set<string>();let failed=false;
          for(;;){const entries=[...cleanup].filter(imageId=>!attempted.has(imageId));if(!entries.length)break;
            for(const imageId of entries){attempted.add(imageId);if(!owned.has(imageId)){cleanup.delete(imageId);continue;}try{await ports.releaseFiles({ids:[imageId]});forget(imageId);}catch{failed=true;}}
          }
          cleanupFailed=failed||cleanup.size>0;
        }).finally(()=>{if(cleaning===actual)cleaning=undefined;});
        cleaning=actual;return actual;
      }
      function keep(raw: unknown, inputs: Set<string>): ManagedImage {
        const image = imageSnapshot(raw);
        if (inputs.has(image.id) || image.id === initial.fileId || factoryOwned.has(image.id) || factoryPaths.has(image.path)) { unknown = true; fail('MEDIA_ERROR', 'Editor output must be a new owned image, not an existing frame/path'); }
        owned.set(image.id, image); factoryOwned.add(image.id); factoryPaths.set(image.path, image.id); return image;
      }
      function current(): ManagedImage { const image = history[cursor]; if (!image) fail('MEDIA_ERROR', 'Editor has no confirmed baseline'); return image; }
      async function original<T>(work: () => Promise<T>): Promise<T> {
        try { return await work(); } catch (error) {
          const code = privateCode(error);
          // Existing public/adapter image promises can themselves settle before
          // native end on timeout/cancel or cleanup uncertainty. Never infer an
          // OS completion ACK from those logical failures.
          if (!['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(code)) unknown = true;
          fail(code);
        }
      }
      function jobGuard(job: Job) { if (Date.now() >= job.deadline) { job.cancel('TIMEOUT'); fail('TIMEOUT'); } if (job.cancelled || dead || disposed || owner && !owner.active()) fail('CANCELLED'); live(); }
      async function produced(job: Job, work: () => Promise<ManagedImage>, inputs: Set<string>, expected: { width: number; height: number; mimeType: string }): Promise<ManagedImage> {
        jobGuard(job); const raw = await original(work); let image: ManagedImage;
        try { image = keep(raw, inputs); job.outputs.add(image.id); } catch (error) { unknown = true; throw error; }
        if (image.width !== expected.width || image.height !== expected.height || image.mimeType !== expected.mimeType) { cleanup.add(image.id); await clean(); fail('MEDIA_ERROR', 'Editor output geometry or format did not match'); }
        try { jobGuard(job); } catch (error) { cleanup.add(image.id); await clean(); throw error; }
        return image;
      }
      async function commit(image: ManagedImage) {
        if (image.size > initial.maxHistoryBytes) { cleanup.add(image.id); await clean(); fail('RESOURCE_EXHAUSTED', 'A single editor revision exceeds its history byte budget'); }
        const next = [...history.slice(0, cursor + 1), image];
        while (next.length > initial.historyLimit + 1 || next.reduce((sum, value) => sum + value.size, 0) > initial.maxHistoryBytes) next.shift();
        const retained = new Set(next.map(value => value.id)); for (const previous of history) if (!retained.has(previous.id)) cleanup.add(previous.id);
        history = next; cursor = history.length - 1; revision++;
        // The revision was really confirmed. A later cleanup timeout cannot
        // manufacture rollback of a deleted old raster; state exposes pending.
        await clean();
      }
      function run<T>(options: { timeout: number; signal?: AbortSignal }, until: number, work: (job: Job) => Promise<T>, project?: (value: T) => T): Promise<T> {
        let resolve!: (value: T) => void, reject!: (error: MizarError) => void, logical = false;
        const result = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
        let timer: ReturnType<typeof setTimeout> | undefined;
        const detach = () => { if (timer) clearTimeout(timer); try { options.signal?.removeEventListener('abort', abort); } catch {} };
        const job: Job = { cancelled: false, deadline: until, outputs: new Set<string>(), cancel(code) { if (logical) return; logical = true; job.cancelled = true; detach(); reject(new MizarError(code, 'Editor waiting ended; original image job retains its obligations')); } };
        const abort = () => job.cancel('CANCELLED'); pending = job;
        timer = setTimeout(() => job.cancel('TIMEOUT'), Math.max(1, until - Date.now()));
        try { options.signal?.addEventListener('abort', abort, { once: true }); } catch { job.cancel('CANCELLED'); }
        if (options.signal?.aborted) job.cancel('CANCELLED');
        job.actual = Promise.resolve().then(async () => { if (Date.now() >= until) job.cancel('TIMEOUT'); jobGuard(job); return work(job); }).then(async value => {
          if (Date.now() >= until) job.cancel('TIMEOUT');
          if (logical || dead || disposed || owner && !owner.active()) { if (!logical) job.cancel('CANCELLED'); const retained = new Set(history.map(image => image.id)); for (const imageId of job.outputs) if (!retained.has(imageId) && owned.has(imageId)) cleanup.add(imageId); return; }
          if (pending === job) pending = undefined;
          logical = true; detach(); resolve(project ? project(value) : value);
        }, error => { if (!logical) { logical = true; detach(); reject(new MizarError(privateCode(error), 'Owned image editor operation did not complete')); } }).finally(async () => {
          if (!unknown && !cleanupFailed && cleanup.size) await clean();
          if (pending === job) pending = undefined;
          if (dead && !unknown && !owned.size) contexts.delete(entry);
        });
        return result;
      }
      async function close(): Promise<void> {
        dead = true; pending?.cancel('CANCELLED'); try { offOwner?.(); } catch {} offOwner = undefined;
        if (closing) return closing;
        const originalWork = pending?.actual;
        const closingWork = Promise.resolve().then(async () => {
          await originalWork;
          if (unknown) fail('MEDIA_ERROR', 'Original provider physical end is unknown; editor cleanup is not complete');
          for (const image of owned.values()) cleanup.add(image.id);
          await clean();
          if (owned.size || cleanupFailed) fail('MEDIA_ERROR', 'Exact owned editor cleanup was not acknowledged');
          history = []; cursor = 0; contexts.delete(entry);
        });
        closing = closingWork; void closingWork.finally(() => { if (closing === closingWork) closing = undefined; }).catch(() => {}); return closingWork;
      }
      const context: ImageEditorContext = Object.freeze({
        getState: state,
        getCapabilities() { live(); return { backend: 'owned-image-operations', crop: true, compose: true, undo: true, redo: true, exportImage: true, rotate: rotationSupported, flip: flipSupported, filters: filterSupported, filterNames: filterSupported ? [...imageEditorFilterNames] : [], maxUndoSteps: 8, maxHistoryBytes: 67108864 } as ImageEditorCapabilities; },
        crop(input: ImageEditorCropOptions) {
          mutable(); const raw = fields(input, ['rect', 'format', 'quality', 'timeout', 'signal']), bounds = fields(raw.rect, ['x', 'y', 'width', 'height']), options = waiting(raw), source = current();
          const normalized = imageOptions('cropImage', { fileId: source.id, rect: bounds, format: raw.format ?? 'png', quality: raw.quality ?? 80, timeout: ORIGINAL_TIMEOUT } as CropImageOptions) as CropImageOptions;
          if (normalized.rect.x + normalized.rect.width > source.width || normalized.rect.y + normalized.rect.height > source.height) fail('INVALID_ARGUMENT', 'Editor crop must lie inside current normalized pixels');
          return run(options, Date.now() + options.timeout, async job => { const image = await produced(job, () => ports.cropImage(normalized), new Set([source.id]), { width: normalized.rect.width, height: normalized.rect.height, mimeType: 'image/' + (normalized.format ?? 'jpeg') }); await commit(image); return state(); }, state);
        },
        compose(input: ImageEditorComposeOptions) {
          const started=Date.now();mutable(); const raw = fields(input, ['layers', 'background', 'format', 'quality', 'timeout', 'signal']), options = waiting(raw), source = current();
          if (!Array.isArray(raw.layers) || raw.layers.length > 63) fail('INVALID_ARGUMENT', 'Editor accepts at most 63 overlays plus its current image');
          const layers: ImageCompositionLayer[] = []; for (let index = 0; index < raw.layers.length; index++) { const property = Object.getOwnPropertyDescriptor(raw.layers, String(index)); if (!property || !('value' in property)) fail('INVALID_ARGUMENT', 'Editor overlays must have plain data entries'); layers.push(property.value as ImageCompositionLayer); }
          const overlay = compositionOptions({ width: source.width, height: source.height, background: raw.background ?? '#00000000', format: raw.format ?? 'png', quality: raw.quality ?? 80, layers: [{ type: 'image', fileId: source.id, x: 0, y: 0, width: source.width, height: source.height, fit: 'stretch' }, ...layers], timeout: ORIGINAL_TIMEOUT } as ComposeImageOptions);
          const inputs = new Set(overlay.layers.filter(layer => layer.type === 'image').map(layer => (layer as { fileId: string }).fileId));
          const required=requiredImageCompositionFeatures(overlay.layers);
          return run(options, started + options.timeout, async job => {
            jobGuard(job);
            if(Object.values(required).some(Boolean)){
              if(!ports.getImageCompositionCapabilities)fail('UNSUPPORTED','Editor overlays require an actual composition feature receipt');
              // The original pending slot owns this query until it actually
              // settles. A late receipt cannot dispatch or refund the deadline.
              const receipt=await ports.getImageCompositionCapabilities();jobGuard(job);
              const capabilities=validateImageCompositionCapabilities(receipt);jobGuard(job);
              if(overlay.layers.some(layer=>!capabilities[layer.type])||Object.entries(required).some(([feature,needed])=>needed&&capabilities[feature as keyof typeof required]!==true))fail('UNSUPPORTED','The compositor cannot rasterize the requested editor overlay');
            }
            const image = await produced(job, () => ports.composeImage(overlay), inputs, { width: source.width, height: source.height, mimeType: 'image/' + (overlay.format ?? 'png') }); await commit(image); return state();
          }, state);
        },
        rotate(input: ImageEditorRotateOptions) {
          const started = Date.now(); mutable();
          const raw = fields(input, ['degrees', 'timeout', 'signal']), options = waiting(raw), source = current();
          const geometry = imageEditorRotationGeometry({ width: source.width, height: source.height, degrees: raw.degrees });
          if (geometry.copy) {
            // Identity still returns a real, independent codec-owned PNG frame;
            // it does not prove affine capability or fabricate a pixel change.
            const copy = imageOptions('cropImage', { fileId: source.id, rect: { x: 0, y: 0, width: source.width, height: source.height }, format: 'png', quality: 80, timeout: ORIGINAL_TIMEOUT } as CropImageOptions) as CropImageOptions;
            return run(options, started + options.timeout, async job => { const image = await produced(job, () => ports.cropImage(copy), new Set([source.id]), { width: source.width, height: source.height, mimeType: 'image/png' }); await commit(image); return state(); }, state);
          }
          const overlay = compositionOptions({ width: geometry.compositionWidth, height: geometry.compositionHeight, background: '#00000000', format: 'png', quality: 80, layers: [{ type: 'image', fileId: source.id, x: 0, y: 0, width: source.width, height: source.height, fit: 'stretch', transform: geometry.transform }], timeout: ORIGINAL_TIMEOUT });
          rotationSupported = false;
          return run(options, started + options.timeout, async job => {
            jobGuard(job);
            if (!ports.getImageCompositionCapabilities) fail('UNSUPPORTED', 'Editor rotation requires an actual affine composition capability receipt');
            // Metadata has no image cleanup ACK to infer. Keep this original
            // pending slot until the query settles, then recheck its deadline
            // and owner before starting any compositor or changing capability.
            const receipt = await ports.getImageCompositionCapabilities(); jobGuard(job);
            const capabilities = validateImageCompositionCapabilities(receipt); jobGuard(job);
            if (!capabilities.image || !capabilities.transform) fail('UNSUPPORTED', 'This compositor does not support affine image rotation');
            rotationSupported = true;
            let image: ManagedImage | undefined;
            try {
              image = await produced(job, () => ports.composeImage(overlay), new Set([source.id]), { width: geometry.compositionWidth, height: geometry.compositionHeight, mimeType: 'image/png' });
              if (geometry.crop) {
                const intermediate = image;
                const cropped = imageOptions('cropImage', { fileId: intermediate.id, rect: { x: 0, y: 0, width: geometry.width, height: geometry.height }, format: 'png', quality: 80, timeout: ORIGINAL_TIMEOUT } as CropImageOptions) as CropImageOptions;
                try { image = await produced(job, () => ports.cropImage(cropped), new Set([source.id, intermediate.id]), { width: geometry.width, height: geometry.height, mimeType: 'image/png' }); }
                finally {
                  // A provider-side unknown crop can still hold this input.
                  // Keep its registered ID/quota; never infer physical release.
                  if (!unknown) { cleanup.add(intermediate.id); await clean(); }
                }
                if (cleanupFailed) fail('MEDIA_ERROR', 'Rotation intermediate cleanup was not acknowledged');
                jobGuard(job);
              }
              await commit(image); return state();
            } catch (error) {
              // Only actual, confirmed outputs are eligible; history and an
              // unknown provider's inputs remain owned. Intermediate frames
              // never enter undo history or escape to the caller.
              if (!unknown) { const retained = new Set(history.map(value => value.id)); for (const imageId of job.outputs) if (!retained.has(imageId) && owned.has(imageId)) cleanup.add(imageId); if (!cleanupFailed) await clean(); }
              throw error;
            }
          }, state);
        },
        flip(input: ImageEditorFlipOptions) {
          const started = Date.now(); mutable(); const raw = fields(input, ['direction', 'timeout', 'signal']), options = waiting(raw), source = current();
          if (!['horizontal', 'vertical', 'both'].includes(raw.direction as string)) fail('INVALID_ARGUMENT', 'Image reflection direction is horizontal, vertical or both');
          const horizontal = raw.direction === 'horizontal' || raw.direction === 'both', vertical = raw.direction === 'vertical' || raw.direction === 'both';
          const transform: CompositionAffine = [horizontal ? -1 : 1, 0, 0, vertical ? -1 : 1, horizontal ? source.width : 0, vertical ? source.height : 0];
          const overlay = compositionOptions({ width: source.width, height: source.height, background: '#00000000', format: 'png', quality: 80, layers: [{ type: 'image', fileId: source.id, x: 0, y: 0, width: source.width, height: source.height, fit: 'stretch', transform }], timeout: ORIGINAL_TIMEOUT });
          flipSupported = false;
          return run(options, started + options.timeout, async job => {
            jobGuard(job); if (!ports.getImageCompositionCapabilities) fail('UNSUPPORTED', 'Image reflection requires an actual affine composition receipt');
            const receipt = await ports.getImageCompositionCapabilities(); jobGuard(job); const capabilities = validateImageCompositionCapabilities(receipt); jobGuard(job);
            if (!capabilities.image || !capabilities.transform) fail('UNSUPPORTED', 'This compositor cannot reflect an owned raster'); flipSupported = true;
            const image = await produced(job, () => ports.composeImage(overlay), new Set([source.id]), { width: source.width, height: source.height, mimeType: 'image/png' }); await commit(image); return state();
          }, state);
        },
        filter(input: ImageEditorFilterOptions) {
          const started = Date.now(); mutable();
          const raw = fields(input, ['name', 'amount', 'timeout', 'signal']), options = waiting(raw), source = current();
          const spec = snapshotImageEditorFilter({ name: raw.name, ...(raw.amount === undefined ? {} : { amount: raw.amount }) });
          if (source.width > 4096 || source.height > 4096 || source.width * source.height > 524288) fail('RESOURCE_EXHAUSTED', 'Filter requires an explicit crop into the 2 MiB native pixel budget');
          filterSupported = false;
          return run(options, started + options.timeout, async job => {
            if (!ports.getImagePixelCapabilities || !ports.readImagePixels || !ports.writeImagePixels) fail('UNSUPPORTED', 'Filters require an actual bounded native pixel backend');
            jobGuard(job); const receipt = await ports.getImagePixelCapabilities(); jobGuard(job);
            const caps = validateImagePixelCapabilities(receipt); if (!caps.read || !caps.write) fail('UNSUPPORTED', 'This pixel backend cannot perform a real raster round trip');
            filterSupported = true;
            if (ports.filterImagePixels) {
              const { id: fileId, width, height } = source;
              const args = { fileId, width, height, filter: spec.name,
                ...(spec.amount === undefined ? {} : { amount: spec.amount }),
                timeout: Math.max(1, Math.min(120000, job.deadline - Date.now())) };
              let image: ManagedImage | undefined;
              try {
                image = await produced(job, () => ports.filterImagePixels!(args),
                  new Set([fileId]), { width, height, mimeType: 'image/png' });
              } catch (error) {
                // An old host may have no single-pass filter. Never replay work
                // after timeout, cancellation or an uncertain output/cleanup.
                if (privateCode(error) !== 'UNSUPPORTED') throw error;
                jobGuard(job);
              }
              if (image) { await commit(image); return state(); }
            }
            const pixels = await original(() => ports.readImagePixels!({ fileId: source.id, timeout: Math.max(1, Math.min(120000, job.deadline - Date.now())) }));
            jobGuard(job);
            const data = filterOwnedImagePixels(pixels, spec, source.width, source.height, () => jobGuard(job));
            try {
              const image = await produced(job, () => ports.writeImagePixels!({ data, width: source.width, height: source.height, rowStride: source.width * 4, timeout: Math.max(1, Math.min(120000, job.deadline - Date.now())) }), new Set([source.id]), { width: source.width, height: source.height, mimeType: 'image/png' });
              await commit(image); return state();
            } finally { new Uint8Array(data).fill(0); }
          }, state);
        },
        undo() { mutable(); if (!cursor) fail('INVALID_ARGUMENT', 'No retained undo revision'); cursor--; revision++; return state(); },
        redo() { mutable(); if (cursor + 1 >= history.length) fail('INVALID_ARGUMENT', 'No retained redo revision'); cursor++; revision++; return state(); },
        exportImage(input: ImageEditorExportOptions = {}) {
          mutable(); const raw = fields(input, ['format', 'quality', 'timeout', 'signal']), options = waiting(raw), source = current();
          const normalized = imageOptions('cropImage', { fileId: source.id, rect: { x: 0, y: 0, width: source.width, height: source.height }, format: raw.format ?? 'png', quality: raw.quality ?? 80, timeout: ORIGINAL_TIMEOUT } as CropImageOptions) as CropImageOptions;
          return run(options, Date.now() + options.timeout, async job => produced(job, () => ports.cropImage(normalized), new Set([source.id]), { width: source.width, height: source.height, mimeType: 'image/' + (normalized.format ?? 'jpeg') }), image => { forget(image.id); return Object.freeze({ ...image }); });
        },
        dispose: close,
      });
      try {
        offOwner = owner?.onRetire(() => { void close().catch(() => {}); });
        await run(initial, deadline, async job => {
          if (ports.prepare) { await ports.prepare(); jobGuard(job); } if (!available()) fail('UNSUPPORTED');
          const raw = await original(() => ports.getImageInfo({ fileId: initial.fileId, timeout: ORIGINAL_TIMEOUT })); jobGuard(job);
          let snapshot: Record<string, unknown>; try { snapshot = sandboxFields(raw, ['width', 'height', 'encodedWidth', 'encodedHeight', 'orientation', 'mimeType', 'size']); } catch { fail('MEDIA_ERROR'); }
          const info = imageResult('getImageInfo', snapshot!) as ImageInfo;
          const baseline = await produced(job, () => ports.cropImage({ fileId: initial.fileId, rect: { x: 0, y: 0, width: info.width, height: info.height }, format: 'png', quality: 80, timeout: ORIGINAL_TIMEOUT }), new Set([initial.fileId]), { width: info.width, height: info.height, mimeType: 'image/png' });
          await commit(baseline); return context;
        });
        return context;
      } catch (error) { void close().catch(() => {}); throw new MizarError(privateCode(error), 'Owned image editor creation did not complete'); }
    },
    async dispose(): Promise<void> { disposed = true; const results = await Promise.all([...contexts].map(entry => entry.close().then(()=>true,()=>false))); if (results.some(value => !value)) fail('MEDIA_ERROR', 'Some editor physical/cleanup obligations remain owned'); },
  };
}
