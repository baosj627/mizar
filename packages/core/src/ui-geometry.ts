import { MizarError } from './errors.ts';

export interface NodeRect { left: number; top: number; width: number; height: number }
export interface NodeMeasurement { nodeId: string; rect: NodeRect; viewport: NodeRect; scrollTop: number | null; timestamp: number }
export interface NodeIntersection extends NodeMeasurement { intersectionRect: NodeRect; intersectionRatio: number; isIntersecting: boolean }
export interface MeasureNodeOptions { nodeId: string }
export interface ObserveNodeOptions extends MeasureNodeOptions { thresholds?: number[]; interval?: number; onError?: (error: MizarError) => void }
export interface MediaQueryOptions { nodeId?: string; minWidth?: number; maxWidth?: number; minHeight?: number; maxHeight?: number; orientation?: 'portrait' | 'landscape'; onError?: (error: MizarError) => void }
export interface MediaQuerySnapshot { matches: boolean; width: number; height: number; orientation: 'portrait' | 'landscape'; timestamp: number }
export interface UiGeometryAPI {
  measureNode(options: MeasureNodeOptions): Promise<NodeMeasurement>;
  observeNode(options: ObserveNodeOptions, listener: (value: NodeIntersection) => void): Promise<() => void>;
  observeMediaQuery(options: MediaQueryOptions, listener: (value: MediaQuerySnapshot) => void): Promise<() => void>;
}
/** Renderer-private: no native element, selector, or SDK object leaves this port. */
export interface UiGeometrySignal { cancelled: boolean; onCancel(callback: () => void): () => void }
export interface UiGeometryPagePort {
  key: string; active(): boolean; viewport(): NodeRect | null;
  subscribe(listener: () => void): () => void;
  onRetire(listener: () => void): () => void;
}
export interface UiGeometryNodePort {
  nodeId: string; page: UiGeometryPagePort;
  available?(): boolean;
  measure(signal: UiGeometrySignal): Promise<{ rect: NodeRect; viewport: NodeRect; scrollTop: number | null }>;
  subscribe(listener: () => void): () => void;
}
type Stop = () => void;
interface Session { page: UiGeometryPagePort; node?: NodeEntry; stopped: boolean; stop(): void; retire(): void; cancellations: Set<Stop> }
interface NodeEntry { port: UiGeometryNodePort; alive: boolean; flight?: Flight }
interface Flight { promise: Promise<NodeMeasurement>; cancel(): void; refs: number; settled: boolean }
const invalid = (message: string, operation?: string) => new MizarError('INVALID_ARGUMENT', message, { operation });
const cancelled = () => new MizarError('CANCELLED', 'The geometry owner is hidden or disposed');
const quota = () => new MizarError('RESOURCE_EXHAUSTED', 'Geometry observer limit exceeded');
function ownOptions(input: unknown, keys: string[], operation: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Geometry options must be an object', operation);
  const value: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || !keys.includes(key)) throw invalid('Unknown geometry option', operation);
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field || !('value' in field)) throw invalid('Geometry options cannot contain getters', operation);
    value[key] = field.value;
  }
  return value;
}
function nodeId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(value)) throw invalid('nodeId must be a portable logical node identifier');
  return value;
}
function rectangle(input: unknown): NodeRect {
  if (!input || typeof input !== 'object') throw new MizarError('SYSTEM_ERROR', 'The renderer returned invalid geometry');
  const result = {} as NodeRect;
  for (const key of ['left', 'top', 'width', 'height'] as const) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field || !('value' in field) || typeof field.value !== 'number' || !Number.isFinite(field.value)) throw new MizarError('SYSTEM_ERROR', 'The renderer returned invalid geometry');
    result[key] = field.value;
  }
  if (result.width < 0 || result.height < 0 || !Number.isFinite(result.left + result.width) || !Number.isFinite(result.top + result.height)) throw new MizarError('SYSTEM_ERROR', 'The renderer returned invalid geometry');
  return result;
}
export function intersectNodeRects(a: NodeRect, b: NodeRect): NodeRect {
  const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
  return { left, top, width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left), height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top) };
}
function copy(value: NodeMeasurement): NodeMeasurement { return { ...value, rect: { ...value.rect }, viewport: { ...value.viewport } }; }
function quiet<T>(listener: (value: T) => void, value: T) { try { void Promise.resolve(listener(value)).catch(() => {}); } catch { /* Consumer failure cannot retain or mutate renderer ownership. */ } }
function errorNotice(listener: ObserveNodeOptions['onError'], error: unknown, operation: string) {
  // Native failures may include selector/host payloads. Never publish that data.
  const code = error instanceof MizarError ? error.code : 'SYSTEM_ERROR';
  if (listener) quiet(listener, new MizarError(code, code === 'CANCELLED' ? 'The geometry owner is hidden or disposed' : 'The renderer could not supply current geometry', { operation }));
}
function safeError(error: unknown, operation: string) { return new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', error instanceof MizarError && error.code === 'CANCELLED' ? 'The geometry owner is hidden or disposed' : 'The renderer could not supply current geometry', { operation }); }
function observeOptions(input: unknown, listener: unknown) {
  const options = ownOptions(input, ['nodeId', 'thresholds', 'interval', 'onError'], 'observeNode');
  options.nodeId = nodeId(options.nodeId);
  if (typeof listener !== 'function' || options.onError !== undefined && typeof options.onError !== 'function') throw invalid('Geometry listeners must be functions');
  const interval = options.interval ?? 500;
  if (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 100 || interval > 10000) throw invalid('Geometry interval must be 100..10000ms');
  let thresholds = [0];
  if (options.thresholds !== undefined) {
    if (!Array.isArray(options.thresholds) || !options.thresholds.length || options.thresholds.length > 32) throw invalid('Use 1..32 intersection thresholds');
    thresholds = []; const fields = Object.getOwnPropertyDescriptors(options.thresholds);
    if (Reflect.ownKeys(fields).some(key => key !== 'length' && (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= (options.thresholds as unknown[]).length))) throw invalid('Invalid intersection thresholds');
    for (let index = 0; index < options.thresholds.length; index++) { const field = fields[String(index)]; if (!field || !('value' in field) || typeof field.value !== 'number' || !Number.isFinite(field.value) || field.value < 0 || field.value > 1) throw invalid('Thresholds must be finite ratios'); thresholds.push(field.value); }
    thresholds = [...new Set(thresholds)].sort((a, b) => a - b);
  }
  return { options: { ...options, thresholds: [...thresholds], interval } as unknown as ObserveNodeOptions, interval, thresholds };
}
function mediaOptions(input: unknown, listener: unknown) {
  const options = ownOptions(input, ['nodeId', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'orientation', 'onError'], 'observeMediaQuery');
  if (typeof listener !== 'function' || options.onError !== undefined && typeof options.onError !== 'function') throw invalid('Media listeners must be functions');
  if (options.nodeId !== undefined) options.nodeId = nodeId(options.nodeId);
  const bounds = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const;
  for (const key of bounds) if (options[key] !== undefined && (typeof options[key] !== 'number' || !Number.isFinite(options[key]) || (options[key] as number) < 0 || (options[key] as number) > 100000)) throw invalid('Invalid media geometry bound');
  if (!bounds.some(key => options[key] !== undefined) && options.orientation === undefined) throw invalid('A media query must have a geometry condition');
  if (options.minWidth !== undefined && options.maxWidth !== undefined && (options.minWidth as number) > (options.maxWidth as number) || options.minHeight !== undefined && options.maxHeight !== undefined && (options.minHeight as number) > (options.maxHeight as number)) throw invalid('Media lower bound exceeds upper bound');
  if (options.orientation !== undefined && !['portrait', 'landscape'].includes(options.orientation as string)) throw invalid('Invalid media orientation');
  return options as unknown as MediaQueryOptions;
}

/** Bounded real renderer measurements; geometric intersection is not occlusion detection. */
export function createUiGeometryAPI() {
  const pages = new Set<UiGeometryPagePort>(), pageStops = new Map<UiGeometryPagePort, Stop>(), nodes = new Map<string, Set<NodeEntry>>(), sessions = new Set<Session>();
  let disposed = false, nodeCount = 0, flightCount = 0;
  const active = () => { if (disposed) throw cancelled(); };
  function resolveNode(id: string, needsRenderer = true) {
    active(); const entries = [...(nodes.get(id) ?? [])].filter(entry => entry.alive && entry.port.page.active());
    if (!entries.length) throw new MizarError('UNSUPPORTED', 'No visible mounted MzNode is bound to nodeId');
    if (entries.length !== 1) throw invalid('nodeId is ambiguous across visible pages');
    try { if (needsRenderer && entries[0]!.port.available && !entries[0]!.port.available!()) throw new Error(); }
    catch { throw new MizarError('UNSUPPORTED', 'The renderer query entrypoint is unavailable'); }
    return entries[0]!;
  }
  function resolvePage(id?: string) {
    if (id) return resolveNode(id, false).port.page;
    active(); const entries = [...pages].filter(page => page.active());
    if (!entries.length) throw new MizarError('UNSUPPORTED', 'No visible mounted MzPage owns this query');
    if (entries.length !== 1) throw invalid('A multi-pane media query requires nodeId');
    return entries[0]!;
  }
  function viewport(page: UiGeometryPagePort) {
    if (!page.active()) throw cancelled(); const value = page.viewport();
    if (!value) throw new MizarError('UNSUPPORTED', 'The page viewport has not been measured');
    const box = rectangle(value); if (!(box.width > 0 && box.height > 0)) throw new MizarError('UNSUPPORTED', 'The page viewport is not measurable');
    return box;
  }
  function flight(entry: NodeEntry): Flight {
    if (entry.flight && !entry.flight.settled) return entry.flight;
    if (flightCount >= 64) throw quota(); flightCount++;
    const callbacks = new Set<Stop>();
    const signal: UiGeometrySignal = { cancelled: false, onCancel(callback) { callbacks.add(callback); if (signal.cancelled) callback(); return () => callbacks.delete(callback); } };
    let rejectCancelled!: (error: MizarError) => void;
    const abort = new Promise<never>((_, reject) => { rejectCancelled = reject; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const item: Flight = { refs: 0, settled: false, promise: Promise.resolve(null as unknown as NodeMeasurement), cancel() {
      if (item.settled || signal.cancelled) return; signal.cancelled = true;
      for (const callback of [...callbacks]) { try { callback(); } catch {} } callbacks.clear(); rejectCancelled(cancelled());
    } };
    entry.flight = item;
    timer = setTimeout(() => { if (!item.settled) { rejectCancelled(new MizarError('TIMEOUT', 'The renderer geometry query timed out')); item.cancel(); } }, 1600);
    item.promise = Promise.race([Promise.resolve().then(async () => {
      active(); if (!entry.alive || !entry.port.page.active() || signal.cancelled) throw cancelled();
      const result = await entry.port.measure(signal);
      active(); if (!entry.alive || !entry.port.page.active() || signal.cancelled) throw cancelled();
      const rect = rectangle(result.rect), clip = rectangle(result.viewport);
      if (!(clip.width > 0 && clip.height > 0) || result.scrollTop !== null && (typeof result.scrollTop !== 'number' || !Number.isFinite(result.scrollTop) || result.scrollTop < 0)) throw new MizarError('SYSTEM_ERROR', 'The renderer returned invalid geometry');
      return { nodeId: entry.port.nodeId, rect, viewport: intersectNodeRects(clip, viewport(entry.port.page)), scrollTop: result.scrollTop, timestamp: Date.now() };
    }), abort]).finally(() => { item.settled = true; flightCount--; if (timer !== undefined) clearTimeout(timer); callbacks.clear(); if (entry.flight === item) entry.flight = undefined; });
    return item;
  }
  async function read(entry: NodeEntry, session?: Session) {
    const item = flight(entry); item.refs++;
    let cancel: Stop | undefined;
    const result = session ? Promise.race([item.promise, new Promise<never>((_, reject) => { cancel = () => reject(cancelled()); session.cancellations.add(cancel); if (session.stopped) cancel(); })]) : item.promise;
    try { return copy(await result); } catch (error) { throw safeError(error, 'measureNode'); } finally { if (cancel) session!.cancellations.delete(cancel); if (--item.refs === 0 && !item.settled) item.cancel(); }
  }
  function session(page: UiGeometryPagePort, clean: Stop, node?: NodeEntry, onError?: ObserveNodeOptions['onError'], operation = 'observeNode'): Session {
    if (sessions.size >= 64) throw quota();
    const value: Session = { page, node, stopped: false, cancellations: new Set(), retire() { if (value.stopped) return; value.stop(); errorNotice(onError, cancelled(), operation); }, stop() {
      if (value.stopped) return; value.stopped = true; sessions.delete(value);
      for (const cancel of [...value.cancellations]) cancel(); value.cancellations.clear(); try { clean(); } catch { /* Retirement must release other observers too. */ }
    } }; sessions.add(value); return value;
  }
  const api = {
    prepareMeasureNode(input: MeasureNodeOptions): () => Promise<NodeMeasurement> {
      const options = ownOptions(input, ['nodeId'], 'measureNode'), entry = resolveNode(nodeId(options.nodeId)), snapshot = { nodeId: entry.port.nodeId };
      return () => api.measureNode(snapshot, entry);
    },
    prepareObserveNode(input: ObserveNodeOptions, listener: (value: NodeIntersection) => void): () => Promise<() => void> {
      const prepared = observeOptions(input, listener), entry = resolveNode(prepared.options.nodeId);
      return () => api.observeNode(prepared.options, listener, entry);
    },
    prepareObserveMediaQuery(input: MediaQueryOptions, listener: (value: MediaQuerySnapshot) => void): () => Promise<() => void> {
      const options = mediaOptions(input, listener), node = options.nodeId === undefined ? undefined : resolveNode(options.nodeId, false), page = node?.port.page ?? resolvePage();
      return () => api.observeMediaQuery(options, listener, { page, node });
    },
    getCapabilities() {
      const known = (page: UiGeometryPagePort) => { try { return pages.has(page) && page.active() && !!viewport(page); } catch { return false; } };
      if (disposed) return { measure: false, observe: false, mediaQuery: false };
      let measure = false, observe = false;
      for (const entries of nodes.values()) for (const entry of entries) {
        try {
          if (!entry.alive || !known(entry.port.page) || entry.port.available && !entry.port.available()) continue;
          measure ||= typeof entry.port.measure === 'function'; observe ||= typeof entry.port.measure === 'function' && typeof entry.port.subscribe === 'function';
        } catch { /* Capability reads never execute a measurement or invent support. */ }
      }
      return { measure, observe, mediaQuery: [...pages].some(page => known(page) && typeof page.subscribe === 'function') };
    },
    async measureNode(input: MeasureNodeOptions, captured?: NodeEntry) { const options = ownOptions(input, ['nodeId'], 'measureNode'); const entry = captured ?? resolveNode(nodeId(options.nodeId)); active(); if (!entry.alive || !pages.has(entry.port.page) || !entry.port.page.active()) throw cancelled(); return read(entry); },
    async observeNode(input: ObserveNodeOptions, listener: (value: NodeIntersection) => void, captured?: NodeEntry) {
      const { options, interval, thresholds } = observeOptions(input, listener);
      const entry = captured ?? resolveNode(options.nodeId); active(); if (!entry.alive || !pages.has(entry.port.page) || !entry.port.page.active()) throw cancelled();
      let timer: ReturnType<typeof setTimeout> | undefined, pending = false, requested = false, previous = '', stopSource: Stop | undefined;
      const owner = session(entry.port.page, () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; stopSource?.(); }, entry, options.onError as ObserveNodeOptions['onError']);
      const schedule = (delay = interval) => { if (owner.stopped) return; if (timer !== undefined) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void refresh(false); }, delay); };
      const refresh = async (initial: boolean) => {
        if (owner.stopped) { if (initial) throw cancelled(); return; }
        if (pending) { requested = true; return; } pending = true;
        try {
          const measured = await read(entry, owner); if (owner.stopped) throw cancelled();
          const intersectionRect = intersectNodeRects(measured.rect, measured.viewport), area = measured.rect.width * measured.rect.height;
          const intersectionRatio = area > 0 ? Math.min(1, Math.max(0, intersectionRect.width / measured.rect.width * (intersectionRect.height / measured.rect.height))) : 0;
          const isIntersecting = intersectionRect.width > 0 && intersectionRect.height > 0;
          const key = `${isIntersecting}|${thresholds.filter(threshold => intersectionRatio >= threshold).length}`;
          if (key !== previous) { previous = key; quiet(listener, { ...measured, intersectionRect, intersectionRatio, isIntersecting }); }
        } catch (error) {
          if (initial) { owner.stop(); throw error; }
          if (!owner.stopped) { owner.stop(); errorNotice(options.onError as ObserveNodeOptions['onError'], error, 'observeNode'); }
        } finally { pending = false; if (!owner.stopped) { const again = requested; requested = false; schedule(again ? 16 : interval); } }
      };
      try { stopSource = entry.port.subscribe(() => { if (pending) requested = true; else schedule(16); }); if (owner.stopped) stopSource(); await refresh(true); if (owner.stopped) throw cancelled(); return owner.stop; }
      catch (error) { owner.stop(); throw safeError(error, 'observeNode'); }
    },
    async observeMediaQuery(input: MediaQueryOptions, listener: (value: MediaQuerySnapshot) => void, captured?: { page: UiGeometryPagePort; node?: NodeEntry }) {
      const options = mediaOptions(input, listener), node = captured ? captured.node : options.nodeId === undefined ? undefined : resolveNode(options.nodeId, false);
      const page = captured?.page ?? node?.port.page ?? resolvePage(); active(); if (!pages.has(page) || !page.active() || node && !node.alive) throw cancelled();
      let stopSource: Stop | undefined, previous = '';
      const owner = session(page, () => stopSource?.(), node, options.onError as ObserveNodeOptions['onError'], 'observeMediaQuery');
      const refresh = (initial: boolean) => {
        if (owner.stopped) return;
        try {
          const box = viewport(page), orientation = box.width > box.height ? 'landscape' : 'portrait';
          const matches = (options.minWidth === undefined || box.width >= (options.minWidth as number)) && (options.maxWidth === undefined || box.width <= (options.maxWidth as number)) && (options.minHeight === undefined || box.height >= (options.minHeight as number)) && (options.maxHeight === undefined || box.height <= (options.maxHeight as number)) && (options.orientation === undefined || options.orientation === orientation);
          const key = `${matches}|${box.width}|${box.height}|${orientation}`;
          if (key !== previous) { previous = key; quiet(listener, { matches, width: box.width, height: box.height, orientation, timestamp: Date.now() }); }
        } catch (error) { owner.stop(); if (initial) throw error; errorNotice(options.onError as MediaQueryOptions['onError'], error, 'observeMediaQuery'); }
      };
      try { stopSource = page.subscribe(() => refresh(false)); if (owner.stopped) stopSource(); refresh(true); if (owner.stopped) throw cancelled(); return owner.stop; }
      catch (error) { owner.stop(); throw safeError(error, 'observeMediaQuery'); }
    },
    bindPage(port: UiGeometryPagePort) {
      active(); if (pages.size >= 128) throw quota(); if (pages.has(port)) throw invalid('Geometry page is already bound'); pages.add(port);
      const retire = () => { for (const owner of [...sessions]) if (owner.page === port) owner.retire(); for (const entries of nodes.values()) for (const entry of entries) if (entry.port.page === port) entry.flight?.cancel(); };
      let stop: Stop; try { stop = port.onRetire(retire); } catch (error) { pages.delete(port); throw error; } let alive = true;
      const unbind = () => { if (!alive) return; alive = false; retire(); try { stop(); } finally { pageStops.delete(port); pages.delete(port); } }; pageStops.set(port, unbind); return unbind;
    },
    bindNode(port: UiGeometryNodePort) {
      active(); const id = nodeId(port.nodeId); if (!pages.has(port.page)) throw new MizarError('NOT_INITIALIZED', 'MzNode requires a mounted MzPage');
      if (nodeCount >= 1024) throw quota(); let entries = nodes.get(id); if (!entries) { entries = new Set(); nodes.set(id, entries); }
      if ([...entries].some(entry => entry.alive && entry.port.page === port.page)) throw invalid('Duplicate nodeId within one page');
      const entry: NodeEntry = { port, alive: true }; entries.add(entry); nodeCount++;
      return () => { if (!entry.alive) return; entry.alive = false; entry.flight?.cancel(); for (const owner of [...sessions]) if (owner.node === entry) owner.retire(); entries!.delete(entry); nodeCount--; if (!entries!.size) nodes.delete(id); };
    },
    dispose() { if (disposed) return; disposed = true; for (const owner of [...sessions]) owner.retire(); for (const stop of [...pageStops.values()]) { try { stop(); } catch {} } for (const entries of nodes.values()) for (const entry of entries) { entry.alive = false; entry.flight?.cancel(); } nodes.clear(); pages.clear(); nodeCount = 0; },
  };
  return api;
}
