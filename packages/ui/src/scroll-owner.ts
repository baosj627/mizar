import { inject, onHide, onShow, onUnmounted, provide, ref } from '@mizar/vue';
import type { Ref } from '@mizar/vue';
import { readScrollTop } from './scroll.ts';
import type { MzScrollToOptions } from './scroll.ts';
/** UI-internal. Never exported from the public package or exposed as a DOM API. */
export interface ScrollRect { top: number; left: number; width: number; height: number }
export interface ScrollMeasure { viewport: ScrollRect; scrollTop: number; anchors: Map<string, { top: number; height: number }>; epoch: number; rects?: Map<string, ScrollRect> }
export interface ScrollOwner { top: Ref<number>; epoch: Ref<number>; scrolling?: Ref<boolean>; measure(ids: string[], signal?: ScrollQuerySignal): Promise<ScrollMeasure>; scrollTo(options: MzScrollToOptions): boolean; acquireInputLock?(): () => void }
export interface ScrollQuerySignal { cancelled: boolean; onCancel(callback: () => void): () => void }
/** Package-private retry signal, distinct from a failed native query. */
export class ScrollMeasurementStaleError extends Error {
  readonly code = 'MZ_SCROLL_MEASUREMENT_STALE';
  constructor() { super('Scroll layout changed while measuring; refresh after scrolling settles'); this.name = 'ScrollMeasurementStaleError'; }
}
export function isScrollMeasurementStale(error: unknown): error is ScrollMeasurementStaleError { return error instanceof ScrollMeasurementStaleError; }
const ownerKey = 'mizar.ui.private.scroll-owner';
let sequence = 0;
export function scrollNodeId(prefix = 'scroll') { return 'mz-' + prefix + '-' + ++sequence; }
export function scrollRect(value: unknown): ScrollRect {
  const wrapped = value as { data?: unknown } | null;
  const box = (wrapped && typeof wrapped === 'object' && 'data' in wrapped ? wrapped.data : value) as ScrollRect;
  if (!box || ![box.top, box.left, box.width, box.height].every(Number.isFinite) || box.width < 0 || box.height < 0) throw new Error('Scroll measurement returned an invalid rectangle');
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}
export function provideScrollOwner(query: (ids: string[], signal: ScrollQuerySignal) => Promise<unknown[]>, scrollTo: ScrollOwner['scrollTo'], initial = 0, options: { trackScrollActivity?: boolean } = {}) {
  const top = ref(initial); const epoch = ref(0); let alive = true; let shown = true; const pending = new Set<() => void>();
  const inputLocked = ref(false); const inputLocks = new Set<number>(); let lockSequence = 0;
  const scrolling = options.trackScrollActivity ? ref(false) : undefined;
  let touching = false, idleTimer: ReturnType<typeof setTimeout> | undefined;
  function clearIdle() { if (idleTimer !== undefined) clearTimeout(idleTimer); idleTimer = undefined; }
  function settleActivity() {
    clearIdle();
    if (!scrolling || !alive || !shown || touching) return;
    // 微信没有稳定覆盖全部基础库的惯性结束回执；最后一次真实活动后安静一小段再测高。
    idleTimer = setTimeout(() => { idleTimer = undefined; if (alive && shown && !touching) scrolling.value = false; }, 150);
  }
  function scrollActivity() {
    if (!scrolling || !alive || !shown) return;
    scrolling.value = true; settleActivity();
  }
  function touchStart(_event?: unknown) {
    if (!scrolling || !alive || !shown) return;
    touching = true; clearIdle(); scrolling.value = true;
  }
  function touchEnd(event?: unknown) {
    if (!scrolling || !alive || !shown) return;
    const count = Number((event as { touches?: { length?: unknown } } | undefined)?.touches?.length);
    touching = Number.isFinite(count) && count > 0;
    settleActivity();
  }
  function acquireInputLock() {
    if (!alive || !shown) return () => {};
    const token = ++lockSequence; inputLocks.add(token); inputLocked.value = true;
    return () => { if (inputLocks.delete(token)) inputLocked.value = inputLocks.size > 0; };
  }
  const owner: ScrollOwner = { top, epoch, scrolling, scrollTo, acquireInputLock, async measure(ids, externalSignal) {
    if (!alive || !shown) throw new Error('Scroll owner is hidden or disposed');
    const callbacks = new Set<() => void>();
    const signal: ScrollQuerySignal = { cancelled: false, onCancel(callback) { callbacks.add(callback); if (signal.cancelled) callback(); return () => callbacks.delete(callback); } };
    const cancel = () => { signal.cancelled = true; for (const callback of [...callbacks]) callback(); callbacks.clear(); };
    const stopExternal = externalSignal?.onCancel(cancel);
    pending.add(cancel); const version = epoch.value; let boxes: ScrollRect[];
    try { if (signal.cancelled) throw new Error('Scroll measurement was cancelled'); boxes = (await query(ids, signal)).map(scrollRect); } finally { pending.delete(cancel); callbacks.clear(); stopExternal?.(); }
    if (!alive || !shown) throw new Error('Scroll owner is hidden or disposed');
    if (version !== epoch.value) throw new ScrollMeasurementStaleError();
    const [viewport, origin, ...anchors] = boxes;
    if (!viewport || !origin || viewport.width <= 0 || viewport.height <= 0 || anchors.length !== ids.length) throw new Error('Scroll owner is hidden or an anchor is unavailable');
    // The zero-height first child is a real measured content origin, not an
    // estimated item height or a cached scroll event sampled at a different time.
    const scrollTop = Math.max(0, viewport.top - origin.top);
    top.value = scrollTop;
    return { viewport, scrollTop, epoch: version, anchors: new Map(ids.map((id, index) => [id, { top: anchors[index]!.top - origin.top, height: anchors[index]!.height }])), rects: new Map(ids.map((id, index) => [id, { ...anchors[index]! }])) };
  } };
  function clear() { clearIdle(); touching = false; if (scrolling) scrolling.value = false; inputLocks.clear(); inputLocked.value = false; epoch.value++; for (const cancel of [...pending]) cancel(); pending.clear(); }
  provide(ownerKey, owner); onHide(() => { shown = false; clear(); }); onShow(() => { shown = true; }); onUnmounted(() => { alive = false; clear(); });
  return { owner, inputLocked, touchStart, touchEnd, scrollEnd: scrollActivity, scroll(event: unknown, trackActivity = true) { if (trackActivity) scrollActivity(); const next = readScrollTop(event); if (next !== top.value) { top.value = next; epoch.value++; } }, invalidate() { epoch.value++; } };
}
export function useScrollOwner(): ScrollOwner | undefined { return inject<ScrollOwner | undefined>(ownerKey, undefined); }
