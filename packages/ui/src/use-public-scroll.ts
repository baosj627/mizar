import { nextTick, onMounted, onHide, onShow, onUnload, onUnmounted, usePageContext, watch } from '@mizar/vue';
import { MizarError } from '@mizar/core';
import { bindScrollContext } from '../../core/src/scroll-context-binding.ts';
import type { ScrollContextSignal } from '../../core/src/scroll-context.ts';
import { scrollContextId } from '../../core/src/scroll-context.ts';
import { isScrollMeasurementStale } from './scroll-owner.ts';
import type { ScrollOwner } from './scroll-owner.ts';
/** Opt-in: legacy MzScroll has no extra wrapper, registration, query, or timer. */
export function usePublicScroll(id: () => string | undefined, owner: ScrollOwner, contentId: string, available: () => boolean, unavailable: (error: MizarError) => void) {
  const initial = id(); if (initial === undefined) return;
  let scope: ReturnType<typeof usePageContext>;
  try { scrollContextId(initial); scope = usePageContext(); } catch (error) { unavailable(new MizarError(error instanceof MizarError ? error.code : 'NOT_INITIALIZED', 'A public scrollId requires a real page owner')); return; }
  let alive = true, mounted = false, shown = scope.visible, unbind: (() => void) | undefined;
  const listeners = new Set<() => void>(), retires = new Set<() => void>();
  const active = () => alive && mounted && shown && scope.visible && !scope.unloaded;
  const retire = () => { for (const listener of [...retires]) listener(); };
  async function measure(signal: ScrollContextSignal) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await nextTick(); if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'The scroll owner is hidden or disposed');
      try { const snapshot = await owner.measure([contentId], signal); if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'The scroll owner is hidden or disposed');
        const content = snapshot.rects?.get(contentId); if (!content || content.height <= 0) throw new MizarError('UNSUPPORTED', 'The scroll content range is not measured');
        return { viewport: snapshot.viewport, scrollTop: snapshot.scrollTop, maxScrollTop: Math.max(0, content.height - snapshot.viewport.height) };
      } catch (error) { if (!isScrollMeasurementStale(error) || attempt === 2) throw error; }
    }
    throw new MizarError('UNSUPPORTED', 'The scroll range did not settle');
  }
  onMounted(() => { mounted = true; try { unbind = bindScrollContext({ scrollId: initial, key: scope.key + ':' + contentId, active, available, measure, scrollTo: options => active() && owner.scrollTo(options), subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, onRetire(listener) { retires.add(listener); return () => retires.delete(listener); } }); } catch (error) { unavailable(new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The scroll context could not be bound')); } });
  watch(owner.epoch, () => { if (active()) for (const listener of [...listeners]) listener(); }, { flush: 'sync' });
  watch(id, next => { if (next === initial) return; unbind?.(); unbind = undefined; unavailable(new MizarError('INVALID_ARGUMENT', 'scrollId is immutable; remount MzScroll with a new key')); });
  onHide(() => { shown = false; retire(); }); onShow(() => { shown = true; });
  onUnload(() => { shown = false; retire(); unbind?.(); unbind = undefined; });
  onUnmounted(() => { alive = false; retire(); unbind?.(); listeners.clear(); retires.clear(); });
}
