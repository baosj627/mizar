import { MizarError, normalizeMizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MapProviderOptions } from './map.ts';

export interface MapPoint { latitude: number; longitude: number }
export interface MapCenter extends MapPoint { coordinateSystem: 'wgs84'; timestamp: number }
/** Current viewport bounds; west/east retain the renderer's unwrapped world. */
export interface MapRegion { west: number; south: number; east: number; north: number; coordinateSystem: 'wgs84'; timestamp: number }
/** Mizar zoom level (0..17), not a physical metres-per-pixel ratio. */
export interface MapScale { scale: number; timestamp: number }
export interface MapView extends MapPoint { zoom: number; bounds: { west: number; south: number; east: number; north: number }; coordinateSystem: 'wgs84'; timestamp: number }
export interface MapMarker extends MapPoint { id: string; title?: string; label?: string }
export interface MapFitBoundsOptions { points: readonly MapPoint[]; maxZoom?: number; coordinateSystem?: 'wgs84' }
export interface MapPolyline { id: string; points: MapPoint[]; color?: string; width?: number; opacity?: number }
export interface MapPolygon extends MapPolyline { fillColor?: string; fillOpacity?: number }
export interface MapOverlays { markers: MapMarker[]; polylines: MapPolyline[]; polygons: MapPolygon[]; revision: number; timestamp: number }
export interface MapContextOptions extends MapPoint { zoom?: number; coordinateSystem?: 'wgs84'; title?: string; timeout?: number; signal?: AbortSignal }
export interface MapContextCapabilities { view: boolean; markers: boolean; polylines: boolean; polygons: boolean; events: boolean; fitBounds?: boolean; markerText?: boolean }
export interface MapContextEvent { type: 'ready' | 'viewchange' | 'overlaychange' | 'click' | 'closed' | 'error'; view: MapView | null; point: MapPoint | null; overlayId: string | null; revision: number; timestamp: number; errorCode: 'SYSTEM_ERROR' | 'UNSUPPORTED' | null }
export interface MapContext {
  readonly id: string;
  getCapabilities(): MapContextCapabilities;
  getCenter(): Promise<MapCenter>;
  getRegion(): Promise<MapRegion>;
  getScale(): Promise<MapScale>;
  getView(): Promise<MapView>;
  setView(input: MapPoint & { zoom: number; coordinateSystem?: 'wgs84' }): Promise<MapView>;
  fitBounds(input: MapFitBoundsOptions): Promise<MapView>;
  getOverlays(): Promise<MapOverlays>;
  setMarkers(input: MapMarker[]): Promise<MapOverlays>;
  setPolylines(input: MapPolyline[]): Promise<MapOverlays>;
  setPolygons(input: MapPolygon[]): Promise<MapOverlays>;
  onEvent(listener: (event: MapContextEvent) => void): () => void;
  close(): Promise<void>;
  dispose(): Promise<void>;
}
export type MapContextOperation = 'getCenter' | 'getRegion' | 'getScale' | 'getView' | 'setView' | 'fitBounds' | 'getOverlays' | 'setMarkers' | 'setPolylines' | 'setPolygons';
export interface MapContextWire { requestId: string; mode: 'context'; key: string; provider: 'tianditu'; coordinateSystem: 'WGS84'; inputCoordinateSystem: 'wgs84'; projection: 'EPSG:4326'; version: 1; sdkUrl: string; vectorTileUrl: string; labelTileUrl: string; latitude: number; longitude: number; zoom: number; name: string; address: string; title: string; timeout: number }
export interface MapContextCreated { requestId: string; documentId: string; capabilities: MapContextCapabilities; view: MapView }
export interface MapContextCommand { requestId: string; documentId: string; commandId: string; operation: MapContextOperation; payload: unknown }
export interface MapContextCommandReceipt { requestId: string; documentId: string; commandId: string; operation: MapContextOperation; result: unknown }
export interface MapContextEventWire extends MapContextEvent { requestId: string; documentId: string; sequence: number }
export interface MapContextPort {
  prepare?(): Promise<void>;
  available(): boolean;
  create(input: MapContextWire): Promise<MapContextCreated>;
  command(input: MapContextCommand): Promise<MapContextCommandReceipt>;
  close(input: { requestId: string; documentId?: string }): Promise<{ closed: true }>;
  subscribe(listener: (event: MapContextEventWire) => void): Promise<() => void> | (() => void);
}
/** Root supplies the actual page owner captured at creation; no router is called here. */
export interface MapContextOwner { active(): boolean; onRetire(listener: () => void): () => void }
function fail(code: 'INVALID_ARGUMENT' | 'SYSTEM_ERROR', message = 'Invalid bounded map context data'): never { throw new MizarError(code, message); }
const fields = (input: unknown, keys: string[], output = false): Record<string, unknown> => { try { return sandboxFields(input, keys); } catch { return fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT'); } };
const id = (value: unknown) => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,159}$/.test(value);
const finite = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= max;
export function snapshotMapPoint(input: unknown, output = false): MapPoint { const value = fields(input, ['latitude', 'longitude'], output); if (!finite(value.latitude, -90, 90) || !finite(value.longitude, -180, 180)) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT'); return { latitude: value.latitude, longitude: value.longitude }; }
export function snapshotMapView(input: unknown): MapView {
  const value = fields(input, ['latitude', 'longitude', 'zoom', 'bounds', 'coordinateSystem', 'timestamp'], true), point = snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }, true), bounds = fields(value.bounds, ['west', 'south', 'east', 'north'], true);
  if (!finite(value.zoom, 0, 17) || value.coordinateSystem !== 'wgs84' || !integer(value.timestamp) || !finite(bounds.west, -1080, 1080) || !finite(bounds.east, -1080, 1080) || !finite(bounds.south, -180, 180) || !finite(bounds.north, -180, 180) || bounds.south > bounds.north) fail('SYSTEM_ERROR');
  return { ...point, zoom: value.zoom, bounds: { west: bounds.west, south: bounds.south, east: bounds.east, north: bounds.north }, coordinateSystem: 'wgs84', timestamp: value.timestamp };
}
export function snapshotMapCenter(input: unknown): MapCenter { const value = fields(input, ['latitude', 'longitude', 'coordinateSystem', 'timestamp'], true), point = snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }, true); if (value.coordinateSystem !== 'wgs84' || !integer(value.timestamp)) fail('SYSTEM_ERROR'); return { ...point, coordinateSystem: 'wgs84', timestamp: value.timestamp }; }
export function snapshotMapRegion(input: unknown): MapRegion { const value = fields(input, ['west', 'south', 'east', 'north', 'coordinateSystem', 'timestamp'], true); if (!finite(value.west, -1080, 1080) || !finite(value.east, -1080, 1080) || !finite(value.south, -180, 180) || !finite(value.north, -180, 180) || value.south > value.north || value.coordinateSystem !== 'wgs84' || !integer(value.timestamp)) fail('SYSTEM_ERROR'); return { west: value.west, south: value.south, east: value.east, north: value.north, coordinateSystem: 'wgs84', timestamp: value.timestamp }; }
export function snapshotMapScale(input: unknown): MapScale { const value = fields(input, ['scale', 'timestamp'], true); if (!finite(value.scale, 0, 17) || !integer(value.timestamp)) fail('SYSTEM_ERROR'); return { scale: value.scale, timestamp: value.timestamp }; }
export function snapshotMapCapabilities(input: unknown): MapContextCapabilities { const required = ['view', 'markers', 'polylines', 'polygons', 'events'], value = fields(input, [...required, 'fitBounds', 'markerText'], true); if (required.some(key => !Object.prototype.hasOwnProperty.call(value, key)) || Object.values(value).some(item => typeof item !== 'boolean') || value.fitBounds === true && value.view !== true || value.markerText === true && value.markers !== true) fail('SYSTEM_ERROR'); return value as unknown as MapContextCapabilities; }
export function snapshotMapFitBounds(input: unknown): { points: MapPoint[]; maxZoom: number } {
  const value = fields(input, ['points', 'maxZoom', 'coordinateSystem']), maximum = value.maxZoom === undefined ? 17 : value.maxZoom;
  if (value.coordinateSystem !== undefined && value.coordinateSystem !== 'wgs84') throw new MizarError('UNSUPPORTED', 'Owned map fit uses WGS84 only');
  if (!Array.isArray(value.points) || value.points.length < 1 || value.points.length > 64 || !integer(maximum, 17)) fail('INVALID_ARGUMENT');
  const points: MapPoint[] = []; for (let i = 0; i < value.points.length; i++) { const property = Object.getOwnPropertyDescriptor(value.points, String(i)); if (!property || !('value' in property)) fail('INVALID_ARGUMENT'); points.push(snapshotMapPoint(property.value)); }
  if (Math.max(...points.map(point => point.longitude)) - Math.min(...points.map(point => point.longitude)) > 180) throw new MizarError('UNSUPPORTED', 'Date-line wrapping is outside this bounded map fit contract');
  return { points, maxZoom: maximum };
}
function markerText(value: unknown, output: boolean): string { if (typeof value !== 'string' || sandboxUtf8Size(value) > 128 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value)) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT'); return value; }
export function snapshotMapLayers(input: unknown, kind: 'markers' | 'polylines' | 'polygons', output = false): MapMarker[] | MapPolyline[] | MapPolygon[] {
  if (!Array.isArray(input) || input.length > 64) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT');
  const identifiers = new Set<string>(); let total = 0;
  const result: (MapMarker | MapPolyline | MapPolygon)[] = []; for (let index = 0; index < input.length; index++) {
    const property = Object.getOwnPropertyDescriptor(input, String(index)); if (!property || !('value' in property)) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT');
    const value = fields(property.value, kind === 'markers' ? ['id', 'latitude', 'longitude', 'title', 'label'] : ['id', 'points', 'color', 'width', 'opacity', ...(kind === 'polygons' ? ['fillColor', 'fillOpacity'] : [])], output);
    if (!id(value.id) || identifiers.has(value.id as string)) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT'); identifiers.add(value.id as string);
    if (kind === 'markers') { total++; result.push({ id: value.id as string, ...snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }, output), ...(value.title === undefined ? {} : { title: markerText(value.title, output) }), ...(value.label === undefined ? {} : { label: markerText(value.label, output) }) }); continue; }
    if (!Array.isArray(value.points) || value.points.length < (kind === 'polygons' ? 3 : 2) || value.points.length > 1024 || (total += value.points.length) > 1024) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT');
    const points: MapPoint[] = []; for (let pointIndex = 0; pointIndex < value.points.length; pointIndex++) { const property = Object.getOwnPropertyDescriptor(value.points, String(pointIndex)); if (!property || !('value' in property)) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT'); points.push(snapshotMapPoint(property.value, output)); }
    const color = value.color === undefined && !output ? '#FF4D5E' : value.color, width = value.width === undefined && !output ? 3 : value.width, opacity = value.opacity === undefined && !output ? 1 : value.opacity, fillColor = value.fillColor === undefined && !output ? color : value.fillColor, fillOpacity = value.fillOpacity === undefined && !output ? .2 : value.fillOpacity;
    if (typeof color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(color) || !finite(width, 1, 16) || !finite(opacity, 0, 1) || kind === 'polygons' && (typeof fillColor !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(fillColor) || !finite(fillOpacity, 0, 1))) fail(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT');
    if (output && (value.color === undefined || value.width === undefined || value.opacity === undefined || kind === 'polygons' && (value.fillColor === undefined || value.fillOpacity === undefined))) fail('SYSTEM_ERROR', 'Actual renderer style readback is required');
    result.push({ id: value.id as string, points, color: color.toUpperCase(), width, opacity, ...(kind === 'polygons' ? { fillColor: (fillColor as string).toUpperCase(), fillOpacity } : {}) });
  } return result as MapMarker[] | MapPolyline[] | MapPolygon[];
}
export function snapshotMapOverlays(input: unknown): MapOverlays { const value = fields(input, ['markers', 'polylines', 'polygons', 'revision', 'timestamp'], true), markers = snapshotMapLayers(value.markers, 'markers', true) as MapMarker[], polylines = snapshotMapLayers(value.polylines, 'polylines', true) as MapPolyline[], polygons = snapshotMapLayers(value.polygons, 'polygons', true) as MapPolygon[]; const all = [...markers, ...polylines, ...polygons]; if (all.length > 64 || all.reduce((sum, layer) => sum + ('points' in layer ? layer.points.length : 1), 0) > 1024 || new Set(all.map(layer => layer.id)).size !== all.length || !integer(value.revision) || !integer(value.timestamp)) fail('SYSTEM_ERROR'); return { markers, polylines, polygons, revision: value.revision, timestamp: value.timestamp }; }
export function snapshotMapEvent(input: unknown): MapContextEventWire { const value = fields(input, ['requestId', 'documentId', 'sequence', 'type', 'view', 'point', 'overlayId', 'revision', 'timestamp', 'errorCode'], true); if (!id(value.requestId) || !id(value.documentId) || !integer(value.sequence) || typeof value.type !== 'string' || !['ready', 'viewchange', 'overlaychange', 'click', 'closed', 'error'].includes(value.type) || !integer(value.revision) || !integer(value.timestamp) || value.overlayId !== null && !id(value.overlayId) || value.errorCode !== null && (typeof value.errorCode !== 'string' || !['SYSTEM_ERROR', 'UNSUPPORTED'].includes(value.errorCode))) fail('SYSTEM_ERROR'); const type = value.type as MapContextEvent['type']; if (type === 'error' ? value.errorCode === null : value.errorCode !== null) fail('SYSTEM_ERROR'); if (type !== 'closed' && type !== 'error' && value.view === null || type === 'click' && value.point === null || type !== 'click' && value.point !== null) fail('SYSTEM_ERROR'); return { requestId: value.requestId as string, documentId: value.documentId as string, sequence: value.sequence, type, view: value.view === null ? null : snapshotMapView(value.view), point: value.point === null ? null : snapshotMapPoint(value.point, true), overlayId: value.overlayId as string | null, revision: value.revision, timestamp: value.timestamp, errorCode: value.errorCode as MapContextEvent['errorCode'] }; }
export function snapshotMapContextOptions(input: unknown): MapContextOptions & { zoom: number; timeout: number; title: string; coordinateSystem: 'wgs84' } { const value = fields(input, ['latitude', 'longitude', 'zoom', 'coordinateSystem', 'title', 'timeout', 'signal']), point = snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }), zoom = value.zoom ?? 15, timeout = value.timeout ?? 60000, title = value.title ?? '地图'; if (value.coordinateSystem !== undefined && value.coordinateSystem !== 'wgs84') throw new MizarError('UNSUPPORTED', 'Owned local map uses WGS84 only'); if (!finite(zoom, 0, 17) || !integer(timeout, 600000) || timeout < 1 || typeof title !== 'string' || sandboxUtf8Size(title) > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(title) || value.signal !== undefined && (typeof (value.signal as AbortSignal).addEventListener !== 'function' || typeof (value.signal as AbortSignal).removeEventListener !== 'function')) fail('INVALID_ARGUMENT'); return { ...point, zoom, timeout, title, coordinateSystem: 'wgs84', signal: value.signal as AbortSignal | undefined }; }
let sequence = 0; const generation = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const cancelled = () => new MizarError('CANCELLED', 'The exact owned map session was retired');
const equalPoint = (a: MapPoint, b: MapPoint) => Math.abs(a.latitude - b.latitude) <= 1e-7 && Math.abs(a.longitude - b.longitude) <= 1e-7;
/** Persistent dialog using the existing sealed map renderer. No embedded-view,
 * POI, camera tilt/rotation, raw URL, offline data or implicit GPS claims. */
export function createOwnedMapContextFactory(port: MapContextPort | undefined, configuration: () => MapProviderOptions, ownerSource?: () => MapContextOwner | undefined) {
  let disposed = false, lease: { close(): Promise<void> } | undefined; const preparing = new Set<() => void>();
  return {
    available: () => !disposed && port?.available() === true,
    async createMapContext(input: MapContextOptions, captured?: { deadline: number; owner?: MapContextOwner; configuration: MapProviderOptions }): Promise<MapContext> {
      if (disposed) throw cancelled(); const initial = snapshotMapContextOptions(input), deadline = captured?.deadline ?? Date.now() + initial.timeout, owner = captured ? captured.owner : ownerSource?.(), config = captured?.configuration ?? configuration();
      if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Map creation deadline expired before preparation');
      if (!port) throw new MizarError('UNSUPPORTED', 'Actual sealed map context backend is unavailable');
      if (owner && !owner.active() || initial.signal?.aborted) throw cancelled();
      await new Promise<void>((resolve, reject) => { let done = false, removeOwner: (() => void) | undefined; const finish = (error?: unknown) => { if (done) return; done = true; clearTimeout(timer); initial.signal?.removeEventListener('abort', abort); preparing.delete(abort); try { removeOwner?.(); } catch {} error ? reject(error) : resolve(); }, abort = () => finish(cancelled()), timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'Actual map preparation exceeded the deadline')), Math.max(1, deadline - Date.now())); preparing.add(abort); initial.signal?.addEventListener('abort', abort, { once: true }); try { removeOwner = owner?.onRetire(abort); if (done) removeOwner?.(); } catch (error) { finish(error); } Promise.resolve().then(() => { if (!done) return port.prepare?.(); }).then(() => finish(), finish); });
      if (disposed || owner && !owner.active() || initial.signal?.aborted) throw cancelled(); if (!port.available()) throw new MizarError('UNSUPPORTED', 'Actual sealed map context backend is unavailable'); if (lease) throw new MizarError('RESOURCE_EXHAUSTED', 'An actual map dialog or its close is still pending');
      if (config.provider !== 'tianditu' || typeof config.sdkKey !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(config.sdkKey)) throw new MizarError('NOT_INITIALIZED', 'Supply your own map provider browser key');
      const requestId = 'mz-map-' + generation + '-' + ++sequence;
      const wire: MapContextWire = { requestId, mode: 'context', key: config.sdkKey, provider: 'tianditu', coordinateSystem: 'WGS84', inputCoordinateSystem: 'wgs84', projection: 'EPSG:4326', version: 1, sdkUrl: 'https://api.tianditu.gov.cn/api', vectorTileUrl: 'https://t0.tianditu.gov.cn/vec_c/wmts', labelTileUrl: 'https://t0.tianditu.gov.cn/cva_c/wmts', latitude: initial.latitude, longitude: initial.longitude, zoom: initial.zoom, name: '', address: '', title: initial.title, timeout: initial.timeout };
      let dead = false, documentId = '', stop: (() => void) | undefined, offOwner: (() => void) | undefined, created: Promise<MapContextCreated> | undefined, closing: Promise<void> | undefined, work: Promise<unknown> | undefined, eventSequence = -1, commandSequence = 0;
      let capabilities: MapContextCapabilities = { view: false, markers: false, polylines: false, polygons: false, events: false }, latest: MapContextEvent | undefined; const listeners = new Set<(event: MapContextEvent) => void>(), cancelWaiters = new Set<() => void>();
      const active = () => { if (disposed || dead || owner && !owner.active()) throw cancelled(); };
      const release = () => { if (lease === ownLease) lease = undefined; };
      const close = (): Promise<void> => {
        if (closing) return closing; dead = true; for (const callback of [...cancelWaiters]) { try { callback(); } catch {} } cancelWaiters.clear(); listeners.clear(); const unsubscribe = stop, removeOwner = offOwner; stop = undefined; offOwner = undefined; try { unsubscribe?.(); } catch {} try { removeOwner?.(); } catch {} try { initial.signal?.removeEventListener('abort', cancel); } catch {}
        // Await the actual creation settlement as well as the exact host close.
        // A public timeout does not free this physical window lease.
        const command = Promise.resolve().then(() => port.close({ requestId, ...(documentId ? { documentId } : {}) })).then(value => { const receipt = fields(value, ['closed'], true); if (receipt.closed !== true || Object.keys(receipt).length !== 1) fail('SYSTEM_ERROR', 'Map did not confirm actual close'); });
        closing = command.then(async () => { await created?.catch(() => {}); await work?.catch(() => {}); release(); }); return closing;
      };
      const cancel = () => { void close().catch(() => {}); }, ownLease = { close }; lease = ownLease;
      function bounded<T>(actual: Promise<T>, timeout: number): Promise<T> { return new Promise((resolve, reject) => { let done = false; const finish = (error?: unknown, result?: T) => { if (done) return; done = true; clearTimeout(timer); cancelWaiters.delete(retire); error ? reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'mapContext')) : resolve(result!); }, retire = () => finish(cancelled()), timer = setTimeout(() => { finish(new MizarError('TIMEOUT', 'Actual map acknowledgement did not arrive')); cancel(); }, timeout); cancelWaiters.add(retire); actual.then(value => finish(undefined, value), error => finish(error)); }); }
      try {
        offOwner = owner?.onRetire(cancel); initial.signal?.addEventListener('abort', cancel, { once: true }); active();
        const subscription = Promise.resolve(port.subscribe(raw => {
          if (dead || disposed || owner && !owner.active()) return; let event: MapContextEventWire; try { event = snapshotMapEvent(raw); } catch { return; }
          if (event.requestId !== requestId || !documentId || event.documentId !== documentId || event.sequence <= eventSequence) return; eventSequence = event.sequence;
          const { requestId: _, documentId: __, sequence: ___, ...value } = event;
          latest = structuredEvent(value);
          for (const listener of [...listeners]) { if (dead) break; try { listener(structuredEvent(value)); } catch {} }
          if (event.type === 'closed' || event.type === 'error') cancel();
        })).then(off => { if (typeof off !== 'function') fail('SYSTEM_ERROR'); if (dead) off(); else stop = off; });
        await bounded(subscription, Math.max(1, Math.min(5000, deadline - Date.now()))); active(); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Map creation deadline expired before dispatch'); created = Promise.resolve().then(() => { active(); return port.create({ ...wire, timeout: Math.max(1, deadline - Date.now()) }); });
        const raw = await bounded(created, Math.max(1, deadline - Date.now())), value = fields(raw, ['requestId', 'documentId', 'capabilities', 'view'], true); active(); if (value.requestId !== requestId || !id(value.documentId)) fail('SYSTEM_ERROR'); documentId = value.documentId as string; capabilities = snapshotMapCapabilities(value.capabilities); const first = snapshotMapView(value.view); if (!capabilities.view || !capabilities.events || !equalPoint(first, initial) || Math.abs(first.zoom - initial.zoom) > 1e-7) fail('SYSTEM_ERROR', 'Real map readiness or view readback did not match');
        latest = { type: 'ready', view: first, point: null, overlayId: null, revision: 0, timestamp: first.timestamp, errorCode: null };
        const execute = <T>(operation: MapContextOperation, payload: unknown, parse: (value: unknown) => T): Promise<T> => {
          try { active(); if (work) throw new MizarError('RESOURCE_EXHAUSTED', 'An actual command still owns this map'); const required = operation === 'fitBounds' ? 'fitBounds' : operation.endsWith('Markers') ? 'markers' : operation.endsWith('Polylines') ? 'polylines' : operation.endsWith('Polygons') ? 'polygons' : 'view'; if (!capabilities[required]) throw new MizarError('UNSUPPORTED', 'Actual renderer does not support this map operation'); if (sandboxUtf8Size(JSON.stringify(payload)) > 65536) fail('INVALID_ARGUMENT'); } catch (error) { return Promise.reject(error); }
          const commandId = 'map-command-' + ++commandSequence, actual = Promise.resolve().then(() => { active(); return port.command({ requestId, documentId, commandId, operation, payload }); }).then(raw => { active(); const value = fields(raw, ['requestId', 'documentId', 'commandId', 'operation', 'result'], true); if (value.requestId !== requestId || value.documentId !== documentId || value.commandId !== commandId || value.operation !== operation) fail('SYSTEM_ERROR', 'Map command owner mismatch'); return parse(value.result); });
          work = actual; void actual.finally(() => { if (work === actual) work = undefined; }).catch(() => {}); return bounded(actual, 8000).catch(error => { if (error instanceof MizarError && (error.code === 'SYSTEM_ERROR' || error.code === 'TIMEOUT')) cancel(); throw error; });
        };
        const layers = (kind: 'markers' | 'polylines' | 'polygons', input: unknown) => { let expected: MapMarker[] | MapPolyline[] | MapPolygon[]; try { expected = snapshotMapLayers(input, kind); if (kind === 'markers' && (expected as MapMarker[]).some(marker => marker.title !== undefined || marker.label !== undefined) && capabilities.markerText !== true) throw new MizarError('UNSUPPORTED', 'Actual marker DOM text support is unavailable'); } catch (error) { return Promise.reject(error); } const operation = ('set' + kind[0]!.toUpperCase() + kind.slice(1)) as MapContextOperation; return execute(operation, expected, value => { const actual = snapshotMapOverlays(value); if (JSON.stringify(actual[kind]) !== JSON.stringify(expected)) fail('SYSTEM_ERROR', 'Actual renderer layer readback did not match'); return actual; }); };
        const fitBounds = (input: MapFitBoundsOptions) => { let expected: ReturnType<typeof snapshotMapFitBounds>; try { expected = snapshotMapFitBounds(input); } catch (error) { return Promise.reject(error); } return execute('fitBounds', expected, value => { const actual = snapshotMapView(value), bounds = actual.bounds; if (actual.zoom > expected.maxZoom + 1e-7 || expected.points.some(point => point.longitude < bounds.west - 1e-7 || point.longitude > bounds.east + 1e-7 || point.latitude < bounds.south - 1e-7 || point.latitude > bounds.north + 1e-7)) fail('SYSTEM_ERROR', 'Actual viewport does not contain the requested bounded points'); return actual; }); };
        return { id: requestId, getCapabilities: () => !dead && !disposed && (!owner || owner.active()) ? ({ ...capabilities }) : ({ view: false, markers: false, polylines: false, polygons: false, events: false }), getCenter: () => execute('getCenter', null, snapshotMapCenter), getRegion: () => execute('getRegion', null, snapshotMapRegion), getScale: () => execute('getScale', null, snapshotMapScale), getView: () => execute('getView', null, snapshotMapView), setView(input) { let expected: MapPoint & { zoom: number }; try { const value = fields(input, ['latitude', 'longitude', 'zoom', 'coordinateSystem']); if (value.coordinateSystem !== undefined && value.coordinateSystem !== 'wgs84') throw new MizarError('UNSUPPORTED', 'WGS84 input is required'); expected = { ...snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }), zoom: value.zoom as number }; if (!finite(expected.zoom, 0, 17)) fail('INVALID_ARGUMENT'); } catch (error) { return Promise.reject(error); } return execute('setView', expected, value => { const actual = snapshotMapView(value); if (!equalPoint(actual, expected) || Math.abs(actual.zoom - expected.zoom) > 1e-7) fail('SYSTEM_ERROR', 'Actual renderer view readback did not match'); return actual; }); }, fitBounds, getOverlays: () => execute('getOverlays', null, snapshotMapOverlays), setMarkers: input => layers('markers', input), setPolylines: input => layers('polylines', input), setPolygons: input => layers('polygons', input), onEvent(listener) { active(); if (typeof listener !== 'function') fail('INVALID_ARGUMENT'); if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Map subscriber quota exhausted'); const bound = (event: MapContextEvent) => listener(event); listeners.add(bound); if (latest) { try { bound(structuredEvent(latest)); } catch {} } let live = true; return () => { if (!live) return; live = false; listeners.delete(bound); }; }, close, dispose: close };
      } catch (error) { cancel(); throw normalizeMizarError(error, 'SYSTEM_ERROR', 'createMapContext'); }
    },
    async dispose() { if (disposed) return; disposed = true; for (const cancel of [...preparing]) cancel(); preparing.clear(); await lease?.close(); },
  };
}
function structuredEvent(event: MapContextEvent): MapContextEvent { return { ...event, view: event.view ? { ...event.view, bounds: { ...event.view.bounds } } : null, point: event.point ? { ...event.point } : null }; }
