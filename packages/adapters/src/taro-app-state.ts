import { MizarError } from '../../core/src/index.ts';
import type { AppStateSnapshot } from '../../core/src/index.ts';
import type { TaroRuntime } from './taro.ts';
export function createTaroAppState(taro: TaroRuntime) {
  const supported = typeof taro.onAppShow === 'function' && typeof taro.offAppShow === 'function' && typeof taro.onAppHide === 'function' && typeof taro.offAppHide === 'function' && taro.canIUse?.('onAppShow') === true && taro.canIUse?.('onAppHide') === true;
  let disposed = false, installed = false, state: AppStateSnapshot['state'] = 'unknown';
  const listeners = new Set<(value: AppStateSnapshot) => void>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application state adapter was disposed'); if (!supported || !installed) throw new MizarError('UNSUPPORTED', 'Application state events are unavailable'); };
  const snapshot = (): AppStateSnapshot => ({ state, source: 'mini-program', timestamp: Date.now() });
  const transition = (next: AppStateSnapshot['state']) => { if (disposed) return; state = next; for (const listener of [...listeners]) { try { listener(snapshot()); } catch {} } };
  const show = () => transition('foreground'), hide = () => transition('background');
  if (supported) {
    try { taro.onAppShow!(show); taro.onAppHide!(hide); installed = true; }
    catch { try { taro.offAppShow!(show); } catch {} try { taro.offAppHide!(hide); } catch {} }
  }
  return {
    capabilities: () => ({ read: installed && !disposed, subscribe: installed && !disposed }),
    async getAppState() { active(); return snapshot(); },
    subscribeAppState(listener: (value: AppStateSnapshot) => void) {
      active(); if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many application state observers'); listeners.add(listener); listener(snapshot()); return () => { listeners.delete(listener); };
    },
    dispose() { if (disposed) return; disposed = true; listeners.clear(); if (installed) { try { taro.offAppShow!(show); } catch {} try { taro.offAppHide!(hide); } catch {} } installed = false; },
  };
}
