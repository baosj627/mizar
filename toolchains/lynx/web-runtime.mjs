/** Official Lynx for Web native-module factory. DOM operations stay in the host. */
export default function createRuntime(_nativeModules, callHost) {
  const invoke = (method, args, callback) => {
    callHost(method, args).then(callback, error => callback({ error: { code: 'UNSUPPORTED', message: String(error) } }));
  };
  return {
    getCapabilities: callback => invoke('getCapabilities', [], callback),
    invoke: (action, payload, callback) => invoke('invoke', [action, payload], callback),
    getWindowInfo: callback => invoke('getWindowInfo', [], callback),
    getStorage: (key, callback) => invoke('getStorage', [key], callback),
    setStorage: (key, json, callback) => invoke('setStorage', [key, json], callback),
    removeStorage: (key, callback) => invoke('removeStorage', [key], callback)
  };
}

/** DOM-owned preference; the Lynx Web runner/worker does not have matchMedia. */
export function createWebRouteMotionPreference(browser, changed = () => {}) {
  let query, disposed = false, remove = () => {};
  try { query = browser?.matchMedia?.('(prefers-reduced-motion: reduce)'); } catch {}
  const read = () => !disposed && typeof query?.matches === 'boolean' ? query.matches : null;
  let previous = read();
  const notify = () => { if (disposed) return; const value = read(); if (value !== previous) { previous = value; changed(); } };
  try {
    if (typeof query?.addEventListener === 'function' && typeof query.removeEventListener === 'function') {
      query.addEventListener('change', notify); remove = () => query.removeEventListener('change', notify);
    } else if (typeof query?.addListener === 'function' && typeof query.removeListener === 'function') {
      query.addListener(notify); remove = () => query.removeListener(notify);
    }
  } catch { /* A missing subscription never fabricates an OS preference. */ }
  return { read, dispose() { if (disposed) return; disposed = true; try { remove(); } catch {} query = undefined; } };
}
