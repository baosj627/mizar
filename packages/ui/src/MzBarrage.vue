<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { barrageItems, displayNumber } from './feedback-display.ts';
import type { MzBarrageItem } from './feedback-display.ts';
import { uiMeasureId, useUiMeasurement } from './use-ui-measurement.ts';
import { useUiTicker } from './use-ui-ticker.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ modelValue?: MzBarrageItem[]; autoPlay?: boolean; rows?: number; top?: number; duration?: number; delay?: number; color?: string }>(), { modelValue: () => [], autoPlay: true, rows: 4, duration: 4000, delay: 300, color: '#ffffff' });
const designPx = useDesignPx();
const emit = defineEmits<{ 'update:modelValue': [value: MzBarrageItem[]]; finish: [item: MzBarrageItem]; unavailable: [error: unknown] }>();
const rootId = uiMeasureId('barrage'); const items = computed(() => barrageItems(props.modelValue)); const playing = ref(props.autoPlay), clock = ref(0), viewport = ref({ width: 0, height: 0 });
const widths = ref<Record<string, number>>({}), starts = new Map<string | number, number>(), nodes = new Map<string | number, string>(), completedIds = new Set<string | number>();
function id(item: MzBarrageItem) { if (!nodes.has(item.id)) nodes.set(item.id, uiMeasureId('barrage-item')); return nodes.get(item.id)!; }
watch(items, values => { const existing = new Set(values.map(item => item.id)); for (const key of starts.keys()) if (!existing.has(key)) { starts.delete(key); nodes.delete(key); completedIds.delete(key); } values.forEach((item, index) => { if (!starts.has(item.id)) starts.set(item.id, clock.value + index * displayNumber(props.delay, 300, 0, 60000)); id(item); }); }, { immediate: true });
const measurement = useUiMeasurement({ enabled: () => items.value.length > 0, ids: () => [rootId, ...items.value.map(id)], ancestorId: rootId, onMeasure([root, ...rects]) { if (!root || root.width <= 0 || root.height <= 0) return; viewport.value = { width: root.width, height: root.height }; widths.value = Object.fromEntries(items.value.map((item, index) => [id(item), rects[index]?.width ?? 0])); }, onUnavailable(error) { viewport.value = { width: 0, height: 0 }; emit('unavailable', error); } });
watch(items, measurement.invalidate); watch(() => props.autoPlay, value => { playing.value = value; });
function itemStyle(item: MzBarrageItem, index: number) { const width = widths.value[id(item)] ?? 0, progress = Math.max(0, Math.min(1, (clock.value - (starts.get(item.id) ?? clock.value)) / displayNumber(props.duration, 4000, 100, 3600000))); const rows = Math.trunc(displayNumber(props.rows, 4, 1, 20)), top = props.top === undefined ? designPx(10) : displayNumber(props.top, 10, 0, 1000); return { left: '0px', top: Math.min(Math.max(0, viewport.value.height - designPx(24)), top + index % rows * designPx(28)) + 'px', transform: `translateX(${viewport.value.width - progress * (viewport.value.width + width)}px)`, color: props.color, visibility: viewport.value.width > 0 && width > 0 && clock.value >= (starts.get(item.id) ?? 0) ? 'visible' : 'hidden' }; }
useUiTicker(() => { clock.value += 32; const duration = displayNumber(props.duration, 4000, 100, 3600000); const completed = items.value.filter(item => !completedIds.has(item.id) && clock.value - (starts.get(item.id) ?? clock.value) >= duration); if (completed.length) { const ids = new Set(completed.map(item => item.id)); for (const key of ids) completedIds.add(key); emit('update:modelValue', props.modelValue.filter(item => !ids.has(item.id))); for (const item of completed) emit('finish', item); } }, () => 32, () => playing.value && viewport.value.width > 0 && items.value.some(item => !completedIds.has(item.id)));
defineExpose({ play: () => { playing.value = true; }, pause: () => { playing.value = false; } });
</script>
<template><MzView :id="rootId" class="mz-barrage" :flatten="false" @layoutchange="measurement.invalidate"><slot /><MzText v-for="(item, index) in items" :id="id(item)" :key="item.id" class="mz-barrage__item" :style="itemStyle(item, index)" aria-hidden="true" :accessibility-element="false">{{ item.text }}</MzText></MzView></template>
<style lang="scss">.mz-barrage { position: relative; width: 100%; overflow: hidden; }.mz-barrage__item { position: absolute; width: max-content; flex-shrink: 0; white-space: nowrap; font-size: 28rpx; line-height: 48rpx; pointer-events: none; }</style>
