import { onHide, onShow, onUnmounted, watch } from '@mizar/vue';
import { MizarError } from '../../core/src/errors.ts';
import { queryUiRects } from '@mizar/ui-platform';
import { uiRect } from './use-ui-measurement.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { uiTouches } from './interactive-geometry.ts';
import type { UiTouch } from './interactive-geometry.ts';
import { useScrollOwner } from './scroll-owner.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
import { useGestureAncestor } from './gesture-ownership.ts';
export interface MeasuredGesture { start: UiTouch[]; points: UiTouch[]; rect: UiRect; startedAt: number; timestamp: number }
/** Borrow the old cropper/Fab relative-delta logic; wait for actual native bounds. */
export function useMeasuredGesture(options: { enabled(): boolean; ids(): string[]; ancestorId?: string; additionalIds?(): string[]; additionalAncestorId?(): string | undefined; multiple?: boolean; retainEnded?: boolean; trackScroll?: boolean; lockScroll?: boolean; start?(value: MeasuredGesture, boxes: UiRect[]): void; move(value: MeasuredGesture): void; end?(value: MeasuredGesture): void; longPress?(value: MeasuredGesture, at: number): void; cancel?(): void; unavailable?(error: unknown): void }) {
  const owner = useScrollOwner(), claimAncestor = useGestureAncestor(); let alive = true, shown = true, suppressMouse = 0;
  type Capture = { start: UiTouch[]; points: UiTouch[]; startedAt: number; timestamp: number; longPressAt?: number; rect?: UiRect; boxes?: UiRect[]; ended: boolean; measuring: boolean; signal: ScrollQuerySignal; abort(): void; unlock(): void };
  let capture: Capture | undefined;
  // Keep one measured sequence and at most one waiting sequence. A second tap
  // must not overwrite an ended first tap while its real bbox is still pending.
  const queue: Capture[] = [];
  const enabled = () => alive && shown && options.enabled();
  const value = (current: Capture): MeasuredGesture => ({ start: current.start, points: current.points, rect: current.rect!, startedAt: current.startedAt, timestamp: current.timestamp });
  function cancel() { const previous = queue.splice(0); capture = undefined; for (const current of previous) { current.abort(); current.unlock(); } if (previous.length) options.cancel?.(); return previous.length > 0; }
  function deliver(current: Capture) {
    if (queue[0] !== current || !current.rect || !enabled()) return;
    const measured = value(current);
    options.move(measured);
    if (current.ended && queue[0] === current) { queue.shift(); if (capture === current) capture = undefined; current.abort(); current.unlock(); options.end?.(measured); measureNext(); }
  }
  function measureNext() {
    const current = queue[0];
    if (!current || current.measuring || !enabled()) return;
    current.measuring = true;
    const additional = options.additionalIds?.() ?? [];
    void Promise.all([
      queryUiRects(options.ids(), current.signal, options.ancestorId, 'visual'),
      additional.length ? queryUiRects(additional, current.signal, options.additionalAncestorId?.(), 'visual') : Promise.resolve([])
    ]).then(parts => {
      if (queue[0] !== current || !enabled()) return;
      const boxes = parts.flat().map(uiRect), rect = boxes[0];
      if (!rect || !(rect.width > 0 && rect.height > 0) || current.start.some(point => point.x < rect.left || point.x > rect.left + rect.width || point.y < rect.top || point.y > rect.top + rect.height)) throw new Error('Gesture surface is not measurable at pointer-down');
      current.rect = rect; current.boxes = boxes;
      options.start?.({ ...value(current), points: current.start, timestamp: current.startedAt }, boxes);
      if (queue[0] !== current || !enabled()) return;
      if (current.longPressAt !== undefined) options.longPress?.(value(current), current.longPressAt);
      deliver(current);
    }).catch(error => { if (queue[0] === current && !current.signal.cancelled) { cancel(); options.unavailable?.(error); } });
  }
  function begin(raw: { event: unknown; space: 'viewport' | 'lynx-view' }) {
    if (!enabled()) return;
    const points = uiTouches(raw.event, raw.space);
    if (!points || !options.multiple && points.length !== 1) { cancel(); return; }
    beginPoints(points);
  }
  function beginPoints(points: UiTouch[]) {
    if (points[0]!.kind === 'mouse' && Date.now() < suppressMouse) return;
    if (points[0]!.kind === 'touch') suppressMouse = Date.now() + 800;
    if (capture) {
      if (capture.start[0]!.kind !== points[0]!.kind) { cancel(); return; }
      if (capture.start.map(p => p.id).join() !== points.map(p => p.id).join()) { capture.start = points; capture.points = points; capture.startedAt = capture.timestamp = Date.now(); capture.longPressAt = undefined; if (capture.rect) options.start?.(value(capture), capture.boxes!); }
      return;
    }
    // Drag-only consumers need the newest input, not delayed replay of an old
    // drag. Only the public gesture recognizer retains ended taps in order.
    if (queue.length && !options.retainEnded) cancel();
    if (queue.length >= 2) { cancel(); options.unavailable?.(new MizarError('RESOURCE_EXHAUSTED', 'Gesture measurement already retains two input sequences')); return; }
    claimAncestor?.();
    const callbacks = new Set<() => void>();
    const signal: ScrollQuerySignal = { cancelled: false, onCancel(fn) { callbacks.add(fn); if (signal.cancelled) fn(); return () => callbacks.delete(fn); } };
    const current: Capture = { start: points, points, startedAt: Date.now(), timestamp: Date.now(), ended: false, measuring: false, signal, unlock: options.lockScroll === false ? () => {} : owner?.acquireInputLock?.() ?? (() => {}), abort() { signal.cancelled = true; for (const fn of callbacks) fn(); callbacks.clear(); } };
    capture = current; queue.push(current); measureNext();
  }
  function move(raw: { event: unknown; space: 'viewport' | 'lynx-view' }) {
    if (!capture || capture.ended) return;
    const points = uiTouches(raw.event, raw.space);
    if (!enabled() || !points || points.map(p => p.id).join() !== capture.start.map(p => p.id).join() || points[0]!.kind !== capture.start[0]!.kind || points[0]!.kind === 'mouse' && (raw.event as { buttons?: number }).buttons !== undefined && !((raw.event as { buttons: number }).buttons & 1)) { cancel(); return; }
    capture.points = points; capture.timestamp = Date.now(); deliver(capture);
  }
  function finish(raw: { event: unknown; space: 'viewport' | 'lynx-view' }) {
    if (!capture) return;
    const remaining = (raw.event as { touches?: ArrayLike<unknown> }).touches;
    const points = uiTouches(raw.event, raw.space, capture.start[0]!.kind === 'touch');
    if (remaining?.length && options.multiple) {
      if (raw.space !== 'lynx-view') { cancel(); begin(raw); return; }
      // Lynx 4.3 在冒泡链最后一个监听器才移除抬起的手指。根节点监听
      // touchend 时，子节点的 touches 仍含 changedTouches；不要改写原事件。
      const touches = uiTouches(raw.event, raw.space);
      if (!points || !touches) { cancel(); return; }
      const active = touches.filter(touch => !points.some(ended => ended.id === touch.id));
      if (active.length) { cancel(); if (enabled()) beginPoints(active); return; }
    }
    if (!points || points.map(p => p.id).join() !== capture.start.map(p => p.id).join()) { cancel(); return; }
    const current = capture; current.points = points; current.timestamp = Date.now(); current.ended = true; capture = undefined; deliver(current);
  }
  function longPress() { if (!capture || capture.ended || !enabled()) return; capture.longPressAt = capture.timestamp = Date.now(); if (queue[0] === capture && capture.rect) options.longPress?.(value(capture), capture.longPressAt); }
  watch(options.enabled, value => { if (!value) cancel(); }, { flush: 'sync' });
  if (owner && options.trackScroll !== false) watch(owner.epoch, cancel, { flush: 'sync' });
  onHide(() => { shown = false; cancel(); }); onShow(() => { shown = true; }); onUnmounted(() => { alive = false; cancel(); });
  return { begin, move, finish, longPress, cancel };
}
