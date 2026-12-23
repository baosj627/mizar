/** Coordinates are viewport/page coordinates from actual renderer events, never guessed DOM sizes. */
export interface GesturePoint { x: number; y: number; id: number; kind: 'touch' | 'mouse' }
export function gesturePoint(event: unknown, id?: number, ending = false): GesturePoint | null {
  if (!event || typeof event !== 'object') return null;
  const e = event as Record<string, any>;
  const touches = ending ? e.changedTouches : e.touches;
  if (Array.isArray(touches)) {
    if (!ending && touches.length !== 1) return null;
    const point = touches.find((value: any) => id === undefined || value.identifier === id);
    if (!point) return null;
    const x = point.pageX ?? point.clientX; const y = point.pageY ?? point.clientY;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y, id: point.identifier ?? 0, kind: 'touch' } : null;
  }
  const x = e.pageX ?? e.clientX; const y = e.pageY ?? e.clientY;
  if (e.button !== undefined && e.button !== 0) return null;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, id: -1, kind: 'mouse' } : null;
}
export function gestureAxis(dx: number, dy: number): 'pending' | 'horizontal' | 'vertical' {
  return Math.max(Math.abs(dx), Math.abs(dy)) < 6 ? 'pending' : Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
}
export function gestureLayout(event: unknown): { width: number; left: number } | null {
  const detail = event && typeof event === 'object' ? (event as { detail?: { width?: number; left?: number } }).detail : undefined;
  return detail && Number.isFinite(detail.width) && (detail.width as number) > 0 && Number.isFinite(detail.left) ? { width: detail.width as number, left: detail.left as number } : null;
}
export const horizontalSlideAngles = [[-180, -135], [-45, 45], [135, 180]];
// Official view flag keeps iOS touchend/move delivery available when embedded
// under native scrolling ancestors. Vertical gestures are still not consumed.
export const simultaneousTouch = { 'ios-enable-simultaneous-touch': true };
export const webGestureStyle = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? { touchAction: 'pan-y', userSelect: 'none' } as const : undefined;
