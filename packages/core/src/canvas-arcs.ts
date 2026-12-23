import { MizarError } from './errors.ts';
import type { CompositionPathCommand } from './image-composition-features.ts';

type Point = { x: number; y: number };
type Cubic = Extract<CompositionPathCommand, { op: 'C' }>;
export interface CanvasArcContour { start: Point; curves: Cubic[] }
const tau = Math.PI * 2, segmentLimit = Math.PI / 8;
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded Canvas arc');

/** Lowers a circular/elliptic arc to the original cubic path dialect. Each
 * segment spans at most pi/8; this is a bounded approximation, not a new native
 * renderer or an analytic-arc parity claim. Screen y grows downwards. */
export function lowerCanvasArc(x: number, y: number, radiusX: number, radiusY: number, rotation: number, startAngle: number, endAngle: number, anticlockwise: boolean): CanvasArcContour {
  if (![x, y, radiusX, radiusY, rotation, startAngle, endAngle].every(value => typeof value === 'number' && Number.isFinite(value)) ||
      x < 0 || y < 0 || radiusX < 0 || radiusY < 0 || radiusX > 4096 || radiusY > 4096 ||
      Math.abs(rotation) > 8192 || Math.abs(startAngle) > 8192 || Math.abs(endAngle) > 8192 || typeof anticlockwise !== 'boolean') throw invalid();
  const cosine = Math.cos(rotation), sine = Math.sin(rotation);
  const position = (angle: number): Point => ({ x: x + radiusX * Math.cos(angle) * cosine - radiusY * Math.sin(angle) * sine, y: y + radiusX * Math.cos(angle) * sine + radiusY * Math.sin(angle) * cosine });
  const tangent = (angle: number): Point => ({ x: -radiusX * Math.sin(angle) * cosine - radiusY * Math.cos(angle) * sine, y: -radiusX * Math.sin(angle) * sine + radiusY * Math.cos(angle) * cosine });
  const start = position(startAngle), raw = endAngle - startAngle;
  let sweep = !anticlockwise && raw >= tau ? tau : anticlockwise && raw <= -tau ? -tau : raw % tau;
  if (!anticlockwise && sweep < 0) sweep += tau;
  if (anticlockwise && sweep > 0) sweep -= tau;
  if (sweep === 0 || radiusX === 0 && radiusY === 0) return { start, curves: [] };
  const count = Math.ceil(Math.abs(sweep) / segmentLimit), step = sweep / count, curves: Cubic[] = [];
  for (let index = 0; index < count; index++) {
    const from = startAngle + step * index, to = startAngle + step * (index + 1), first = position(from), last = Math.abs(sweep) === tau && index === count - 1 ? start : position(to);
    const firstTangent = tangent(from), lastTangent = tangent(to), factor = 4 / 3 * Math.tan(step / 4);
    curves.push({ op: 'C', cp1x: first.x + factor * firstTangent.x, cp1y: first.y + factor * firstTangent.y, cp2x: last.x - factor * lastTangent.x, cp2y: last.y - factor * lastTangent.y, x: last.x, y: last.y });
  }
  return { start, curves };
}
