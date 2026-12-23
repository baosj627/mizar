<script setup lang="ts">
import { computed, nextTick, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { measuredWaterfall, waterfallColumns, waterfallItems } from './waterfall.ts';
import type { MzWaterfallItem, MzWaterfallPosition } from './waterfall.ts';
import type { MzSelectionValue } from './selection.ts';
import { uiMeasureId, useUiMeasurement } from './use-ui-measurement.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ items?: MzWaterfallItem[]; columns?: number; gap?: number; heightMode?: 'explicit' | 'auto' }>(), { items: () => [], columns: 2, heightMode: 'explicit' });
const emit = defineEmits<{ layout: [value: { height: number; columns: number; items: MzWaterfallPosition[] }]; unavailable: [error: unknown] }>();
const spacing = computed(() => props.gap === undefined ? designPx(12) : boundedInteger(props.gap, 12, 0, 100));
const count = computed(() => boundedInteger(props.columns, 2, 1, 6));
const layout = computed(() => waterfallColumns(props.items, props.columns, spacing.value));
const entries = computed(() => waterfallItems(props.items));
const rootId = uiMeasureId('waterfall'); const nodeIds = new Map<MzSelectionValue, string>();
function itemId(key: MzSelectionValue) { let id = nodeIds.get(key); if (!id) { id = uiMeasureId('waterfall-item'); nodeIds.set(key, id); } return id; }
const columnWidth = ref(0); const ready = ref(false); const measured = ref<{ positions: MzWaterfallPosition[]; height: number }>({ positions: [], height: 0 });
const positions = computed(() => new Map(measured.value.positions.map(position => [position.key, position])));
let signature = '';
const measurement = useUiMeasurement({
  enabled: () => props.heightMode === 'auto',
  ids: () => [rootId, ...entries.value.map(entry => itemId(entry.item.key))],
  onMeasure([container, ...boxes]) {
    if (!container || container.width <= 0) { columnWidth.value = 0; ready.value = false; signature = ''; return; }
    const width = (container.width - spacing.value * (count.value - 1)) / count.value;
    if (width <= 0) throw new Error('Waterfall gaps exceed the available container width');
    // Width must be applied and committed before natural heights are accepted.
    if (Math.abs(width - columnWidth.value) > .5) { columnWidth.value = width; ready.value = false; signature = ''; measurement.invalidate(); return; }
    if (boxes.length !== entries.value.length || boxes.some(box => Math.abs(box.width - width) > .75)) { ready.value = false; return; }
    const next = measuredWaterfall(entries.value, boxes.map(box => box.height), width, count.value, spacing.value);
    const nextSignature = JSON.stringify(next);
    ready.value = true;
    if (nextSignature !== signature) { signature = nextSignature; measured.value = next; emit('layout', { height: next.height, columns: count.value, items: next.positions.map(position => ({ ...position })) }); }
  },
  onUnavailable: error => { ready.value = false; signature = ''; emit('unavailable', error); },
});
function itemStyle(key: MzSelectionValue) {
  const position = ready.value ? positions.value.get(key) : undefined;
  return { width: columnWidth.value > 0 ? columnWidth.value + 'px' : '100%', position: position ? 'absolute' as const : 'relative' as const, left: position ? position.left + 'px' : undefined, top: position ? position.top + 'px' : undefined, marginBottom: spacing.value + 'px' };
}
watch(() => [props.items, count.value, spacing.value, props.heightMode], () => {
  ready.value = false; signature = ''; const keys = new Set(entries.value.map(entry => entry.item.key));
  for (const key of nodeIds.keys()) if (!keys.has(key)) nodeIds.delete(key);
  measurement.invalidate();
}, { deep: true });
async function refresh() {
  if (props.heightMode !== 'auto') return true;
  if (!await measurement.refresh()) return false;
  if (!ready.value && columnWidth.value > 0) { await nextTick(); await measurement.refresh(); }
  return ready.value;
}
defineExpose({ refresh });
</script>
<template><MzView v-if="heightMode === 'auto'" :id="rootId" class="mz-waterfall mz-waterfall--auto" :flatten="false" :style="{ height: ready ? measured.height + 'px' : undefined }" @layoutchange="measurement.invalidate"><MzView v-for="entry in entries" :id="itemId(entry.item.key)" :key="entry.item.key" class="mz-waterfall__item mz-waterfall__item--auto" :flatten="false" :style="itemStyle(entry.item.key)" @layoutchange="measurement.invalidate"><slot name="item" :item="entry.item" :index="entry.index" :column="ready ? positions.get(entry.item.key)?.column : undefined"><MzText>{{ entry.item.key }}</MzText></slot></MzView></MzView><MzView v-else class="mz-waterfall"><MzView v-for="(column, columnIndex) in layout" :key="columnIndex" class="mz-waterfall__column" :style="{ marginRight: columnIndex < layout.length - 1 ? spacing + 'px' : '0px' }"><MzView v-for="entry in column" :key="entry.item.key" class="mz-waterfall__item" :style="{ height: entry.height + 'px', marginBottom: spacing + 'px' }"><slot name="item" :item="entry.item" :index="entry.index" :column="columnIndex"><MzText>{{ entry.item.key }}</MzText></slot></MzView></MzView></MzView></template>
<style lang="scss">.mz-waterfall { width: 100%; display: flex; flex-direction: row; align-items: flex-start; }.mz-waterfall__column { display: flex; flex-direction: column; flex: 1; min-width: 0; }.mz-waterfall__item { display: flex; flex-direction: column; width: 100%; overflow: hidden; box-sizing: border-box; flex-shrink: 0; }.mz-waterfall--auto { position: relative; flex-direction: column; flex-shrink: 0; }.mz-waterfall__item--auto { overflow: visible; }</style>
