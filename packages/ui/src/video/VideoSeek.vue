<script setup lang="ts">
import { computed, onUnload, ref, watch } from '@mizar/vue';
import { MzGestureSurface, MzView } from '@mizar/ui-platform';
import { gestureAxis } from '../gesture.ts';
import { touchCenter } from '../interactive-geometry.ts';
import { uiMeasureId } from '../use-ui-measurement.ts';
import { useMeasuredGesture } from '../use-measured-gesture.ts';
import { useDesignPx } from '../responsive.ts';
const props = defineProps<{ value: number; max: number; disabled?: boolean }>();
const emit = defineEmits<{ changing: [value: number]; change: [value: number]; cancel: [] }>();
const id = uiMeasureId('video-seek'), designPx = useDesignPx();
const hasDuration = computed(() => Number.isFinite(props.max) && props.max > 0);
const enabled = computed(() => !props.disabled && hasDuration.value);
const clamp = (value: number) => Math.max(0, Math.min(props.max, Number.isFinite(value) ? value : 0));
const dragging = ref(false), draft = ref(0);
let axis: 'pending' | 'horizontal' | 'vertical' = 'pending';
const current = computed(() => hasDuration.value ? clamp(dragging.value ? draft.value : props.value) : 0);
const percentage = computed(() => hasDuration.value ? current.value / props.max * 100 : 0);
function update(x: number, left: number, width: number) {
  const inset = designPx(8);
  if (!(width > inset * 2)) return;
  const next = clamp(Math.round((x - left - inset) / (width - inset * 2) * props.max * 100) / 100);
  if (next !== draft.value) { draft.value = next; emit('changing', next); }
}
const input = useMeasuredGesture({ enabled: () => enabled.value, ids: () => [id], ancestorId: id, lockScroll: false,
  start() { dragging.value = true; draft.value = clamp(props.value); axis = 'pending'; emit('changing', draft.value); },
  move(value) {
    const from = touchCenter(value.start), point = touchCenter(value.points);
    if (axis === 'pending') axis = gestureAxis(point.x - from.x, point.y - from.y);
    if (axis === 'vertical') { input.cancel(); return; }
    if (axis === 'horizontal') update(point.x, value.rect.left, value.rect.width);
  },
  end(value) {
    const point = touchCenter(value.points); update(point.x, value.rect.left, value.rect.width);
    const next = draft.value; dragging.value = false; axis = 'pending';
    // End is a real release, even if the user returns to the starting time.
    emit('change', next);
  },
  cancel() { dragging.value = false; axis = 'pending'; emit('cancel'); },
});
function keydown(event: { key?: string; preventDefault?(): void; stopPropagation?(): void }) {
  if (!enabled.value) return;
  const key = event.key;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key ?? '')) return;
  event.preventDefault?.(); event.stopPropagation?.(); input.cancel();
  const value = clamp(props.value), next = key === 'Home' ? 0 : key === 'End' ? props.max : clamp(value + (key === 'ArrowRight' || key === 'ArrowUp' ? 5 : -5));
  emit('changing', next); emit('change', next);
}
watch(() => [props.disabled, props.max], () => input.cancel(), { flush: 'sync' });
onUnload(() => input.cancel());
defineExpose({ cancel: () => input.cancel() });
</script>
<template>
  <MzGestureSurface :id="id" class="mz-video-seek" :class="{ 'mz-video-seek--disabled': !enabled }" axis="x" :enabled="enabled" role="slider" aria-label="视频进度" accessibility-label="视频进度" :aria-valuemin="0" :aria-valuemax="max" :aria-valuenow="current" :aria-disabled="!enabled ? 'true' : undefined" :tabindex="enabled ? 0 : -1" @keydown="keydown" @begin="input.begin" @move="input.move" @finish="input.finish" @cancel="input.cancel">
    <MzView class="mz-video-seek__track"><MzView class="mz-video-seek__fill" :style="{ width: percentage + '%' }" /><MzView class="mz-video-seek__thumb" :style="{ left: percentage + '%' }" /></MzView>
  </MzGestureSurface>
</template>
<style lang="scss">
.mz-video-seek { position: relative; width: 100%; height: 88rpx; min-height: 88rpx; flex-shrink: 0; }
.mz-video-seek__track { position: absolute; left: 16rpx; right: 16rpx; top: 42rpx; height: 4rpx; border-radius: 2rpx; background-color: rgba(255, 255, 255, .3); pointer-events: none; }
.mz-video-seek__fill { height: 4rpx; border-radius: 2rpx; background-color: #fff; pointer-events: none; }
.mz-video-seek__thumb { position: absolute; top: -8rpx; width: 20rpx; height: 20rpx; margin-left: -10rpx; border-radius: 10rpx; background-color: #fff; pointer-events: none; }
.mz-video-seek--disabled { opacity: .45; }
</style>
