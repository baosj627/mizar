<script setup lang="ts">
import { computed, nextTick, onHide, onMounted, onShow, onUnload, onUnmounted, ref, usePageContext, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { MizarError } from '@mizar/core';
import { createEstimatedVirtualListMeasurements } from './virtual-list.ts';
import type { MzVirtualListWindowProps, VirtualListScrollOptions, VirtualListSnapshot } from './virtual-list.ts';
import { isScrollMeasurementStale, useScrollOwner } from './scroll-owner.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { registerVirtualListAnchor } from './virtual-list-anchor.ts';

/** MzVirtualList 的增量自然测高实现，不增加第二个滚动容器或公开组件入口。 */
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzVirtualListWindowProps>(), { itemKey: 'id', overscan: 3 });
const emit = defineEmits<{ unavailable: [error: MizarError]; rangeChange: [range: { start: number; end: number; total: number }] }>();
const owner = useScrollOwner(), rootId = uiMeasureId('virtual-list');
const start = ref(0), end = ref(0), totalHeight = ref(0), layoutRevision = ref(0);
let page: ReturnType<typeof usePageContext> | undefined; try { page = usePageContext(); } catch {}
let layout: ReturnType<typeof createEstimatedVirtualListMeasurements> | undefined;
let geometry: { origin: number; left: number; width: number; height: number; viewportHeight: number } | undefined;
let mounted = false, alive = true, shown = page?.visible ?? false, revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined, running = false, dirty = false, cancel: (() => void) | undefined, lastError = '';
let pendingTop: number | undefined, epochTop = owner?.top.value ?? 0;
let pendingMeasurementReset = false;
const ids = new Map<string | number, string>();
function rowId(key: string | number) { let value = ids.get(key); if (!value) { value = uiMeasureId('virtual-row'); ids.set(key, value); } return value; }
const rows = computed(() => {
  layoutRevision.value;
  if (!layout) return [];
  return props.items.slice(start.value, end.value).map((item, offset) => {
    const index = start.value + offset, row = layout!.row(index);
    return { ...row, item, index, id: rowId(row.key) };
  });
});
// 仅首屏首行尚未完成初测时自然排版；已测窗口继续使用原逐行定位，保持拖动稳定性。
const initialNaturalFlow = computed(() => {
  layoutRevision.value;
  return start.value === 0 && !!layout?.count && !layout.measured(layout.keys[0]!);
});
const active = () => alive && mounted && shown && !!page?.visible && !page.unloaded;
const observedTop = () => pendingTop ?? owner?.top.value ?? 0;
const anchorOwner = owner ? registerVirtualListAnchor(owner, { active, top: observedTop, geometry: () => geometry }) : undefined;
function unavailable(error: unknown) {
  const safe = error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', 'The virtual list could not measure visible row layout');
  if (safe.code !== lastError) { lastError = safe.code; emit('unavailable', safe); }
}
function schedule(delay = 16) {
  if (!active() || owner?.scrolling?.value) return;
  if (running) { dirty = true; return; }
  if (timer !== undefined) return;
  timer = setTimeout(() => { timer = undefined; void measure(); }, delay);
}
function applyRange() {
  if (!layout) return;
  try {
    const range = geometry ? layout.range(observedTop() - geometry.origin, geometry.viewportHeight) : { start: 0, end: Math.min(layout.count, 12 + 2 * props.overscan) };
    const changed = range.start !== start.value || range.end !== end.value;
    start.value = range.start; end.value = range.end; totalHeight.value = layout.totalHeight;
    if (changed) {
      emit('rangeChange', { start: range.start, end: range.end, total: layout.count });
      // 已测过的窗口由滚动事件直接呈现；新行或真实 layoutchange 才需要桥查询。
      if (!geometry || layout.keys.slice(range.start, range.end).some(key => !layout!.measured(key))) schedule();
    }
  } catch (error) { unavailable(error); }
}
function anchor() { return geometry && layout ? layout.anchor(observedTop() - geometry.origin) : null; }
function restoreAnchor(saved: ReturnType<NonNullable<typeof layout>['anchor']>) {
  if (!geometry || !layout || !saved || !owner || owner.scrolling?.value) return;
  const top = layout.anchorTop(saved); if (top === null) return;
  const target = Math.max(0, geometry.origin + top);
  if (Math.abs(target - observedTop()) < .5) return;
  const version = revision;
  anchorOwner?.correct(observedTop(), () => {
    if (!active() || version !== revision || !layout || !geometry || owner.scrolling?.value) return;
    const corrected = layout.anchorTop(saved); if (corrected === null) return;
    const currentTarget = Math.max(0, geometry.origin + corrected);
    if (Math.abs(currentTarget - observedTop()) >= .5 && owner.scrollTo({ top: currentTarget, animated: false })) { pendingTop = currentTarget; applyRange(); }
  });
}
let initialAnchorReset = false;
function reconcile(reset = false) {
  revision++; cancel?.();
  try {
    // 首批数据之前的页脚不是可恢复的阅读位置。后续测高和历史前插仍按真实行保位。
    const saved = props.resetInitialAnchor && !initialAnchorReset ? null : anchor();
    if (props.resetInitialAnchor) initialAnchorReset = true;
    if (layout) layout.reconcile(props.items, props.estimatedItemHeight!, props.itemKey, props.overscan, reset);
    else layout = createEstimatedVirtualListMeasurements(props.items, props.estimatedItemHeight!, props.itemKey, props.overscan);
    const keys = new Set(layout.keys); for (const key of ids.keys()) if (!keys.has(key)) ids.delete(key);
    layoutRevision.value++; restoreAnchor(saved); applyRange(); schedule(); lastError = '';
  } catch (error) { layout = undefined; layoutRevision.value++; start.value = end.value = totalHeight.value = 0; unavailable(error); }
}
function resetMeasurements() {
  if (owner?.scrolling?.value) { pendingMeasurementReset = true; return; }
  pendingMeasurementReset = false;
  // 到空闲时才读取最新数据和当前可见锚点，不保存手势开始前的旧位置。
  reconcile(true);
}
async function measure() {
  if (!active() || !layout || owner?.scrolling?.value) return;
  if (!owner) { unavailable(new MizarError('UNSUPPORTED', 'MzVirtualList requires an existing scroll owner')); return; }
  if (running) { dirty = true; return; }
  running = true; let retry = false; const version = revision, callbacks = new Set<() => void>();
  const signal: ScrollQuerySignal = { cancelled: false, onCancel(callback) { callbacks.add(callback); if (signal.cancelled) callback(); return () => callbacks.delete(callback); } };
  const cancelThis = () => { signal.cancelled = true; for (const callback of [...callbacks]) callback(); callbacks.clear(); }; cancel = cancelThis;
  const current = () => active() && version === revision && !signal.cancelled;
  try {
    await nextTick(); if (!current() || owner.scrolling?.value) return;
    const snapshot = rows.value;
    const actual = await owner.measure([rootId, ...snapshot.map(row => row.id)], signal); if (!current() || owner.scrolling?.value) return;
    const root = actual.rects?.get(rootId);
    if (!root || root.width <= 0 || actual.viewport.height <= 0) throw new MizarError('UNSUPPORTED', 'Visible virtual-list geometry is unavailable');
    if (Math.abs(root.height - layout.totalHeight) > 1) throw new MizarError('UNSUPPORTED', 'The renderer did not apply the virtual-list height');
    // 坐标仅在真实量测后缓存；滚动期间由 owner.top 同步换算，不逐帧跨桥查询。
    const previousWidth = geometry?.width;
    geometry = { origin: root.top - actual.viewport.top + actual.scrollTop, left: root.left, width: root.width, height: root.height, viewportHeight: actual.viewport.height };
    pendingTop = undefined;
    const saved = anchor();
    if (previousWidth !== undefined && Math.abs(previousWidth - root.width) > 1) layout.reconcile(props.items, props.estimatedItemHeight!, props.itemKey, props.overscan, true);
    const heights = snapshot.map(row => {
      const value = actual.rects?.get(row.id);
      if (!value || Math.abs(value.width - root.width) > 1) throw new MizarError('UNSUPPORTED', 'Visible row width does not match the current list');
      return { key: row.key, height: value.height };
    });
    const initialMeasurement = initialNaturalFlow.value;
    const changed = layout.record(heights);
    // 即使实测恰好等于估值，也必须结束首屏自然流；只更新样式，不重建行与图片。
    if (changed || initialMeasurement || previousWidth !== undefined && Math.abs(previousWidth - root.width) > 1) { layoutRevision.value++; restoreAnchor(saved); }
    anchorOwner?.refresh(); applyRange(); lastError = '';
  } catch (error) {
    if (current()) { if (isScrollMeasurementStale(error)) dirty = true; else { unavailable(error); retry = true; } }
  } finally {
    callbacks.clear(); running = false; if (cancel === cancelThis) cancel = undefined;
    if (dirty) { dirty = false; schedule(); }
    else if (retry) schedule(500);
  }
}
function layoutChanged() { schedule(); }
function stop() { revision++; cancel?.(); if (timer !== undefined) clearTimeout(timer); timer = undefined; dirty = false; pendingTop = undefined; anchorOwner?.refresh(); }
function getLayout(): VirtualListSnapshot | undefined { return layout && geometry ? { count: layout.count, totalHeight: layout.totalHeight, start: start.value, end: end.value, origin: geometry.origin, viewportHeight: geometry.viewportHeight } : undefined; }
function rowOffset(index: number) { return layout && Number.isInteger(index) && index >= 0 && index < layout.count ? layout.row(index) : undefined; }
function scrollToIndex(index: number, options: VirtualListScrollOptions = {}) {
  if (!active() || !layout || !geometry || !owner || !Number.isInteger(index) || index < 0 || index >= layout.count || !Number.isFinite(options.offset ?? 0)) return false;
  const row = layout.row(index), top = Math.max(0, geometry.origin + row.top + (options.alignTo === 'bottom' ? row.height - geometry.viewportHeight : 0) + (options.offset ?? 0));
  if (!owner.scrollTo({ top, animated: !!options.animated })) return false;
  if (!options.animated) { pendingTop = top; applyRange(); }
  return true;
}
defineExpose({ scrollToIndex, getLayout, rowOffset });
// 不深度监听业务行。翻页保留已有 key 的尺寸；行内容变化由可见行 layoutchange 或 measurementKey 标记。
watch(() => {
  const keys = Array.isArray(props.items) ? props.items.map(item => {
    const descriptor = item && typeof item === 'object' ? Object.getOwnPropertyDescriptor(item, props.itemKey) : undefined;
    return descriptor && 'value' in descriptor ? (item as Record<string, unknown>)[props.itemKey] : undefined;
  }) : undefined;
  return [props.items, keys, props.itemKey, props.overscan, props.estimatedItemHeight];
}, () => reconcile());
watch(() => props.measurementKey, resetMeasurements);
if (owner) {
  if (owner.scrolling) watch(owner.scrolling, busy => {
    if (busy) {
      // 不在微信拖动/惯性期间改真实行高和位置：一起丢弃旧查询及旧锚点，停止时量当前窗口。
      revision++; cancel?.(); dirty = false;
      if (timer !== undefined) clearTimeout(timer); timer = undefined;
    } else if (active()) { if (pendingMeasurementReset) resetMeasurements(); else schedule(); }
  }, { flush: 'sync' });
  watch(owner.top, () => { pendingTop = undefined; if (active()) applyRange(); }, { flush: 'sync' });
  watch(owner.epoch, () => {
    const top = owner.top.value, scrolled = top !== epochTop; epochTop = top;
    if (!active()) return;
    if (!scrolled) schedule();
  }, { flush: 'sync' });
}
reconcile();
onMounted(() => { mounted = true; if (!owner || !page) unavailable(new MizarError('UNSUPPORTED', 'Virtual rows require a real page and scroll owner')); else schedule(); });
onHide(() => { shown = false; stop(); }); onShow(() => { shown = true; if (pendingMeasurementReset) resetMeasurements(); else { applyRange(); schedule(); } });
onUnload(() => { alive = false; stop(); anchorOwner?.dispose(); }); onUnmounted(() => { alive = false; stop(); ids.clear(); anchorOwner?.dispose(); });
</script>

<template>
  <MzView v-bind="$attrs" :id="rootId" :flatten="false" class="mz-virtual-list mz-virtual-list--estimated" :style="{ height: totalHeight + 'px' }" @layoutchange="layoutChanged">
    <!-- 首次量测前自然撑开首屏；量测后同一批节点恢复原定位，不扩大到滚动中的动态排版。 -->
    <MzView class="mz-virtual-list__estimated-window" :style="{ top: '0px' }">
      <MzView v-for="row in rows" :key="row.key" class="mz-virtual-list__estimated-row" :style="initialNaturalFlow ? undefined : { position: 'absolute', left: '0px', top: row.top + 'px' }">
        <MzView :id="row.id" :flatten="false" class="mz-virtual-list__natural" @layoutchange="layoutChanged"><slot :item="row.item" :index="row.index" :height="row.height" :measuring="false" /></MzView>
      </MzView>
    </MzView>
  </MzView>
</template>

<style lang="scss">
.mz-virtual-list--estimated { position: relative; width: 100%; flex-shrink: 0; overflow: visible; }
.mz-virtual-list__estimated-window { position: absolute; left: 0; width: 100%; display: flex; flex-direction: column; flex-shrink: 0; }
.mz-virtual-list__estimated-row { width: 100%; display: flex; flex-direction: column; flex-shrink: 0; }
.mz-virtual-list__natural { width: 100%; display: flex; flex-direction: column; flex-shrink: 0; }
</style>
