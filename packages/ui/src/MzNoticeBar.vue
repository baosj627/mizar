<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed, onHide, onShow, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { useUiTicker } from './use-ui-ticker.ts';
import { noticeMarquee } from './notice-marquee.ts';
import { uiMeasureId, useUiMeasurement } from './use-ui-measurement.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ show?: boolean; text?: string; messages?: string[]; mode?: 'static' | 'vertical' | 'horizontal'; interval?: number; paused?: boolean; closable?: boolean; speed?: number; gap?: number }>(), { show: true, text: '', messages: () => [], mode: 'static', interval: 3000 });
const speed = computed(() => props.speed === undefined ? designPx(40) : props.speed), gap = computed(() => props.gap === undefined ? designPx(32) : props.gap);
const emit = defineEmits<{ 'update:show': [value: boolean]; select: [index: number]; change: [index: number]; close: []; measure: [value: { viewportWidth: number; textWidth: number; overflow: boolean }]; unavailable: [error: unknown] }>();
const messages = computed(() => props.messages.filter(message => typeof message === 'string' && message.trim()).length ? props.messages.filter(message => typeof message === 'string' && message.trim()) : props.text.trim() ? [props.text] : []);
const index = ref(0);
watch(messages, () => { index.value = 0; });
const viewportId = uiMeasureId('notice-viewport'); const textId = uiMeasureId('notice-text');
const viewportWidth = ref(0); const textWidth = ref(0); const cycle = ref(0); const shown = ref(true);
const marquee = computed(() => noticeMarquee(viewportWidth.value, textWidth.value, speed.value, gap.value));
const moving = computed(() => props.mode === 'horizontal' && marquee.value.duration > 0);
const trackStyle = computed(() => ({ width: moving.value ? 2 * marquee.value.stride + 'px' : 'max-content', animationName: moving.value ? 'mz-notice-marquee' : 'none', animationDuration: marquee.value.duration + 's', animationPlayState: props.paused || !shown.value ? 'paused' as const : 'running' as const }));
const segmentStyle = computed(() => moving.value ? { width: marquee.value.stride + 'px' } : {});
const measurement = useUiMeasurement({
  enabled: () => props.show && props.mode === 'horizontal' && !!messages.value.length && !props.paused,
  ids: () => [viewportId, textId],
  ancestorId: viewportId,
  onMeasure([viewport, text]) {
    if (!viewport || !text) return;
    if (Math.abs(viewport.width - viewportWidth.value) <= .5 && Math.abs(text.width - textWidth.value) <= .5) return;
    viewportWidth.value = viewport.width; textWidth.value = text.width; cycle.value++;
    emit('measure', { viewportWidth: viewport.width, textWidth: text.width, overflow: marquee.value.overflow });
  },
  onUnavailable: error => { viewportWidth.value = 0; textWidth.value = 0; emit('unavailable', error); },
});
watch(() => [messages.value[index.value], props.mode, gap.value, speed.value], () => { viewportWidth.value = 0; textWidth.value = 0; cycle.value++; measurement.invalidate(); });
onHide(() => { shown.value = false; }); onShow(() => { shown.value = true; });
useUiTicker(() => { index.value = (index.value + 1) % messages.value.length; emit('change', index.value); }, () => boundedInteger(props.interval, 3000, 1000, 3600000), () => props.show && props.mode === 'vertical' && !props.paused && messages.value.length > 1);
function close() { if (!props.show) return; emit('update:show', false); emit('close'); }
defineExpose({ refresh: measurement.refresh });
</script>
<template><MzView v-if="show && messages.length" class="mz-notice-bar"><MzView class="mz-notice-bar__content" role="button" :accessibility-label="messages[index]" :aria-label="messages[index]" @tap="emit('select', index)"><MzView v-if="mode === 'horizontal'" :id="viewportId" class="mz-notice-bar__viewport" :flatten="false" @layoutchange="measurement.invalidate"><MzView :key="cycle" class="mz-notice-bar__track" :style="trackStyle"><MzView class="mz-notice-bar__segment" :style="segmentStyle"><MzText :id="textId" class="mz-notice-bar__text mz-notice-bar__text--horizontal" :flatten="false">{{ messages[index] }}</MzText></MzView><MzView v-if="moving" class="mz-notice-bar__segment mz-notice-bar__duplicate" :style="segmentStyle" aria-hidden="true" :accessibility-hidden="true"><MzText class="mz-notice-bar__text mz-notice-bar__text--horizontal">{{ messages[index] }}</MzText></MzView></MzView></MzView><MzText v-else :key="index + ':' + messages[index]" class="mz-notice-bar__text" :class="{ 'mz-notice-bar__text--vertical': mode === 'vertical' }">{{ messages[index] }}</MzText></MzView><MzView v-if="closable" class="mz-notice-bar__close" role="button" accessibility-label="关闭通知" aria-label="关闭通知" @tap="close"><UiGlyph class="mz-notice-bar__close-text" name="close" /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-notice-bar { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; border-radius: 24rpx; background-color: theme.$color-primary-soft; }
.mz-notice-bar__content { flex: 1; min-width: 0; padding: 20rpx 24rpx; overflow: hidden; }
.mz-notice-bar__text { color: theme.$color-primary; font-size: 26rpx; line-height: 48rpx; }
.mz-notice-bar__text--vertical { animation: mz-notice-enter .22s ease-out; }
.mz-notice-bar__viewport { width: 100%; overflow: hidden; display: flex; flex-direction: row; }
.mz-notice-bar__track { display: flex; flex-direction: row; flex-shrink: 0; animation-timing-function: linear; animation-iteration-count: infinite; }
.mz-notice-bar__segment { display: flex; flex-direction: row; flex-shrink: 0; width: max-content; }
.mz-notice-bar__text--horizontal { white-space: nowrap; width: max-content; flex-shrink: 0; }
.mz-notice-bar__close { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; }
.mz-notice-bar__close-text { color: theme.$color-primary; font-size: 32rpx; line-height: 48rpx; }
@keyframes mz-notice-enter { from { transform: translateY(48rpx); opacity: .4; } to { transform: translateY(0); opacity: 1; } }
@keyframes mz-notice-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
</style>
