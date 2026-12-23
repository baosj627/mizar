import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields, sandboxUtf8Size } from '../../packages/core/src/sandbox-files.mjs';
import type { MapPoint, MapView, MapCenter, MapRegion, MapScale, MapContextCapabilities, MapFitBoundsOptions, MapMarker, MapPolyline, MapPolygon, MapOverlays, MapContextEventWire, MapContextOptions, MapContext, MapContextOwner, MapContextPort } from '../../packages/core/src/map-context.ts';
import type { MapProviderOptions } from '../../packages/core/src/map.ts';
export type { MapPoint, MapView, MapCenter, MapRegion, MapScale, MapContextCapabilities, MapFitBoundsOptions, MapMarker, MapPolyline, MapPolygon, MapOverlays, MapContextEventWire, MapContextOptions, MapContext, MapContextOwner, MapContextPort } from '../../packages/core/src/map-context.ts';
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded map context data');
const unsupported = () => new MizarError('UNSUPPORTED', 'Actual sealed map context backend is unavailable');
const cancelled = () => new MizarError('CANCELLED', 'The exact owned map session was retired');
const finite = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
export function snapshotMapPoint(input: unknown, output = false): MapPoint {
  let value: Record<string, unknown>; try { value = sandboxFields(input, ['latitude', 'longitude']); } catch { throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid bounded map context data'); }
  if (!finite(value.latitude, -90, 90) || !finite(value.longitude, -180, 180)) throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid bounded map context data'); return { latitude: value.latitude, longitude: value.longitude };
}
export function snapshotMapContextOptions(input: unknown): MapContextOptions & { zoom: number; timeout: number; title: string; coordinateSystem: 'wgs84' } {
  let value: Record<string, unknown>; try { value = sandboxFields(input, ['latitude', 'longitude', 'zoom', 'coordinateSystem', 'title', 'timeout', 'signal']); } catch { throw invalid(); }
  const point = snapshotMapPoint({ latitude: value.latitude, longitude: value.longitude }), zoom = value.zoom ?? 15, timeout = value.timeout ?? 60000, title = value.title ?? '地图';
  if (value.coordinateSystem !== undefined && value.coordinateSystem !== 'wgs84') throw new MizarError('UNSUPPORTED', 'Owned local map uses WGS84 only');
  if (!finite(zoom, 0, 17) || !Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000 || typeof title !== 'string' || sandboxUtf8Size(title) > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(title) || value.signal !== undefined && (typeof (value.signal as AbortSignal).addEventListener !== 'function' || typeof (value.signal as AbortSignal).removeEventListener !== 'function')) throw invalid();
  return { ...point, zoom, timeout: timeout as number, title, coordinateSystem: 'wgs84', signal: value.signal as AbortSignal | undefined };
}
// Internal cross-renderer imports retain names without fabricating a map receipt.
export function snapshotMapView(_input: unknown): MapView { throw unsupported(); }
export function snapshotMapCenter(_input: unknown): MapCenter { throw unsupported(); }
export function snapshotMapRegion(_input: unknown): MapRegion { throw unsupported(); }
export function snapshotMapScale(_input: unknown): MapScale { throw unsupported(); }
export function snapshotMapCapabilities(_input: unknown): MapContextCapabilities { throw unsupported(); }
export function snapshotMapFitBounds(_input: unknown): { points: MapPoint[]; maxZoom: number } { throw unsupported(); }
export function snapshotMapLayers(_input: unknown, _kind: 'markers' | 'polylines' | 'polygons', _output = false): MapMarker[] | MapPolyline[] | MapPolygon[] { throw unsupported(); }
export function snapshotMapOverlays(_input: unknown): MapOverlays { throw unsupported(); }
export function snapshotMapEvent(_input: unknown): MapContextEventWire { throw unsupported(); }
/** Taro currently connects official choose/openLocation only, not the owned
 * tianditu dialog protocol. Public options/retirement/deadline checks remain. */
export function createOwnedMapContextFactory(_port: MapContextPort | undefined, _configuration: () => MapProviderOptions, ownerSource?: () => MapContextOwner | undefined) {
  let disposed = false;
  return {
    available: () => false,
    async createMapContext(input: MapContextOptions, captured?: { deadline: number; owner?: MapContextOwner; configuration: MapProviderOptions }): Promise<MapContext> {
      if (disposed) throw cancelled(); const initial = snapshotMapContextOptions(input), deadline = captured?.deadline ?? Date.now() + initial.timeout, owner = captured ? captured.owner : ownerSource?.();
      if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Map creation deadline expired before preparation');
      if (owner && !owner.active() || initial.signal?.aborted) throw cancelled(); throw unsupported();
    },
    async dispose() { disposed = true; },
  };
}
