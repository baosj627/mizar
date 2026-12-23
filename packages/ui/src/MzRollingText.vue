<script setup lang="ts">
import { computed, onHide, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { displayNumber } from './feedback-display.ts';
import { useUiTicker } from './use-ui-ticker.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ startNum?: number; targetNum?: number; textList?: string[]; duration?: number; direction?: 'up' | 'down'; autoStart?: boolean; stopOrder?: 'ltr' | 'rtl'; height?: number }>(), { startNum: 0, targetNum: 0, textList: () => [], duration: 2, direction: 'down', autoStart: true, stopOrder: 'ltr' });
const designPx = useDesignPx();
const emit = defineEmits<{ finish: [] }>(); const config = useUiConfig(), elapsed = ref(0), playing = ref(props.autoStart), animating = ref(false); let startedAt = 0;
const custom = computed(() => props.textList.length >= 2 && props.textList.every(value => typeof value === 'string' && value.length === props.textList[0]!.length) ? props.textList.slice(0, 100) : []);
const startDigits = computed(() => String(Math.trunc(displayNumber(props.startNum, 0, 0, 999999999999))).padStart(String(Math.trunc(displayNumber(props.targetNum, 0, 0, 999999999999))).length, '0'));
const targetDigits = computed(() => String(Math.trunc(displayNumber(props.targetNum, 0, 0, 999999999999))).padStart(startDigits.value.length, '0'));
const columns = computed(() => { const length = custom.value.length ? custom.value[0]!.length : targetDigits.value.length; return Array.from({ length }, (_, index) => custom.value.length ? custom.value.map(value => value[index]!) : Array.from({ length: 21 + ((Number(targetDigits.value[index]) - Number(startDigits.value[index]) + 10) % 10) }, (_, step) => String((Number(startDigits.value[index]) + step) % 10))); });
const durationMs = computed(() => displayNumber(props.duration, 2, .05, 3600) * 1000); const digitHeight = computed(() => props.height === undefined ? designPx(40) : displayNumber(props.height, 40, 20, 100));
const totalMs = computed(() => durationMs.value + Math.max(0, columns.value.length - 1) * 150);
function delay(index: number) { return (props.stopOrder === 'rtl' ? columns.value.length - 1 - index : index) * 150; }
function offset(index: number, length: number) { const progress = Math.max(0, Math.min(1, (elapsed.value - delay(index)) / durationMs.value)); return (length - 1) * (1 - (1 - progress) ** 3); }
function style(index: number, length: number) {
  const step = animating.value ? length - 1 : offset(index, length), localElapsed = Math.max(0, elapsed.value - delay(index));
  return { transform: `translateY(${props.direction === 'up' ? -step * digitHeight.value : (step - (length - 1)) * digitHeight.value}px)`, transitionDuration: animating.value ? Math.max(0, durationMs.value - localElapsed) + 'ms' : '0ms', transitionDelay: animating.value ? Math.max(0, delay(index) - elapsed.value) + 'ms' : '0ms' };
}
function pause() { if (animating.value) elapsed.value = Math.min(totalMs.value, elapsed.value + Math.max(0, Date.now() - startedAt)); animating.value = false; }
function start() { if (playing.value) return; if (elapsed.value >= totalMs.value) elapsed.value = 0; animating.value = false; playing.value = true; }
function reset() { playing.value = false; animating.value = false; elapsed.value = 0; }
watch(() => [props.startNum, props.targetNum, props.textList, props.duration, props.direction, props.stopOrder], () => { reset(); if (props.autoStart) start(); }, { deep: true }); watch(() => props.autoStart, value => { if (value) start(); else { pause(); playing.value = false; } });
onHide(pause);
// Two scheduled commits per run: prepare -> destination -> completion. The
// renderer interpolates transform at its display refresh rate, not a 32ms Vue
// patch of every character. Hidden pages pause at their real elapsed position.
useUiTicker(() => { if (!animating.value) { startedAt = Date.now(); animating.value = true; } else { elapsed.value = totalMs.value; animating.value = false; playing.value = false; emit('finish'); } }, () => animating.value ? Math.max(16, totalMs.value - elapsed.value) : 16, () => playing.value && columns.value.length > 0);
defineExpose({ start, reset });
</script>
<template><MzView class="mz-rolling-text" role="text" :aria-label="custom.length ? custom[custom.length - 1] : targetDigits"><MzView v-for="(column, index) in columns" :key="index" class="mz-rolling-text__column" :style="{ height: digitHeight + 'px', backgroundColor: config.theme.primarySoft }" aria-hidden="true"><MzView class="mz-rolling-text__track" :style="style(index, column.length)"><MzText v-for="(character, step) in direction === 'up' ? column : [...column].reverse()" :key="step" class="mz-rolling-text__digit" :style="{ height: digitHeight + 'px', lineHeight: digitHeight + 'px', color: config.theme.primary }">{{ character }}</MzText></MzView></MzView></MzView></template>
<style lang="scss">.mz-rolling-text { display: flex; flex-direction: row; align-items: center; }.mz-rolling-text__column { width: 60rpx; margin-right: 8rpx; border-radius: 12rpx; overflow: hidden; }.mz-rolling-text__track { display: flex; flex-direction: column; transition-property: transform; transition-timing-function: cubic-bezier(.333333, 1, .666667, 1); }.mz-rolling-text__digit { font-size: 44rpx; font-weight: 600; width: 100%; text-align: center; flex-shrink: 0; }</style>
