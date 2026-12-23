<script setup lang="ts">
import { computed, onHide, onShow, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzScroll, MzGestureSurface } from '@mizar/ui-platform';
import { displayNumber } from './feedback-display.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { touchCenter } from './interactive-geometry.ts';
import { readScrollTop } from './scroll.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
import MzLoading from './MzLoading.vue';
import UiGlyph from './UiGlyph.vue';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ modelValue?: boolean; disabled?: boolean; pullDistance?: number; headHeight?: number; pullingText?: string; loosingText?: string; loadingText?: string }>(), { modelValue: false, disabled: false, pullingText: '下拉即可刷新', loosingText: '释放即可刷新', loadingText: '加载中…' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; refresh: []; change: [status: { status: 'normal' | 'pulling' | 'loosing' | 'loading'; distance: number }]; unavailable: [error: unknown] }>();
const config = useUiConfig(), rootId = uiMeasureId('pull-refresh'), distance = ref(0), top = ref(0), shown = ref(true); let armed = false;
const threshold = computed(() => props.pullDistance === undefined ? designPx(50) : displayNumber(props.pullDistance, 50, 24, 300));
const height = computed(() => props.modelValue ? props.headHeight === undefined ? designPx(50) : displayNumber(props.headHeight, 50, 24, 120) : distance.value);
const status = computed(() => props.modelValue ? 'loading' : distance.value >= threshold.value ? 'loosing' : distance.value > 0 ? 'pulling' : 'normal');
const canPull = computed(() => shown.value && !props.disabled && !props.modelValue && top.value <= .5);
watch(() => [status.value, height.value], () => emit('change', { status: status.value, distance: height.value }));
const gesture = useMeasuredGesture({ enabled: () => canPull.value, lockScroll: false, ids: () => [rootId], ancestorId: rootId,
  start() { armed = true; }, move(value) { if (!armed || top.value > .5) return; const dy = touchCenter(value.points).y - touchCenter(value.start).y; const dx = touchCenter(value.points).x - touchCenter(value.start).x; distance.value = dy > Math.abs(dx) ? Math.min(threshold.value * 2, dy * .5) : 0; },
  end() { const refresh = armed && distance.value >= threshold.value; armed = false; distance.value = 0; if (refresh && shown.value && !props.modelValue && !props.disabled) { emit('update:modelValue', true); emit('refresh'); } },
  cancel() { armed = false; distance.value = 0; }, unavailable: error => emit('unavailable', error),
});
function scroll(event: unknown) { top.value = readScrollTop(event); if (top.value > .5) gesture.cancel(); }
watch(() => props.disabled, value => { if (value) gesture.cancel(); });
onHide(() => { shown.value = false; gesture.cancel(); }); onShow(() => { shown.value = true; });
</script>
<template><MzGestureSurface :id="rootId" class="mz-pull-refresh" axis="pull" :enabled="canPull" :pulling="distance > 0" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel"><MzView class="mz-pull-refresh__head" :style="{ height: height + 'px' }"><slot :name="status" :distance="height"><MzView class="mz-pull-refresh__indicator"><MzLoading v-if="status === 'loading'" :size="designPx(16)" /><UiGlyph v-else name="arrow-down" class="mz-pull-refresh__arrow" :style="{ color: config.theme.textSecondary, transform: status === 'loosing' ? 'rotate(180deg)' : 'rotate(0deg)' }" /><MzText class="mz-pull-refresh__hint" :style="{ color: config.theme.textSecondary }">{{ status === 'loading' ? loadingText : status === 'loosing' ? loosingText : pullingText }}</MzText></MzView></slot></MzView><MzScroll class="mz-pull-refresh__scroll" :initial-scroll-top="0" @scroll="scroll" @unavailable="emit('unavailable', $event)"><slot /></MzScroll></MzGestureSurface></template>
<style lang="scss">.mz-pull-refresh { display: flex; flex-direction: column; width: 100%; height: 100%; flex: 1; min-height: 0; overflow: hidden; }.mz-pull-refresh__head { display: flex; flex-direction: column; justify-content: center; align-items: center; overflow: hidden; flex-shrink: 0; }.mz-pull-refresh__hint { font-size: 26rpx; line-height: 44rpx; }.mz-pull-refresh__scroll { flex: 1; min-height: 0; }</style>
<style lang="scss">.mz-pull-refresh__indicator { display: flex; flex-direction: row; align-items: center; justify-content: center; gap: 16rpx; }.mz-pull-refresh__arrow { font-size: 30rpx; transition: transform .18s ease; }</style>
