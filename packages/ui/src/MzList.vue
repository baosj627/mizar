<script setup lang="ts">
import { computed, onHide, onShow, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzScroll } from '@mizar/ui-platform';
import { useUiMeasurement, uiMeasureId } from './use-ui-measurement.ts';
import { useUiConfig } from './ui-config.ts';
import { displayNumber } from './feedback-display.ts';
import MzLoading from './MzLoading.vue';
import { readScrollTop } from './scroll.ts';
const props = withDefaults(defineProps<{ modelValue?: boolean; loading?: boolean; finished?: boolean; error?: boolean; disabled?: boolean; offset?: number; immediateCheck?: boolean; loadingText?: string; finishedText?: string; errorText?: string; direction?: 'up' | 'down' }>(), { modelValue: false, loading: undefined, finished: false, error: false, disabled: false, offset: 100, immediateCheck: true, loadingText: '加载中…', finishedText: '没有更多了', errorText: '加载失败，点击重试', direction: 'down' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; 'update:loading': [value: boolean]; 'update:error': [value: boolean]; load: []; scroll: [event: unknown]; unavailable: [error: unknown] }>();
const config = useUiConfig(), rootId = uiMeasureId('list'), contentId = uiMeasureId('list-content'), shown = ref(true), requested = ref(false); let top = 0, checked = props.immediateCheck;
const busy = computed(() => props.loading ?? props.modelValue);
function request(retry = false) { if (!shown.value || busy.value || props.finished || props.disabled || requested.value || props.error && !retry) return; if (retry) emit('update:error', false); requested.value = true; emit('update:modelValue', true); emit('update:loading', true); emit('load'); }
const measurement = useUiMeasurement({ enabled: () => shown.value && checked && !props.disabled && !busy.value && !props.finished && !props.error && !requested.value, ids: () => [rootId, contentId], ancestorId: rootId,
  onMeasure([viewport, content]) { if (!viewport || !content || viewport.height <= 0 || viewport.width <= 0) return; const offset = displayNumber(props.offset, 100, 0, 10000); if (props.direction === 'up' ? top <= offset : content.top + content.height <= viewport.top + viewport.height + offset) request(); }, onUnavailable: error => emit('unavailable', error),
});
function scroll(event: unknown) { top = readScrollTop(event); checked = true; emit('scroll', event); measurement.invalidate(); }
watch(busy, (value, previous) => { if (!value && previous) { requested.value = false; measurement.invalidate(); } });
watch(() => [props.finished, props.error, props.disabled], () => { if (props.finished || props.error) requested.value = false; measurement.invalidate(); });
onHide(() => { shown.value = false; }); onShow(() => { shown.value = true; measurement.invalidate(); });
defineExpose({ check: () => { checked = true; return measurement.refresh(); } });
</script>
<template><MzScroll :id="rootId" class="mz-list" :initial-scroll-top="0" @scroll="scroll"><MzView :id="contentId" class="mz-list__content" :flatten="false" @layoutchange="measurement.invalidate"><slot /><MzView v-if="busy || finished || error" class="mz-list__status" :role="error ? 'button' : undefined" :aria-label="error ? errorText : undefined" @tap="error && request(true)"><slot v-if="error" name="error"><MzText class="mz-list__text" :style="{ color: config.theme.danger }">{{ errorText }}</MzText></slot><slot v-else-if="finished" name="finished"><MzText class="mz-list__text" :style="{ color: config.theme.textSecondary }">{{ finishedText }}</MzText></slot><slot v-else name="loading"><MzLoading type="dots" :size="18" :color="config.theme.textSecondary">{{ loadingText }}</MzLoading></slot></MzView></MzView></MzScroll></template>
<style lang="scss">.mz-list { width: 100%; height: 100%; flex: 1; min-height: 0; }.mz-list__content { display: flex; flex-direction: column; width: 100%; flex-shrink: 0; }.mz-list__status { display: flex; align-items: center; justify-content: center; min-height: 100rpx; padding: 20rpx; }.mz-list__text { font-size: 26rpx; line-height: 44rpx; }</style>
