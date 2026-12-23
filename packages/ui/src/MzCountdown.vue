<script setup lang="ts">
import { computed, onMounted, ref, watch } from '@mizar/vue';
import { MzText } from '@mizar/ui-platform';
import { countdownParts, durationMs, formatCountdown } from './timing.ts';
import type { MzCountdownParts } from './timing.ts';
import { useUiTicker } from './use-ui-ticker.ts';
const props = withDefaults(defineProps<{ time?: number; autoStart?: boolean; format?: string }>(), { time: 0, autoStart: true, format: 'HH:mm:ss' });
const emit = defineEmits<{ change: [value: MzCountdownParts]; finish: [] }>();
const remaining = ref(durationMs(props.time)); const running = ref(false);
const parts = computed(() => countdownParts(remaining.value));
const text = computed(() => formatCountdown(remaining.value, props.format));
let deadline = 0; let finished = false;
function finish() { running.value = false; if (!finished) { finished = true; emit('finish'); } }
function update() { if (!running.value) return; remaining.value = Math.max(0, deadline - Date.now()); emit('change', countdownParts(remaining.value)); if (!remaining.value) finish(); }
function start() {
  if (running.value || finished) return;
  if (!remaining.value) { emit('change', countdownParts(0)); finish(); return; }
  deadline = Date.now() + remaining.value; running.value = true; emit('change', countdownParts(remaining.value));
}
function pause() { update(); running.value = false; }
function reset() { running.value = false; finished = false; remaining.value = durationMs(props.time); emit('change', countdownParts(remaining.value)); if (props.autoStart) start(); }
watch(() => props.time, reset);
watch(() => props.autoStart, value => { if (value) start(); else pause(); });
useUiTicker(update, () => props.format.includes('SSS') ? 50 : 250, () => running.value, update);
onMounted(() => { if (props.autoStart) start(); });
defineExpose({ start, pause, reset });
</script>
<template><MzText class="mz-countdown" role="timer" :aria-label="text"><slot v-bind="parts">{{ text }}</slot></MzText></template>
<style lang="scss">@use './theme' as theme;.mz-countdown { color: theme.$color-text; font-size: 32rpx; line-height: 52rpx; font-weight: 600; }</style>
