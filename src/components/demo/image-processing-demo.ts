import { MizarError } from '@mizar/core';
import type { ManagedImage, Mizar, TaskContext, TaskHandle } from '@mizar/core';

type Services = Pick<Mizar, 'getCapabilities' | 'createTaskQueue' | 'chooseMedia' | 'releaseFiles'>;
export type ImageDemoPhase = 'idle' | 'choosing' | 'success' | 'cancelling' | 'cancelled' | 'releasing' | 'released' | 'error';
export interface ImageDemoSettings { width: number; cropEnabled: boolean; aspectRatio: number }
export interface ImageDemoResult { image: ManagedImage; settings: ImageDemoSettings }
export interface ImageDemoSnapshot {
  busy: boolean; phase: ImageDemoPhase; result: ImageDemoResult | null; error: unknown; ownedCount: number; retired: boolean;
}
interface Events { change?(snapshot: ImageDemoSnapshot): void; result?(result: ImageDemoResult): void; failure?(error: unknown): void }
const cancelled = () => new MizarError('CANCELLED', '图片选择已取消', { operation: 'imageDemo' });
const cloneResult = (value: ImageDemoResult): ImageDemoResult => ({ image: { ...value.image }, settings: { ...value.settings } });
function checkedSettings(value: Partial<ImageDemoSettings> = {}): ImageDemoSettings {
  const invalid = (): never => { throw new MizarError('INVALID_ARGUMENT', '请检查输出宽度和裁剪比例'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const width = value.width ?? 1280, cropEnabled = value.cropEnabled ?? true, aspectRatio = value.aspectRatio ?? 1;
  if (!Number.isInteger(width) || width < 1 || width > 8192 || typeof cropEnabled !== 'boolean'
    || typeof aspectRatio !== 'number' || !Number.isFinite(aspectRatio) || aspectRatio < 1 / 8192 || aspectRatio > 8192) invalid();
  return { width, cropEnabled, aspectRatio };
}

/** Business code receives only the final image; chooseMedia owns the picker, crop page and encoding. */
export function createImageProcessingDemo(mz: Services, events: Events = {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Set<string>();
  let hidden = false, retired = false, revision = 0, preservePicker = false;
  let pickerReturn: { resume(): void; cancel(): void } | undefined;
  let phase: ImageDemoPhase = 'idle', result: ImageDemoResult | null = null, error: unknown = null;
  let active: TaskHandle<ImageDemoResult> | undefined, pending: Promise<void> | undefined, closing: Promise<void> | undefined;
  const safely = (callback: () => void) => { try { callback(); } catch { /* Consumer errors cannot strand managed files. */ } };
  function runtimeAlive() {
    if (!queue.getStats().disposed) return true;
    // A replacement runtime owns a different managed-file namespace. Never
    // dispatch old IDs through the current facade after that fence retires.
    owned.clear(); result = null;
    if (!retired) { retired = true; phase = 'cancelled'; }
    pickerReturn?.cancel(); return false;
  }
  const current = (version: number) => runtimeAlive() && !retired && !hidden && revision === version;
  function snapshot(): ImageDemoSnapshot {
    runtimeAlive(); return { busy: !!pending, phase, result: result ? cloneResult(result) : null, error, ownedCount: owned.size, retired };
  }
  function notify() { safely(() => events.change?.(snapshot())); }
  function assertCurrent(version: number, context?: TaskContext) { context?.throwIfCancelled(); if (!current(version)) throw cancelled(); }
  function waitForPickerReturn(version: number, context: TaskContext): Promise<void> {
    context.throwIfCancelled();
    if (!runtimeAlive() || retired || revision !== version) throw cancelled();
    if (!hidden) return Promise.resolve();
    if (!preservePicker) throw cancelled();
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (cause?: unknown) => {
        if (settled) return;
        settled = true; context.signal.removeEventListener('abort', abort);
        if (pickerReturn === waiter) pickerReturn = undefined;
        if (cause) reject(cause); else resolve();
      };
      const abort = () => finish(cancelled()), waiter = { resume: () => finish(), cancel: abort };
      pickerReturn = waiter; context.signal.addEventListener('abort', abort, { once: true }); if (context.signal.aborted) abort();
    });
  }
  async function releaseOwned() {
    if (!runtimeAlive() || !owned.size) return;
    const ids = [...owned]; await mz.releaseFiles({ ids }); for (const id of ids) owned.delete(id);
  }
  function report(value: unknown) { error = value; phase = 'error'; safely(() => events.failure?.(value)); }
  function begin(work: () => Promise<void>) {
    const operation = Promise.resolve().then(work).finally(() => { if (pending === operation) pending = undefined; notify(); });
    pending = operation; notify(); return operation;
  }
  function choose(input: Partial<ImageDemoSettings> = {}): Promise<void> {
    if (!runtimeAlive()) { notify(); return Promise.resolve(); }
    if (pending || retired || hidden) return Promise.resolve();
    let settings: ImageDemoSettings;
    try { settings = checkedSettings(input); } catch (cause) { report(cause); notify(); return Promise.resolve(); }
    const version = ++revision; result = null; error = null; phase = 'choosing';
    return begin(async () => {
      let actual: Promise<ImageDemoResult> | undefined, output: ImageDemoResult | undefined, failure: unknown;
      try {
        assertCurrent(version);
        active = queue.submit(context => {
          actual = (async () => {
            try {
              for (const operation of ['chooseMedia', 'releaseFiles'] as const) {
                if (!mz.getCapabilities().operations[operation]) throw new MizarError('UNSUPPORTED', '当前平台未启用图片选择或临时文件管理能力', { operation });
              }
              await releaseOwned(); assertCurrent(version, context);
              const selection = await mz.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], width: settings.width,
                ...(settings.cropEnabled ? { crop: { aspectRatio: settings.aspectRatio } } : {}), timeout: 120000, signal: context.signal });
              if (runtimeAlive() && Array.isArray(selection?.files)) for (const file of selection.files) if (typeof file?.id === 'string' && file.id) owned.add(file.id);
              await waitForPickerReturn(version, context); assertCurrent(version, context);
              const image = selection?.files?.[0];
              if (selection?.files?.length !== 1 || !image || image.type !== 'image' || typeof image.id !== 'string' || !image.id || typeof image.path !== 'string' || !image.path
                || !Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width! < 1 || image.height! < 1 || image.width! > settings.width
                || !['image/jpeg', 'image/png'].includes(image.mimeType ?? '') || !Number.isSafeInteger(image.size) || image.size < 1) {
                throw new MizarError('MEDIA_ERROR', '图片选择未返回有效的处理结果');
              }
              return { image: { ...image } as ManagedImage, settings: { ...settings } };
            } catch (cause) { await releaseOwned().catch(() => {}); throw cause; }
          })(); return actual;
        });
        output = await active.result;
      } catch (cause) { failure = cause; }
      // A logical cancellation can precede a late platform result. Do not
      // allow another batch to overlap this operation's exact cleanup.
      await actual?.catch(() => {}); active = undefined;
      if (!current(version)) { result = null; await releaseOwned().catch(() => {}); phase = 'cancelled'; }
      else if (output) {
        result = cloneResult(output); phase = 'success'; notify();
        if (current(version)) safely(() => events.result?.(cloneResult(output)));
        if (!current(version)) { result = null; await releaseOwned().catch(() => {}); phase = 'cancelled'; }
      } else if ((failure as { code?: string })?.code === 'CANCELLED') { error = null; phase = 'cancelled'; }
      else report(failure);
    });
  }
  function cancel() {
    if (!pending) return;
    revision++; preservePicker = false; pickerReturn?.cancel(); result = null; error = null; phase = 'cancelling'; active?.cancel(); notify();
  }
  function release(): Promise<void> {
    if (pending) return pending;
    if (retired) return closing ?? Promise.resolve();
    const version = ++revision; result = null; error = null; phase = 'releasing';
    return begin(async () => {
      try { await releaseOwned(); phase = 'released'; }
      catch (cause) { if (current(version)) report(cause); else if (runtimeAlive() && !retired) { error = cause; phase = 'error'; } }
    });
  }
  function hide(options: { preservePicker?: boolean } = {}): Promise<void> {
    hidden = true;
    if (options.preservePicker && phase === 'choosing' && pending) { preservePicker = true; notify(); return pending; }
    preservePicker = false; pickerReturn?.cancel(); revision++; result = null; error = null;
    if (pending) { phase = 'cancelling'; active?.cancel(); notify(); return pending; }
    return release();
  }
  function show() { if (!retired) { hidden = false; preservePicker = false; pickerReturn?.resume(); notify(); } }
  function dispose(): Promise<void> {
    if (closing) return closing;
    const drain = hide(); retired = true;
    closing = drain.then(() => releaseOwned().catch(() => {})).finally(() => { queue.dispose(); result = null; notify(); }); return closing;
  }
  return { snapshot, choose, run: choose, cancel, release, hide, show, dispose };
}
