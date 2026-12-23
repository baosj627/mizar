// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarCoroutineModule's bounded queue/owner/finish lifecycle.
// Unlike the original Promise dispatch, jobs now run in actual ThreadWorkers.
import { common } from '@kit.AbilityKit';
import { worker, MessageEvents } from '@kit.ArkTS';
import { systemDateTime } from '@kit.BasicServicesKit';
import { NativeTaskArgs, MizarNativeTaskError, taskKeys, validateNativeTask, isDatabaseAction } from './MizarTaskPolicy';

interface TaskStats { pending: number; running: number; succeeded: number; failed: number; cancelled: number; disposed: boolean; backend: string }
interface WorkerCommand { action: string; json: string; taskId: string; deadline: number; context: common.UIAbilityContext; code?: string }
interface WorkerReply { taskId: string; data: Object | null; error?: string }
class NativeTask {
  action: string; json: string; args: NativeTaskArgs; deadline: number; terminal: boolean = false; timer: number = -1;
  slot: NativeWorkerSlot | null = null;
  resolve: (value: Object | null) => void; reject: (error: MizarNativeTaskError) => void;
  constructor(action: string, json: string, args: NativeTaskArgs, deadline: number, resolve: (value: Object | null) => void,
    reject: (error: MizarNativeTaskError) => void) { this.action = action; this.json = json; this.args = args; this.deadline = deadline; this.resolve = resolve; this.reject = reject; }
}
class NativeWorkerSlot {
  port: worker.ThreadWorker; task: NativeTask | null = null; closing: boolean = false;
  constructor(port: worker.ThreadWorker) { this.port = port; }
}

export class MizarNativeTasks {
  static readonly operations: string[] = ['executeDatabase', 'getDatabaseVersion', 'migrateDatabase', 'runNativeTask', 'cancelNativeTask', 'getNativeTaskStats'];
  // Namespace DB batches serialize across runtime instances too, including slot
  // reservation and StoreConfig creation. Other namespaces and SHA can run in parallel.
  private static databaseOwners: Set<string> = new Set<string>();
  private static instances: Set<MizarNativeTasks> = new Set<MizarNativeTasks>();
  private context: common.UIAbilityContext; private queue: NativeTask[] = [];
  private tasks: Map<string, NativeTask> = new Map<string, NativeTask>(); private workers: NativeWorkerSlot[] = [];
  private disposed: boolean = false; private pumping: boolean = false;
  private succeeded: number = 0; private failed: number = 0; private cancelled: number = 0;
  constructor(context: common.UIAbilityContext) { this.context = context; MizarNativeTasks.instances.add(this); }
  static handles(action: string): boolean { return MizarNativeTasks.operations.includes(action); }
  invoke(action: string, json: string): Promise<Object | null> {
    try {
      if (!MizarNativeTasks.operations.includes(action)) throw new MizarNativeTaskError('UNSUPPORTED');
      if (action === 'getNativeTaskStats') {
        let parsed: Object; try { parsed = JSON.parse(json) as Object; } catch (_) { throw new MizarNativeTaskError('INVALID_ARGUMENT'); }
        taskKeys(parsed, []); return Promise.resolve(this.stats());
      }
      const args = validateNativeTask(action, json);
      if (action === 'cancelNativeTask') { const task = this.tasks.get(args.taskId); if (task) this.cancel(task, 'CANCELLED'); return Promise.resolve(null); }
      if (this.disposed) throw new MizarNativeTaskError('CANCELLED');
      if (this.tasks.has(args.taskId)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
      if (this.queue.length >= 32) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
      return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarNativeTaskError) => void): void => {
        const deadline = args.timeout > 0 ? this.now() + args.timeout : 0;
        const task = new NativeTask(action, json, args, deadline, resolve, reject); this.tasks.set(args.taskId, task); this.queue.push(task);
        if (args.timeout > 0) task.timer = setTimeout((): void => this.cancel(task, 'TIMEOUT'), args.timeout);
        this.pump();
      });
    } catch (error) { return Promise.reject(error instanceof MizarNativeTaskError ? error : new MizarNativeTaskError('INVALID_ARGUMENT')); }
  }
  private now(): number { return systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false); }
  private stats(): TaskStats { return { pending: this.queue.length, running: this.workers.filter((slot: NativeWorkerSlot): boolean => slot.task !== null).length,
    succeeded: this.succeeded, failed: this.failed, cancelled: this.cancelled, disposed: this.disposed, backend: 'harmony-worker' }; }
  private finish(task: NativeTask, data: Object | null, code: string = ''): void {
    if (task.terminal) return; task.terminal = true; if (task.timer >= 0) clearTimeout(task.timer); task.timer = -1;
    if (code) { if (code === 'CANCELLED') this.cancelled++; else this.failed++; task.reject(new MizarNativeTaskError(code)); }
    else { this.succeeded++; task.resolve(data); }
  }
  private cancel(task: NativeTask, code: string): void {
    if (task.terminal) return; this.finish(task, null, code);
    if (task.slot) {
      try { const command: WorkerCommand = { action: 'cancel', json: '', taskId: task.args.taskId, deadline: task.deadline, context: this.context, code: code }; task.slot.port.postMessage(command); }
      catch (_) { this.failWorker(task.slot); }
      // Retain the actual slot and id until worker closes all native resources.
    } else { this.queue = this.queue.filter((item: NativeTask): boolean => item !== task); this.tasks.delete(task.args.taskId); this.pump(); }
  }
  private createWorker(): NativeWorkerSlot {
    let port: worker.ThreadWorker;
    try { port = new worker.ThreadWorker('entry/ets/workers/MizarTasksWorker.ets', { name: 'Mizar Native Tasks' }); }
    catch (_) { throw new MizarNativeTaskError('RESOURCE_EXHAUSTED'); }
    const slot = new NativeWorkerSlot(port); this.workers.push(slot);
    port.onmessage = (event: MessageEvents): void => {
      const reply = event.data as WorkerReply, task = slot.task;
      if (!task || !reply || reply.taskId !== task.args.taskId) { this.failWorker(slot); return; }
      const allowed = ['INVALID_ARGUMENT', 'STORAGE_ERROR', 'RESOURCE_EXHAUSTED', 'TIMEOUT', 'CANCELLED', 'UNSUPPORTED'];
      this.finish(task, reply.data, reply.error ? (allowed.includes(reply.error) ? reply.error : 'STORAGE_ERROR') : ''); this.release(slot);
    };
    port.onAllErrors = (): void => this.failWorker(slot);
    port.onmessageerror = (): void => this.failWorker(slot);
    port.onexit = (): void => {
      if (slot.task) { this.finish(slot.task, null, this.disposed ? 'CANCELLED' : 'STORAGE_ERROR'); this.release(slot); }
      this.workers = this.workers.filter((item: NativeWorkerSlot): boolean => item !== slot); this.pump();
    };
    return slot;
  }
  private failWorker(slot: NativeWorkerSlot): void {
    if (slot.closing) return; slot.closing = true;
    if (slot.task) this.finish(slot.task, null, this.disposed ? 'CANCELLED' : 'STORAGE_ERROR');
    // Error recovery only, never ordinary cancellation of an active transaction.
    try { slot.port.terminate(); } catch (_) { /* Slot remains reserved until actual onexit. */ }
  }
  private release(slot: NativeWorkerSlot): void {
    const task = slot.task; if (!task) return;
    slot.task = null; task.slot = null; this.tasks.delete(task.args.taskId);
    if (isDatabaseAction(task.action)) MizarNativeTasks.databaseOwners.delete(task.args.namespace!);
    if (this.disposed && !slot.closing) this.shutdown(slot);
    for (const instance of MizarNativeTasks.instances) instance.pump();
  }
  private pump(): void {
    if (this.disposed || this.pumping) return; this.pumping = true;
    try {
      while (this.queue.length) {
        const task = this.queue[0];
        if (task.deadline > 0 && this.now() >= task.deadline) { this.queue.shift(); this.tasks.delete(task.args.taskId); this.finish(task, null, 'TIMEOUT'); continue; }
        if (isDatabaseAction(task.action) && MizarNativeTasks.databaseOwners.has(task.args.namespace!)) return;
        let slot = this.workers.find((item: NativeWorkerSlot): boolean => !item.task && !item.closing);
        if (!slot) {
          if (this.workers.length >= 4) return;
          try { slot = this.createWorker(); } catch (error) { this.queue.shift(); this.tasks.delete(task.args.taskId); this.finish(task, null, 'RESOURCE_EXHAUSTED'); continue; }
        }
        this.queue.shift(); slot.task = task; task.slot = slot;
        if (isDatabaseAction(task.action)) MizarNativeTasks.databaseOwners.add(task.args.namespace!);
        const command: WorkerCommand = { action: task.action, json: task.json, taskId: task.args.taskId, deadline: task.deadline, context: this.context };
        try { slot.port.postMessage(command); } catch (_) { this.failWorker(slot); }
      }
    } finally { this.pumping = false; }
  }
  private shutdown(slot: NativeWorkerSlot): void {
    if (slot.closing) return; slot.closing = true;
    const command: WorkerCommand = { action: 'shutdown', json: '', taskId: '', deadline: 0, context: this.context };
    try { slot.port.postMessage(command); } catch (_) { try { slot.port.terminate(); } catch (_) {} }
  }
  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    for (const task of Array.from(this.tasks.values())) this.cancel(task, 'CANCELLED');
    for (const slot of this.workers) this.shutdown(slot);
    MizarNativeTasks.instances.delete(this);
  }
}
