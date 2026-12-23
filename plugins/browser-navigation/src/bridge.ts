// #ifdef H5
import { runOnBackground, runOnMainThread } from 'vue-lynx';

let publish: ((value: string) => void) | undefined;
function deliver(value: string) { publish?.(value); }
export function bindBrowserNavigationEvents(listener: (value: string) => void) {
  publish = listener;
  return () => { if (publish === listener) { publish = undefined; void historyOnMainThread('detach'); } };
}

/** Browser-only platform code; application routing remains outside the plugin. */
export const historyOnMainThread = runOnMainThread((...args: unknown[]) => {
  'main thread';
  type PopListener = (event: { state?: unknown }) => void;
  type Registry = { deliver?: (value: string) => Promise<unknown>; listener?: PopListener };
  type Host = {
    parent?: Host;
    navigator?: { userAgent?: string };
    __wxjs_environment?: string;
    __MIZAR_BROWSER_HISTORY__?: Registry;
    history?: { pushState(state: unknown, title: string, url: string): void; replaceState(state: unknown, title: string, url: string): void; go(delta: number): void; back(): void };
    location?: { pathname?: string; search?: string };
    document?: { title?: string; querySelector?(selector: string): { getAttribute?(name: string): string | null } | null };
    addEventListener?(name: string, listener: PopListener): void;
    removeEventListener?(name: string, listener: PopListener): void;
    WeixinJSBridge?: { call?(name: string): void };
  };
  const runtime = globalThis as unknown as Host;
  let host = runtime;
  try { if (runtime.parent && runtime.parent !== runtime && runtime.parent.history) host = runtime.parent; } catch { /* Cross-origin host is not accessible. */ }
  const command = String(args[0] || '');
  if (command === 'attach') {
    const registry = host.__MIZAR_BROWSER_HISTORY__ ??= {};
    registry.deliver = runOnBackground((...values: unknown[]) => deliver(String(values[0] ?? 'null')));
    if (!registry.listener) {
      registry.listener = event => { void registry.deliver?.(JSON.stringify(event?.state ?? null)); };
      host.addEventListener?.('popstate', registry.listener);
    }
    const meta = String(args[1] || 'mizar-h5-base');
    if (!/^[a-zA-Z0-9_-]+$/.test(meta)) throw new Error('Invalid browser base metadata name');
    const configured = host.document?.querySelector?.(`meta[name="${meta}"]`)?.getAttribute?.('content');
    const pathname = String(host.location?.pathname || '/');
    return JSON.stringify({ basePath: configured || pathname.slice(0, pathname.lastIndexOf('/') + 1) || '/', pathname,
      search: String(host.location?.search || ''), userAgent: String(host.navigator?.userAgent || ''), miniProgram: host.__wxjs_environment === 'miniprogram' });
  }
  if (command === 'detach') {
    const registry = host.__MIZAR_BROWSER_HISTORY__;
    if (registry?.listener) host.removeEventListener?.('popstate', registry.listener);
    delete host.__MIZAR_BROWSER_HISTORY__;
    return true;
  }
  if (!host.history) throw new Error('Browser history is unavailable');
  if (command === 'push' || command === 'replace') {
    const state = JSON.parse(String(args[2] || 'null')) as unknown;
    if (command === 'push') host.history.pushState(state, '', String(args[1] || ''));
    else host.history.replaceState(state, '', String(args[1] || ''));
    return true;
  }
  if (command === 'go') { host.history.go(Number(args[1]) || 0); return true; }
  if (command === 'title') { if (host.document) host.document.title = String(args[1] || ''); return true; }
  if (command === 'exit') {
    if (typeof host.WeixinJSBridge?.call === 'function') host.WeixinJSBridge.call('closeWindow');
    else host.history.back();
    return true;
  }
  throw new Error('Unknown browser navigation command');
});
// #endif
// #ifndef H5
// Browser history must never pull the Lynx renderer into a native Taro bundle.
// These methods are deliberately unavailable outside their declared platform.
export function bindBrowserNavigationEvents(_listener: (value: string) => void) { return () => {}; }
export async function historyOnMainThread(..._args: unknown[]): Promise<never> { throw new Error('Browser history is only available in H5'); }
// #endif
