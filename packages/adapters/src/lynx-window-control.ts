import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { snapshotSystemBars, windowControlRequestDeadline, windowControlRequestDispatched, windowControlRequestRetired } from '../../core/src/window-control.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { WindowControlPort, WindowControlSource } from '../../core/src/window-control.ts';
const names = ['getWindowControlCapabilities', 'getSystemBars', 'getScreenOrientation', 'setSystemBars', 'restoreSystemBars', 'lockScreenOrientation', 'restoreScreenOrientation'] as const;
type Action = typeof names[number];
type Field = 'systemBars' | 'orientation';
type PhysicalJob = { done: boolean; dispatched: boolean; normal: boolean; input?: unknown };
type Admission = { job: PhysicalJob; check(): void; wait<T>(work: Promise<T>): Promise<T>; fail(error: MizarError): void; finish(): void };
type Preparing = { admission: Admission; finished: Promise<void>; finish(): void };
type Lease = { ownerId: string; systemBars: boolean; orientation: boolean; source?: WindowControlSource; retiring: boolean; busy?: Promise<unknown>; preparing: Set<Preparing>; cleanup?: Promise<null> };
type Ledger = { pending: Set<PhysicalJob>; normal: Set<PhysicalJob>; leases: Set<Lease> };
// Same-bridge replacement cannot refund unknown work or multiply old leases.
const ledgers = new WeakMap<MizarRuntimeBridge, Ledger>();
const codes = new Set(['NOT_INITIALIZED', 'UNSUPPORTED', 'INVALID_ARGUMENT', 'NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'STORAGE_ERROR', 'NAVIGATION_ERROR', 'PLUGIN_ERROR', 'SYSTEM_ERROR', 'PERMISSION_DENIED', 'MEDIA_ERROR', 'RESOURCE_EXHAUSTED']);
const cancelled = () => new MizarError('CANCELLED', 'The original window-control adapter retired');
const failed = () => new MizarError('SYSTEM_ERROR', 'Actual window restoration or completion was not acknowledged');
const timedOut = () => new MizarError('TIMEOUT', 'Window-control bridge deadline exceeded');
function fields(input: unknown, allowed: string[]) {
  try { return sandboxFields(input, allowed); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid private window request'); }
}
function leaseId(value: Record<string, unknown>): string {
  if (typeof value.ownerId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value.ownerId)) throw new MizarError('INVALID_ARGUMENT', 'Invalid private window lease');
  return value.ownerId;
}
function mutationReceipt(input: unknown, restore: boolean, lease?: Lease): unknown {
  const value = sandboxFields(input, [restore ? 'restored' : 'requested', 'scope', 'source']);
  if (Object.keys(value).length !== 3 || value.scope !== 'window' || !['android-window', 'ios-scene', 'harmony-window'].includes(value.source as string)
    || (restore ? typeof value.restored !== 'boolean' : value.requested !== true) || lease?.source !== undefined && lease.source !== value.source) throw failed();
  if (lease) lease.source = value.source as WindowControlSource;
  // false is the actual native ACK that no owned field remains.
  return { [restore ? 'restored' : 'requested']: restore ? value.restored : true, scope: 'window', source: value.source };
}
export function createLynxWindowControl(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>) {
  let ledger: Ledger | undefined;
  if (bridge) { ledger = ledgers.get(bridge); if (!ledger) { ledger = { pending: new Set(), normal: new Set(), leases: new Set() }; ledgers.set(bridge, ledger); } }
  const owned = new Map<string, Lease>(), completed = new Set<string>(), jobs = new Set<PhysicalJob>(), waiting = new Set<() => void>();
  let disposed = false, retirement: Promise<void> | undefined, finishRetirement: (() => void) | undefined;
  const active = () => { if (disposed) throw cancelled(); };
  const available = () => !disposed && !!ledger && typeof bridge?.invoke === 'function' && names.every(name => operations.has(name));
  const supported = (action: Action) => { if (!bridge?.invoke || !ledger || !operations.has(action)) throw new MizarError('UNSUPPORTED', 'The captured host has no matching window-control operation'); };
  const finish = () => { if (disposed && owned.size === 0 && jobs.size === 0) finishRetirement?.(); };
  const reserve = (normal = true, input?: unknown): PhysicalJob => {
    if (!ledger || !bridge?.invoke) throw new MizarError('UNSUPPORTED', 'No captured window-control bridge');
    if (ledger.pending.size >= 128) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual window jobs remain pending');
    if (normal && ledger.normal.size >= 96) throw new MizarError('RESOURCE_EXHAUSTED', 'Window compensation capacity is reserved');
    const job = { done: false, dispatched: false, normal, input }; ledger.pending.add(job); if (normal) ledger.normal.add(job); jobs.add(job); return job;
  };
  const finishJob = (job: PhysicalJob) => { if (job.done) return; job.done = true; ledger!.pending.delete(job); ledger!.normal.delete(job); jobs.delete(job); windowControlRequestRetired(job.input); finish(); };
  const release = (lease: Lease) => {
    if (lease.systemBars || lease.orientation || lease.busy || lease.preparing.size || owned.get(lease.ownerId) !== lease) return;
    owned.delete(lease.ownerId); ledger!.leases.delete(lease); completed.delete(lease.ownerId); completed.add(lease.ownerId);
    if (completed.size > 32) completed.delete(completed.values().next().value!); finish();
  };
  const owner = (ownerId: string): Lease => {
    const present = owned.get(ownerId); if (present) { if (present.retiring) throw cancelled(); return present; }
    if (!ledger || ledger.leases.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Original window leases remain owned');
    if ([...ledger.leases].some(value => value.ownerId === ownerId)) throw new MizarError('INVALID_ARGUMENT', 'This lease belongs to a different original adapter');
    const value: Lease = { ownerId, systemBars: false, orientation: false, retiring: false, preparing: new Set() };
    owned.set(ownerId, value); completed.delete(ownerId); ledger.leases.add(value); return value;
  };
  function admit(input?: unknown): Admission {
    active(); const inherited = windowControlRequestDeadline(input), deadline = Math.min(inherited ?? Number.MAX_SAFE_INTEGER, Date.now() + 5000);
    if (Date.now() >= deadline) throw timedOut(); const job = reserve(true, input);
    let error: MizarError | undefined, reject: (error: MizarError) => void = () => {};
    const interrupted = new Promise<never>((_yes, no) => { reject = no; }); void interrupted.catch(() => {});
    const fail = (cause: MizarError) => { if (!error) { error = cause; reject(cause); } };
    const cancel = () => fail(cancelled()); waiting.add(cancel); const timer = setTimeout(() => fail(timedOut()), Math.max(1, deadline - Date.now()));
    const check = () => { if (error) throw error; if (disposed) { fail(cancelled()); throw error; } if (Date.now() >= deadline) { fail(timedOut()); throw error; } };
    return { job, fail, check, async wait<T>(work: Promise<T>) { const result = await Promise.race([work, interrupted]); check(); return result; }, finish() { clearTimeout(timer); waiting.delete(cancel); } };
  }
  function preparing(lease: Lease, admission: Admission): Preparing {
    let resolve = () => {}; const finished = new Promise<void>(yes => { resolve = yes; });
    const value: Preparing = { admission, finished, finish() { lease.preparing.delete(value); resolve(); } }; lease.preparing.add(value); return value;
  }
  async function waitIdle(lease: Lease, admission?: Admission): Promise<void> {
    while (lease.busy) { const ended = lease.busy.catch(() => {}); if (admission) await admission.wait(ended); else await ended; }
  }
  function bindBusy(lease: Lease, actual: Promise<unknown>) {
    lease.busy = actual;
    const ended = () => { if (lease.busy === actual) lease.busy = undefined; if (!lease.retiring) release(lease); };
    void actual.then(ended, ended);
  }
  function dispatch(action: Action, input: unknown, job: PhysicalJob, lease?: Lease, field?: Field, admission?: Admission): Promise<unknown> {
    supported(action); admission?.check(); const json = JSON.stringify(input);
    let resolve: (value: unknown) => void = () => {}, reject: (error: unknown) => void = () => {};
    const actual = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; }); void actual.catch(() => {});
    const settle = (value?: unknown, error?: unknown) => { if (job.done) return; finishJob(job); if (error) reject(error); else resolve(value); };
    // Everything above is pre-dispatch. Only a real callback can retire below.
    job.dispatched = true; windowControlRequestDispatched(job.input); if (lease && field && !action.startsWith('restore')) lease[field] = true;
    try { bridge!.invoke!(action, json, packet => {
      if (job.done) return;
      try {
        const raw = sandboxFields(packet, ['data', 'error']);
        if (raw.error !== undefined && raw.error !== null) {
          const error = sandboxFields(raw.error, ['code', 'message']); if (typeof error.code !== 'string' || !codes.has(error.code)) throw failed();
          const cause = new MizarError(error.code as MizarError['code'], 'The actual owned window operation did not complete');
          if (cause.code === 'TIMEOUT' || cause.code === 'CANCELLED') { admission?.fail(cause); return; }
          settle(undefined, cause); return; // Ends invocation, not the dirty lease.
        }
        if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw failed();
        const result = lease || action.startsWith('restore') ? mutationReceipt(raw.data, action.startsWith('restore'), lease) : raw.data;
        if (lease && field && action.startsWith('restore')) lease[field] = false; settle(result);
      } catch { admission?.fail(failed()); /* Unknown work retains its job/lease. */ }
    }); } catch { admission?.fail(failed()); /* Dispatch may have started work. */ }
    return actual;
  }
  async function query(action: 'getWindowControlCapabilities' | 'getSystemBars' | 'getScreenOrientation', input?: unknown): Promise<unknown> {
    let admission: Admission | undefined;
    try { admission = admit(input); await admission.wait(ready); admission.check(); supported(action); return await admission.wait(dispatch(action, {}, admission.job, undefined, undefined, admission)); }
    finally { if (!admission) windowControlRequestRetired(input); else { admission.finish(); if (!admission.job.dispatched) finishJob(admission.job); } }
  }
  async function mutation(action: 'setSystemBars' | 'lockScreenOrientation', input: unknown): Promise<unknown> {
    let admission: Admission | undefined, lease: Lease | undefined, pending: Preparing | undefined;
    try {
      active(); const raw = fields(input, action === 'setSystemBars' ? ['ownerId', 'statusBar', 'navigationBar'] : ['ownerId', 'orientation']), ownerId = leaseId(raw);
      let snapshot: unknown;
      if (action === 'setSystemBars') { const { ownerId: _id, ...bars } = raw; snapshot = { ...snapshotSystemBars(bars), ownerId }; }
      else { if (raw.orientation !== 'portrait' && raw.orientation !== 'landscape') throw new MizarError('INVALID_ARGUMENT', 'Invalid private orientation policy'); snapshot = { ownerId, orientation: raw.orientation }; }
      admission = admit(input);
      lease = owner(ownerId); pending = preparing(lease, admission);
      await admission.wait(ready);
      // Do not await an already-idle lane: checking idle and binding the actual
      // invocation must remain one synchronous step for simultaneous callers.
      while (lease.busy) await admission.wait(lease.busy.catch(() => {}));
      admission.check(); if (lease.retiring) throw cancelled(); supported(action);
      pending.finish(); const actual = dispatch(action, snapshot, admission.job, lease, action === 'setSystemBars' ? 'systemBars' : 'orientation', admission); bindBusy(lease, actual);
      return await admission.wait(actual);
    } finally { pending?.finish(); if (!admission) windowControlRequestRetired(input); else { admission.finish(); if (!admission.job.dispatched) finishJob(admission.job); } if (lease && !lease.retiring) release(lease); }
  }
  async function restore(action: 'restoreSystemBars' | 'restoreScreenOrientation', input: unknown): Promise<unknown> {
    let admission: Admission | undefined, lease: Lease | undefined, pending: Preparing | undefined;
    try {
      active(); const raw = fields(input, ['ownerId']), ownerId = leaseId(raw); admission = admit(input); lease = owned.get(ownerId);
      if (lease) { if (lease.retiring) throw cancelled(); pending = preparing(lease, admission); }
      await admission.wait(ready); while (lease?.busy) await admission.wait(lease.busy.catch(() => {}));
      admission.check(); if (lease?.retiring) throw cancelled(); supported(action);
      pending?.finish(); const actual = dispatch(action, { ownerId }, admission.job, lease, action === 'restoreSystemBars' ? 'systemBars' : 'orientation', admission); if (lease) bindBusy(lease, actual);
      return await admission.wait(actual);
    } finally { pending?.finish(); if (!admission) windowControlRequestRetired(input); else { admission.finish(); if (!admission.job.dispatched) finishJob(admission.job); } if (lease && !lease.retiring) release(lease); }
  }
  async function retireWindowControlLease(input: { ownerId: string; systemBars: boolean; orientation: boolean }): Promise<null> {
    const raw = fields(input, ['ownerId', 'systemBars', 'orientation']);
    if (Object.keys(raw).length !== 3 || typeof raw.ownerId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(raw.ownerId) || typeof raw.systemBars !== 'boolean' || typeof raw.orientation !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Invalid original window cleanup');
    const lease = owned.get(raw.ownerId); if (!lease) { if (completed.has(raw.ownerId)) return null; throw cancelled(); }
    lease.retiring = true; for (const pending of [...lease.preparing]) pending.admission.fail(cancelled()); if (lease.cleanup) return lease.cleanup;
    const work = (async () => {
      await Promise.all([...lease.preparing].map(value => value.finished)); await waitIdle(lease);
      const errors: unknown[] = [];
      for (const field of ['systemBars', 'orientation'] as const) if (lease[field]) try {
        const action = field === 'systemBars' ? 'restoreSystemBars' : 'restoreScreenOrientation'; supported(action);
        const job = reserve(false); let actual: Promise<unknown>;
        try { actual = dispatch(action, { ownerId: lease.ownerId }, job, lease, field); }
        catch (error) { if (!job.dispatched) finishJob(job); throw error; }
        bindBusy(lease, actual); await actual;
      } catch (error) { errors.push(error); }
      if (errors.length) throw errors[0]; release(lease); return null;
    })();
    lease.cleanup = work.catch(error => { lease.cleanup = undefined; throw error; }); void lease.cleanup.catch(() => {}); return lease.cleanup;
  }
  return {
    getWindowControlCapabilities: (input?: object) => query('getWindowControlCapabilities', input),
    getSystemBars: (input?: object) => query('getSystemBars', input),
    getScreenOrientation: (input?: object) => query('getScreenOrientation', input),
    setSystemBars: (input: Parameters<NonNullable<WindowControlPort['setSystemBars']>>[0]) => mutation('setSystemBars', input),
    lockScreenOrientation: (input: Parameters<NonNullable<WindowControlPort['lockScreenOrientation']>>[0]) => mutation('lockScreenOrientation', input),
    restoreSystemBars: (input: { ownerId: string }) => restore('restoreSystemBars', input),
    restoreScreenOrientation: (input: { ownerId: string }) => restore('restoreScreenOrientation', input),
    retireWindowControlLease,
    capabilities: () => ({ read: available(), control: available() }),
    // Internal observation only: normal no-window teardown stays synchronous.
    retirementComplete: () => disposed && owned.size === 0 && jobs.size === 0,
    dispose(): Promise<void> {
      if (retirement) return retirement; disposed = true; retirement = new Promise<void>(resolve => { finishRetirement = resolve; });
      for (const cancel of [...waiting]) cancel();
      for (const lease of [...owned.values()]) void retireWindowControlLease({ ownerId: lease.ownerId, systemBars: lease.systemBars, orientation: lease.orientation }).catch(() => {});
      finish(); return retirement;
    },
  };
}
