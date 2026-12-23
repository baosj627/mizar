import type { UiRect } from './use-ui-measurement.ts';
export interface UiTouch { x: number; y: number; id: number; kind: 'touch' | 'mouse' }
/** The native and Web coordinate spaces are chosen by the private renderer. */
export function uiTouches(event: unknown, space: 'viewport' | 'lynx-view', ending = false): UiTouch[] | null {
  if (!event || typeof event !== 'object') return null;
  const value = event as Record<string, any>, list = ending ? value.changedTouches : value.touches;
  if (list !== undefined) {
    if (!list || !Number.isInteger(list.length) || list.length < 1 || list.length > 2) return null;
    const points: UiTouch[] = [];
    for (let i = 0; i < list.length; i++) {
      const point = list[i], x = space === 'viewport' ? point?.clientX : point?.pageX, y = space === 'viewport' ? point?.clientY : point?.pageY;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(point.identifier) || points.some(item => item.id === point.identifier)) return null;
      points.push({ x, y, id: point.identifier, kind: 'touch' });
    }
    return points.sort((a, b) => a.id - b.id);
  }
  if (value.changedTouches || value.touches || value.button !== undefined && value.button !== 0) return null;
  const x = space === 'viewport' ? value.clientX : value.pageX, y = space === 'viewport' ? value.clientY : value.pageY;
  return Number.isFinite(x) && Number.isFinite(y) ? [{ x, y, id: -1, kind: 'mouse' }] : null;
}
export function touchCenter(points: readonly UiTouch[]) { return { x: points.reduce((n, p) => n + p.x, 0) / points.length, y: points.reduce((n, p) => n + p.y, 0) / points.length }; }
export const touchSpan = (points: readonly UiTouch[]) => points.length === 2 ? Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y) : 0;
export const clampUi = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(Math.max(minimum, maximum), value));
export function indexAtTouch(y: number, rail: UiRect, count: number) { return Number.isFinite(y) && rail.height > 0 && count > 0 ? Math.floor(clampUi((y - rail.top) / rail.height * count, 0, count - 1)) : -1; }
export function dragUiRect(start: UiRect, bounds: UiRect, dx: number, dy: number, gap = 0) {
  return { x: clampUi(start.left + dx, bounds.left + gap, bounds.left + bounds.width - start.width - gap) - start.left, y: clampUi(start.top + dy, bounds.top + gap, bounds.top + bounds.height - start.height - gap) - start.top };
}
export function stickUiRect(start: UiRect, bounds: UiRect, offset: { x: number; y: number }, gap = 0) {
  const left = start.left + offset.x + start.width / 2 > bounds.left + bounds.width / 2 ? bounds.left + bounds.width - start.width - gap : bounds.left + gap;
  return { ...offset, x: left - start.left };
}
export interface UiAnchorOptions { placement?: 'top' | 'bottom' | 'auto'; align?: 'start' | 'end'; gap?: number; panelWidth?: number; maxHeight?: number }
export function anchorUiPanel(anchor: UiRect, bounds: UiRect, options: UiAnchorOptions = {}, measuredHeight?: number) {
  if (![anchor.left, anchor.top, anchor.width, anchor.height, bounds.left, bounds.top, bounds.width, bounds.height].every(Number.isFinite) || options.placement !== undefined && !['auto', 'top', 'bottom'].includes(options.placement) || options.align !== undefined && !['start', 'end'].includes(options.align) || [options.gap, options.panelWidth, options.maxHeight, measuredHeight].some(value => value !== undefined && !Number.isFinite(value))) throw new Error('Invalid dropdown placement geometry');
  const gap = clampUi(options.gap ?? 6, 0, 32), margin = 8;
  if (!(bounds.width > margin * 2 && bounds.height > margin * 2 && anchor.width > 0 && anchor.height > 0) || anchor.left >= bounds.left + bounds.width || anchor.left + anchor.width <= bounds.left || anchor.top >= bounds.top + bounds.height || anchor.top + anchor.height <= bounds.top) throw new Error('Dropdown anchor is outside its active page viewport');
  const below = Math.max(0, bounds.top + bounds.height - margin - anchor.top - anchor.height - gap), above = Math.max(0, anchor.top - bounds.top - margin - gap);
  const preferred = options.placement ?? 'auto', wanted = clampUi(options.maxHeight ?? 400, 44, bounds.height);
  const placement = preferred === 'auto' ? (below >= Math.min(wanted, measuredHeight ?? wanted) || below >= above ? 'bottom' : 'top') : preferred;
  const maxHeight = Math.min(wanted, placement === 'bottom' ? below : above);
  if (maxHeight < 44) throw new Error('Insufficient space for the anchored dropdown');
  const width = clampUi(options.panelWidth ?? Math.max(anchor.width, 240), 44, bounds.width - margin * 2);
  const left = clampUi(options.align === 'end' ? anchor.left + anchor.width - width : anchor.left, bounds.left + margin, bounds.left + bounds.width - width - margin);
  const height = Math.min(maxHeight, measuredHeight ?? maxHeight), top = placement === 'bottom' ? anchor.top + anchor.height + gap : anchor.top - gap - height;
  return { left: left - bounds.left, top: top - bounds.top, width, maxHeight, placement };
}
