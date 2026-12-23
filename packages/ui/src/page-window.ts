import type { WindowInfo } from '../../core/src/types.ts';
import type { PageContext } from '../../vue/src/page-context-core.ts';
import type { WindowController } from './window.ts';
import { sameWindowInfo } from './window.ts';

interface PageWindowOptions {
  windows?: WindowController;
  page: Pick<PageContext, 'visible' | 'on'>;
  measure(): Promise<WindowInfo>;
  publish(info: WindowInfo): void;
  /** Run after the shell has committed display changes, never while hidden. */
  afterRender(): Promise<unknown>;
}

interface SharedMeasurement { snapshot: WindowInfo | null; result: Promise<WindowInfo>; owners: Set<symbol> }
const measurements = new WeakMap<WindowController, SharedMeasurement>();
function acquireMeasurement(options: PageWindowOptions) {
  const windows = options.windows;
  const snapshot = windows?.getSnapshot() ?? null;
  let shared = windows ? measurements.get(windows) : undefined;
  if (!shared || !sameWindowInfo(shared.snapshot, snapshot)) {
    shared = { snapshot, result: Promise.resolve(options.measure()), owners: new Set() };
    if (windows) {
      measurements.set(windows, shared);
      const captured = shared;
      const settled = () => { if (measurements.get(windows) === captured) measurements.delete(windows); };
      void shared.result.then(settled, settled);
    }
  }
  const owner = Symbol('window-measurement'); shared.owners.add(owner);
  return { result: shared.result, release() {
    shared!.owners.delete(owner);
    // A newly shown page must never join an orphaned read from a hidden page.
    if (windows && !shared!.owners.size && measurements.get(windows) === shared) measurements.delete(windows);
  } };
}

/** Cached pages retain data, but only paint window changes when visible. */
export function observePageWindow(options: PageWindowOptions) {
  let disposed = false;
  let revision = 0;
  let refreshId = 0;
  let releaseMeasurement: (() => void) | undefined;
  let latest = options.windows?.getSnapshot() ?? null;
  const active = () => !disposed && options.page.visible;
  const stopWindow = options.windows?.subscribe(info => {
    revision++;
    latest = info;
    if (active()) options.publish(info);
  });

  async function refresh(): Promise<void> {
    const request = ++refreshId;
    releaseMeasurement?.(); releaseMeasurement = undefined;
    await options.afterRender();
    if (!active() || request !== refreshId) return;
    // Hidden Lynx subtrees are not asked to paint intermediate layouts. Replay
    // the latest actual snapshot after show, even if no new resize follows.
    latest = options.windows?.getSnapshot() ?? latest;
    if (latest) options.publish(latest);
    const measuredAtRevision = revision;
    let lease: ReturnType<typeof acquireMeasurement> | undefined;
    try {
      lease = acquireMeasurement(options); releaseMeasurement = lease.release;
      const measured = await lease.result;
      if (!active() || request !== refreshId || revision !== measuredAtRevision) return;
      latest = measured;
      if (options.windows) options.windows.update(measured);
      else options.publish(measured);
    } catch { /* Keep the last real measurement; never invent safe area. */ }
    finally { lease?.release(); if (releaseMeasurement === lease?.release) releaseMeasurement = undefined; }
  }

  const stopHide = options.page.on('hide', () => { refreshId++; releaseMeasurement?.(); releaseMeasurement = undefined; });
  // show is replayed when a page installs hooks after its initial show event.
  const stopShow = options.page.on('show', refresh);
  const stopUnload = options.page.on('unload', dispose);
  function dispose() {
    if (disposed) return;
    disposed = true;
    refreshId++;
    releaseMeasurement?.(); releaseMeasurement = undefined;
    stopWindow?.();
    stopHide();
    stopShow();
    stopUnload();
  }
  return { refresh, dispose };
}
