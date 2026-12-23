import type { OverlayController, OverlaySnapshot } from './overlays.ts';

export interface OverlayBackSnapshot { active: boolean; count: number }
interface OverlayBackEntry { dismiss(): void | Promise<void>; priority?: () => number; onError?: (error: unknown) => void }

/** Internal physical-back stack. Visual layer precedes open order; one back consumes one surface. */
export function createOverlayBackRegistry() {
  const entries = new Map<symbol, OverlayBackEntry & { order: number; pending: boolean }>();
  const listeners = new Set<(state: OverlayBackSnapshot) => void>();
  let order = 0;
  const getSnapshot = (): OverlayBackSnapshot => ({ active: entries.size > 0, count: entries.size });
  const notify = () => { for (const listener of [...listeners]) { try { listener(getSnapshot()); } catch { /* Renderer observers do not own dismissal. */ } } };
  return {
    getSnapshot,
    subscribe(listener: (state: OverlayBackSnapshot) => void) { listeners.add(listener); listener(getSnapshot()); return () => { listeners.delete(listener); }; },
    register(input: OverlayBackEntry) {
      const key = Symbol('overlay-back'); entries.set(key, { ...input, order: ++order, pending: false }); notify();
      return () => { if (entries.delete(key)) notify(); };
    },
    dismissTop() {
      const top = [...entries.values()].sort((left, right) => (right.priority?.() ?? 0) - (left.priority?.() ?? 0) || right.order - left.order)[0];
      if (!top) return false;
      if (top.pending) return true;
      try {
        const completion = top.dismiss();
        if (completion && typeof completion.then === 'function') {
          top.pending = true;
          void Promise.resolve(completion).catch(error => { top.onError?.(error); }).finally(() => { top.pending = false; });
        }
      } catch (error) { top.onError?.(error); }
      // Even a vetoed/failed close must not leak this same back event to a page.
      return true;
    },
    clear() { if (!entries.size) return; entries.clear(); notify(); },
  };
}

/** One registry per loaded application Bundle; the entrypoint clears it at teardown. */
export const overlayBack = createOverlayBackRegistry();

/** Global host z-indices are intentional: toast 1100, interaction/loading 1000, launch 950. */
function controllerSurface(state: OverlaySnapshot) {
  if (state.toast) return { key: `toast:${state.toast.id}`, priority: 1100 };
  // The editor uses a managed RootPortal, not the global interaction layer.
  // Its own portal registers the actual order; hidden loading must not win.
  if (state.mediaCrop) return undefined;
  if (state.modal) return { key: `modal:${state.modal.id}`, priority: 1000 };
  if (state.actionSheet) return { key: `sheet:${state.actionSheet.id}`, priority: 1000 };
  if (state.prompt) return { key: `prompt:${state.prompt.id}`, priority: 1000 };
  if (state.loading) return { key: `loading:${state.loading.leaseId}`, priority: 1000 };
  if (state.launch) return { key: `launch:${state.launch.id}`, priority: 950 };
  return undefined;
}

export function bindOverlayControllerBack(controller: OverlayController, options: {
  /** Release the public API's lease as well as its UI; the underlying operation keeps running. */
  hideLoading(leaseId: string): void | Promise<void>;
  onError?: (error: unknown) => void;
}, registry = overlayBack) {
  let release: (() => void) | undefined, currentKey: string | undefined;
  const stop = controller.subscribe(state => {
    const surface = controllerSurface(state);
    if (surface?.key === currentKey) return;
    release?.(); release = undefined; currentKey = surface?.key;
    if (surface) release = registry.register({ priority: () => surface.priority, onError: options.onError, dismiss() {
      const current = controller.getSnapshot();
      if (controllerSurface(current)?.key !== surface.key) return;
      if (surface.key.startsWith('loading:') && current.loading) return options.hideLoading(current.loading.leaseId);
      controller.cancelTop();
    } });
  });
  return () => { stop(); release?.(); release = undefined; currentKey = undefined; };
}
