export type PageLifecycle = 'load' | 'ready' | 'show' | 'hide' | 'unload';
export type PageQuery = Record<string, string>;
export type PageLifecycleHandler = (payload: unknown) => void | Promise<void>;
export interface PageContextOptions { key?: string; path: string; url?: string; query?: PageQuery; onError?: (error: unknown, event: PageLifecycle) => void }
export interface PageContext {
  readonly key: string;
  readonly path: string;
  readonly url: string;
  readonly query: PageQuery;
  readonly loaded: boolean;
  readonly ready: boolean;
  readonly visible: boolean;
  readonly unloaded: boolean;
  on(event: PageLifecycle, handler: PageLifecycleHandler): () => void;
  emit(event: PageLifecycle, payload?: unknown): void;
}

/** Host-driven lifecycle state. Vue mounting is deliberately not a ready event. */
export function createPageContext(options: PageContextOptions): PageContext {
  const listeners = new Map<PageLifecycle, Set<PageLifecycleHandler>>();
  const previous = new Map<PageLifecycle, unknown>();
  let query: PageQuery = { ...options.query };
  let loaded = false;
  let ready = false;
  let visible = false;
  let unloaded = false;
  function report(error: unknown, event: PageLifecycle) {
    try {
      if (options.onError) options.onError(error, event);
      else console.error(`[Mizar] ${options.path} ${event} lifecycle handler failed`, error);
    } catch (reportError) { console.error('[Mizar] Lifecycle error reporter failed', reportError); }
  }
  function dispatch(handler: PageLifecycleHandler, event: PageLifecycle, payload: unknown) {
    try {
      const completion = handler(event === 'load' ? { ...(payload as PageQuery) } : payload);
      if (completion) void Promise.resolve(completion).catch(error => report(error, event));
    } catch (error) { report(error, event); }
  }
  const context: PageContext = {
    get key() { return options.key ?? options.path; }, path: options.path, url: options.url ?? options.path, get query() { return { ...query }; },
    get loaded() { return loaded; }, get ready() { return ready; },
    get visible() { return visible; }, get unloaded() { return unloaded; },
    on(event, handler) {
      if (unloaded) return () => {};
      let set = listeners.get(event);
      if (!set) { set = new Set(); listeners.set(event, set); }
      set.add(handler);
      // load/show can arrive before a compiled page has installed its hooks.
      if ((event === 'load' && loaded) || (event === 'ready' && ready) || (event === 'show' && visible)) {
        dispatch(handler, event, previous.get(event));
      }
      return () => { set?.delete(handler); };
    },
    emit(event, payload) {
      if (unloaded || (event === 'load' && loaded) || (event === 'ready' && ready)) return;
      if (event === 'show' && visible) return;
      if (event === 'hide' && !visible) return;
      if (event === 'load') {
        loaded = true;
        if (payload && typeof payload === 'object') {
          query = Object.fromEntries(Object.entries(payload).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
        }
      }
      if (event === 'ready') ready = true;
      if (event === 'show') visible = true;
      if (event === 'hide') visible = false;
      if (event === 'unload') { unloaded = true; visible = false; }
      const data = event === 'load' ? context.query : payload;
      previous.set(event, data);
      for (const listener of [...(listeners.get(event) ?? [])]) dispatch(listener, event, data);
      if (event === 'unload') listeners.clear();
    },
  };
  return context;
}

export function emitPageLifecycle(context: PageContext, event: PageLifecycle, payload?: unknown): void {
  context.emit(event, payload);
}
