import { validateAppEnter, copyAppEnter, appEnterInput, projectAppEnterParameters } from './app-enter-validation.mjs';
const sources = new WeakMap();
const failure = code => Object.assign(new Error('Application entry is unavailable'), { code });
function sourceFor(browser) {
  if (sources.has(browser)) return sources.get(browser);
  const document = browser.document;
  const timeOrigin = browser.performance?.timeOrigin;
  const timestamp = typeof timeOrigin === 'number' && Number.isFinite(timeOrigin) ? Math.floor(timeOrigin) : null;
  if (timestamp === null || !Number.isSafeInteger(timestamp) || timestamp < 0) throw failure('UNSUPPORTED');
  let fields = { url: null, action: null, path: null, scene: null, parameters: null, parametersComplete: false };
  try {
    const url = browser.location?.href;
    if (typeof url === 'string') {
      const parsed = new URL(url); const query = Object.create(null); let complete = true;
      for (const [key, value] of parsed.searchParams) { if (Object.prototype.hasOwnProperty.call(query, key)) complete = false; query[key] = value; }
      const projection = projectAppEnterParameters(query);
      fields = { ...fields, url, path: parsed.pathname, ...projection, parametersComplete: complete && projection.parametersComplete };
    }
    fields = validateAppEnter({ ...fields, kind: 'launch', source: 'document', sequence: 0, timestamp });
  } catch { fields = validateAppEnter({ kind: 'launch', source: 'document', sequence: 0, timestamp, url: null, action: null, path: null, scene: null, parameters: null, parametersComplete: false }); }
  const source = { launch: fields, latest: fields, sequence: 0, owners: new Set(), attached: false, hidden: document.hidden, restoring: false, restoreNotified: false,
    publish(value) { for (const owner of [...source.owners]) owner(copyAppEnter(value)); },
    resume() { if (source.sequence >= Number.MAX_SAFE_INTEGER) return; const time = Date.now(); if (!Number.isSafeInteger(time) || time < 0) return;
      source.latest = validateAppEnter({ kind: 'reenter', source: 'document', sequence: ++source.sequence, timestamp: time, url: null, action: null, path: null, scene: null, parameters: null, parametersComplete: false }); source.publish(source.latest); },
    visibility() { const next = document.hidden; if (typeof next !== 'boolean') return; const changed = source.hidden && !next; source.hidden = next; if (changed) { source.resume(); if (source.restoring) source.restoreNotified = true; } },
    pagehide(event) { if (event?.persisted === true) { source.restoring = true; source.restoreNotified = false; } },
    pageshow(event) { if (event?.persisted === true) { source.hidden = false; if (!source.restoreNotified) source.resume(); source.restoring = false; source.restoreNotified = false; } },
    attach() { if (source.attached) return; source.attached = true; source.hidden = document.hidden; document.addEventListener('visibilitychange', source.visibility); browser.addEventListener('pageshow', source.pageshow); browser.addEventListener('pagehide', source.pagehide); },
    detach() { if (!source.attached) return; source.attached = false; document.removeEventListener('visibilitychange', source.visibility); browser.removeEventListener('pageshow', source.pageshow); browser.removeEventListener('pagehide', source.pagehide); },
  };
  sources.set(browser, source); return source;
}
/** Document-owned entry source. Focus alone is not a new application entry. */
export function createWebAppEnter(browser, publish = () => {}) {
  let disposed = false, source;
  const listeners = new Set(), subscriptions = new Map();
  const supported = !!browser?.document && typeof browser.document.hidden === 'boolean' && typeof browser.document.addEventListener === 'function' && typeof browser.document.removeEventListener === 'function' && typeof browser.addEventListener === 'function' && typeof browser.removeEventListener === 'function';
  if (supported) { try { source = sourceFor(browser); source.owners.add(receive); source.attach(); } catch {} }
  function receive(value) { if (disposed) return; for (const listener of [...listeners]) { try { listener(copyAppEnter(value)); } catch {} } }
  const active = () => { if (disposed) throw failure('CANCELLED'); if (!source) throw failure('UNSUPPORTED'); };
  const subscribe = listener => {
    active(); if (typeof listener !== 'function') throw failure('INVALID_ARGUMENT'); if (listeners.size >= 32) throw failure('RESOURCE_EXHAUSTED');
    let stopped = false; const wrapped = value => { if (!stopped && !disposed) listener(value); };
    const stop = () => { if (stopped) return; stopped = true; listeners.delete(wrapped); };
    listeners.add(wrapped); try { wrapped(copyAppEnter(source.latest)); } catch {} return stop;
  };
  return {
    capabilities: () => ({ launch: !!source && !disposed, enter: !!source && !disposed, subscribe: !!source && !disposed }),
    async getLaunchOptions() { active(); return copyAppEnter(source.launch); }, async getEnterOptions() { active(); return copyAppEnter(source.latest); }, subscribeAppEnter: subscribe,
    async invoke(action, input) {
      active(); const args = appEnterInput(action, input);
      if (action === 'getLaunchOptions') return copyAppEnter(source.launch);
      if (action === 'getEnterOptions') return copyAppEnter(source.latest);
      const id = args.subscriptionId;
      if (action === 'stopAppEnterListener') { subscriptions.get(id)?.(); subscriptions.delete(id); return null; }
      if (subscriptions.has(id)) throw failure('INVALID_ARGUMENT');
      let closed = false; subscriptions.set(id, () => { closed = true; });
      const stop = subscribe(value => { if (!closed && !disposed) publish({ ...copyAppEnter(value), subscriptionId: id }); });
      if (closed || disposed || !subscriptions.has(id)) stop(); else subscriptions.set(id, stop);
      return null;
    },
    dispose() { if (disposed) return; disposed = true; listeners.clear(); subscriptions.clear(); source?.owners.delete(receive); if (source && !source.owners.size) source.detach(); },
  };
}
