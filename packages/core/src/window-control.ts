import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarErrorCode } from './types.ts';
export type WindowControlSource = 'android-window' | 'ios-scene' | 'harmony-window';
export type SystemBarStyle = 'light' | 'dark';
export type ScreenOrientation = 'portrait' | 'landscape';
export interface SystemBarOptions { style?: SystemBarStyle; hidden?: boolean; color?: string }
export interface SystemBarsOptions { statusBar?: SystemBarOptions; navigationBar?: SystemBarOptions }
export interface WindowControlCapabilities { scope: 'window'; source: WindowControlSource; systemBars: { statusBar: { styles: SystemBarStyle[]; visibility: boolean; color: boolean }; navigationBar: { styles: SystemBarStyle[]; visibility: boolean; color: boolean } }; orientation: { policies: ScreenOrientation[]; immediateRotation: boolean }; edgeToEdge: 'host-managed' }
export interface SystemBarsState { scope: 'window'; source: WindowControlSource; statusBar: { style: SystemBarStyle | null; hidden: boolean | null; color: string | null }; navigationBar: { style: SystemBarStyle | null; hidden: boolean | null; color: string | null }; edgeToEdge: 'host-managed' }
export interface ScreenOrientationState { scope: 'window'; source: WindowControlSource; orientation: ScreenOrientation | null; policy: ScreenOrientation | null; immediateRotation: boolean }
export interface WindowControlReceipt { requested: true; scope: 'window'; source: WindowControlSource }
export interface WindowRestoreReceipt { restored: boolean; scope: 'window'; source: WindowControlSource }
export interface WindowController {
  setSystemBars(options: SystemBarsOptions): Promise<WindowControlReceipt>;
  restoreSystemBars(): Promise<WindowRestoreReceipt>;
  /** Sets an OS policy; query actual orientation separately. */
  lockOrientation(options: { orientation: ScreenOrientation }): Promise<WindowControlReceipt>;
  restoreOrientation(): Promise<WindowRestoreReceipt>;
  /** Retires this page's lease and waits for actual restore acknowledgement. */
  dispose(): Promise<void>;
}
export interface WindowControlPort {
  getWindowControlCapabilities?(input?: object): Promise<unknown>;
  getSystemBars?(input?: object): Promise<unknown>;
  getScreenOrientation?(input?: object): Promise<unknown>;
  setSystemBars?(input: SystemBarsOptions & { ownerId: string }): Promise<unknown>;
  restoreSystemBars?(input: { ownerId: string }): Promise<unknown>;
  lockScreenOrientation?(input: { ownerId: string; orientation: ScreenOrientation }): Promise<unknown>;
  restoreScreenOrientation?(input: { ownerId: string }): Promise<unknown>;
  /** Private adapter cleanup: original lease only, awaiting actual native ACKs. */
  retireWindowControlLease?(input: { ownerId: string; systemBars: boolean; orientation: boolean }): Promise<null>;
}
export interface WindowPagePort { key: string; active(): boolean; onRetire(listener: () => void): () => void }
export interface WindowControlAPI {
  getWindowControlCapabilities(): Promise<WindowControlCapabilities>;
  getSystemBars(): Promise<SystemBarsState>;
  getScreenOrientation(): Promise<ScreenOrientationState>;
  createWindowController(options?: { pageKey?: string }): WindowController;
}
type Entry = { port: WindowPagePort; alive: boolean; contexts: Set<WindowController>; release(): void };
let ownerSequence = 0;
type RequestLifecycle = { deadline: number; dispatched: boolean; retired: boolean; onRetired(dispatched: boolean): void };
const requestDeadlines = new WeakMap<object, RequestLifecycle>();
/** Internal adapter metadata only; no new wire fields or public facade. */
export function windowControlRequestDeadline(input: unknown): number | undefined { return input && typeof input === 'object' ? requestDeadlines.get(input)?.deadline : undefined; }
/** Captured first-party ports report physical admission/retirement, not logical timeout. */
export function windowControlRequestDispatched(input: unknown): void { if (input && typeof input === 'object') { const value = requestDeadlines.get(input); if (value && !value.retired) value.dispatched = true; } }
export function windowControlRequestRetired(input: unknown): void { if (input && typeof input === 'object') { const value = requestDeadlines.get(input); if (value && !value.retired) { value.retired = true; value.onRetired(value.dispatched); } } }
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid window-control options');
const bad = () => new MizarError('SYSTEM_ERROR', 'Invalid window-control receipt');
const cancelled = () => new MizarError('CANCELLED', 'The window-control page owner was retired');
function unknownPhysicalFailure(error: unknown): boolean { if (!error || (typeof error !== 'object' && typeof error !== 'function')) return false; try { const code = Object.getOwnPropertyDescriptor(error, 'code'); return !!code && (!('value' in code) || code.value === 'TIMEOUT' || code.value === 'CANCELLED'); } catch { return true; } }
function fields(input: unknown, names: string[], result = false) { try { return sandboxFields(input, names); } catch { throw result ? bad() : invalid(); } }
function source(input: Record<string, unknown>) { if (input.scope !== 'window' || !['android-window', 'ios-scene', 'harmony-window'].includes(input.source as string)) throw bad(); return input.source as WindowControlSource; }
function list(input: unknown, allowed: string[]) { if (!Array.isArray(input) || input.length > allowed.length) throw bad(); const value: string[] = []; for (let index = 0; index < input.length; index++) { const field = Object.getOwnPropertyDescriptor(input, String(index)); if (!field || !('value' in field) || !allowed.includes(field.value) || value.includes(field.value)) throw bad(); value.push(field.value); } return value; }
function flag(input: unknown) { if (typeof input !== 'boolean') throw bad(); return input; }
function barCapability(input: unknown) { const value = fields(input, ['styles', 'visibility', 'color'], true); return { styles: list(value.styles, ['light', 'dark']) as SystemBarStyle[], visibility: flag(value.visibility), color: flag(value.color) }; }
export function validateWindowControlCapabilities(input: unknown): WindowControlCapabilities {
  const value = fields(input, ['scope', 'source', 'systemBars', 'orientation', 'edgeToEdge'], true), bars = fields(value.systemBars, ['statusBar', 'navigationBar'], true), orientation = fields(value.orientation, ['policies', 'immediateRotation'], true);
  if (value.edgeToEdge !== 'host-managed') throw bad();
  return { scope: 'window', source: source(value), systemBars: { statusBar: barCapability(bars.statusBar), navigationBar: barCapability(bars.navigationBar) }, orientation: { policies: list(orientation.policies, ['portrait', 'landscape']) as ScreenOrientation[], immediateRotation: flag(orientation.immediateRotation) }, edgeToEdge: 'host-managed' };
}
function barState(input: unknown) { const value = fields(input, ['style', 'hidden', 'color'], true); if (value.style !== null && !['light', 'dark'].includes(value.style as string) || value.hidden !== null && typeof value.hidden !== 'boolean' || value.color !== null && (typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color))) throw bad(); return { style: value.style as SystemBarStyle | null, hidden: value.hidden as boolean | null, color: value.color as string | null }; }
export function validateSystemBars(input: unknown): SystemBarsState { const value = fields(input, ['scope', 'source', 'statusBar', 'navigationBar', 'edgeToEdge'], true); if (value.edgeToEdge !== 'host-managed') throw bad(); return { scope: 'window', source: source(value), statusBar: barState(value.statusBar), navigationBar: barState(value.navigationBar), edgeToEdge: 'host-managed' }; }
export function validateScreenOrientation(input: unknown): ScreenOrientationState { const value = fields(input, ['scope', 'source', 'orientation', 'policy', 'immediateRotation'], true); for (const key of ['orientation', 'policy']) if (value[key] !== null && !['portrait', 'landscape'].includes(value[key] as string)) throw bad(); return { scope: 'window', source: source(value), orientation: value.orientation as ScreenOrientation | null, policy: value.policy as ScreenOrientation | null, immediateRotation: flag(value.immediateRotation) }; }
export function snapshotSystemBars(input: unknown): SystemBarsOptions {
  const value = fields(input, ['statusBar', 'navigationBar']), output: SystemBarsOptions = {};
  for (const name of ['statusBar', 'navigationBar'] as const) if (value[name] !== undefined) { const bar = fields(value[name], ['style', 'hidden', 'color']); if (!Object.keys(bar).length || bar.style !== undefined && !['light', 'dark'].includes(bar.style as string) || bar.hidden !== undefined && typeof bar.hidden !== 'boolean' || bar.color !== undefined && (typeof bar.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(bar.color))) throw invalid(); output[name] = { ...bar, ...(bar.color === undefined ? {} : { color: (bar.color as string).toUpperCase() }) }; }
  if (!output.statusBar && !output.navigationBar) throw invalid(); return output;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createWindowControlAPI(port: WindowControlPort | undefined, run: Runner, currentPage: () => { key: string } | undefined, declared: () => boolean) {
  const entries = new Set<Entry>(), contexts = new Set<WindowController>(); let disposed = false, retirement: Promise<void> | undefined;
  type Budget = { started: boolean; retired: boolean; field?: 'bars' | 'orientation'; cancel(): void; retire(): void };
  const ordinary = new Set<Budget>();
  async function call(operation: keyof WindowControlPort, input?: unknown, deadline?: number, budget?: Budget, undispatched?: () => void): Promise<unknown> { if (disposed) throw cancelled(); const method = port?.[operation]; if (!method) { undispatched?.(); throw new MizarError('UNSUPPORTED', 'The current host has no matching window-control operation'); } if (deadline !== undefined && budget && input && typeof input === 'object') requestDeadlines.set(input, { deadline, dispatched: false, retired: false, onRetired(dispatched) { budget.retire(); if (!dispatched) undispatched?.(); } }); const result = await (method as (input?: unknown) => Promise<unknown>).call(port, input); if (disposed) throw cancelled(); return result; }
  function publicWork<T>(work: (check: () => void, deadline: number, budget: Budget) => Promise<T>, deadline = Date.now() + 5000, held?: Set<Budget>, field?: Budget['field']): Promise<T> {
    if (disposed) return Promise.reject(cancelled());
    if (ordinary.size >= 128) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Window-control public queue quota exhausted'));
    let stopped: MizarError | undefined, done = false, resolve: (value: T) => void = () => {}, reject: (error: unknown) => void = () => {};
    const timeout = () => new MizarError('TIMEOUT', 'Window-control public deadline exceeded');
    const finish = (value?: T, error?: unknown) => { if (done) return; done = true; clearTimeout(timer); if (error) reject(error); else resolve(value as T); };
    const budget: Budget = { started: false, retired: false, field, cancel() { if (!stopped) stopped = cancelled(); finish(undefined, stopped); }, retire() { if (budget.retired) return; budget.retired = true; ordinary.delete(budget); held?.delete(budget); } }; ordinary.add(budget);
    const result = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    const timer = setTimeout(() => { if (!stopped) stopped = timeout(); finish(undefined, stopped); }, Math.max(1, deadline - Date.now()));
    const check = () => { if (disposed && !stopped) stopped = cancelled(); if (Date.now() >= deadline && !stopped) stopped = timeout(); if (stopped) throw stopped; budget.started = true; };
    const actual = Promise.resolve().then(() => work(check, deadline, budget));
    void actual.then(value => {
      ordinary.delete(budget); if (disposed && !stopped) stopped = cancelled(); if (Date.now() >= deadline && !stopped) stopped = timeout(); finish(value, stopped);
    }, error => {
      if (budget.started && !budget.retired && unknownPhysicalFailure(error)) held?.add(budget);
      else ordinary.delete(budget);
      finish(undefined, stopped ?? error);
    });
    return result;
  }
  // Retired owners have cleanup authority, never renewed read/set authority.
  async function restoreOwned(operation: 'restoreSystemBars' | 'restoreScreenOrientation', ownerId: string): Promise<unknown> {
    const method = port?.[operation]; if (!method) throw new MizarError('UNSUPPORTED', 'The original host has no matching window cleanup operation');
    return await method.call(port, { ownerId });
  }
  function receipt(input: unknown, restore: false): WindowControlReceipt;
  function receipt(input: unknown, restore: true): WindowRestoreReceipt;
  function receipt(input: unknown, restore: boolean) { const value = fields(input, [restore ? 'restored' : 'requested', 'scope', 'source'], true); if (restore ? typeof value.restored !== 'boolean' : value.requested !== true) throw bad(); return restore ? { restored: value.restored as boolean, scope: 'window' as const, source: source(value) } : { requested: true as const, scope: 'window' as const, source: source(value) }; }
  return {
    getWindowControlCapabilities: () => publicWork((check, deadline, budget) => run('getWindowControlCapabilities', 'SYSTEM_ERROR', async () => { check(); return validateWindowControlCapabilities(await call('getWindowControlCapabilities', {}, deadline, budget)); })),
    getSystemBars: () => publicWork((check, deadline, budget) => run('getSystemBars', 'SYSTEM_ERROR', async () => { check(); return validateSystemBars(await call('getSystemBars', {}, deadline, budget)); })),
    getScreenOrientation: () => publicWork((check, deadline, budget) => run('getScreenOrientation', 'SYSTEM_ERROR', async () => { check(); return validateScreenOrientation(await call('getScreenOrientation', {}, deadline, budget)); })),
    createWindowController(input: { pageKey?: string } = {}): WindowController {
      if (disposed) throw cancelled(); const value = fields(input, ['pageKey']); const key = value.pageKey ?? currentPage()?.key;
      if (typeof key !== 'string' || !key || key.length > 256) throw invalid();
      const matches = [...entries].filter(entry => entry.alive && entry.port.key === key && entry.port.active()); if (matches.length !== 1 || !declared()) throw new MizarError(matches.length > 1 ? 'INVALID_ARGUMENT' : 'UNSUPPORTED', 'Window control requires a unique visible mounted page and a real native host');
      if (contexts.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Window-control lease quota exhausted');
      const entry = matches[0]!, ownerId = 'window-' + ++ownerSequence, held = new Set<Budget>(); let retired = false, barsDirty = false, orientationDirty = false, closing: Promise<void> | undefined, queue: Promise<unknown> = Promise.resolve();
      const active = () => { if (retired || disposed || !entry.alive || !entry.port.active()) throw cancelled(); };
      const enqueue = <T>(work: () => Promise<T>) => { const task = queue.then(work); queue = task.catch(() => {}); return task; };
      const releaseHeld = (field?: Budget['field']) => { for (const budget of [...held]) if (field === undefined || budget.field === field) { held.delete(budget); ordinary.delete(budget); } };
      const controller: WindowController = {
        setSystemBars(input) { const deadline = Date.now() + 5000; let snapshot: SystemBarsOptions; try { snapshot = snapshotSystemBars(input); active(); } catch (error) { return Promise.reject(error); } return publicWork((check, due, budget) => enqueue(async () => { active(); check(); const dirty = barsDirty; barsDirty = true; const result = receipt(await call('setSystemBars', { ...snapshot, ownerId }, due, budget, () => { barsDirty = dirty; }), false); active(); return result; }), deadline, held, 'bars'); },
        restoreSystemBars() { return publicWork((check, due, budget) => enqueue(async () => { active(); check(); const result = receipt(await call('restoreSystemBars', { ownerId }, due, budget), true); barsDirty = false; releaseHeld('bars'); return result; }), Date.now() + 5000, held, 'bars'); },
        lockOrientation(input) { const deadline = Date.now() + 5000; let orientation: ScreenOrientation; try { const value = fields(input, ['orientation']); if (!['portrait', 'landscape'].includes(value.orientation as string)) throw invalid(); orientation = value.orientation as ScreenOrientation; active(); } catch (error) { return Promise.reject(error); } return publicWork((check, due, budget) => enqueue(async () => { active(); check(); const dirty = orientationDirty; orientationDirty = true; const result = receipt(await call('lockScreenOrientation', { ownerId, orientation }, due, budget, () => { orientationDirty = dirty; }), false); active(); return result; }), deadline, held, 'orientation'); },
        restoreOrientation() { return publicWork((check, due, budget) => enqueue(async () => { active(); check(); const result = receipt(await call('restoreScreenOrientation', { ownerId }, due, budget), true); orientationDirty = false; releaseHeld('orientation'); return result; }), Date.now() + 5000, held, 'orientation'); },
        dispose() { if (closing) return closing; retired = true; entry.contexts.delete(controller); const task = enqueue(async () => {
          const errors: unknown[] = [];
          if ((barsDirty || orientationDirty) && port?.retireWindowControlLease) {
            if (await port.retireWindowControlLease({ ownerId, systemBars: barsDirty, orientation: orientationDirty }) !== null) throw bad();
            barsDirty = false; orientationDirty = false;
          } else {
            if (barsDirty) try { receipt(await restoreOwned('restoreSystemBars', ownerId), true); barsDirty = false; } catch (error) { errors.push(error); }
            if (orientationDirty) try { receipt(await restoreOwned('restoreScreenOrientation', ownerId), true); orientationDirty = false; } catch (error) { errors.push(error); }
          }
          if (errors.length) throw errors[0]; releaseHeld(); contexts.delete(controller);
        }); closing = task.catch(error => {
          // A generic provider's logical timeout/cancellation is not permission
          // to repost an unknown physical restore. A definitive failure may retry.
          if (!unknownPhysicalFailure(error)) closing = undefined;
          throw error;
        }); return closing; },
      }; contexts.add(controller); entry.contexts.add(controller); return controller;
    },
    bind(page: WindowPagePort) { if (disposed) throw cancelled(); if (entries.size >= 128 || [...entries].some(entry => entry.alive && entry.port.key === page.key)) throw new MizarError('RESOURCE_EXHAUSTED', 'Window page binding is duplicate or exceeds quota'); let off = () => {}; const retire = () => { for (const context of [...entry.contexts]) void context.dispose().catch(() => {}); }; const entry: Entry = { port: page, alive: true, contexts: new Set(), release() { if (!entry.alive) return; entry.alive = false; retire(); off(); entries.delete(entry); } }; entries.add(entry); try { off = page.onRetire(retire); } catch (error) { entry.release(); throw error; } return entry.release; },
    getCapabilities() { return { read: !disposed && declared(), control: !disposed && declared() && [...entries].some(entry => entry.alive && entry.port.active()) }; },
    dispose(): Promise<void> {
      if (retirement) return retirement;
      disposed = true; for (const budget of ordinary) budget.cancel(); const closing = [...contexts].map(context => context.dispose()), errors: unknown[] = [];
      for (const entry of [...entries]) try { entry.release(); } catch (error) { errors.push(error); }
      // PrimJS does not provide Promise.allSettled. Each wrapper resolves only
      // when its original owner actually settles; preserve input error order.
      const settled = closing.map(task => task.then(() => ({ rejected: false as const }), reason => ({ rejected: true as const, reason })));
      retirement = Promise.all(settled).then(results => { for (const result of results) if (result.rejected) errors.push(result.reason); if (errors.length) throw errors[0]; });
      // Public Mizar.dispose remains synchronous. Ignoring this internal Promise
      // must not emit an unhandled rejection or erase a failed owner's lease.
      void retirement.catch(() => {}); return retirement;
    },
  };
}
