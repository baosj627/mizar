/** Local renderer protocol. Adapted from MizarLocalMapPolicy. Fixed public endpoints; provider.json and original keys are never read. */
export const LOCAL_MAP_ORIGIN: string = 'https://mizar-local.invalid';
export const LOCAL_MAP_ENTRY: string = LOCAL_MAP_ORIGIN + '/local-map/index.html';
export const LOCAL_MAP_FILES: string[] = ['index.html', 'picker.css', 'picker.js', 'core.js', 'tianditu.js', 'context.js',
  'leaflet/leaflet.js', 'leaflet/leaflet.css', 'leaflet/LICENSE.txt'];

export interface LocalMapInput {
  requestId: string;
  mode: string;
  key: string;
  title?: string;
  latitude?: number;
  longitude?: number;
  name?: string;
  address?: string;
}

export interface LocalMapProvider {
  version: number;
  sdkUrl?: string;
  contentSecurityPolicy?: string;
  searchUrl: string;
  geocoderUrl: string;
  vectorTileUrl: string;
  labelTileUrl: string;
}

/** Normal browser requests only; no native credential/header emulation. */
export function localMapBrowserResource(target: string, sdkUrl: string | undefined): boolean {
  if (!sdkUrl || !/^https:\/\/api\.tianditu\.gov\.cn\/api$/.test(sdkUrl) || target.length > 16384) return false;
  const path = target.split('?')[0];
  if (target.indexOf('#') >= 0 || path.indexOf('..') >= 0) return false;
  return /^https:\/\/api\.tianditu\.gov\.cn\/(api|qv|apiserver\/ajaxproxy)$/.test(path) ||
    /^https:\/\/api\.tianditu\.gov\.cn\/v4\.0\/(components|service|military)\.js$/.test(path) ||
    /^https:\/\/api\.tianditu\.gov\.cn\/v4\.0\/(css|image)\/[A-Za-z0-9_./-]+\.(css|png|jpg|gif|svg)$/.test(path) ||
    /^https:\/\/t[0-7]\.tianditu\.gov\.cn\/(vec|cva)_c\/wmts$/.test(path);
}

export interface LocalMapMessage {
  type?: string;
  requestId?: string;
  documentId?: string;
  queryId?: string;
  queryIds?: string[];
  operation?: string;
  parameters?: Record<string, Object>;
  payload?: Record<string, Object>;
}

export function localMapCoordinate(latitude: Object | undefined, longitude: Object | undefined): boolean {
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) &&
    Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

export function validLocalMapInput(input: LocalMapInput): boolean {
  if (!input || typeof input.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(input.requestId) ||
    (input.mode !== 'choose' && input.mode !== 'open') || typeof input.key !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(input.key)) return false;
  return (input.latitude === undefined && input.longitude === undefined && input.mode === 'choose') ||
    localMapCoordinate(input.latitude, input.longitude);
}

export function localMapResource(target: string): string | undefined {
  const prefix = LOCAL_MAP_ORIGIN + '/local-map/';
  if (!target.startsWith(prefix)) return undefined;
  const relative = target.slice(prefix.length);
  return LOCAL_MAP_FILES.indexOf(relative) >= 0 ? relative : undefined;
}

export function validLocalMapProvider(provider: LocalMapProvider): boolean {
  if (!provider || provider.version !== 1) return false;
  const values: string[] = [provider.searchUrl, provider.geocoderUrl, provider.vectorTileUrl, provider.labelTileUrl];
  return values.every((value: string): boolean => typeof value === 'string' &&
    /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?\/[A-Za-z0-9_\/-]+$/.test(value));
}

function integer(value: Object | undefined, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function coordinateString(value: Object | undefined, count: number): boolean {
  if (typeof value !== 'string' || value.length > 160 || !/^[\d., -]+$/.test(value)) return false;
  const parts = value.split(',');
  if (parts.length !== count || parts.some((part: string): boolean => !part.trim())) return false;
  const points: number[] = parts.map((part: string): number => Number(part));
  for (let i = 0; i < points.length; i += 2) {
    if (!localMapCoordinate(points[i + 1], points[i])) return false;
  }
  return true;
}

/** Pass only the known bounded Tianditu read-only query shapes. No URL, headers or auth in the bridge. */
export function validLocalMapParameters(operation: string, params: Record<string, Object> | undefined): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return false;
  const keys = Object.keys(params);
  if (operation === 'reverse') {
    return keys.length === 3 && keys.every((key: string): boolean => ['lon', 'lat', 'ver'].indexOf(key) >= 0) &&
      params.ver === 1 && localMapCoordinate(params.lat, params.lon);
  }
  if (operation !== 'search') return false;
  const allowed = ['keyWord', 'level', 'mapBound', 'queryType', 'start', 'count', 'pointLonlat', 'queryRadius', 'specify'];
  if (!keys.every((key: string): boolean => allowed.indexOf(key) >= 0) ||
    typeof params.keyWord !== 'string' || !params.keyWord.trim() || params.keyWord.length > 100 ||
    !integer(params.level, 1, 18) || !coordinateString(params.mapBound, 4) ||
    params.start !== 0 || !integer(params.count, 1, 20)) return false;
  if (params.queryType === 3) return coordinateString(params.pointLonlat, 2) &&
    integer(params.queryRadius, 1, 10000) && params.specify === undefined;
  if (params.queryType === 12) return typeof params.specify === 'string' && /^\d{1,12}$/.test(params.specify) &&
    params.pointLonlat === undefined && params.queryRadius === undefined;
  return params.queryType === 1 && params.pointLonlat === undefined && params.queryRadius === undefined && params.specify === undefined;
}

export function validLocalMapSelection(message: LocalMapMessage, requestId: string, documentId: string): boolean {
  if (message.requestId !== requestId || message.documentId !== documentId) return false;
  if (message.type === 'cancel') return true;
  const payload = message.payload;
  return message.type === 'success' && payload !== undefined &&
    localMapCoordinate(payload.latitude, payload.longitude) && payload.coordinateSystem === 'WGS84' &&
    payload.projection === 'EPSG:4326' && payload.provider === 'tianditu';
}
