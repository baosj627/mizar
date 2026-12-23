import type { Mizar, PerformanceCapabilities, PerformanceContext, PerformanceContextState, PerformanceFrameSample, PerformanceSnapshot, TaskContext } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'createPerformanceContext'>;
export interface PerformanceDemoState {
  busy: boolean; hidden: boolean; retired: boolean; hasContext: boolean; cleanupUnknown: boolean;
  contextState: PerformanceContextState | null; capabilities: PerformanceCapabilities | null;
  snapshot: PerformanceSnapshot | null; sample: PerformanceFrameSample | null; sampleCount: number; output: unknown;
}
/** One original page/runtime queue and one actual context. No eager metric reads,
 * polling, replacement facade calls, fabricated FPS or cleanup acknowledgement. */
export function createPerformanceContextDemo(mz: Services, pageActive: () => boolean, change: (state: PerformanceDemoState) => void = () => {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owner = 'performance-demo';
  let hidden = false, retired = false, revision = 0, working = false, closingPending = false, cleanupUnknown = false;
  let context: PerformanceContext | undefined, closing: Promise<void> | undefined;
  let capabilities: PerformanceCapabilities | null = null, snapshot: PerformanceSnapshot | null = null, sample: PerformanceFrameSample | null = null, sampleCount = 0, output: unknown = null;
  const alive = () => !queue.getStats().disposed;
  const current = (version = revision) => alive() && !retired && !hidden && pageActive() && version === revision;
  function contextState(): PerformanceContextState | null { try { return context ? { ...context.getState() } : null; } catch { cleanupUnknown = true; return null; } }
  function state(): PerformanceDemoState { const actual = contextState(); return { busy: working || closingPending || cleanupUnknown || actual?.pending === true || actual?.cleanupUnknown === true, hidden, retired: retired || !alive(), hasContext: !!context, cleanupUnknown: cleanupUnknown || actual?.cleanupUnknown === true, contextState: actual, capabilities, snapshot, sample, sampleCount, output }; }
  const notify = () => { if (current()) { try { change(state()); } catch { /* Report consumers cannot retire an OS source. */ } } };
  function report(error: unknown) { let code = 'SYSTEM_ERROR'; try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && 'value' in d && typeof d.value === 'string') code = d.value; } catch {} return { code, message: '实际采样或清理未完成；不重试状态未知的系统移除。' }; }
  function close(): Promise<void> {
    if (closing) return closing; const captured = context; if (!captured) return Promise.resolve();
    closingPending = true;
    closing = Promise.resolve().then(() => captured.dispose()).then(() => {
      if (context === captured) { context = undefined; cleanupUnknown = false; }
    }, error => { cleanupUnknown = true; throw error; }).finally(() => {
      closingPending = false;
      // Failed acknowledgement stays cached and quarantined. Never retry OS close.
      if (!context && !cleanupUnknown) closing = undefined;
      notify();
    });
    void closing.catch(() => {}); notify(); return closing;
  }
  async function ensure(task: TaskContext, version: number): Promise<PerformanceContext> {
    task.throwIfCancelled(); if (!current(version)) throw { code: 'CANCELLED' };
    if (context) return context;
    let created: PerformanceContext;
    try { created = await mz.createPerformanceContext({ timeout: 5000, signal: task.signal }); }
    catch (error) {
      const code = report(error).code;
      // A logical preparation deadline can expire before the actual capability
      // read settles. There is no returned handle/physical ACK to refund here.
      if (!['UNSUPPORTED', 'INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED'].includes(code)) cleanupUnknown = true;
      throw error;
    }
    context = created;
    if (!current(version) || task.cancelled) { await close(); task.throwIfCancelled(); throw { code: 'CANCELLED' }; }
    capabilities = created.getCapabilities(); return created;
  }
  function run(operation: 'capabilities' | 'snapshot' | 'cpu' | 'start' | 'stop' | 'close'): Promise<void> {
    if (!current() || state().busy || operation === 'start' && context?.getState().listening || (operation === 'stop' || operation === 'close') && !context) return Promise.resolve();
    const version = revision; let entered = false; working = true; output = null; notify();
    try {
      const handle = queue.submit(async task => {
        entered = true;
        try {
          const captured = operation === 'stop' || operation === 'close' ? context! : await ensure(task, version);
          task.throwIfCancelled(); if (!current(version)) throw { code: 'CANCELLED' };
          if (operation === 'capabilities') { capabilities = captured.getCapabilities(); }
          else if (operation === 'snapshot') {
            const value = await captured.getSnapshot({ timeout: 5000, signal: task.signal });
            if (current(version) && context === captured) snapshot = value;
          } else if (operation === 'cpu') {
            const value = await captured.measureCpuUsage({ intervalMs: 1000, timeout: 5000, signal: task.signal });
            if (current(version) && context === captured) output = { operation: 'performance.measureCpuUsage', result: value };
          } else if (operation === 'start') {
            await captured.start(value => {
              if (!current(version) || context !== captured) return;
              sample = value; sampleCount++; notify();
            }, { intervalMs: 1000, timeout: 5000, signal: task.signal });
          } else if (operation === 'stop') { await captured.stop(); }
          else { await close(); }
          if (current(version) && operation !== 'cpu') output = { operation, acknowledged: true };
        } catch (error) {
          const actual = contextState(); if (actual?.cleanupUnknown) cleanupUnknown = true;
          if (current(version)) output = report(error);
          // A public timeout is not actual completion. Retire this exact handle
          // and keep admission blocked until its real cleanup acknowledgement.
          if (actual?.pending && !actual.cleanupUnknown) await close().catch(() => {});
        } finally {
          if (!current(version)) await close().catch(() => {});
          working = false; notify();
        }
      }, { owner });
      return handle.result.then(() => {}, error => { if (!entered) working = false; if (current(version)) output = report(error); notify(); });
    } catch (error) { working = false; if (current(version)) output = report(error); notify(); return Promise.resolve(); }
  }
  function hide() { if (retired) return; hidden = true; revision++; capabilities = null; snapshot = null; sample = null; sampleCount = 0; output = null; queue.releaseOwner(owner); void close().catch(() => {}); }
  function dispose() { if (retired) return; hide(); retired = true; queue.dispose(); void close().catch(() => {}); }
  return {
    snapshot: state, readCapabilities: () => run('capabilities'), readSnapshot: () => run('snapshot'), measureCpuUsage: () => run('cpu'), start: () => run('start'), stop: () => run('stop'), close: () => run('close'),
    resetReport() { capabilities = null; snapshot = null; sample = null; sampleCount = 0; output = null; notify(); },
    hide, show() { if (!retired) { hidden = false; notify(); } }, dispose,
  };
}
