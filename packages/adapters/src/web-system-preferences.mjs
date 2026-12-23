import { validateSystemPreferences, systemPreferencesKey, systemPreferencesInput } from './system-preferences-validation.mjs';
const failure = code => Object.assign(new Error('System preferences are unavailable'), { code });
/** Browser exposure is deliberately partial: no fabricated OS font scale/region. */
export function createWebSystemPreferences(browser, publish = () => {}) {
  let disposed = false; const stops = new Set(), subscriptions = new Map();
  const supported = !!browser?.document && !!browser?.navigator && typeof browser.navigator.language === 'string';
  let query; try { query = browser?.matchMedia?.('(prefers-color-scheme: dark)'); } catch {}
  const subscribable = supported && typeof browser.addEventListener === 'function' && typeof browser.removeEventListener === 'function' && typeof browser.document.addEventListener === 'function' && typeof browser.document.removeEventListener === 'function';
  const active = () => { if (disposed) throw failure('CANCELLED'); if (!supported) throw failure('UNSUPPORTED'); };
  const snapshot = () => {
    active(); let language = browser.navigator.language.replace(/_/g, '-'), timeZone = null, utcOffsetMinutes = null;
    if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language) || language.length > 128) language = null;
    try { timeZone = browser.Intl?.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch {}
    try { const value = -new browser.Date().getTimezoneOffset(); if (Number.isInteger(value) && Math.abs(value) <= 840) utcOffsetMinutes = value; } catch {}
    return validateSystemPreferences({ theme: typeof query?.matches === 'boolean' ? query.matches ? 'dark' : 'light' : null, language, region: null, timeZone, utcOffsetMinutes, fontScale: null, source: 'browser', timestamp: Date.now() });
  };
  function subscribe(listener) {
    active(); if (!subscribable) throw failure('UNSUPPORTED'); if (typeof listener !== 'function') throw failure('INVALID_ARGUMENT'); if (stops.size >= 32) throw failure('RESOURCE_EXHAUSTED');
    let ended = false, last; const removers = [];
    const notify = () => { if (ended || disposed) return; try { const value = snapshot(), key = systemPreferencesKey(value); if (key !== last) { last = key; listener(value); } } catch {} };
    const stop = () => { if (ended) return; ended = true; stops.delete(stop); for (const remove of removers) { try { remove(); } catch {} } };
    try {
      for (const name of ['languagechange', 'focus', 'pageshow']) { browser.addEventListener(name, notify); removers.push(() => browser.removeEventListener(name, notify)); }
      browser.document.addEventListener('visibilitychange', notify); removers.push(() => browser.document.removeEventListener('visibilitychange', notify));
      if (typeof query?.addEventListener === 'function' && typeof query.removeEventListener === 'function') { query.addEventListener('change', notify); removers.push(() => query.removeEventListener('change', notify)); }
      else if (typeof query?.addListener === 'function' && typeof query.removeListener === 'function') { query.addListener(notify); removers.push(() => query.removeListener(notify)); }
      stops.add(stop); notify(); return stop;
    } catch (error) { stop(); throw error; }
  }
  return {
    capabilities: () => ({ read: supported && !disposed, subscribe: subscribable && !disposed }),
    async getSystemPreferences() { return snapshot(); }, subscribeSystemPreferences: subscribe,
    async invoke(action, input) {
      active(); const options = systemPreferencesInput(action, input);
      if (action === 'getSystemPreferences') return snapshot();
      const id = options.subscriptionId;
      if (action === 'stopSystemPreferencesListener') { subscriptions.get(id)?.(); subscriptions.delete(id); return null; }
      if (subscriptions.has(id)) throw failure('INVALID_ARGUMENT');
      let cleanup, ended = false;
      const stop = () => { if (ended) return; ended = true; cleanup?.(); };
      // Publish the owner before the synchronous initial event. A reentrant
      // stop/dispose must retire this exact stream, not miss an unregistered id.
      subscriptions.set(id, stop);
      try {
        cleanup = subscribe(value => { if (!ended) publish({ subscriptionId: id, ...value }); });
        if (ended) cleanup(); active(); return null;
      } catch (error) { stop(); subscriptions.delete(id); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) stop(); subscriptions.clear(); },
  };
}
