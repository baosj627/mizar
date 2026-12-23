<script setup lang="ts">
import { computed, onMounted, ref, watch } from '@mizar/vue';
import { MzText } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { durationMs, finiteCount, interpolateCount } from './timing.ts';
import { useUiTicker } from './use-ui-ticker.ts';
const props = withDefaults(defineProps<{ startValue?: number; endValue?: number; duration?: number; decimals?: number; prefix?: string; suffix?: string; autoplay?: boolean }>(), { startValue: 0, endValue: 0, duration: 1000, decimals: 0, prefix: '', suffix: '', autoplay: true });
const emit = defineEmits<{ change: [value: number]; finish: [] }>();
const value = ref(finiteCount(props.startValue)); const running = ref(false);
const decimals = computed(() => boundedInteger(props.decimals, 0, 0, 10));
const text = computed(() => props.prefix + value.value.toFixed(decimals.value) + props.suffix);
let startedAt = 0; let elapsed = 0; let finished = false;
function update() {
  if (!running.value) return;
  elapsed = Math.max(0, Date.now() - startedAt);
  value.value = interpolateCount(props.startValue, props.endValue, elapsed, props.duration);
  emit('change', Number(value.value.toFixed(decimals.value)));
  if (elapsed >= durationMs(props.duration)) { running.value = false; if (!finished) { finished = true; emit('finish'); } }
}
function start() { if (running.value || finished) return; startedAt = Date.now() - elapsed; running.value = true; update(); }
function pause() { update(); running.value = false; }
function reset() { running.value = false; finished = false; elapsed = 0; value.value = finiteCount(props.startValue); if (props.autoplay) start(); }
watch(() => [props.startValue, props.endValue, props.duration, props.decimals], reset);
watch(() => props.autoplay, value => { if (value) start(); else pause(); });
useUiTicker(update, () => 32, () => running.value, update);
onMounted(() => { if (props.autoplay) start(); });
defineExpose({ start, pause, reset });
</script>
<template><MzText class="mz-count-to" :aria-label="text"><slot :value="value" :text="text">{{ text }}</slot></MzText></template>
<style lang="scss">@use './theme' as theme;.mz-count-to { color: theme.$color-primary; font-size: 48rpx; line-height: 68rpx; font-weight: 700; }</style>
