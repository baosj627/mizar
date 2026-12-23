import { computed, onHide, onShow, onUnmounted, ref, shallowRef, watch } from '@mizar/vue';
import { queryUiRects } from '@mizar/ui-platform';
import { mz } from '@mizar/core';
import type { ImageSignatureStroke } from '@mizar/core';
import type { SignatureControlProps } from './signature.ts';
import { signatureDocumentValid, signatureFit, signatureLimits, signatureLocal, signaturePointer, signatureStrokeGroups } from './signature-geometry.ts';
import type { SignaturePointer } from './signature-geometry.ts';
import { uiMeasureId, uiRect, useUiMeasurement } from './use-ui-measurement.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { useScrollOwner } from './scroll-owner.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
type Events = { stroke(value: ImageSignatureStroke): void; drawing(value: boolean): void; unavailable(error: unknown): void; limit(): void };
/** UI-private; no pointer coordinates or selector queries enter business code. */
export function useSignatureInput(props: SignatureControlProps, events: Events, space: 'viewport' | 'lynx-view') {
  const ancestorId = uiMeasureId('signature'), surfaceId = uiMeasureId('signature-pad'), owner = useScrollOwner();
  const box = shallowRef<UiRect | null>(null), draft = shallowRef<ImageSignatureStroke | null>(null), hidden = ref(false), retired = ref(false);
  const lifetimeQueue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }); let closeLifetime: (() => void) | undefined;
  let alive = true, generation = 0, suppressMouseUntil = 0;
  type Capture = { pointer: SignaturePointer; points: SignaturePointer[]; rectangle: UiRect | null; ended: boolean; verifying: boolean; version: number; signal: ScrollQuerySignal; abort(): void; releaseLock(): void };
  let capture: Capture | null = null;
  const valid = computed(() => signatureDocumentValid(props.width, props.height, props.strokes, props.color, props.lineWidth, props.background));
  const enabled = computed(() => alive && !retired.value && !hidden.value && !props.disabled && valid.value);
  const fit = computed(() => signatureFit(box.value ?? { left: 0, top: 0, width: 0, height: 0 }, props.width, props.height));
  const sheetStyle = computed(() => ({ left: `${fit.value.left}px`, top: `${fit.value.top}px`, width: `${fit.value.width}px`, height: `${fit.value.height}px`, backgroundColor: props.background }));
  const groups = computed(() => signatureStrokeGroups(valid.value ? [...props.strokes, ...(draft.value ? [draft.value] : [])] : [], fit.value.scale));
  function cancel() { generation++; capture?.abort(); capture?.releaseLock(); capture = null; draft.value = null; events.drawing(false); }
  // An idle runtime-owned task provides an abort notification even when no
  // image export is running. Runtime replacement cannot strand an input lock.
  const lifetime = lifetimeQueue.submit(context => new Promise<void>(resolve => {
    const abort = () => { retired.value = true; cancel(); resolve(); };
    context.signal.addEventListener('abort', abort, { once: true });
    closeLifetime = () => { context.signal.removeEventListener('abort', abort); resolve(); };
    if (context.signal.aborted) abort();
  }));
  void lifetime.result.catch(() => { retired.value = true; cancel(); });
  function measured(next: UiRect) {
    const reference = capture?.rectangle ?? box.value;
    const sizeChanged = reference && (next.width !== reference.width || next.height !== reference.height);
    // A preview query can finish before this pen-down's own fresh query. Its
    // old cached position is not the stroke's origin (e.g. after a reveal/scroll).
    // Compare an established stroke rectangle, but do not discard buffered
    // input merely because that stale preview cache catches up to the viewport.
    if (reference && (sizeChanged || capture?.rectangle && (next.left !== reference.left || next.top !== reference.top))) cancel();
    box.value = next;
  }
  const measurement = useUiMeasurement({ enabled: () => alive && !retired.value && !hidden.value && valid.value, ids: () => [surfaceId], ancestorId, onMeasure: values => measured(values[0]!), onUnavailable: events.unavailable });
  function consume(current: Capture) {
    if (capture !== current || !current.rectangle || !enabled.value) return;
    const used = props.strokes.reduce((sum, stroke) => sum + stroke.points.length, 0);
    const budget = Math.min(signatureLimits.perStroke, signatureLimits.points - used);
    const points = draft.value?.points.slice() ?? [];
    for (const raw of current.points.splice(0)) {
      const next = signatureLocal(raw, current.rectangle, props.width, props.height, points.length > 0);
      if (!next) { cancel(); return; }
      const last = points[points.length - 1];
      if (last && Math.hypot(next.x - last.x, next.y - last.y) < .75) continue;
      if (points.length >= budget) { events.limit(); cancel(); return; }
      points.push(next);
    }
    draft.value = { points, color: props.color, lineWidth: props.lineWidth };
    if (current.ended && !current.verifying) {
      current.verifying = true; const stroke = draft.value;
      // A resize or external ancestor movement can precede its next layout or
      // scroll notification. Recheck at pen-up, not just the periodic poll.
      void queryUiRects([surfaceId], current.signal, ancestorId).then(values => {
        if (capture !== current || !enabled.value) return;
        const next = uiRect(values[0]);
        if (['left', 'top', 'width', 'height'].some(key => Math.abs(next[key as keyof UiRect] - current.rectangle![key as keyof UiRect]) > .001)) { cancel(); box.value = next; return; }
        cancel(); if (stroke.points.length) events.stroke(stroke);
      }).catch(error => { if (capture === current && !current.signal.cancelled) { cancel(); events.unavailable(error); } });
    }
  }
  function begin(event: unknown) {
    if (!enabled.value || lifetimeQueue.getStats().disposed) return;
    const pointer = signaturePointer(event, space);
    if (!pointer) { cancel(); return; }
    if (pointer.kind === 'mouse' && Date.now() < suppressMouseUntil) return;
    if (pointer.kind === 'touch') suppressMouseUntil = Date.now() + 800;
    if (capture) { if (capture.pointer.kind !== pointer.kind || capture.pointer.id !== pointer.id) cancel(); return; }
    if (props.strokes.length >= signatureLimits.strokes || props.strokes.reduce((n, stroke) => n + stroke.points.length, 0) >= signatureLimits.points) { events.limit(); return; }
    const callbacks = new Set<() => void>();
    const signal: ScrollQuerySignal = { cancelled: false, onCancel(fn) { callbacks.add(fn); if (signal.cancelled) fn(); return () => callbacks.delete(fn); } };
    const current: Capture = { pointer, points: [pointer], rectangle: null, ended: false, verifying: false, version: ++generation, signal, releaseLock: owner?.acquireInputLock?.() ?? (() => {}), abort() { signal.cancelled = true; for (const fn of callbacks) fn(); callbacks.clear(); } };
    capture = current; events.drawing(true);
    // Query at every pen-down; the 500 ms preview poll is not an input coordinate cache.
    void queryUiRects([surfaceId], signal, ancestorId).then(values => {
      if (capture !== current || current.version !== generation || !enabled.value) return;
      const next = uiRect(values[0]); if (!(next.width > 0 && next.height > 0)) throw new Error('Signature surface is not measurable');
      box.value = next; current.rectangle = next; consume(current);
    }).catch(error => { if (capture === current && !signal.cancelled) { cancel(); events.unavailable(error); } });
  }
  function move(event: unknown) {
    if (!capture || capture.ended) return;
    const pointer = signaturePointer(event, space, capture.pointer.id);
    if (!enabled.value || !pointer || pointer.kind !== capture.pointer.kind || (pointer.kind === 'mouse' && (event as { buttons?: number }).buttons !== undefined && !((event as { buttons: number }).buttons & 1))) { cancel(); return; }
    if (capture.points.length >= signatureLimits.perStroke) { events.limit(); cancel(); return; }
    capture.points.push(pointer); consume(capture);
  }
  function finish(event: unknown) {
    if (!capture || capture.ended) return;
    const pointer = signaturePointer(event, space, capture.pointer.id, capture.pointer.kind === 'touch');
    if (!pointer || pointer.kind !== capture.pointer.kind) { cancel(); return; }
    if (pointer.kind === 'touch') suppressMouseUntil = Date.now() + 800;
    capture.points.push(pointer); capture.ended = true; consume(capture);
  }
  watch(() => [props.width, props.height, props.surfaceHeight, props.disabled, props.color, props.lineWidth, props.background, props.strokes], cancel, { deep: true, flush: 'sync' });
  if (owner) watch(owner.epoch, () => { cancel(); measurement.invalidate(); }, { flush: 'sync' });
  onHide(() => { hidden.value = true; cancel(); }); onShow(() => { hidden.value = false; measurement.invalidate(); });
  onUnmounted(() => { alive = false; cancel(); closeLifetime?.(); lifetimeQueue.dispose(); });
  return { ancestorId, surfaceId, sheetStyle, groups, enabled, begin, move, finish, cancel, invalidate: measurement.invalidate };
}
