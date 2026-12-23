import { MizarError } from '../../core/src/index.ts';
import type { SystemPreferencesSnapshot } from '../../core/src/index.ts';
import { validateSystemPreferences, systemPreferencesKey } from '../../core/src/system-preferences-validation.mjs';
import type { TaroRuntime } from './taro.ts';
export function createTaroSystemPreferences(taro: TaroRuntime) {
  let disposed = false; const stops = new Set<() => void>();
  const readable = typeof taro.getAppBaseInfo === 'function' && taro.canIUse?.('getAppBaseInfo') === true;
  const subscribable = readable && ['onThemeChange', 'offThemeChange', 'onAppShow', 'offAppShow'].every(name => typeof taro[name as keyof TaroRuntime] === 'function') && taro.canIUse?.('onThemeChange') === true && taro.canIUse?.('onAppShow') === true;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'System preferences adapter was disposed'); if (!readable) throw new MizarError('UNSUPPORTED', 'Mini-program preferences are unavailable'); };
  const snapshot = (): SystemPreferencesSnapshot => {
    active(); const info = taro.getAppBaseInfo!();
    const language = typeof info?.language === 'string' ? info.language.replace(/_/g, '-') : null;
    return validateSystemPreferences({ theme: info?.theme === 'dark' || info?.theme === 'light' ? info.theme : null, language, region: null, timeZone: null, utcOffsetMinutes: null, fontScale: null, source: 'mini-program', timestamp: Date.now() });
  };
  return {
    capabilities: () => ({ read: readable && !disposed, subscribe: subscribable && !disposed }),
    async getSystemPreferences() { return snapshot(); },
    subscribeSystemPreferences(listener: (value: SystemPreferencesSnapshot) => void) {
      active(); if (!subscribable) throw new MizarError('UNSUPPORTED', 'Mini-program preferences events are unavailable'); if (stops.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many preferences observers');
      let stopped = false, last: string | undefined;
      const notify = () => { if (stopped || disposed) return; try { const value = snapshot(), key = systemPreferencesKey(value); if (key !== last) { last = key; listener(value); } } catch {} };
      const themeChanged = (event: { theme: 'light' | 'dark' }) => { if (stopped || disposed) return; try { const value = validateSystemPreferences({ ...snapshot(), theme: event.theme }), key = systemPreferencesKey(value); if (key !== last) { last = key; listener(value); } } catch {} };
      const stop = () => { if (stopped) return; stopped = true; stops.delete(stop); try { taro.offThemeChange!(themeChanged); } finally { taro.offAppShow!(notify); } };
      try { taro.onThemeChange!(themeChanged); taro.onAppShow!(notify); stops.add(stop); notify(); return stop; } catch (error) { stop(); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) { try { stop(); } catch {} } },
  };
}
