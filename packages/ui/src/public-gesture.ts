import type { GestureEvent } from '../../core/src/gesture.ts';
import type { UiTouch } from './interactive-geometry.ts';
import { touchCenter, touchSpan } from './interactive-geometry.ts';
import type { MeasuredGesture } from './use-measured-gesture.ts';
/** Only real measured input is recognized. No synthetic tap/longpress timer. */
export function createGestureRecognizer(publish: (value: GestureEvent) => void) {
  let current: MeasuredGesture | undefined, began = 0, time = 0, pan = false, long = false, angle = 0, rotation = 0, generation = 0;
  let previousTap: { at: number; x: number; y: number; kind: UiTouch['kind'] } | undefined;
  const radians = (points: UiTouch[]) => Math.atan2(points[1]!.y - points[0]!.y, points[1]!.x - points[0]!.x) * 180 / Math.PI;
  function value(type: GestureEvent['type'], phase: GestureEvent['phase'], timestamp = time): GestureEvent {
    const initial = touchCenter(current!.start), point = touchCenter(current!.points), span = touchSpan(current!.start);
    return { type, phase, position: { x: point.x - current!.rect.left, y: point.y - current!.rect.top }, translation: { x: point.x - initial.x, y: point.y - initial.y }, scale: current!.points.length === 2 && span > 0 ? touchSpan(current!.points) / span : null, rotation: current!.points.length === 2 ? rotation : null, pointers: current!.points.length as 1 | 2, duration: Math.max(0, timestamp - began), timestamp };
  }
  const active = (version: number) => generation === version && !!current;
  function emit(type: GestureEvent['type'], phase: GestureEvent['phase'], timestamp = time) { const version = generation; publish(value(type, phase, timestamp)); return active(version); }
  function cancel(at = time) { const event = current ? value('cancel', 'cancel', at) : undefined; current = undefined; previousTap = undefined; time = at; ++generation; if (event) publish(event); }
  function start(input: MeasuredGesture, at: number) { if (current) { const version = generation; cancel(at); if (generation !== version + 1) return; } ++generation; current = input; began = time = at; pan = long = false; rotation = 0; if (input.start.some(point => point.x < input.rect.left || point.x > input.rect.left + input.rect.width || point.y < input.rect.top || point.y > input.rect.top + input.rect.height)) { cancel(at); return; } if (input.start.length === 2) { if (touchSpan(input.start) < 1) { cancel(at); return; } angle = radians(input.start); if (!emit('pinch', 'begin')) return; emit('rotate', 'begin'); } }
  function move(input: MeasuredGesture, at: number) {
    if (!current) return; const changed = input.points.some((point, index) => point.x !== current!.points[index]?.x || point.y !== current!.points[index]?.y); current = input; time = at; if (!changed) return; const delta = value('pan', 'change').translation;
    if (input.points.length === 2) { if (touchSpan(input.points) < 1) { cancel(at); return; } const next = radians(input.points); rotation += ((next - angle + 540) % 360) - 180; angle = next; if (!emit('pinch', 'change')) return; emit('rotate', 'change'); }
    else if (Math.max(Math.abs(delta.x), Math.abs(delta.y)) >= 6) { previousTap = undefined; if (!pan) { pan = true; emit('pan', 'begin'); } else emit('pan', 'change'); }
  }
  function nativeLongPress(at: number) { if (!current || current.points.length !== 1 || pan || long) return; time = at; long = true; previousTap = undefined; emit('longPress', 'begin'); }
  function end(input: MeasuredGesture, at: number) {
    if (!current) return; const version = generation; move(input, at); if (!active(version)) return;
    if (input.points.length === 2) { if (!emit('pinch', 'end')) return; emit('rotate', 'end'); }
    else if (pan) emit('pan', 'end'); else if (long) emit('longPress', 'end');
    else if (at - began <= 500) { if (!emit('tap', 'end')) return; const center = touchCenter(input.points), kind = input.points[0]!.kind; if (previousTap && previousTap.kind === kind && at - previousTap.at <= 300 && Math.hypot(center.x - previousTap.x, center.y - previousTap.y) <= 20) { previousTap = undefined; emit('doubleTap', 'end'); } else previousTap = { at, x: center.x, y: center.y, kind }; }
    if (active(version)) current = undefined;
  }
  return { start, move, end, nativeLongPress, cancel };
}
