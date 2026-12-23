import { MizarError } from '../../core/src/errors.ts';
import type { Component } from '@mizar/vue';

export interface PageResourceRoute { path: string; component?: Component; load?: () => Promise<Component | { default: Component }> }
export interface PageResourceEntry { path: string; source: 'embedded' | 'loader'; pinned: boolean }
export interface PageResourceCacheInfo { capacity: 8; entries: PageResourceEntry[]; scope: 'framework-resources' }
export interface PageResourcePreloadReceipt { path: string; loaded: true; mounted: false; source: 'embedded' | 'loader' }
export interface PageResourceClearReceipt { removed: string[]; retained: string[]; scope: 'framework-resources'; unloadModules: false }
interface Cached { component: Component; source: PageResourceEntry['source']; order: number }

/** ESM module evaluation is not undoable: only framework-held references are
 * bounded/cleared. Live page instances are separately retained by the shell. */
export function createPageResourceCache(routes: readonly PageResourceRoute[], pinned: (path: string) => boolean) {
  const configured = new Map(routes.map(route => [route.path, route]));
  const cached = new Map<string, Cached>(), inflight = new Map<string, Promise<Component>>();
  const epochs = new Map<string, number>();
  let disposed = false, sequence = 0, waiters = 0;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Page resource owner was disposed'); };
  const route = (path: string) => { active(); const value = configured.get(path); if (!value) throw new MizarError('NAVIGATION_ERROR', 'Page resource is not a configured application route'); return value; };
  function component(value: unknown): Component {
    if (value && typeof value === 'object') {
      const descriptor = Object.getOwnPropertyDescriptor(value, 'default');
      if (descriptor) { if (!('value' in descriptor)) throw new MizarError('NAVIGATION_ERROR', 'Page resource module default cannot be an accessor'); value = descriptor.value; }
    }
    if (!value || typeof value !== 'object' && typeof value !== 'function') throw new MizarError('NAVIGATION_ERROR', 'Page resource did not resolve a component');
    return value as Component;
  }
  function remember(path: string, value: Component, source: Cached['source']) {
    active(); const existing = cached.get(path);
    if (existing) { existing.order = ++sequence; return existing.component; }
    if (cached.size >= 8) {
      const candidate = [...cached].filter(([key]) => !pinned(key)).sort((left, right) => left[1].order - right[1].order)[0];
      if (!candidate) throw new MizarError('RESOURCE_EXHAUSTED', 'All page resource cache entries are pinned by live pages');
      cached.delete(candidate[0]);
    }
    cached.set(path, { component: value, source, order: ++sequence }); return value;
  }
  function resolve(path: string): Component | Promise<Component> {
    const configuredRoute = route(path), known = cached.get(path);
    if (known) { known.order = ++sequence; return known.component; }
    if (configuredRoute.component) return component(configuredRoute.component);
    if (typeof configuredRoute.load !== 'function') throw new MizarError('NAVIGATION_ERROR', 'Configured route has no page resource');
    if (waiters >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Pending page resource caller limit was reached');
    let work = inflight.get(path);
    if (!work) {
      const epoch = epochs.get(path) ?? 0;
      work = Promise.resolve().then(() => { active(); return configuredRoute.load!(); }).then(raw => {
        active(); const value = component(raw);
        if ((epochs.get(path) ?? 0) === epoch) {
          try { remember(path, value, 'loader'); }
          catch (error) { if (!(error instanceof MizarError) || error.code !== 'RESOURCE_EXHAUSTED') throw error; }
        }
        // Resource caching cannot block a real navigation when all eight
        // framework references are pinned by independently live page instances.
        return value;
      }).catch(error => {
        if (error instanceof MizarError) throw error;
        throw new MizarError('NAVIGATION_ERROR', 'The configured page resource loader failed');
      }).finally(() => { if (inflight.get(path) === work) inflight.delete(path); });
      inflight.set(path, work);
    }
    waiters++;
    return work.then(value => { active(); return value; }).finally(() => { waiters--; });
  }
  return {
    resolve,
    peek(path: string): Component | undefined { const value = route(path); return cached.get(path)?.component ?? value.component; },
    async preload(path: string): Promise<PageResourcePreloadReceipt> {
      const configuredRoute = route(path), epoch = epochs.get(path) ?? 0; const value = await resolve(path); active();
      if ((epochs.get(path) ?? 0) !== epoch) throw new MizarError('CANCELLED', 'Page resource preloading was cleared before it settled');
      const source = configuredRoute.component ? 'embedded' : 'loader'; remember(path, value, source);
      return { path, loaded: true, mounted: false, source };
    },
    info(): PageResourceCacheInfo { active(); return { capacity: 8, entries: [...cached].map(([path, entry]) => ({ path, source: entry.source, pinned: pinned(path) })), scope: 'framework-resources' }; },
    pendingPaths() { active(); return [...inflight.keys()]; },
    clear(paths?: readonly string[]): PageResourceClearReceipt {
      active(); const selected = paths === undefined ? [...cached.keys()] : [...new Set(paths)];
      for (const path of selected) route(path);
      for (const path of paths === undefined ? [...new Set([...selected, ...inflight.keys()])] : selected) epochs.set(path, (epochs.get(path) ?? 0) + 1);
      const removed: string[] = [], retained: string[] = [];
      for (const path of selected) {
        if (inflight.has(path) || cached.has(path) && pinned(path)) { retained.push(path); continue; }
        if (cached.delete(path)) removed.push(path);
      }
      return { removed, retained, scope: 'framework-resources', unloadModules: false };
    },
    dispose() { if (disposed) return; disposed = true; cached.clear(); configured.clear(); /* In-flight loaders cannot be force-cancelled; late results are fenced. */ },
  };
}
