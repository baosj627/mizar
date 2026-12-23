import type { Mizar, TaskHandle, TransferProgress, UploadFileResult } from '@mizar/core';
import type { MzUploadError, MzUploadItem, MzUploadProps, MzUploadSnapshot } from './upload.ts';
type Services = Pick<Mizar, 'chooseMedia' | 'uploadFile' | 'releaseMedia' | 'previewImage' | 'createTaskQueue'>;
interface Entry extends MzUploadItem { revision: number; task?: TaskHandle<UploadFileResult> }
interface Events { change?(value: MzUploadSnapshot): void; response?(item: MzUploadItem): void; error?(event: MzUploadError): void }
const quota = (value: number | undefined, fallback: number, maximum: number, minimum = 1) => Number.isSafeInteger(value) ? Math.max(minimum, Math.min(maximum, value!)) : fallback;
const failure = (code: string, message: string) => Object.assign(new Error(message), { code });
const errorInfo = (error: unknown) => ({ code: typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'SYSTEM_ERROR', message: error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error) });
const clone = (item: MzUploadItem): MzUploadItem => ({ file: { ...item.file }, status: item.status, progress: item.progress ? { ...item.progress } : null, ...(item.response ? { response: { ...item.response, headers: { ...item.response.headers } } } : {}), ...(item.error ? { error: { ...item.error } } : {}) });
let sequence = 0;
/** Package-private state machine. The component supplies only the mz facade. */
export function createUploadController(api: Services, config: () => MzUploadProps, events: Events = {}) {
  const owner = 'mz-upload-' + ++sequence; const initial = config();
  const uploads = api.createTaskQueue({ concurrency: quota(initial.concurrency, 2, 4), maxPending: quota(initial.maxPending, 16, 64, 0) });
  const picker = api.createTaskQueue({ concurrency: 1, maxPending: 0 });
  // A facade call is not runtime-bound. Keep this empty, runtime-owned queue
  // alive until late resource cleanup settles, and never send old ids to a
  // newly configured mz runtime after its disposal signal.
  const lifetime = api.createTaskQueue({ concurrency: 1, maxPending: 0 });
  const entries = new Map<string, Entry>(); const pendingRelease = new Set<string>(); const releases = new Map<string, Promise<void>>();
  let disposed = false; let hidden = false; let choosing = false; let chooseRevision = 0; let chooseTask: TaskHandle<void> | undefined;
  let activeWork = 0; let lifetimeClosed = false; let retired = false;
  function safely(callback: () => void) { try { callback(); } catch { /* Observers cannot change resource or task ownership. */ } }
  function snapshot(): MzUploadSnapshot { return { items: [...entries.values()].map(clone), choosing, hidden, disposed, cleanupPending: pendingRelease.size }; }
  function notify() { safely(() => events.change?.(snapshot())); }
  function report(operation: MzUploadError['operation'], error: unknown, fileId?: string) { safely(() => events.error?.({ operation, error, ...(fileId ? { fileId } : {}) })); }
  function runtimeAlive() {
    if (!lifetime.getStats().disposed) return true;
    if (!lifetimeClosed && !retired) {
      retired = true; disposed = true; hidden = true; choosing = false; ++chooseRevision; entries.clear(); pendingRelease.clear();
      report('upload', failure('CANCELLED', '上传组件所属运行时已销毁，请重新挂载组件')); notify();
    }
    return false;
  }
  function closeLifetime() { if (disposed && activeWork === 0 && releases.size === 0 && pendingRelease.size === 0 && !lifetimeClosed) { lifetimeClosed = true; lifetime.dispose(); } }
  function limits() { const value = config(); return { count: quota(value.maxCount, 9, 32), file: quota(value.maxFileBytes, 50 * 1024 * 1024, 50 * 1024 * 1024), total: quota(value.maxTotalBytes, 128 * 1024 * 1024, 256 * 1024 * 1024) }; }
  function releaseOne(id: string): Promise<void> {
    if (!runtimeAlive()) return Promise.resolve();
    const existing = releases.get(id); if (existing) return existing;
    pendingRelease.add(id);
    const work = Promise.resolve().then(() => runtimeAlive() ? api.releaseMedia({ ids: [id] }) : undefined).then(() => { pendingRelease.delete(id); }, error => report('release', error, id)).finally(() => { releases.delete(id); notify(); closeLifetime(); });
    releases.set(id, work); return work;
  }
  async function release(ids: string[]) { await Promise.all([...new Set(ids)].map(releaseOne)); notify(); return ids.every(id => !pendingRelease.has(id)); }
  const accepts = (entry: Entry, revision: number) => runtimeAlive() && !disposed && entries.get(entry.file.id) === entry && entry.revision === revision;
  function cancelChoose() { ++chooseRevision; chooseTask?.cancel(); chooseTask = undefined; choosing = false; }
  function cancel(id?: string) {
    if (!runtimeAlive()) return;
    for (const entry of entries.values()) {
      if ((id === undefined || id === entry.file.id) && (entry.status === 'queued' || entry.status === 'uploading')) {
        entry.revision++; entry.task?.cancel(); entry.task = undefined; entry.status = 'cancelled'; entry.error = undefined;
      }
    }
    notify();
  }
  async function choose() {
    if (!runtimeAlive() || disposed || hidden || choosing || config().disabled) return false;
    const allowed = limits(); const remaining = allowed.count - entries.size;
    if (remaining <= 0) { report('choose', failure('RESOURCE_EXHAUSTED', '已达到文件数量上限')); return false; }
    const requested = config().choose ?? {}; const count = requested.sourceType?.length === 1 && requested.sourceType[0] === 'camera' ? 1 : Math.min(9, remaining);
    const version = ++chooseRevision; choosing = true; notify();
    try {
      if (disposed || version !== chooseRevision) return false;
      chooseTask = picker.submit(async context => {
        if (!runtimeAlive() || disposed || version !== chooseRevision) throw failure('CANCELLED', '选择任务已取消');
        activeWork++;
        try {
        const result = await api.chooseMedia({ ...requested, mediaType: requested.mediaType ? [...requested.mediaType] : ['image'], sourceType: requested.sourceType ? [...requested.sourceType] : ['album'], count, signal: context.signal });
        if (!runtimeAlive()) return;
        const rejected = new Set<string>();
        for (const file of result.files) {
          if (!file || typeof file.id !== 'string' || !file.id || entries.has(file.id)) continue;
          if (disposed || context.cancelled || version !== chooseRevision) { rejected.add(file.id); continue; }
          const current = limits(); const used = [...entries.values()].reduce((sum, entry) => sum + entry.file.size, 0);
          const valid = typeof file.path === 'string' && !!file.path && ['image', 'video'].includes(file.type) && Number.isSafeInteger(file.size) && file.size >= 0;
          if (!valid || pendingRelease.has(file.id) || entries.size >= current.count || file.size > current.file || used + file.size > current.total) {
            rejected.add(file.id); report('choose', failure(valid ? 'RESOURCE_EXHAUSTED' : 'MEDIA_ERROR', '文件无效或超出数量/大小限制'), file.id); continue;
          }
          entries.set(file.id, { file: { ...file }, status: 'selected', progress: null, revision: 0 });
        }
        notify(); await release([...rejected].filter(id => !entries.has(id)));
        } finally { activeWork--; closeLifetime(); }
      }, { owner });
      await chooseTask.result; return !disposed && version === chooseRevision;
    } catch (error) { if (!disposed && version === chooseRevision && errorInfo(error).code !== 'CANCELLED') report('choose', error); return false; }
    finally { runtimeAlive(); if (version === chooseRevision) { choosing = false; chooseTask = undefined; notify(); } }
  }
  async function upload(id?: string) {
    if (!runtimeAlive() || disposed || hidden || config().disabled) return false;
    const request = config().upload;
    if (!request?.url?.trim()) { report('upload', failure('INVALID_ARGUMENT', '尚未配置上传地址')); return false; }
    // Snapshot the user-approved endpoint and fields when explicitly submitted,
    // not later when a queued upload obtains a concurrency slot.
    const options = { ...request, headers: { ...request.headers }, formData: { ...request.formData } };
    const selected = [...entries.values()].filter(entry => (id === undefined || entry.file.id === id) && ['selected', 'error', 'cancelled'].includes(entry.status));
    if (!selected.length) return false;
    const results: Promise<unknown>[] = [];
    for (const entry of selected) {
      const revision = ++entry.revision; entry.status = 'queued'; entry.progress = null; entry.response = undefined; entry.error = undefined;
      try {
        const task = uploads.submit(async context => {
          context.throwIfCancelled(); if (!accepts(entry, revision)) throw failure('CANCELLED', '文件已移除');
          entry.status = 'uploading'; notify();
          context.throwIfCancelled(); if (!accepts(entry, revision)) throw failure('CANCELLED', '文件已移除');
          activeWork++;
          try { return await api.uploadFile({ ...options, fileId: entry.file.id, signal: context.signal, onProgress(progress: TransferProgress) {
            if (!accepts(entry, revision) || context.cancelled) return;
            if (!Number.isFinite(progress.loaded) || progress.loaded < 0 || progress.loaded < (entry.progress?.loaded ?? 0)) return;
            entry.progress = { ...progress }; notify();
          } }); } finally { activeWork--; closeLifetime(); }
        }, { owner });
        entry.task = task;
        results.push(task.result.then(response => {
          if (!accepts(entry, revision)) return;
          entry.response = { ...response, headers: { ...response.headers } }; entry.status = response.statusCode >= 200 && response.statusCode < 300 ? 'transferred' : 'error';
          if (entry.status === 'error') entry.error = { code: 'HTTP_ERROR', message: `HTTP ${response.statusCode}` };
          // No JSON interpretation: even a 2xx body may report business failure.
          safely(() => events.response?.(clone(entry)));
        }, error => {
          if (!accepts(entry, revision)) return;
          entry.error = errorInfo(error); entry.status = entry.error.code === 'CANCELLED' ? 'cancelled' : 'error'; if (entry.status === 'error') report('upload', error, entry.file.id);
        }).finally(() => { if (accepts(entry, revision)) { entry.task = undefined; notify(); } }));
      } catch (error) { entry.status = 'error'; entry.error = errorInfo(error); report('upload', error, entry.file.id); }
    }
    notify(); await Promise.all(results); return results.length > 0;
  }
  async function remove(id: string) { if (!runtimeAlive()) return false; const entry = entries.get(id); if (!entry) return false; cancel(id); entries.delete(id); notify(); return release([id]); }
  async function clear() { if (!runtimeAlive()) return false; cancelChoose(); cancel(); const ids = [...entries.keys(), ...pendingRelease]; entries.clear(); notify(); return release(ids); }
  async function preview(id: string) {
    if (!runtimeAlive()) return false;
    const entry = entries.get(id); if (disposed || hidden || config().disabled || !entry || entry.file.type !== 'image') return false;
    const images = [...entries.values()].filter(item => item.file.type === 'image');
    try { await api.previewImage({ urls: images.map(item => item.file.path), current: images.indexOf(entry) }); return runtimeAlive() && !disposed && entries.get(id) === entry; }
    catch (error) { if (!disposed) report('preview', error, id); return false; }
  }
  function hide() { hidden = true; if (config().cancelOnHide !== false) cancel(); notify(); }
  function show() { if (!runtimeAlive() || disposed) return; hidden = false; notify(); }
  async function dispose() { if (!runtimeAlive()) return false; if (!disposed) { disposed = true; cancelChoose(); picker.dispose(); cancel(); uploads.dispose(); } const done = await clear(); closeLifetime(); return done; }
  return { snapshot: () => { runtimeAlive(); return snapshot(); }, choose, upload, retry: (id: string) => upload(id), cancel, remove, clear, retryCleanup: () => release([...pendingRelease]), preview, hide, show, dispose };
}
