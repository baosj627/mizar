import type { CompositionPoint, ImageSignatureStroke } from '@mizar/core';
import type { UiRect } from './use-ui-measurement.ts';
export const signatureLimits = { strokes: 64, perStroke: 1024, points: 4096 } as const;
const colorPattern = /^#[\da-fA-F]{6}(?:[\da-fA-F]{2})?$/;
export function signatureDocumentValid(width: number, height: number, strokes: ImageSignatureStroke[], color = '#1E2330', lineWidth = 3, background = '#00000000') {
  if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 4096) || width * height > 8_000_000 || !Array.isArray(strokes) || strokes.length > signatureLimits.strokes || !colorPattern.test(color) || !colorPattern.test(background) || !Number.isFinite(lineWidth) || lineWidth < .5 || lineWidth > 64) return false;
  let count = 0;
  return strokes.every(stroke => {
    if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length || stroke.points.length > signatureLimits.perStroke || !colorPattern.test(stroke.color ?? color) || !Number.isFinite(stroke.lineWidth ?? lineWidth) || (stroke.lineWidth ?? lineWidth) < .5 || (stroke.lineWidth ?? lineWidth) > 64) return false;
    count += stroke.points.length;
    return count <= signatureLimits.points && stroke.points.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height);
  });
}
export const cloneSignature = (strokes: ImageSignatureStroke[]): ImageSignatureStroke[] => strokes.map(stroke => ({ ...stroke, points: stroke.points.map(point => ({ x: point.x, y: point.y })) }));
export function signatureFit(box: UiRect, width: number, height: number) {
  const scale = Math.min(box.width / width, box.height / height);
  return { scale, left: (box.width - width * scale) / 2, top: (box.height - height * scale) / 2, width: width * scale, height: height * scale };
}
export interface SignaturePointer extends CompositionPoint { id: number; kind: 'touch' | 'mouse' }
/** These coordinate spaces are intentionally not interchangeable. */
export function signaturePointer(event: unknown, space: 'viewport' | 'lynx-view', id?: number, ending = false): SignaturePointer | null {
  if (!event || typeof event !== 'object') return null;
  const value = event as Record<string, any>, list = ending ? value.changedTouches : value.touches;
  let point = value, kind: SignaturePointer['kind'] = 'mouse';
  if (Array.isArray(list)) {
    if ((!ending && list.length !== 1) || !list.length) return null;
    point = list.find((touch: any) => id === undefined || touch.identifier === id);
    if (!point || !Number.isFinite(point.identifier)) return null;
    kind = 'touch';
  } else if (value.touches || value.changedTouches || (value.button !== undefined && value.button !== 0)) return null;
  const x = space === 'viewport' ? point.clientX : point.pageX, y = space === 'viewport' ? point.clientY : point.pageY;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, id: kind === 'touch' ? point.identifier : -1, kind };
}
export function signatureLocal(point: CompositionPoint, box: UiRect, width: number, height: number, clamp = false): CompositionPoint | null {
  const fit = signatureFit(box, width, height); if (!(fit.scale > 0)) return null;
  const x = (point.x - box.left - fit.left) / fit.scale, y = (point.y - box.top - fit.top) / fit.scale;
  if (!clamp && (x < 0 || y < 0 || x > width || y > height)) return null;
  return { x: Math.max(0, Math.min(width, x)), y: Math.max(0, Math.min(height, y)) };
}
/** Bounded straight capsules and dots. Same document geometry as the PNG API. */
export function signatureSegments(strokes: ImageSignatureStroke[], scale: number) {
  if (!(scale > 0)) return [];
  return strokes.flatMap((stroke, strokeIndex) => {
    const size = (stroke.lineWidth ?? 3) * scale, color = stroke.color ?? '#1E2330';
    return stroke.points.map((point, index) => {
      const end = stroke.points[index + 1] ?? point, dx = (end.x - point.x) * scale, dy = (end.y - point.y) * scale;
      const length = Math.hypot(dx, dy), angle = Math.atan2(dy, dx) * 180 / Math.PI;
      return { key: `${strokeIndex}-${index}`, style: { left: `${point.x * scale - size / 2}px`, top: `${point.y * scale - size / 2}px`, width: `${length + size}px`, height: `${size}px`, borderRadius: `${size / 2}px`, backgroundColor: color, transformOrigin: `${size / 2}px ${size / 2}px`, transform: `rotate(${angle}deg)` } };
    });
  });
}
/** Composite a whole stroke once: overlapping capsules must not multiply alpha. */
export function signatureStrokeGroups(strokes: ImageSignatureStroke[], scale: number) {
  return strokes.map((stroke, index) => {
    const color = stroke.color ?? '#1E2330';
    return { key: index, style: { opacity: color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1 }, segments: signatureSegments([{ ...stroke, color: color.slice(0, 7) }], scale) };
  });
}
