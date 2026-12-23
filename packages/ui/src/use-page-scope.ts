import { getCurrentScope, onScopeDispose, useOptionalPageContext } from '@mizar/vue';
import { mz, MizarError } from '@mizar/core';
import type { EventListener, EventListenOptions, LoadingLease, LoadingLeaseInput, ModalOptions } from '@mizar/core';
import { createCancellationController } from '@mizar/core/internal/cancellation';
import { createPageTimers } from './page-timers.ts';

type Cleanup = () => unknown;
type Controller = ReturnType<typeof createCancellationController>;
type Lease = { pending: Promise<LoadingLease>; id?: string };
const totals = { scopes: 0, timers: 0, loading: 0, modals: 0, cleanups: 0, late: 0, errors: 0 };
/** 只保留数字，不持有页面、回调、查询参数或文件。 */
export function getPageResourceStats() { return { ...totals }; }

/** 在 setup 中创建。每次调用独立持有资源，同路由、同一分栏也不会互相关闭。 */
export function usePageScope(debugLabel = '') {
  if (!getCurrentScope()) throw new Error('usePageScope 必须在组件 setup 中调用');
  const page = useOptionalPageContext();
  let disposed = false, generation = 0, visible = page?.visible ?? true;
  let cancellation: Controller | undefined;
  let cleanups: Set<Cleanup> | undefined, leases: Set<Lease> | undefined, modals: Set<Controller> | undefined;
  const alive = () => !disposed && !page?.unloaded;
  const active = () => alive() && (page?.visible ?? visible);
  let timers: ReturnType<typeof createPageTimers> | undefined;
  let warned = false;
  function late() {
    totals.late++;
    if (debugLabel && !warned && !alive()) {
      warned = true;
      console.warn('[Mizar] 页面已销毁，已拦截迟到的资源申请', debugLabel);
    }
  }
  const clock = () => timers ??= createPageTimers(alive, active, delta => { totals.timers += delta; }, late);
  totals.scopes++;
  function failed() {
    totals.errors++;
    if (debugLabel) console.warn('[Mizar] 页面资源释放失败', debugLabel);
  }
  function safely(work: Cleanup) {
    try { const result = work(); if (result) void Promise.resolve(result).catch(failed); }
    catch { failed(); }
  }
  function own(cleanup: Cleanup) {
    const release = () => {
      if (!cleanups?.delete(release)) return;
      totals.cleanups--;
      safely(cleanup);
    };
    if (alive()) { (cleanups ??= new Set()).add(release); totals.cleanups++; }
    else { late(); safely(cleanup); }
    return release;
  }
  function forget(item: Lease) { if (leases?.delete(item)) totals.loading--; }
  function showLoading(options?: Parameters<typeof mz.showLoading>[0]) {
    // 不让隐藏页面的一次展示失败中断已经开始的提交。
    if (!active()) { late(); return Promise.resolve({ id: '' }); }
    const item: Lease = { pending: mz.showLoading(options) };
    (leases ??= new Set()).add(item); totals.loading++;
    void item.pending.then(lease => { item.id = lease.id; }, () => forget(item));
    return item.pending;
  }
  async function hideLoading(input?: LoadingLeaseInput) {
    const resolved = input === undefined ? undefined : await input;
    if (!leases?.size) return;
    const id = typeof resolved === 'string' ? resolved : resolved?.id;
    const item = input === undefined ? [...leases].pop() : id ? [...leases].find(entry => entry.id === id) : undefined;
    if (!item) return;
    forget(item);
    await mz.hideLoading(item.pending);
  }
  async function showModal(options: ModalOptions) {
    if (!active()) { late(); throw new MizarError('CANCELLED', '页面弹窗已取消'); }
    if (options.signal?.aborted) throw new MizarError('CANCELLED', '页面弹窗已取消');
    const owner = createCancellationController();
    const abort = () => owner.abort();
    totals.modals++; (modals ??= new Set()).add(owner);
    try {
      options.signal?.addEventListener('abort', abort, { once: true });
      const result = await mz.showModal({ ...options, signal: owner.signal });
      if (owner.signal.aborted || !active()) throw new MizarError('CANCELLED', '页面弹窗已取消');
      return result;
    } finally {
      if (modals.delete(owner)) totals.modals--;
      options.signal?.removeEventListener('abort', abort);
    }
  }
  function hide() {
    visible = false;
    generation++;
    timers?.pause();
    const pending = cancellation;
    cancellation = undefined;
    if (pending) safely(() => pending.abort());
    if (modals) for (const owner of modals) {
      modals.delete(owner); totals.modals--;
      safely(() => owner.abort());
    }
    if (leases) for (const item of leases) {
      forget(item);
      safely(() => mz.hideLoading(item.pending));
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    offShow?.(); offHide?.(); offUnload?.();
    hide();
    timers?.dispose();
    if (cleanups) for (const release of [...cleanups].reverse()) release();
    totals.scopes--;
    if (debugLabel && (leases?.size || modals?.size || cleanups?.size)) console.warn('[Mizar] 页面资源未清空', debugLabel);
  }
  const offShow = page?.on('show', () => { visible = true; timers?.resume(); });
  const offHide = page?.on('hide', hide);
  const offUnload = page?.on('unload', dispose);
  onScopeDispose(dispose);
  if (page?.unloaded) dispose();
  return {
    get alive() { return alive(); }, get visible() { return active(); },
    /** 仅交给可取消的页面读取，不用于支付、提交或多个页面共享的请求。 */
    get signal() {
      if (!active()) { const stopped = createCancellationController(); stopped.abort(); return stopped.signal; }
      return (cancellation ??= createCancellationController()).signal;
    },
    capture() {
      const start = generation, valid = active();
      return () => valid && start === generation && active();
    },
    own, dispose,
    on<T>(event: string, listener: EventListener<T>, options?: EventListenOptions) {
      if (!alive()) { late(); return () => {}; }
      const stop = mz.on<T>(event, value => { if (active()) return listener(value); }, options);
      const signal = options?.signal;
      const release = own(() => { signal?.removeEventListener('abort', release); stop(); });
      if (signal?.aborted) release();
      else signal?.addEventListener('abort', release, { once: true });
      return release;
    },
    get setTimeout() { return clock().foreground.setTimeout; },
    get setInterval() { return clock().foreground.setInterval; },
    get clearTimeout() { return clock().foreground.clearTimeout; },
    get clearInterval() { return clock().foreground.clearInterval; },
    get lifetime() { return clock().lifetime; },
    showLoading, hideLoading, showModal,
    async hideModal() { if (modals) [...modals].pop()?.abort(); },
    async showToast(options: Parameters<typeof mz.showToast>[0]) { if (active()) await mz.showToast(options); },
  };
}
export type PageScope = ReturnType<typeof usePageScope>;
