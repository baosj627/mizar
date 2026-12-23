import { MizarError } from '@mizar/core';
import type { ImageInfo, ManagedFile, Mizar, ModalResult, ScanCodeResult, SaveImageToPhotosAlbumResult, TaskContext, TaskHandle } from '@mizar/core';

type Services = Pick<Mizar, 'getCapabilities' | 'createTaskQueue' | 'chooseMedia' | 'downloadFile' | 'getImageInfo' | 'scanImage' | 'saveImageToPhotosAlbum' | 'showModal' | 'releaseFiles'>;
export const imageActionsFixtureText = 'mizar:scan-image:fixture-v1';
export const imageActionsSaveWarning = '这会把当前图片写入系统相册，可能出现权限提示。取消或超时只结束等待，不保证图片尚未保存；请先检查相册，不要自动重试。释放本示例临时文件不会删除已经保存的相册图片。是否继续？';
export type ImageActionsPhase = 'idle' | 'choosing' | 'downloading' | 'inspecting' | 'ready' | 'scanning' | 'confirming' | 'saving' | 'success' | 'declined' | 'cancelling' | 'cancelled' | 'releasing' | 'released' | 'error';
export interface ImageActionsSource { file: ManagedFile; info: ImageInfo; origin: 'album' | 'fixture' }
export type ImageActionsResult = { operation: 'scanImage'; data: ScanCodeResult; fixtureMatches?: boolean } | { operation: 'saveImageToPhotosAlbum'; data: SaveImageToPhotosAlbumResult };
export interface ImageActionsCapabilities {
  target: string; environment: string; overlay: boolean;
  operations: Pick<ReturnType<Mizar['getCapabilities']>['operations'], 'chooseMedia' | 'downloadFile' | 'getImageInfo' | 'scanImage' | 'saveImageToPhotosAlbum' | 'releaseFiles'>;
}
export interface ImageActionsSnapshot {
  busy: boolean; phase: ImageActionsPhase; source: ImageActionsSource | null; result: ImageActionsResult | null; error: unknown;
  ownedCount: number; retired: boolean; saveOutcome: 'not-started' | 'pending' | 'saved' | 'unknown'; capabilities: ImageActionsCapabilities;
}
interface Events { change?(value: ImageActionsSnapshot): void; result?(value: ImageActionsResult): void; failure?(error: unknown): void }
type Output = { source: ImageActionsSource } | { result: ImageActionsResult } | { declined: true };
const cancelled = () => new MizarError('CANCELLED', '图片操作等待已取消', { operation: 'imageActionsDemo' });
const cloneSource = (value: ImageActionsSource): ImageActionsSource => ({ ...value, file: { ...value.file }, info: { ...value.info } });
const cloneResult = (value: ImageActionsResult): ImageActionsResult => value.operation === 'scanImage' ? { ...value, data: { ...value.data } } : { ...value, data: { ...value.data } };

/** This explicit fixture button never uses a selected file or an arbitrary URL. */
export function imageActionsFixture(apiUrl: string, environment: string) {
  const local = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/api\/capability(?:\?[^#]*)?$/.test(apiUrl);
  return { url: apiUrl.replace(/\/api\/capability(?:\?.*)?$/, '/api/image/qr.png'), enabled: environment === 'development' && local };
}

/** Owns its selection/download only. No upload, URL opening, global permission request or borrowed ids. */
export function createImageActionsDemo(mz: Services, apiUrl: string, events: Events = {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  function readCapabilities(): ImageActionsCapabilities {
    const value = mz.getCapabilities(), operations = value.operations;
    return { target: value.target, environment: value.environment, overlay: value.overlay, operations: {
      chooseMedia: operations.chooseMedia, downloadFile: operations.downloadFile, getImageInfo: operations.getImageInfo,
      scanImage: operations.scanImage, saveImageToPhotosAlbum: operations.saveImageToPhotosAlbum, releaseFiles: operations.releaseFiles,
    } };
  }
  let capabilities = readCapabilities();
  const fixture = imageActionsFixture(apiUrl, capabilities.environment), owned = new Set<string>();
  let hidden = false, retired = false, revision = 0, cleanupOnSettle = false;
  let phase: ImageActionsPhase = 'idle', source: ImageActionsSource | null = null, result: ImageActionsResult | null = null, error: unknown = null;
  let saveOutcome: ImageActionsSnapshot['saveOutcome'] = 'not-started';
  let active: TaskHandle<Output> | undefined, pending: Promise<void> | undefined, closing: Promise<void> | undefined;
  const safely = (callback: () => void) => { try { callback(); } catch { /* Consumers must not interrupt owner cleanup. */ } };
  function runtimeAlive() {
    if (!queue.getStats().disposed) return true;
    // mz is a stable facade. An old queue is the fence against dispatching its
    // ids to a replacement runtime; that old adapter owns late-result cleanup.
    owned.clear(); source = null; result = null; retired = true; phase = 'cancelled';
    if (saveOutcome === 'pending') saveOutcome = 'unknown';
    return false;
  }
  const current = (version: number) => runtimeAlive() && !retired && !hidden && version === revision;
  function snapshot(): ImageActionsSnapshot {
    runtimeAlive(); return { busy: !!pending, phase, source: source ? cloneSource(source) : null, result: result ? cloneResult(result) : null, error, ownedCount: owned.size, retired, saveOutcome, capabilities: { ...capabilities, operations: { ...capabilities.operations } } };
  }
  function notify() { safely(() => events.change?.(snapshot())); }
  function assertCurrent(version: number, context?: TaskContext) { context?.throwIfCancelled(); if (!current(version)) throw cancelled(); }
  function requireOperation(operation: keyof ImageActionsCapabilities['operations']) {
    capabilities = readCapabilities();
    if (!capabilities.operations[operation]) throw new MizarError('UNSUPPORTED', `当前平台不支持 ${operation}`, { operation });
  }
  async function releaseOwned() {
    if (!runtimeAlive()) return;
    const ids = [...owned]; if (!ids.length) { cleanupOnSettle = false; return; }
    await mz.releaseFiles({ ids }); for (const id of ids) owned.delete(id);
    cleanupOnSettle = false;
  }
  function begin(work: () => Promise<void>) {
    const operation = Promise.resolve().then(work).finally(() => { if (pending === operation) pending = undefined; notify(); });
    pending = operation; notify(); return operation;
  }
  function report(cause: unknown) { error = cause; phase = 'error'; safely(() => events.failure?.(cause)); }
  function run(next: ImageActionsPhase, work: (version: number, context: TaskContext) => Promise<Output>): Promise<void> {
    if (!runtimeAlive()) { notify(); return Promise.resolve(); }
    if (hidden || retired || pending) return Promise.resolve();
    const version = ++revision; phase = next; result = null; error = null;
    return begin(async () => {
      let actual: Promise<Output> | undefined, output: Output | undefined, failure: unknown;
      try { assertCurrent(version); active = queue.submit(context => { actual = work(version, context); return actual; }); output = await active.result; }
      catch (cause) { failure = cause; }
      // A TaskHandle settles before uncancellable platform work. Keep the demo
      // guard/fence until our actual API promise and late-file cleanup drain.
      await actual?.catch(() => {}); active = undefined;
      if (!current(version)) {
        if (hidden || retired || cleanupOnSettle) { source = null; result = null; await releaseOwned().catch(() => {}); }
        if (saveOutcome === 'pending') saveOutcome = 'unknown';
        phase = 'cancelled';
      } else if (output && 'source' in output) { source = cloneSource(output.source); phase = 'ready'; }
      else if (output && 'declined' in output) { phase = 'declined'; }
      else if (output && 'result' in output) {
        result = cloneResult(output.result); phase = 'success';
        if (result.operation === 'saveImageToPhotosAlbum') saveOutcome = 'saved';
        notify(); if (current(version)) safely(() => events.result?.(cloneResult(output.result)));
        if (!current(version)) { result = null; if (hidden || retired || cleanupOnSettle) { source = null; await releaseOwned().catch(() => {}); } phase = 'cancelled'; }
      } else {
        if (saveOutcome === 'pending') saveOutcome = 'unknown';
        if ((failure as { code?: string })?.code === 'CANCELLED') phase = 'cancelled'; else report(failure);
      }
    });
  }
  function acquire(origin: ImageActionsSource['origin']) {
    if (origin === 'fixture' && !fixture.enabled) return Promise.resolve();
    return run(origin === 'fixture' ? 'downloading' : 'choosing', async (version, context) => {
      source = null; notify(); assertCurrent(version, context);
      try {
        requireOperation('releaseFiles'); requireOperation('getImageInfo'); requireOperation(origin === 'fixture' ? 'downloadFile' : 'chooseMedia');
        await releaseOwned(); assertCurrent(version, context);
        let file: ManagedFile;
        if (origin === 'fixture') {
          const value = await mz.downloadFile({ url: fixture.url, maxBytes: 65536, allowInsecureLocalhost: true, timeout: 15000, signal: context.signal });
          if (runtimeAlive()) owned.add(value.file.id); assertCurrent(version, context);
          if (value.statusCode < 200 || value.statusCode >= 300) throw new MizarError('NETWORK_ERROR', `二维码示例下载失败，HTTP ${value.statusCode}`);
          file = value.file;
        } else {
          const value = await mz.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album'], timeout: 120000, signal: context.signal });
          if (runtimeAlive()) for (const item of value.files) owned.add(item.id);
          assertCurrent(version, context);
          if (value.files.length !== 1 || value.files[0]?.type !== 'image') throw new MizarError('MEDIA_ERROR', '选择器没有返回一张图片');
          file = value.files[0];
        }
        phase = 'inspecting'; notify(); assertCurrent(version, context);
        const info = await mz.getImageInfo({ fileId: file.id, timeout: 30000, signal: context.signal });
        assertCurrent(version, context);
        return { source: { file: { ...file }, info: { ...info }, origin } };
      } catch (cause) { await releaseOwned().catch(() => {}); throw cause; }
    });
  }
  function scan() {
    if (!source) return Promise.resolve();
    return run('scanning', async (version, context) => {
      assertCurrent(version, context); requireOperation('scanImage');
      const input = source!;
      const data = await mz.scanImage({ fileId: input.file.id, scanType: ['qrCode'], timeout: 30000, signal: context.signal });
      assertCurrent(version, context);
      return { result: { operation: 'scanImage', data: { ...data }, ...(input.origin === 'fixture' ? { fixtureMatches: data.result === imageActionsFixtureText } : {}) } };
    });
  }
  // showModal has no per-caller dismissal API. Cancel our wait and fence the late
  // confirmation; never dismiss a different page's global modal or start a save.
  function requestSaveConfirmation(context: TaskContext): Promise<ModalResult> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (value?: ModalResult, cause?: unknown) => {
        if (settled) return; settled = true; context.signal.removeEventListener('abort', abort);
        if (cause) reject(cause); else resolve(value!);
      };
      const abort = () => finish(undefined, cancelled());
      context.signal.addEventListener('abort', abort, { once: true });
      if (context.signal.aborted) { abort(); return; }
      try { Promise.resolve(mz.showModal({ title: '确认保存到系统相册', content: imageActionsSaveWarning, showCancel: true })).then(value => finish(value), cause => finish(undefined, cause)); }
      catch (cause) { finish(undefined, cause); }
    });
  }
  function save() {
    if (!source) return Promise.resolve();
    return run('confirming', async (version, context) => {
      assertCurrent(version, context); requireOperation('saveImageToPhotosAlbum');
      const decision = await requestSaveConfirmation(context); assertCurrent(version, context);
      if (!decision.confirm) return { declined: true };
      phase = 'saving'; notify(); assertCurrent(version, context);
      saveOutcome = 'pending'; notify(); assertCurrent(version, context);
      const data = await mz.saveImageToPhotosAlbum({ fileId: source!.file.id, timeout: 120000, signal: context.signal });
      assertCurrent(version, context);
      return { result: { operation: 'saveImageToPhotosAlbum', data: { ...data } } };
    });
  }
  function cancel() {
    if (!pending || phase === 'releasing' || phase === 'cancelling') return;
    revision++; phase = 'cancelling'; result = null; error = null;
    if (saveOutcome === 'pending') saveOutcome = 'unknown'; active?.cancel(); notify();
  }
  function release(): Promise<void> {
    if (!runtimeAlive()) { notify(); return Promise.resolve(); }
    if (pending) return pending;
    if (retired) return closing ?? Promise.resolve();
    const version = ++revision; source = null; result = null; error = null; phase = 'releasing';
    return begin(async () => {
      try { await releaseOwned(); phase = 'released'; }
      catch (cause) { if (current(version)) report(cause); else if (runtimeAlive() && !retired) { error = cause; phase = 'error'; } }
    });
  }
  function hide(): Promise<void> {
    hidden = true; cleanupOnSettle = true; revision++; source = null; result = null; error = null;
    if (saveOutcome === 'pending') saveOutcome = 'unknown';
    if (pending) { phase = 'cancelling'; active?.cancel(); notify(); return pending; }
    return release();
  }
  function show() { if (runtimeAlive() && !retired) { hidden = false; capabilities = readCapabilities(); notify(); } }
  function dispose(): Promise<void> {
    if (closing) return closing;
    const drain = hide(); retired = true;
    closing = drain.then(() => releaseOwned().catch(() => {})).finally(() => { queue.dispose(); source = null; result = null; notify(); });
    return closing;
  }
  return { fixture, snapshot, choose: () => acquire('album'), downloadFixture: () => acquire('fixture'), scan, save, cancel, release, hide, show, dispose };
}
