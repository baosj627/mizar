import { MizarError } from '@mizar/core';
import type { MapContext, MapContextCapabilities, MapContextEvent, MapView, Mizar, TaskContext, TaskHandle } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'configureMap' | 'createMapContext'>;
export interface MapContextDemoSnapshot { busy: boolean; hidden: boolean; retired: boolean; hasContext: boolean; state: 'idle' | 'opening' | 'ready' | 'working' | 'closing' | 'closed' | 'error'; capabilities: MapContextCapabilities | null; output: unknown; event: MapContextEvent | null }
const fixture = { latitude: 39.90923, longitude: 116.397428, zoom: 15, coordinateSystem: 'wgs84' as const };
/** Local explicit demonstration. No IO/key lookup/position query on mount. */
export function createMapContextDemo(mz: Services, changed?: (value: MapContextDemoSnapshot) => void) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  let hidden = false, retired = false, revision = 0, sequence = 0, owned: MapContext | undefined, stop: (() => void) | undefined, pending: Promise<void> | undefined, actualClose: Promise<void> | undefined, task: TaskHandle<unknown> | undefined;
  let state: MapContextDemoSnapshot['state'] = 'idle', capabilities: MapContextCapabilities | null = null, output: unknown = null, event: MapContextEvent | null = null;
  const alive = () => !retired && !queue.getStats().disposed, current = (version: number) => alive() && !hidden && revision === version;
  const snapshot = (): MapContextDemoSnapshot => ({ busy: !!pending || !!actualClose, hidden, retired: !alive(), hasContext: !!owned, state, capabilities: capabilities ? { ...capabilities } : null, output, event: event ? { ...event, view: event.view ? { ...event.view, bounds: { ...event.view.bounds } } : null, point: event.point ? { ...event.point } : null } : null });
  const notify = () => { if (alive() && !hidden) changed?.(snapshot()); };
  const guard = (version: number, context: TaskContext) => { context.throwIfCancelled(); if (!current(version)) throw new MizarError('CANCELLED', 'The original map demo owner ended'); };
  function stopEvents() { const captured = stop; stop = undefined; try { captured?.(); } catch {} }
  function release(captured = owned): Promise<void> { if (!captured) return Promise.resolve(); if (captured === owned && actualClose) return actualClose; if (captured === owned) { stopEvents(); state = 'closing'; }
    const closing = Promise.resolve().then(() => captured.close()).then(() => { if (owned === captured) { owned = undefined; capabilities = null; state = 'closed'; } }).finally(() => { if (actualClose === closing) actualClose = undefined; notify(); });
    if (captured === owned) actualClose = closing; return closing;
  }
  function run(operation: string, work: (version: number, context: TaskContext) => Promise<unknown>): Promise<void> {
    if (!current(revision) || pending || actualClose) return Promise.resolve(); const version = ++revision, seq = ++sequence; output = null; let actual: Promise<unknown> | undefined;
    const job = Promise.resolve().then(async () => { let result: unknown, error: unknown;
      try { task = queue.submit(context => { guard(version, context); actual = work(version, context); return actual; }); result = await task.result; } catch (cause) { error = cause; }
      await actual?.catch(() => {}); task = undefined;
      if (current(version)) { if (error) state = 'error'; else if (owned) state = 'ready'; output = error ? { operation, seq, code: (error as { code?: string }).code ?? 'SYSTEM_ERROR' } : { operation, seq, result }; }
    }).finally(() => { if (pending === job) pending = undefined; notify(); }); pending = job; notify(); return job;
  }
  const context = () => { if (!owned) throw new MizarError('NOT_INITIALIZED', 'Explicitly open your own map first'); return owned; };
  function hide() { hidden = true; revision++; output = null; task?.cancel(); stopEvents(); void release().catch(() => { /* Keep only this recorded context for a later explicit close retry. */ }); }
  function open(sdkKey: string, action: 'open' | 'view' | 'markers' | 'read') { return run(action === 'open' ? 'mapContext.open' : action === 'view' ? 'mapContext.openWithView' : action === 'read' ? 'mapContext.openWithReadback' : 'mapContext.openWithMarkers', async (version, task) => {
      if (owned) throw new MizarError('RESOURCE_EXHAUSTED', 'This demo still owns a map');
      if (typeof sdkKey !== 'string' || !sdkKey) throw new MizarError('NOT_INITIALIZED', 'Supply your own browser map SDK key; no automatic network trial');
      guard(version, task); state = 'opening'; notify(); mz.configureMap({ provider: 'tianditu', sdkKey }); guard(version, task);
      const captured = await mz.createMapContext({ ...fixture, title: 'Mizar · 持续地图示例', timeout: 60000, signal: task.signal });
      if (!current(version) || task.cancelled) { await release(captured); throw new MizarError('CANCELLED', 'Late map cannot become a new page owner'); }
      owned = captured; capabilities = captured.getCapabilities();
      stop = captured.onEvent(value => { if (!alive() || hidden || owned !== captured) return; event = { ...value, view: value.view ? { ...value.view, bounds: { ...value.view.bounds } } : null, point: value.point ? { ...value.point } : null }; if (value.type === 'closed') { void release(captured).catch(() => {}); } notify(); });
      try {
        guard(version, task); let applied: unknown;
        if (action === 'view') { state = 'working'; applied = await captured.setView({ latitude: fixture.latitude + .001, longitude: fixture.longitude + .001, zoom: 14, coordinateSystem: 'wgs84' }); }
        if (action === 'markers') { if (!capabilities.markers) throw new MizarError('UNSUPPORTED', 'Actual renderer does not expose marker readback'); state = 'working'; applied = await captured.setMarkers([{ id: 'demo-marker-a', latitude: fixture.latitude, longitude: fixture.longitude }, { id: 'demo-marker-b', latitude: fixture.latitude + .001, longitude: fixture.longitude + .001 }]); }
        if (action === 'read') { state = 'working'; const center = await captured.getCenter(); guard(version,task); const region = await captured.getRegion(); guard(version,task); const scale = await captured.getScale(); guard(version,task); applied = { center,region,scale }; }
        guard(version, task); state = 'ready'; return { id: captured.id, capabilities: { ...capabilities }, fixedFixture: true, ...(applied === undefined ? {} : { applied }) };
      } catch (error) { try { await release(captured); } catch {} throw error; }
    }); }
  return {
    snapshot,
    open: (sdkKey: string) => open(sdkKey, 'open'),
    openWithView: (sdkKey: string) => open(sdkKey, 'view'),
    openWithMarkers: (sdkKey: string) => open(sdkKey, 'markers'),
    openWithReadback: (sdkKey: string) => open(sdkKey, 'read'),
    setView: () => run('mapContext.setView', async (version, task) => { const captured = context(); guard(version, task); state = 'working'; const value: MapView = await captured.setView({ latitude: fixture.latitude + .001, longitude: fixture.longitude + .001, zoom: 14, coordinateSystem: 'wgs84' }); guard(version, task); return value; }),
    setMarkers: () => run('mapContext.setMarkers', async (version, task) => { const captured = context(); guard(version, task); state = 'working'; const value = await captured.setMarkers([{ id: 'demo-marker-a', latitude: fixture.latitude, longitude: fixture.longitude }, { id: 'demo-marker-b', latitude: fixture.latitude + .001, longitude: fixture.longitude + .001 }]); guard(version, task); return value; }),
    read: () => run('mapContext.getView', async (version, task) => { const captured = context(); guard(version, task); const value = await captured.getView(); guard(version, task); return value; }),
    close: () => run('mapContext.close', async (version, task) => { guard(version, task); await release(); guard(version, task); return { closed: !owned }; }),
    hide,
    show() { if (!alive()) return; hidden = false; notify(); },
    dispose() { if (retired) return; hide(); retired = true; queue.dispose(); },
  };
}
