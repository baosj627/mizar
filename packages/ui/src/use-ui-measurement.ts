import { nextTick, onMounted, onUnmounted, useOptionalPageContext, watch } from '@mizar/vue';
import { queryUiRects } from '@mizar/ui-platform';
import type { ScrollQuerySignal } from './scroll-owner.ts';

/** Package-private native geometry. Not a business DOM/selector API. */
export interface UiRect { top: number; left: number; width: number; height: number }
let sequence = 0;
export function uiMeasureId(prefix: string) { return 'mz-measure-' + prefix + '-' + ++sequence; }
export function uiRect(value: unknown): UiRect {
  const wrapped = value as { data?: unknown } | null;
  const box = (wrapped && typeof wrapped === 'object' && 'data' in wrapped ? wrapped.data : value) as UiRect;
  if (!box || ![box.top, box.left, box.width, box.height].every(Number.isFinite) || box.width < 0 || box.height < 0) throw new Error('UI measurement returned an invalid rectangle');
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

/** Single-flight queries; bounded native timeout; late results never outlive their owner. */
export function useUiMeasurement(options: {
  enabled(): boolean;
  ids(): string[];
  /** Known rendered ancestor for Taro's recursive native template boundaries. */
  ancestorId?: string;
  onMeasure(rects: UiRect[]): void;
  onUnavailable?(error: unknown): void;
  interval?: number;
}) {
  const page = useOptionalPageContext();
  let mounted = false; let hidden = page?.visible === false; let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flight: Promise<boolean> | undefined; let cancel: (() => void) | undefined; let lastError = '';
  const active = () => mounted && !hidden && options.enabled();
  function stopTimer() { if (timer !== undefined) clearTimeout(timer); timer = undefined; }
  function stop() { ++generation; stopTimer(); cancel?.(); cancel = undefined; flight = undefined; }
  function schedule(delay = options.interval ?? 500) {
    stopTimer();
    if (active()) timer = setTimeout(() => { timer = undefined; void refresh(); }, Math.max(16, delay));
  }
  function refresh(): Promise<boolean> {
    if (!active()) return Promise.resolve(false);
    if (flight) return flight;
    stopTimer(); const version = generation;
    const callbacks = new Set<() => void>();
    const signal: ScrollQuerySignal = { cancelled: false, onCancel(callback) { callbacks.add(callback); if (signal.cancelled) callback(); return () => callbacks.delete(callback); } };
    const cancelThis = () => { signal.cancelled = true; for (const callback of [...callbacks]) callback(); callbacks.clear(); };
    cancel = cancelThis;
    const current = () => active() && version === generation && !signal.cancelled;
    let task!: Promise<boolean>;
    task = (async () => {
      try {
        await nextTick(); if (!current()) return false;
        const ids = options.ids(); if (!ids.length) return false;
        const values = await queryUiRects(ids, signal, options.ancestorId); if (!current()) return false;
        if (values.length !== ids.length) throw new Error('UI measurement returned incomplete geometry');
        options.onMeasure(values.map(uiRect)); lastError = ''; return true;
      } catch (error) {
        if (current()) {
          const message = error instanceof Error ? error.message : String(error);
          if (message !== lastError) { lastError = message; options.onUnavailable?.(error); }
        }
        return false;
      } finally {
        callbacks.clear();
        if (flight === task) { flight = undefined; if (cancel === cancelThis) cancel = undefined; schedule(); }
      }
    })();
    flight = task; return task;
  }
  function invalidate() { stop(); schedule(16); }
  watch(options.enabled, invalidate);
  onMounted(() => { mounted = true; schedule(16); });
  const stopHide = page?.on('hide', () => { hidden = true; stop(); });
  const stopShow = page?.on('show', () => { hidden = false; invalidate(); });
  onUnmounted(() => { mounted = false; stop(); stopHide?.(); stopShow?.(); });
  return { refresh, invalidate };
}
