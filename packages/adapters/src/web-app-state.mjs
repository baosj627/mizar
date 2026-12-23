const failure = code => Object.assign(new Error('Application state is unavailable'), { code });
/** DOM visibility/focus is declared as document state, never native foreground proof. */
export function createWebAppState(browser, publish = () => {}) {
  const document = browser?.document; let disposed = false;
  const registrations = new Map();
  const supported = !!document && typeof document.hidden === 'boolean' && typeof document.addEventListener === 'function' && typeof document.removeEventListener === 'function' && typeof browser?.addEventListener === 'function' && typeof browser.removeEventListener === 'function';
  const active = () => { if (disposed) throw failure('CANCELLED'); if (!supported) throw failure('UNSUPPORTED'); };
  const snapshot = () => { active(); return { state: document.hidden ? 'background' : typeof document.hasFocus === 'function' && !document.hasFocus() ? 'inactive' : 'foreground', source: 'document', timestamp: Date.now() }; };
  function subscribe(listener) {
    active(); if (typeof listener !== 'function') throw failure('INVALID_ARGUMENT'); if (registrations.size >= 32) throw failure('RESOURCE_EXHAUSTED');
    const notify = () => { if (!disposed) { try { listener(snapshot()); } catch {} } };
    const stopped = () => { document.removeEventListener('visibilitychange', notify); browser.removeEventListener('focus', notify); browser.removeEventListener('blur', notify); browser.removeEventListener('pageshow', notify); registrations.delete(stopped); };
    document.addEventListener('visibilitychange', notify); browser.addEventListener('focus', notify); browser.addEventListener('blur', notify); browser.addEventListener('pageshow', notify); registrations.set(stopped, notify); notify(); return stopped;
  }
  const subscriptions = new Map();
  return {
    capabilities: () => ({ read: supported && !disposed, subscribe: supported && !disposed }),
    async getAppState() { return snapshot(); }, subscribeAppState: subscribe,
    async invoke(action, input) {
      active(); if (!input || typeof input !== 'object' || Array.isArray(input)) throw failure('INVALID_ARGUMENT');
      const keys = Reflect.ownKeys(input);
      if (action === 'getAppState') { if (keys.length) throw failure('INVALID_ARGUMENT'); return snapshot(); }
      const field = Object.getOwnPropertyDescriptor(input, 'subscriptionId');
      if (keys.length !== 1 || keys[0] !== 'subscriptionId' || !field || !Object.prototype.hasOwnProperty.call(field, 'value') || typeof field.value !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(field.value)) throw failure('INVALID_ARGUMENT');
      const id = field.value;
      if (action === 'stopAppStateListener') { subscriptions.get(id)?.(); subscriptions.delete(id); return null; }
      if (action !== 'startAppStateListener') throw failure('UNSUPPORTED');
      if (subscriptions.has(id)) throw failure('INVALID_ARGUMENT');
      subscriptions.set(id, subscribe(value => publish({ subscriptionId: id, ...value }))); return null;
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...registrations.keys()]) stop(); subscriptions.clear(); },
  };
}
