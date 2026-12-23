import { MizarError } from './errors.ts';
import type { PageInfo } from './types.ts';
export interface NavigationOwnerOptions { pageKey?: string }
export interface NavigationBarTitleOptions extends NavigationOwnerOptions { title: string }
export interface NavigationBarColorOptions extends NavigationOwnerOptions { backgroundColor: string; frontColor: '#000000' | '#ffffff' }
export interface PageBackgroundOptions extends NavigationOwnerOptions { backgroundColor: string }
export interface NavigationBarAPI {
  setNavigationBarTitle(options: NavigationBarTitleOptions): Promise<void>;
  setNavigationBarColor(options: NavigationBarColorOptions): Promise<void>;
  showNavigationBarLoading(options?: NavigationOwnerOptions): Promise<void>;
  hideNavigationBarLoading(options?: NavigationOwnerOptions): Promise<void>;
  setBackgroundColor(options: PageBackgroundOptions): Promise<void>;
}
export interface NavigationRenderSignal { cancelled: boolean; onCancel(listener: () => void): () => void }
export interface NavigationRenderPatch { title?: string; backgroundColor?: string; frontColor?: '#000000' | '#ffffff'; loading?: boolean }
export interface NavigationRenderPort {
  key: string; active(): boolean; onRetire(listener: () => void): () => void;
  /** Resolves only after this actual rendered UI owner acknowledges the patch. */
  apply(patch: NavigationRenderPatch, signal: NavigationRenderSignal): Promise<void>;
}
type Entry = { port: NavigationRenderPort; alive: boolean; pending: Set<() => void>; queue: Promise<unknown>; release(): void };
export function navigationFields(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new MizarError('INVALID_ARGUMENT', 'Navigation options must be a data object');
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== 'string' || !keys.includes(key) || !field || !('value' in field)) throw new MizarError('INVALID_ARGUMENT', 'Invalid navigation option');
    result[key] = field.value;
  }
  return result;
}
export function navigationColor(value: unknown): string {
  if (typeof value !== 'string' || !/^#(?:[A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})$/.test(value)) throw new MizarError('INVALID_ARGUMENT', 'Navigation colors must be literal hexadecimal colors');
  return value.toLowerCase();
}
/** Private pre-interceptor copy; no renderer/SDK side effects are started here. */
export function snapshotNavigationBarOptions(input: unknown = {}) { return navigationFields(input, ['pageKey', 'title', 'backgroundColor', 'frontColor']); }
function safe(error: unknown, operation: string) { return new MizarError(error instanceof MizarError ? error.code : 'NAVIGATION_ERROR', 'The rendered page navigation operation did not complete', { operation }); }

/** This registry cannot succeed merely by changing an in-memory title. */
export function createNavigationBarAPI(options: { currentPage(): PageInfo | undefined }) {
  const navbar = new Map<string, Entry>(), background = new Map<string, Entry>(); let disposed = false, pendingCount = 0;
  const cancelled = () => new MizarError('CANCELLED', 'The rendered navigation owner is hidden or disposed');
  function owner(map: Map<string, Entry>, input: Record<string, unknown>) {
    if (disposed) throw cancelled();
    const key = input.pageKey ?? options.currentPage()?.key;
    if (typeof key !== 'string' || !key || key.length > 128) throw new MizarError('INVALID_ARGUMENT', 'A real route pageKey is required');
    const entry = map.get(key);
    if (!entry?.alive || !entry.port.active()) throw new MizarError('UNSUPPORTED', 'No visible rendered owner is bound to this page');
    return entry;
  }
  function execute(map: Map<string, Entry>, input: Record<string, unknown>, patch: NavigationRenderPatch, operation: string) {
    const entry = owner(map, input); if (pendingCount >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Navigation render queue is full'); pendingCount++;
    const callbacks = new Set<() => void>(); let done = false, rejectCancelled!: (error: MizarError) => void;
    const signal: NavigationRenderSignal = { cancelled: false, onCancel(listener) { callbacks.add(listener); if (signal.cancelled) listener(); return () => callbacks.delete(listener); } };
    const abort = new Promise<never>((_, reject) => { rejectCancelled = reject; });
    const cancel = () => { if (done || signal.cancelled) return; signal.cancelled = true; for (const listener of [...callbacks]) { try { listener(); } catch {} } callbacks.clear(); rejectCancelled(cancelled()); };
    entry.pending.add(cancel);
    const timeout = setTimeout(() => { if (!done) { rejectCancelled(new MizarError('TIMEOUT', 'Rendered navigation acknowledgement timed out')); cancel(); } }, 1800);
    const task = entry.queue.catch(() => {}).then(async () => {
      if (disposed || !entry.alive || !entry.port.active() || signal.cancelled) throw cancelled();
      await entry.port.apply({ ...patch }, signal);
      if (disposed || !entry.alive || !entry.port.active() || signal.cancelled) throw cancelled();
    });
    entry.queue = task.catch(() => {});
    return Promise.race([task, abort]).catch(error => { throw safe(error, operation); }).finally(() => { done = true; pendingCount--; clearTimeout(timeout); callbacks.clear(); entry.pending.delete(cancel); });
  }
  function bind(map: Map<string, Entry>, port: NavigationRenderPort) {
    if (disposed) throw cancelled(); if (map.size >= 128) throw new MizarError('RESOURCE_EXHAUSTED', 'Navigation render owner limit exceeded');
    if (map.has(port.key)) throw new MizarError('INVALID_ARGUMENT', 'One page may bind only one managed navigation surface of each kind');
    const entry: Entry = { port, alive: true, pending: new Set(), queue: Promise.resolve(), release() {} }; let stop = () => {};
    const retire = () => { for (const cancel of [...entry.pending]) cancel(); };
    entry.release = () => { if (!entry.alive) return; entry.alive = false; retire(); stop(); if (map.get(port.key) === entry) map.delete(port.key); };
    map.set(port.key, entry); try { stop = port.onRetire(retire); } catch (error) { entry.release(); throw safe(error, 'navigation.bind'); } return entry.release;
  }
  return {
    async setNavigationBarTitle(input: NavigationBarTitleOptions) {
      const value = navigationFields(input, ['pageKey', 'title']); if (typeof value.title !== 'string' || value.title.length > 128 || /[\u0000-\u001f\u007f]/.test(value.title)) throw new MizarError('INVALID_ARGUMENT', 'Navigation title must be at most 128 visible characters');
      return execute(navbar, value, { title: value.title }, 'setNavigationBarTitle');
    },
    async setNavigationBarColor(input: NavigationBarColorOptions) {
      const value = navigationFields(input, ['pageKey', 'backgroundColor', 'frontColor']); const color = navigationColor(value.backgroundColor);
      if (!['#000000', '#ffffff'].includes(value.frontColor as string)) throw new MizarError('INVALID_ARGUMENT', 'frontColor must be #000000 or #ffffff');
      return execute(navbar, value, { backgroundColor: color, frontColor: value.frontColor as '#000000' | '#ffffff' }, 'setNavigationBarColor');
    },
    async showNavigationBarLoading(input: NavigationOwnerOptions = {}) { return execute(navbar, navigationFields(input, ['pageKey']), { loading: true }, 'showNavigationBarLoading'); },
    async hideNavigationBarLoading(input: NavigationOwnerOptions = {}) { return execute(navbar, navigationFields(input, ['pageKey']), { loading: false }, 'hideNavigationBarLoading'); },
    async setBackgroundColor(input: PageBackgroundOptions) { const value = navigationFields(input, ['pageKey', 'backgroundColor']); return execute(background, value, { backgroundColor: navigationColor(value.backgroundColor) }, 'setBackgroundColor'); },
    getCapabilities() {
      if (disposed) return { title: false, color: false, loading: false, background: false };
      let key: string | undefined; try { key = options.currentPage()?.key; } catch {}
      const known = (map: Map<string, Entry>) => { try { const entry = key ? map.get(key) : undefined; return !!entry?.alive && entry.port.active(); } catch { return false; } };
      const bar = known(navbar); return { title: bar, color: bar, loading: bar, background: known(background) };
    },
    bindNavbar: (port: NavigationRenderPort) => bind(navbar, port), bindPage: (port: NavigationRenderPort) => bind(background, port),
    dispose() { if (disposed) return; disposed = true; for (const entry of [...navbar.values(), ...background.values()]) { try { entry.release(); } catch {} } navbar.clear(); background.clear(); },
  };
}
