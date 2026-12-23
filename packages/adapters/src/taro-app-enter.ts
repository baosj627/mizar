import { MizarError } from '../../core/src/errors.ts';
import { validateAppEnter, copyAppEnter, projectAppEnterParameters } from '../../core/src/app-enter-validation.mjs';
import { sandboxUtf8Size } from '../../core/src/sandbox-files.mjs';
import type { AppEnterSnapshot } from '../../core/src/app-enter.ts';
import type { TaroRuntime } from './taro.ts';
type Source = { launch?: AppEnterSnapshot; latest?: AppEnterSnapshot; sequence: number; firstShowPending: boolean; attached: boolean; owners: Set<(value: AppEnterSnapshot) => void>; show(value: unknown): void };
const sources = new WeakMap<TaroRuntime, Source>();
const own = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
};
function options(value: unknown) {
  const rawPath = own(value, 'path'), rawScene = own(value, 'scene');
  let path: string | null = null, scene: string | number | null = null;
  try { if (typeof rawPath === 'string' && rawPath.length <= 8192 && sandboxUtf8Size(rawPath) <= 8192) path = rawPath; } catch {}
  try { if (typeof rawScene === 'number' && Number.isFinite(rawScene) && Math.abs(rawScene) <= Number.MAX_SAFE_INTEGER
    || typeof rawScene === 'string' && rawScene.length <= 1024 && sandboxUtf8Size(rawScene) <= 4096) scene = rawScene as string | number; } catch {}
  const parameters = projectAppEnterParameters(own(value, 'query'));
  return { url: null, action: null, path, scene, ...parameters };
}
function sourceFor(taro: TaroRuntime): Source {
  let source = sources.get(taro); if (source) return source;
  const current: Source = { sequence: 0, firstShowPending: false, attached: false, owners: new Set(),
    show(raw) {
      let entry = raw;
      try { if (typeof taro.getEnterOptionsSync === 'function' && taro.canIUse?.('getEnterOptionsSync') === true) entry = taro.getEnterOptionsSync(); } catch { /* Real App.onShow payload remains available. */ }
      // An SDK may retain its previous entry options. A foreground callback
      // without actual entry fields must not replay that old path or query.
      if (['path', 'query', 'scene'].every(key => own(raw, key) === undefined)) entry = null;
      if (current.firstShowPending) { current.firstShowPending = false; if (current.launch) current.latest = validateAppEnter({ ...current.launch, ...options(entry) }); return; }
      const timestamp = Date.now(); if (!Number.isSafeInteger(timestamp) || timestamp < 0 || current.sequence >= Number.MAX_SAFE_INTEGER) return;
      // Without an actual onLaunch observation, an App show cannot supply the
      // historical launch timestamp. It is still a real current reentry event.
      current.latest = validateAppEnter({ ...options(entry), kind: 'reenter', source: 'mini-program', sequence: ++current.sequence, timestamp });
      for (const listener of [...current.owners]) { try { listener(copyAppEnter(current.latest)); } catch {} }
    },
  };
  sources.set(taro, current); return current;
}
/** Called only from the generated real App.onLaunch, never from page hooks or queries. */
export function recordTaroAppLaunch(taro: TaroRuntime, input: unknown): void {
  const source = sourceFor(taro); if (source.launch) return;
  const timestamp = Date.now(); if (!Number.isSafeInteger(timestamp) || timestamp < 0) return;
  let raw = input;
  try { if (typeof taro.getLaunchOptionsSync === 'function' && taro.canIUse?.('getLaunchOptionsSync') === true) raw = taro.getLaunchOptionsSync(); } catch { /* The actual onLaunch payload remains a real source. */ }
  source.launch = validateAppEnter({ ...options(raw), kind: 'launch', source: 'mini-program', sequence: 0, timestamp });
  source.latest = source.launch; source.firstShowPending = true;
  for (const listener of [...source.owners]) { try { listener(copyAppEnter(source.latest)); } catch {} }
}
export function createTaroAppEnter(taro: TaroRuntime) {
  const source = sourceFor(taro); let disposed = false;
  const listeners = new Set<(value: AppEnterSnapshot) => void>();
  const launchable = typeof taro.getLaunchOptionsSync === 'function' && taro.canIUse?.('getLaunchOptionsSync') === true;
  const enterable = typeof taro.getEnterOptionsSync === 'function' && taro.canIUse?.('getEnterOptionsSync') === true;
  const subscribable = enterable && typeof taro.onAppShow === 'function' && typeof taro.offAppShow === 'function' && taro.canIUse?.('onAppShow') === true;
  const receive = (value: AppEnterSnapshot) => { if (disposed) return; for (const listener of [...listeners]) { try { listener(copyAppEnter(value)); } catch {} } };
  if (subscribable) {
    source.owners.add(receive);
    if (!source.attached) {
      try { taro.onAppShow!(source.show as Parameters<NonNullable<TaroRuntime['onAppShow']>>[0]); source.attached = true; }
      catch { source.owners.delete(receive); try { taro.offAppShow!(source.show as Parameters<NonNullable<TaroRuntime['offAppShow']>>[0]); } catch {} }
    }
  }
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application entry adapter was disposed'); };
  const read = (kind: 'launch' | 'enter') => {
    active(); if (!(kind === 'launch' ? launchable : enterable)) throw new MizarError('UNSUPPORTED', 'Application entry query is unavailable');
    const snapshot = kind === 'launch' ? source.launch : source.latest;
    if (!snapshot) throw new MizarError('NOT_INITIALIZED', 'No actual application entry time was observed');
    return copyAppEnter(snapshot);
  };
  return {
    capabilities: () => ({ launch: launchable && !disposed, enter: enterable && !disposed, subscribe: subscribable && source.attached && !disposed }),
    async getLaunchOptions() { return read('launch'); }, async getEnterOptions() { return read('enter'); },
    subscribeAppEnter(listener: (value: AppEnterSnapshot) => void) {
      active(); if (!subscribable || !source.attached) throw new MizarError('UNSUPPORTED', 'Application entry events are unavailable');
      if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Application entry listener must be a function');
      if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many application entry subscriptions');
      if (!source.latest) throw new MizarError('NOT_INITIALIZED', 'No actual application entry time was observed');
      listeners.add(listener); try { listener(copyAppEnter(source.latest)); } catch {}
      return () => { listeners.delete(listener); };
    },
    dispose() {
      if (disposed) return; disposed = true; listeners.clear(); source.owners.delete(receive);
      if (!source.owners.size && source.attached) { source.attached = false; try { taro.offAppShow!(source.show as Parameters<NonNullable<TaroRuntime['offAppShow']>>[0]); } catch {} }
    },
  };
}
