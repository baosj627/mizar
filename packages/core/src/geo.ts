import { MizarError } from './errors.ts';
import { calculationResult, type CalculationOptions } from './calculation-result.ts';
import { wgs84ToGcj02 } from './geo-conversion.mjs';

export type GeoCoordinateSystem = 'wgs84' | 'gcj02' | 'bd09';
export interface GeoPoint {
  latitude: number;
  longitude: number;
  coordinateSystem: GeoCoordinateSystem;
}
export interface GeoBounds {
  south: number;
  north: number;
  west: number;
  east: number;
  crossesAntimeridian: boolean;
  coordinateSystem: GeoCoordinateSystem;
}
export interface GeoMatch<T extends GeoPoint = GeoPoint> {
  point: T;
  index: number;
  distance: number;
}
export interface GeoCluster<T extends GeoPoint = GeoPoint> {
  /** 用第一条原始记录作固定锚点，不合成虚拟门店。 */
  anchor: T;
  points: T[];
}

const EARTH_RADIUS = 6378137;
const radians = (degrees: number) => degrees * Math.PI / 180;
const degrees = (rad: number) => rad * 180 / Math.PI;
const wrap = (lon: number) => Math.abs(lon) <= 180 ? lon : lon - 360 * Math.floor((lon + 180) / 360);

function invalid(reason: string): never {
  throw new MizarError('INVALID_ARGUMENT', reason);
}

function system(value: GeoCoordinateSystem) {
  if (value !== 'wgs84' && value !== 'gcj02' && value !== 'bd09') invalid('必须明确指定坐标系');
}

function validate(point: GeoPoint, expected?: GeoCoordinateSystem) {
  if (!point || !Number.isFinite(point.latitude) || Math.abs(point.latitude) > 90
      || !Number.isFinite(point.longitude) || Math.abs(point.longitude) > 180) invalid('经纬度无效');
  system(point.coordinateSystem);
  if (expected && point.coordinateSystem !== expected) invalid('请先转换到同一坐标系');
}

function checkPoints(points: readonly GeoPoint[], min = 0, expected?: GeoCoordinateSystem) {
  if (!Array.isArray(points) || points.length < min) invalid('坐标数量不符合要求');
  for (const point of points) {
    validate(point, expected);
    expected ??= point.coordinateSystem;
  }
}

function checkMeters(value: number) {
  if (!Number.isFinite(value) || value < 0) invalid('距离必须是非负有限数（米）');
}

function convert(point: GeoPoint, target: GeoCoordinateSystem): GeoPoint {
  validate(point);
  system(target);
  let { latitude, longitude } = point;
  if (point.coordinateSystem !== target) {
    const k = Math.PI * 3000 / 180;
    // 先归一到 GCJ-02，再转到目标坐标系。
    if (point.coordinateSystem === 'bd09') {
      const x = longitude - 0.0065, y = latitude - 0.006;
      const r = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * k);
      const angle = Math.atan2(y, x) - 0.000003 * Math.cos(x * k);
      latitude = r * Math.sin(angle);
      longitude = r * Math.cos(angle);
    } else if (point.coordinateSystem === 'wgs84') {
      ({ latitude, longitude } = wgs84ToGcj02(latitude, longitude));
    }
    if (target === 'wgs84') {
      // 六次反投影，和历史选点、签到逻辑保持一致。
      const lat = latitude, lng = longitude;
      for (let i = 0; i < 6; i++) {
        const projected = wgs84ToGcj02(latitude, longitude);
        latitude -= projected.latitude - lat;
        longitude -= projected.longitude - lng;
      }
    } else if (target === 'bd09') {
      const r = Math.sqrt(longitude * longitude + latitude * latitude) + 0.00002 * Math.sin(latitude * k);
      const angle = Math.atan2(latitude, longitude) + 0.000003 * Math.cos(longitude * k);
      latitude = r * Math.sin(angle) + 0.006;
      longitude = r * Math.cos(angle) + 0.0065;
    }
  }
  const result = { latitude, longitude, coordinateSystem: target };
  validate(result);
  return result;
}

// 球面近似，返回米。展示精度与签到门槛的舍入由调用方决定。
function meters(a: GeoPoint, b: GeoPoint) {
  // ±180° 是同一条经线，两极上的不同经度也表示同一点。
  if (a.latitude === b.latitude && (Math.abs(a.latitude) === 90 || Math.abs(a.longitude - b.longitude) === 360)) return 0;
  const start = radians(a.latitude), end = radians(b.latitude);
  const longitude = radians(a.longitude) - radians(b.longitude);
  const h = Math.sin((start - end) / 2) ** 2 + Math.cos(start) * Math.cos(end) * Math.sin(longitude / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) * EARTH_RADIUS;
}

function distance(a: GeoPoint, b: GeoPoint) {
  validate(a);
  validate(b, a.coordinateSystem);
  return meters(a, b);
}

function inCircle(point: GeoPoint, center: GeoPoint, radiusMeters: number) {
  checkMeters(radiusMeters);
  return distance(point, center) <= radiusMeters;
}

function bearing(a: GeoPoint, b: GeoPoint) {
  validate(a);
  validate(b, a.coordinateSystem);
  const lat1 = radians(a.latitude), lat2 = radians(b.latitude), delta = radians(wrap(b.longitude - a.longitude));
  const y = Math.sin(delta) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(delta);
  return (degrees(Math.atan2(y, x)) + 360) % 360;
}

/** 包围经度取去掉最大空隙后的圆弧，西端大于东端表示跨越 ±180°。 */
function bounds(points: readonly GeoPoint[]): GeoBounds {
  checkPoints(points, 1);
  let south = 90, north = -90;
  const sorted = points.map(p => {
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
    return p.longitude === 180 ? -180 : p.longitude;
  }).sort((a, b) => a - b);
  let west = sorted[0], east = sorted[sorted.length - 1], gap = 360 + west - east;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > gap) {
      west = sorted[i];
      east = sorted[i - 1];
      gap = west - east;
    }
  }
  return { west, east, south, north, crossesAntimeridian: west > east, coordinateSystem: points[0].coordinateSystem };
}

/** 单环区域，不支持跨半球或环绕极点；经度围绕首点展开，避免日界线截断。 */
function ring(points: readonly GeoPoint[], expected?: GeoCoordinateSystem) {
  checkPoints(points, 3, expected);
  const origin = points[0].longitude;
  let lo = 0, hi = 0;
  const xs = points.map(point => {
    const x = wrap(point.longitude - origin);
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
    return x;
  });
  if (hi - lo >= 180) invalid('围栏经度跨度必须小于 180 度');
  return xs;
}

function inPolygon(point: GeoPoint, polygon: readonly GeoPoint[]) {
  validate(point);
  const xs = ring(polygon, point.coordinateSystem);
  const x = wrap(point.longitude - polygon[0].longitude), y = point.latitude;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j].latitude, b = polygon[i].latitude;
    const cross = (x - xs[j]) * (b - a) - (y - a) * (xs[i] - xs[j]);
    if (Math.abs(cross) <= 1e-12 * (Math.abs(b - a) + Math.abs(xs[i] - xs[j]))
        && x >= Math.min(xs[j], xs[i]) && x <= Math.max(xs[j], xs[i])
        && y >= Math.min(a, b) && y <= Math.max(a, b)) return true;
    if ((a > y) !== (b > y) && (cross < 0) === (b > a)) inside = !inside;
  }
  return inside;
}

function area(polygon: readonly GeoPoint[]) {
  const xs = ring(polygon);
  const base = Math.sin(radians(polygon[0].latitude));
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += radians(xs[i] - xs[j])
      * (Math.sin(radians(polygon[i].latitude)) - base + Math.sin(radians(polygon[j].latitude)) - base);
  }
  return Math.abs(sum) * EARTH_RADIUS ** 2 / 2;
}

function nearby<T extends GeoPoint>(center: GeoPoint, points: readonly T[], radiusMeters: number, limit?: number) {
  validate(center);
  checkMeters(radiusMeters);
  checkPoints(points, 0, center.coordinateSystem);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) invalid('数量上限必须是非负整数');
  const matches: GeoMatch<T>[] = [];
  points.forEach((point, index) => {
    const d = meters(center, point);
    if (d <= radiusMeters) matches.push({ point, index, distance: d });
  });
  matches.sort((a, b) => a.distance - b.distance || a.index - b.index);
  return matches.slice(0, limit);
}

/** 球面点转三维直角坐标并按米分格。弦长不超过弧长，查相邻格后再按真实球面距离过滤。 */
function cluster<T extends GeoPoint>(points: readonly T[], radiusMeters: number) {
  checkPoints(points);
  checkMeters(radiusMeters);
  if (radiusMeters < 0.001) invalid('聚合半径至少为 1 毫米');
  const groups: GeoCluster<T>[] = [];
  const cells = new Map<string, number[]>();
  const unit = EARTH_RADIUS / radiusMeters;
  for (const point of points) {
    const lat = radians(point.latitude), lng = radians(point.longitude);
    const parallel = unit * Math.cos(lat);
    const x = Math.floor(parallel * Math.cos(lng)), y = Math.floor(parallel * Math.sin(lng)), z = Math.floor(unit * Math.sin(lat));
    let chosen = -1, nearest = radiusMeters;
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        for (let k = z - 1; k <= z + 1; k++) {
          const candidates = cells.get(i + ',' + j + ',' + k);
          if (!candidates) continue;
          for (const index of candidates) {
            const d = meters(point, groups[index].anchor);
            if (d < nearest || (d === nearest && (chosen < 0 || index < chosen))) {
              nearest = d;
              chosen = index;
            }
          }
        }
      }
    }
    if (chosen >= 0) {
      groups[chosen].points.push(point);
    } else {
      const key = x + ',' + y + ',' + z;
      const bucket = cells.get(key);
      if (bucket) bucket.push(groups.length);
      else cells.set(key, [groups.length]);
      groups.push({ anchor: point, points: [point] });
    }
  }
  return groups;
}

// 局部等距圆柱投影，以路径起点为原点。整数化确保跨桥输入无浮点字符串差异。
// 短轨迹优先毫米精度；长轨迹根据范围降低量化精度。跨日界线按连续航段展开。
function project(points: readonly GeoPoint[], tolerance: number) {
  const [first] = points;
  const parallel = EARTH_RADIUS * Math.cos(radians(first.latitude));
  const xy: number[] = [];
  let extent = 0, lon = 0, previous = first.longitude;
  for (const point of points) {
    lon += wrap(point.longitude - previous);
    previous = point.longitude;
    const x = radians(lon) * parallel, y = radians(point.latitude - first.latitude) * EARTH_RADIUS;
    extent = Math.max(extent, Math.abs(x), Math.abs(y));
    xy.push(x, y);
  }
  const scale = Math.min(1000, 1e9 / Math.max(1, extent));
  for (let i = 0; i < xy.length; i++) xy[i] = Math.round(xy[i] * scale);
  return { xy, threshold: Math.round(tolerance * scale) };
}

// 非递归 Ramer–Douglas–Peucker，与 Rust 使用完全相同的距离公式和同分取首规则。
function beginPath(xy: number[]) {
  const last = xy.length / 2 - 1;
  const keep = new Uint8Array(last + 1);
  keep[0] = keep[last] = 1;
  return { stack: [0, last], keep };
}

function scanPath(xy: number[], threshold: number, state: ReturnType<typeof beginPath>, budget: number) {
  const { keep, stack } = state;
  while (stack.length) {
    const right = stack.pop()!, left = stack.pop()!;
    budget -= right - left - 1;
    if (budget < 0) {
      stack.push(left, right);
      return;
    }
    const x = xy[left * 2], y = xy[left * 2 + 1];
    const dx = xy[right * 2] - x, dy = xy[right * 2 + 1] - y;
    const length = dx * dx + dy * dy;
    let furthest = -1, max = threshold * threshold;
    for (let i = left + 1; i < right; i++) {
      const px = xy[i * 2], py = xy[i * 2 + 1];
      const t = length ? Math.min(1, Math.max(0, ((px - x) * dx + (py - y) * dy) / length)) : 0;
      const ex = px - (x + dx * t), ey = py - (y + dy * t);
      const d = ex * ex + ey * ey;
      if (d > max) {
        max = d;
        furthest = i;
      }
    }
    if (furthest >= 0) {
      keep[furthest] = 1;
      stack.push(left, furthest, furthest, right);
    }
  }
  const indices: number[] = [];
  for (let i = 0; i < keep.length; i++) if (keep[i]) indices.push(i);
  return indices;
}

function preparePath<T extends GeoPoint>(points: readonly T[], tolerance: number) {
  checkMeters(tolerance);
  // RDP 最坏为平方复杂度；在同步 JS 回退上限制单次工作量。
  if (Array.isArray(points) && points.length > 8192) throw new MizarError('RESOURCE_EXHAUSTED', '每段轨迹至多 8192 点');
  checkPoints(points);
  if (points.length < 3) return;
  return project(points, tolerance);
}

function simplify<T extends GeoPoint>(points: readonly T[], toleranceMeters: number): T[] {
  const path = preparePath(points, toleranceMeters);
  if (!path) return points.slice();
  return scanPath(path.xy, path.threshold, beginPath(path.xy), Infinity)!.map(i => points[i]);
}

function checkedIndices(receipt: string | undefined, count: number) {
  if (typeof receipt !== 'string' || receipt.length > count * 5) return;
  const parts = receipt.split(',');
  if (parts[0] !== '0' || parts[parts.length - 1] !== String(count - 1)) return;
  const indices: number[] = [];
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || String(n) !== part || (indices.length && n <= indices[indices.length - 1])) return;
    indices.push(n);
  }
  return indices;
}

export function createGeo(batch?: (input: string) => Promise<string | undefined>) {
  async function simplifyAsync<T extends GeoPoint>(points: readonly T[], toleranceMeters: number, options?: CalculationOptions): Promise<T[]> {
    const path = preparePath(points, toleranceMeters);
    const snapshot = points.slice();
    if (!path) return calculationResult(options, 'js', snapshot);
    const { xy, threshold } = path;
    const state = beginPath(xy);
    // 只有实际分段扫描工作超过线性预算才跨桥；旧宿主沿用栈继续，不重复处理已完成段。
    const canOffload = batch && snapshot.length >= 256 && snapshot.length <= 4096 && threshold <= 1e9;
    const indices = scanPath(xy, threshold, state, canOffload ? snapshot.length * 64 : Infinity);
    if (!indices && batch) {
      // 只传相对平面坐标；不传门店、用户、时间戳等业务字段。
      try {
        const native = checkedIndices(await batch(threshold + ',' + xy.join(',')), snapshot.length);
        if (native) return calculationResult(options, 'native', native.map(i => snapshot[i]));
      } catch {
        // 旧宿主、模块不可用或异常回执使用本地算法。
      }
    }
    const kept = indices ?? scanPath(xy, threshold, state, Infinity)!;
    return calculationResult(options, 'js', kept.map(i => snapshot[i]));
  }
  return { distance, convert, inCircle, inPolygon, area, nearby, cluster, simplify, simplifyAsync, bounds, bearing };
}

export type GeoSDK = ReturnType<typeof createGeo>;
