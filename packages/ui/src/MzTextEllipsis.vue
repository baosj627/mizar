<script setup lang="ts">
import { computed, nextTick, onHide, onShow, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, queryUiRects } from '@mizar/ui-platform';
import { uiMeasureId, uiRect, useUiMeasurement } from './use-ui-measurement.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
import { displayNumber } from './feedback-display.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ content?: string; rows?: number; expandText?: string; collapseText?: string; dots?: string; position?: 'start' | 'middle' | 'end'; fontSize?: number; lineHeight?: number }>(), { content: '', rows: 1, expandText: '', collapseText: '', dots: '…', position: 'end' });
const designPx = useDesignPx();
const fontSize = computed(() => props.fontSize === undefined ? designPx(14) : props.fontSize);
const lineHeight = computed(() => props.lineHeight === undefined ? designPx(24) : props.lineHeight);
const emit = defineEmits<{ 'click-action': [expanded: boolean]; change: [expanded: boolean]; unavailable: [error: unknown] }>();
const config = useUiConfig(), rootId = uiMeasureId('ellipsis'), fullId = uiMeasureId('ellipsis-full'), candidateId = uiMeasureId('ellipsis-candidate'); const expanded = ref(false), overflow = ref(false), fitted = ref(props.content), candidate = ref(''); let alive = true, shown = true, version = 0, width = 0, fullHeight = 0, cancelFit: (() => void) | undefined;
const line = computed(() => (props.lineHeight === undefined ? designPx(24) : displayNumber(props.lineHeight, 24, 12, 200)) * (config.value.fontScale ?? 1));
const maxHeight = computed(() => Math.trunc(displayNumber(props.rows, 1, 1, 100)) * line.value);
function clipped(length: number) { const chars = Array.from(props.content); if (props.position === 'start') return props.dots + (length ? chars.slice(-length).join('') : ''); if (props.position === 'middle') return chars.slice(0, Math.ceil(length / 2)).join('') + props.dots + chars.slice(chars.length - Math.floor(length / 2)).join(''); return chars.slice(0, length).join('') + props.dots; }
function retireFit() { version++; cancelFit?.(); cancelFit = undefined; }
async function fit() {
  retireFit(); const generation = version, callbacks = new Set<() => void>();
  const signal: ScrollQuerySignal = { cancelled: false, onCancel(callback) { callbacks.add(callback); if (signal.cancelled) callback(); return () => callbacks.delete(callback); } };
  const cancel = () => { signal.cancelled = true; for (const callback of [...callbacks]) callback(); callbacks.clear(); }; cancelFit = cancel;
  const current = () => alive && shown && generation === version && !signal.cancelled;
  if (!overflow.value) { fitted.value = props.content; cancel(); if (cancelFit === cancel) cancelFit = undefined; return; }
  let low = 0, high = Array.from(props.content).length, best = props.dots;
  try { while (low <= high && current()) { const mid = Math.floor((low + high) / 2); candidate.value = clipped(mid); await nextTick(); if (!current()) return; const boxes = await queryUiRects([candidateId], signal, rootId); if (!current()) return; const height = uiRect(boxes[0]).height; if (height <= maxHeight.value + .5) { best = candidate.value; low = mid + 1; } else high = mid - 1; } if (current()) fitted.value = best; }
  catch (error) { if (current()) emit('unavailable', error); }
  finally { cancel(); if (cancelFit === cancel) cancelFit = undefined; }
}
const measurement = useUiMeasurement({ enabled: () => shown && !!props.content, ids: () => [rootId, fullId], ancestorId: rootId, onMeasure([root, full]) { if (!root || !full || root.width <= 0) return; if (width === root.width && fullHeight === full.height) return; width = root.width; fullHeight = full.height; overflow.value = full.height > maxHeight.value + .5; void fit(); }, onUnavailable: error => emit('unavailable', error) });
watch(() => [props.content, props.rows, props.position, props.dots, fontSize.value, lineHeight.value, config.value.fontScale], () => { retireFit(); width = fullHeight = 0; fitted.value = props.content; expanded.value = false; measurement.invalidate(); });
function toggle(value = !expanded.value) { expanded.value = value; emit('change', value); }
function action() { toggle(); emit('click-action', expanded.value); }
onHide(() => { shown = false; retireFit(); }); onShow(() => { shown = true; width = 0; measurement.invalidate(); }); onUnmounted(() => { alive = false; retireFit(); });
defineExpose({ toggle, refresh: measurement.refresh });
</script>
<template><MzView :id="rootId" class="mz-text-ellipsis" :flatten="false" @layoutchange="measurement.invalidate"><MzText class="mz-text-ellipsis__text" :font-size="fontSize" :line-height="lineHeight" :style="{ color: config.theme.text, maxHeight: expanded ? undefined : maxHeight + 'px' }">{{ expanded ? content : fitted }}</MzText><MzText v-if="overflow && (expandText || collapseText || $slots.action)" class="mz-text-ellipsis__action" role="button" :aria-expanded="expanded ? 'true' : 'false'" :style="{ color: config.theme.primary }" @tap="action"><slot name="action" :expanded="expanded">{{ expanded ? collapseText : expandText }}</slot></MzText><MzText :id="fullId" class="mz-text-ellipsis__measure" :font-size="fontSize" :line-height="lineHeight" aria-hidden="true" :accessibility-element="false">{{ content }}</MzText><MzText :id="candidateId" class="mz-text-ellipsis__measure" :font-size="fontSize" :line-height="lineHeight" aria-hidden="true" :accessibility-element="false">{{ candidate }}</MzText></MzView></template>
<style lang="scss">.mz-text-ellipsis { position: relative; width: 100%; display: flex; flex-direction: column; }.mz-text-ellipsis__text { overflow: hidden; }.mz-text-ellipsis__action { font-size: 28rpx; line-height: 48rpx; min-height: 72rpx; padding-top: 12rpx; }.mz-text-ellipsis__measure { position: absolute; top: 0; left: 0; width: 100%; opacity: 0; pointer-events: none; }</style>
