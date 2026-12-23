<script setup lang="ts" generic="T">
import { computed, nextTick, onMounted, onHide, onShow, onUnload, onUnmounted, ref, shallowRef, usePageContext, watch } from '@mizar/vue';
import { MzText, MzView } from '@mizar/ui-platform';
import { MizarError } from '@mizar/core';
import { isScrollMeasurementStale, useScrollOwner } from './scroll-owner.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { createNaturalVirtualListMeasurements, virtualListLayout, virtualListRange } from './virtual-list.ts';
import type { MzVirtualListWindowProps, VirtualListScrollOptions, VirtualListSnapshot } from './virtual-list.ts';
import MzEstimatedVirtualList from './MzEstimatedVirtualList.vue';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzVirtualListWindowProps<T>>(), { itemKey: 'id', overscan: 3 });
defineSlots<{ default?(props: { item: T; index: number; height: number | undefined; measuring: boolean }): unknown; measuring?(props: { measured: number; total: number }): unknown }>();
const estimated = computed(() => props.itemHeight === 'auto' && props.estimatedItemHeight !== undefined);
const estimatedList = ref<{ scrollToIndex(index: number, options?: VirtualListScrollOptions): boolean; getLayout(): VirtualListSnapshot | undefined; rowOffset(index: number): { key: string | number; top: number; height: number } | undefined } | null>(null);
const emit = defineEmits<{ unavailable: [error: MizarError]; rangeChange: [range: { start: number; end: number; total: number }] }>();
const owner = useScrollOwner(), rootId = uiMeasureId('virtual-list'), start = ref(0), end = ref(0), totalHeight = ref(0), keys = ref<(string | number)[]>([]);
type ProbeRow = { item: T; index: number; key: string | number; id: string };
const probes = shallowRef<ProbeRow[]>([]), measuring = ref(false), measuredCount = ref(0), measurementCount = ref(0);
let scope: ReturnType<typeof usePageContext> | undefined; try { scope = usePageContext(); } catch {}
let alive = true, mounted = false, shown = scope?.visible ?? false, revision = 0, timer: ReturnType<typeof setTimeout> | undefined, running = false, dirty = false, cancel: (() => void) | undefined, lastError = '', layoutCache: ReturnType<typeof virtualListLayout> | undefined;
let natural: ReturnType<typeof createNaturalVirtualListMeasurements> | undefined;
let cachedGeometry: { origin: number; viewportHeight: number } | undefined, epochTop = owner?.top.value ?? 0;
let requestedTop: number | undefined;
const rowId = (index: number) => rootId + '-row-' + index;
const rows = computed(() => { const from = start.value, to = end.value, currentKeys = keys.value, layout = layoutCache; return Array.isArray(props.items) && layout ? props.items.slice(from, to).map((item, offset) => { const index = from + offset; return { item, index, key: currentKeys[index]!, id: rowId(index), top: layout.offsets ? layout.offsets[index]! : index * layout.height!, height: layout.heights ? layout.heights[index]! : layout.height! }; }) : []; });
function active() { return !estimated.value && alive && mounted && shown && !!scope?.visible && !scope.unloaded; }
function schedule(delay = 500) { if (timer !== undefined) clearTimeout(timer); timer = undefined; if (active()) timer = setTimeout(() => { timer = undefined; void measure(); }, delay); }
function unavailable(error: unknown) { start.value = end.value = 0; const safe = new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The virtual list could not measure its actual row layout'); if (safe.code === 'INVALID_ARGUMENT') { totalHeight.value = 0; keys.value = []; } if (safe.code !== lastError) { lastError = safe.code; emit('unavailable', safe); } }
function resetNatural() { natural = undefined; layoutCache = undefined; start.value = end.value = totalHeight.value = measuredCount.value = 0; keys.value = []; probes.value = []; }
function updateVisibleRange() {
  if (!active() || !owner || !layoutCache || !cachedGeometry) return false;
  try {
    const range = virtualListRange(layoutCache, cachedGeometry.origin - (requestedTop ?? owner.top.value), 0, cachedGeometry.viewportHeight);
    const changed = range.start !== start.value || range.end !== end.value;
    start.value = range.start; end.value = range.end;
    if (changed) emit('rangeChange', { start: range.start, end: range.end, total: layoutCache.count });
    return changed;
  } catch (error) { unavailable(error); return false; }
}
function yieldBatch(signal: ScrollQuerySignal) {
  return new Promise<void>(resolve => {
    let done = false, stop = () => {};
    const finish = () => { if (done) return; done = true; clearTimeout(timer); stop(); resolve(); };
    const timer = setTimeout(finish, 16);
    stop = signal.onCancel(finish); if (signal.cancelled) finish();
  });
}
async function measure() {
  if (!active()) return; if (running) { dirty = true; return; } running = true; const version = revision;
  const listeners = new Set<() => void>(), signal: ScrollQuerySignal = { cancelled: false, onCancel(listener) { listeners.add(listener); if (signal.cancelled) listener(); return () => listeners.delete(listener); } };
  const cancelThis = () => { signal.cancelled = true; for (const listener of [...listeners]) listener(); listeners.clear(); }; cancel = cancelThis;
  try { if (!owner) throw new MizarError('UNSUPPORTED', 'MzVirtualList requires the existing page scroll owner');
    const current = () => active() && version === revision && !signal.cancelled;
    if (props.itemHeight === 'auto' && !layoutCache) {
      natural ??= createNaturalVirtualListMeasurements(props.items, props.itemKey, props.overscan);
      const capture = natural; measuring.value = !capture.complete(); measurementCount.value = capture.count;
      while (!capture.complete()) {
        const batch = capture.nextBatch(); probes.value = props.items.slice(batch.start, batch.end).map((item, offset) => { const index = batch.start + offset; return { item, index, key: capture.keys[index]!, id: rowId(index) }; });
        if (!capture.complete()) await yieldBatch(signal); if (!current()) return;
        const actual = await owner.measure([rootId, ...probes.value.map(row => row.id)], signal); if (!current()) return;
        const rect = actual.rects?.get(rootId);
        if (!rect || rect.width <= 0) throw new MizarError('UNSUPPORTED', 'Natural row width is unavailable');
        if (capture.width !== null && Math.abs(rect.width - capture.width) > 1) { resetNatural(); dirty = true; return; }
        const heights = probes.value.map(row => { const content = actual.rects?.get(row.id); if (!content || Math.abs(content.width - rect.width) > 1) throw new MizarError('UNSUPPORTED', 'A natural row has no matching current-width geometry'); return content.height; });
        capture.record(batch.start, rect.width, heights); measuredCount.value = capture.measuredCount;
        // Yield between bounded native render/query batches, including for
        // large lists. Never render all unknown rows or invent their height.
        await nextTick(); if (!current()) return;
      }
      layoutCache = capture.layout(); probes.value = []; measuring.value = false;
    }
    const layout = layoutCache ??= virtualListLayout(props.items, props.itemHeight as number | readonly number[], props.itemKey, props.overscan); keys.value = layout.keys; totalHeight.value = layout.totalHeight;
    for (let attempt = 0; attempt < 3; attempt++) { await nextTick(); if (!active() || version !== revision || signal.cancelled) return;
      try { const naturalRows = props.itemHeight === 'auto' ? rows.value : []; const current = await owner.measure([rootId, ...naturalRows.map(row => row.id)], signal); if (!active() || version !== revision || signal.cancelled) return; const rect = current.rects?.get(rootId); if (!rect) throw new MizarError('UNSUPPORTED', 'The virtual list origin is unknown');
        if (natural && (Math.abs(rect.width - (natural.width ?? rect.width)) > 1 || naturalRows.some(row => { const content = current.rects?.get(row.id); if (!content) throw new MizarError('UNSUPPORTED', 'Visible natural row geometry is unavailable'); return Math.abs(content.height - row.height) > 1; }))) { resetNatural(); dirty = true; return; }
        // The rendered root must actually match the declared row-size sum.
        if (Math.abs(rect.height - layout.totalHeight) > 1) throw new MizarError('UNSUPPORTED', 'The renderer did not apply the explicit-height list contract');
        cachedGeometry = { origin: rect.top - current.viewport.top + current.scrollTop, viewportHeight: current.viewport.height };
        requestedTop = undefined;
        updateVisibleRange(); lastError = ''; break;
      } catch (error) { if (!isScrollMeasurementStale(error) || attempt === 2) throw error; }
    }
  } catch (error) { if (active() && version === revision && !signal.cancelled) unavailable(error); }
  finally { probes.value = []; measuring.value = false; running = false; listeners.clear(); if (cancel === cancelThis) cancel = undefined; if (dirty) { dirty = false; schedule(16); } else if (props.itemHeight === 'auto' || lastError) schedule(); }
}
function invalidate() { revision++; cancel?.(); schedule(16); }
function layoutChanged() { if (running) dirty = true; else schedule(16); }
function metadataChanged() {
  // 显式高度已包含完整布局：追加、重排和行高变化都必须原子替换。
  // 先归零再异步测量会让微信把原生位置钳回顶部，恢复高度也无法恢复手势。
  if (!estimated.value && props.itemHeight !== 'auto') {
    try {
      const next = virtualListLayout(props.items, props.itemHeight, props.itemKey, props.overscan), previous = layoutCache;
      const stablePrefix = !!cachedGeometry && !!previous && next.count >= previous.count && previous.keys.every((key, index) => key === next.keys[index] && (previous.heights?.[index] ?? previous.height) === (next.heights?.[index] ?? next.height));
      natural = undefined; layoutCache = next; keys.value = next.keys; totalHeight.value = next.totalHeight;
      updateVisibleRange();
      if (!stablePrefix) invalidate();
      return;
    } catch { /* 统一由原校验路径报告无效 key/高度，不继续显示旧数据。 */ }
  }
  resetNatural(); invalidate();
}
// Validate bounded key metadata only when rows change, not on every scroll tick.
watch(() => {
  if (estimated.value) return ['estimated'];
  const itemKeys = Array.isArray(props.items) ? props.items.map(item => {
    const descriptor = item && typeof item === 'object' ? Object.getOwnPropertyDescriptor(item, props.itemKey) : undefined;
    return descriptor && 'value' in descriptor ? (item as Record<string, unknown>)[props.itemKey] : undefined;
  }) : undefined;
  return [props.items, itemKeys, Array.isArray(props.itemHeight) ? props.itemHeight.slice() : props.itemHeight, props.itemKey, props.overscan, props.measurementKey];
}, metadataChanged);
// 旧的完整自然测高保留深度失效；固定/显式高度和增量模式不扫描业务字段。
watch(() => !estimated.value && props.itemHeight === 'auto' ? props.items : null, items => { if (items !== null) { resetNatural(); invalidate(); } }, { deep: true });
if (owner) {
  watch(owner.top, () => { requestedTop = undefined; if (updateVisibleRange() && props.itemHeight === 'auto') schedule(16); }, { flush: 'sync' });
  watch(owner.epoch, () => { const scrolled = owner.top.value !== epochTop; epochTop = owner.top.value; if (!scrolled || !cachedGeometry) invalidate(); }, { flush: 'sync' });
}
function stop() { revision++; cancel?.(); probes.value = []; measuring.value = false; requestedTop = undefined; if (timer !== undefined) clearTimeout(timer); timer = undefined; }
function getLayout(): VirtualListSnapshot | undefined { return estimated.value ? estimatedList.value?.getLayout() : layoutCache && cachedGeometry ? { count: layoutCache.count, totalHeight: layoutCache.totalHeight, start: start.value, end: end.value, ...cachedGeometry } : undefined; }
function rowOffset(index: number) {
  if (estimated.value) return estimatedList.value?.rowOffset(index);
  return layoutCache && Number.isInteger(index) && index >= 0 && index < layoutCache.count ? { key: layoutCache.keys[index]!, top: layoutCache.offsets?.[index] ?? index * layoutCache.height!, height: layoutCache.heights?.[index] ?? layoutCache.height! } : undefined;
}
function scrollToIndex(index: number, options: VirtualListScrollOptions = {}) {
  if (estimated.value) return estimatedList.value?.scrollToIndex(index, options) ?? false;
  if (!active() || !layoutCache || !cachedGeometry || !owner || !Number.isInteger(index) || index < 0 || index >= layoutCache.count || !Number.isFinite(options.offset ?? 0)) return false;
  const top = Math.max(0, cachedGeometry.origin + (layoutCache.offsets?.[index] ?? index * layoutCache.height!) + (options.alignTo === 'bottom' ? (layoutCache.heights?.[index] ?? layoutCache.height!) - cachedGeometry.viewportHeight : 0) + (options.offset ?? 0));
  if (!owner.scrollTo({ top, animated: !!options.animated })) return false;
  if (!options.animated) { requestedTop = top; updateVisibleRange(); }
  return true;
}
defineExpose({ scrollToIndex, getLayout, rowOffset });
onMounted(() => { mounted = true; if (!owner || !scope) unavailable(new MizarError('UNSUPPORTED', 'Virtual rows require a real page and existing scroll owner')); else schedule(16); }); onHide(() => { shown = false; stop(); }); onShow(() => { shown = true; invalidate(); }); onUnload(() => { alive = false; stop(); }); onUnmounted(() => { alive = false; stop(); });
</script>
<template>
  <MzEstimatedVirtualList v-if="estimated" ref="estimatedList" v-bind="{ ...$attrs, ...props }" @range-change="emit('rangeChange', $event)" @unavailable="emit('unavailable', $event)"><template #default="slotProps"><slot :item="slotProps.item as T" :index="slotProps.index" :height="slotProps.height" :measuring="slotProps.measuring" /></template></MzEstimatedVirtualList>
  <MzView v-else v-bind="$attrs" :id="rootId" :flatten="false" class="mz-virtual-list" :style="{ height: itemHeight === 'auto' && !totalHeight ? undefined : totalHeight + 'px' }" @layoutchange="layoutChanged"><MzView v-if="measuring" class="mz-virtual-list__measuring" aria-busy="true"><slot name="measuring" :measured="measuredCount" :total="measurementCount"><MzText>正在计算列表布局…</MzText></slot></MzView><MzView v-if="probes.length" class="mz-virtual-list__probes" aria-hidden="true" :accessibility-hidden="true"><MzView v-for="row in probes" :key="row.key" :id="row.id" :flatten="false" class="mz-virtual-list__natural"><slot :item="row.item" :index="row.index" :height="undefined" :measuring="true" /></MzView></MzView><MzView v-for="row in rows" :key="row.key" class="mz-virtual-list__row" :style="{ top: row.top + 'px', height: row.height + 'px' }"><MzView v-if="itemHeight === 'auto'" :id="row.id" :flatten="false" class="mz-virtual-list__natural"><slot :item="row.item" :index="row.index" :height="row.height" :measuring="false" /></MzView><slot v-else :item="row.item" :index="row.index" :height="row.height" :measuring="false" /></MzView></MzView>
</template>
<style lang="scss">.mz-virtual-list { position: relative; width: 100%; flex-shrink: 0; }.mz-virtual-list__row { position: absolute; left: 0; width: 100%; overflow: hidden; flex-shrink: 0; }.mz-virtual-list__natural { width: 100%; display: flex; flex-direction: column; flex-shrink: 0; }.mz-virtual-list__probes { position: absolute; left: 0; top: 0; width: 100%; display: flex; flex-direction: column; opacity: 0; pointer-events: none; }.mz-virtual-list__measuring { min-height: 64rpx; display: flex; align-items: center; justify-content: center; }</style>
