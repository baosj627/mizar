import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';

export interface TaskContext {
  readonly cancelled: boolean;
  /** Framework cancellation signal; also available in non-DOM Lynx runtimes. */
  readonly signal: AbortSignal;
  throwIfCancelled(): void;
}
export interface TaskOptions { owner?: string; signal?: AbortSignal }
export interface TaskQueueOptions { concurrency?: number; maxPending?: number }
export interface TaskHandle<T> { readonly id: string; readonly result: Promise<T>; cancel(): void }
export interface TaskQueueStats { pending: number; running: number; succeeded: number; failed: number; cancelled: number; disposed: boolean }
export interface TaskQueue {
  submit<T>(work: (context: TaskContext) => T | Promise<T>, options?: TaskOptions): TaskHandle<T>;
  releaseOwner(owner: string): void;
  clearPending(): void;
  getStats(): TaskQueueStats;
  dispose(): void;
}
type Entry = {
  id: string; owner: string; running: boolean; settled: boolean; cancelled: boolean;
  controller: Pick<AbortController, 'signal' | 'abort'>; unlisten?: () => void;
  work(context: TaskContext): unknown; resolve(value: unknown): void; reject(error: unknown): void;
};
let queueSequence = 0;
const invalid = (message: string) => new MizarError('INVALID_ARGUMENT', message, { operation: 'createTaskQueue' });
const cancelledError = () => new MizarError('CANCELLED', 'Task was cancelled', { operation: 'taskQueue' });

/** Cooperative JS concurrency, not a thread, native worker, database or filesystem engine. */
export function createTaskQueue(options: TaskQueueOptions = {}): TaskQueue {
  const concurrency = options.concurrency ?? 4;
  const maxPending = options.maxPending ?? 256;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) throw invalid('concurrency must be an integer between 1 and 64');
  if (!Number.isInteger(maxPending) || maxPending < 0 || maxPending > 10000) throw invalid('maxPending must be an integer between 0 and 10000');
  const prefix = ++queueSequence;
  let sequence = 0; let disposed = false;
  let succeeded = 0; let failed = 0; let cancellations = 0;
  const waiting: Entry[] = [];
  const running = new Set<Entry>();

  function finish(entry: Entry, kind: 'success' | 'failure' | 'cancel', value?: unknown) {
    if (entry.settled) return;
    entry.settled = true; entry.unlisten?.(); entry.unlisten = undefined;
    if (kind === 'success') { succeeded++; entry.resolve(value); }
    else if (kind === 'failure') { failed++; entry.reject(normalizeMizarError(value, 'SYSTEM_ERROR', 'taskQueue')); }
    else { cancellations++; entry.reject(cancelledError()); }
  }
  function cancel(entry: Entry) {
    if (entry.settled) return;
    entry.cancelled = true;
    const index = waiting.indexOf(entry);
    if (index >= 0) waiting.splice(index, 1);
    // Settle before aborting: synchronous abort observers must not win the result race.
    finish(entry, 'cancel'); entry.controller.abort();
    // A running JS callback cannot be forcibly stopped. Keep its slot until it
    // actually settles, otherwise cancellation would violate the concurrency cap.
    pump();
  }
  function start(entry: Entry) {
    entry.running = true; running.add(entry);
    const context: TaskContext = {
      get cancelled() { return entry.cancelled; },
      signal: entry.controller.signal,
      throwIfCancelled() { if (entry.cancelled) throw cancelledError(); },
    };
    Promise.resolve().then(() => {
      context.throwIfCancelled();
      return entry.work(context);
    }).then(value => finish(entry, 'success', value), error => finish(entry, 'failure', error))
      .finally(() => { running.delete(entry); pump(); });
  }
  function pump() {
    while (!disposed && running.size < concurrency && waiting.length) {
      const entry = waiting.shift()!;
      if (!entry.settled) start(entry);
    }
  }
  const queue: TaskQueue = {
    submit<T>(work: (context: TaskContext) => T | Promise<T>, taskOptions: TaskOptions = {}) {
      if (disposed) throw cancelledError();
      if (typeof work !== 'function') throw invalid('work must be a function');
      if (taskOptions.owner !== undefined && (typeof taskOptions.owner !== 'string' || !taskOptions.owner.trim())) throw invalid('owner must be a non-empty string');
      if (taskOptions.signal && (typeof taskOptions.signal.addEventListener !== 'function' || typeof taskOptions.signal.removeEventListener !== 'function')) throw invalid('signal must be an AbortSignal');
      if (!taskOptions.signal?.aborted && running.size >= concurrency && waiting.length >= maxPending) {
        throw new MizarError('RESOURCE_EXHAUSTED', 'Task queue pending capacity reached', { operation: 'taskQueue' });
      }
      let resolve!: (value: T | PromiseLike<T>) => void; let reject!: (error: unknown) => void;
      const result = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
      const entry: Entry = { id: `task:${prefix}:${++sequence}`, owner: taskOptions.owner ?? '', running: false, settled: false, cancelled: false,
        controller: createCancellationController(),
        work, resolve: value => resolve(value as T), reject };
      if (taskOptions.signal?.aborted) cancel(entry);
      else {
        const abort = () => cancel(entry);
        taskOptions.signal?.addEventListener('abort', abort, { once: true });
        entry.unlisten = () => taskOptions.signal?.removeEventListener('abort', abort);
        waiting.push(entry); pump();
      }
      return Object.freeze({ id: entry.id, result, cancel: () => cancel(entry) });
    },
    releaseOwner(owner) {
      if (typeof owner !== 'string' || !owner.trim()) throw invalid('owner must be a non-empty string');
      // Cancel queued work first, so cancelling a running owner cannot launch its queue.
      for (const entry of [...waiting]) if (entry.owner === owner) cancel(entry);
      for (const entry of [...running]) if (entry.owner === owner) cancel(entry);
    },
    clearPending() { for (const entry of [...waiting]) cancel(entry); },
    getStats() { return { pending: waiting.length, running: running.size, succeeded, failed, cancelled: cancellations, disposed }; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of [...waiting, ...running]) cancel(entry);
    },
  };
  return queue;
}
