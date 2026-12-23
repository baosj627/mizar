import { MizarError } from '@mizar/core';
import type { MemoryWarning, MemoryWarningCapabilities, MemoryWarningUnsubscribe, Mizar, TaskContext, TaskHandle } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'getMemoryWarningCapabilities' | 'onMemoryWarning' | 'getNativeModuleCatalog' | 'getPluginInfo'>;
interface Subscription { off: MemoryWarningUnsubscribe; source: MemoryWarningCapabilities['source']; epoch: number; close?: Promise<void> }
export interface DiagnosticsSnapshot {
  busy: boolean; hidden: boolean; retired: boolean; subscribed: boolean;
  state: 'idle' | 'starting' | 'listening' | 'stopping' | 'stopped' | 'unknown';
  capabilities: MemoryWarningCapabilities | null; source: MemoryWarningCapabilities['source'];
  observedEvents: number; lastEvent: MemoryWarning | null; output: unknown;
}
/** Explicit controls only. A queued namespace owner is pure bookkeeping; mount
 * and show never query OS metadata, subscribe, or manufacture a warning. */
export function createDiagnosticsDemo(mz: Services, changed?: (state: DiagnosticsSnapshot) => void) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  let hidden = false, retired = false, revision = 0, sequence = 0, subscriptionEpoch = 0;
  let state: DiagnosticsSnapshot['state'] = 'idle', capabilities: MemoryWarningCapabilities | null = null, output: unknown = null;
  let observedEvents = 0, lastEvent: MemoryWarning | null = null, owned: Subscription | undefined;
  let pending: Promise<void> | undefined, retiring: Promise<void> | undefined, task: TaskHandle<unknown> | undefined;
  const alive = () => !retired && !queue.getStats().disposed;
  const current = (version: number) => alive() && !hidden && revision === version;
  const snapshot = (): DiagnosticsSnapshot => ({ busy: !!pending || !!retiring || state === 'unknown', hidden, retired: !alive(), subscribed: !!owned, state, capabilities: capabilities ? { ...capabilities } : null, source: owned?.source ?? lastEvent?.source ?? capabilities?.source ?? null, observedEvents, lastEvent: lastEvent ? { ...lastEvent } : null, output });
  const notify = () => { if (alive() && !hidden) try { changed?.(snapshot()); } catch { /* UI observers cannot undo actual retirement. */ } };
  const guard = (version: number, context: TaskContext) => { context.throwIfCancelled(); if (!current(version)) throw new MizarError('CANCELLED', '本诊断面板的页面或运行实例已结束'); };
  function release(original = owned): Promise<void> {
    if (!original) return Promise.resolve();
    if (original.close) return original.close;
    if (original === owned) state = 'stopping';
    const actual = Promise.resolve().then(() => original.off()).then(() => {
      if (owned === original) { owned = undefined; state = 'stopped'; }
    }).catch(error => { if (owned === original) state = 'unknown'; throw error; }).finally(() => {
      if (retiring === actual) retiring = undefined; notify();
    });
    original.close = actual; if (original === owned) retiring = actual; notify(); return actual;
  }
  function run(operation: string, work: (version: number, context: TaskContext) => Promise<unknown>): Promise<void> {
    if (!current(revision) || pending || retiring || state === 'unknown') return Promise.resolve();
    const version = ++revision, seq = ++sequence; output = null;
    let actual: Promise<unknown> | undefined;
    const job = Promise.resolve().then(async () => {
      let result: unknown, error: unknown;
      try { task = queue.submit(context => { guard(version, context); actual = work(version, context); return actual; }); result = await task.result; }
      catch (cause) { error = cause; }
      // Logical task cancellation is not a source-close ACK. Late registration
      // and its captured off Promise still own this panel's actual work slot.
      await actual?.catch(() => {}); task = undefined;
      if (current(version)) output = error ? { operation, seq, code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR', completed: false } : { operation, seq, result };
    }).finally(() => { if (pending === job) pending = undefined; notify(); });
    pending = job; notify(); return job;
  }
  function hide() { hidden = true; revision++; output = null; task?.cancel(); void release().catch(() => {}); }
  return {
    snapshot,
    capabilities: () => run('getMemoryWarningCapabilities', async (version, context) => {
      guard(version, context); const result = await mz.getMemoryWarningCapabilities(); guard(version, context); capabilities = { ...result }; return { ...result };
    }),
    start: () => run('onMemoryWarning', async (version, context) => {
      guard(version, context); if (owned) throw new MizarError('RESOURCE_EXHAUSTED', '本面板的原观察者仍在使用');
      if (!capabilities) throw new MizarError('NOT_INITIALIZED', '请先显式查询内存告警能力');
      if (!capabilities.subscribe) throw new MizarError('UNSUPPORTED', '当前平台没有真实内存压力回调；不会用后台事件替代');
      const source = capabilities.source, epoch = ++subscriptionEpoch; state = 'starting'; notify();
      try {
        const off = await mz.onMemoryWarning(event => {
          const originalStarting = current(version) && !context.cancelled && !owned && state === 'starting';
          const originalListening = alive() && !hidden && owned?.epoch === epoch && state === 'listening';
          if ((!originalStarting && !originalListening) || subscriptionEpoch !== epoch || event.source !== source) return;
          observedEvents++; lastEvent = { ...event }; notify();
        });
        const captured: Subscription = { off, source, epoch }; owned = captured;
        if (!current(version) || context.cancelled) { await release(captured); throw new MizarError('CANCELLED', '迟到的订阅只解除原观察者，不交给新页面'); }
        state = 'listening'; return { subscribed: true, source, observedEvents };
      } catch (error) { if (!owned && state === 'starting') state = 'idle'; throw error; }
    }),
    stop: () => run('onMemoryWarning.stop', async (version, context) => { guard(version, context); await release(); guard(version, context); return { stopped: !owned, sourceRetained: !!owned }; }),
    catalog: () => run('getNativeModuleCatalog', async (version, context) => { guard(version, context); const value = await mz.getNativeModuleCatalog(); guard(version, context); return value; }),
    appInfo: () => run("getPluginInfo('app-info')", async (version, context) => { guard(version, context); const value = mz.getPluginInfo('app-info'); guard(version, context); return value; }),
    async inspectStopReceipt() {
      if (!current(revision) || pending || retiring || !owned?.close) return;
      const captured = owned, version = ++revision, seq = ++sequence; output = null;
      try { await captured.close; if (current(version)) output = { operation: 'onMemoryWarning.stopReceipt', seq, result: { stopped: owned !== captured } }; }
      catch (error) { if (current(version)) output = { operation: 'onMemoryWarning.stopReceipt', seq, code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR', completed: false, sourceRetained: true }; }
      notify();
    },
    hide,
    show() { if (!alive()) return; hidden = false; notify(); },
    dispose() { if (retired) return; hide(); retired = true; queue.dispose(); },
  };
}
