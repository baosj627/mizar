<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { computed, watch } from '@mizar/vue';
import { MzGestureSurface } from '@mizar/ui-platform';
import { gestureAxis, horizontalSlideAngles, simultaneousTouch } from '../gesture.ts';
import { uiMeasureId } from '../use-ui-measurement.ts';
import { useMeasuredGesture } from '../use-measured-gesture.ts';
import { touchCenter } from '../interactive-geometry.ts';
import { sliderValue } from '../slider.ts';
import type { SliderControlProps } from '../slider.ts';
import { useDesignPx } from '../responsive.ts';
import { useNativeGestureVisual } from './use-native-gesture-visual.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<SliderControlProps>(); const emit = defineEmits<{ changing: [value: number]; change: [value: number] }>();
const designPx = useDesignPx();
const controlId = uiMeasureId('slider'); let initial = 0, draft = 0, axis = 'pending';
let bounds = { left: 0, width: 0 }, tracking = false;
const visual = useNativeGestureVisual({ changing(value) { if (draft !== value) { draft = value; emit('changing', value); } }, cancel() { input.cancel(); } });
const visualConfig = () => ({ kind: 'slider' as const, value: props.value, width: bounds.width, left: bounds.left, inset: designPx(12), min: props.min, max: props.max, step: props.step });
const percentage = computed(() => Math.max(0, Math.min(100, (props.value - props.min) / (props.max - props.min) * 100)));
function update(x: number, left: number, width: number) { const inset = designPx(12); if (width <= inset * 2) return; const next = sliderValue(props.min + (x - left - inset) / (width - inset * 2) * (props.max - props.min), props.min, props.max, props.step); if (draft !== next) { draft = next; emit('changing', next); } }
// layoutchange is only a size notification on some renderers. Its payload is
// not a viewport rectangle, so every press queries the actual current surface.
const input = useMeasuredGesture({ enabled: () => !props.disabled, ids: () => [controlId], ancestorId: controlId, lockScroll: false,
  start(value) { tracking = true; initial = draft = props.value; axis = 'pending'; bounds = value.rect; if (value.start[0]?.kind === 'touch') void visual.begin(visualConfig(), value.start[0]); },
  move(value) { if (visual.owned.value) return; const from = touchCenter(value.start), point = touchCenter(value.points); if (axis === 'pending') axis = gestureAxis(point.x - from.x, point.y - from.y); if (axis === 'vertical') { input.cancel(); return; } if (axis === 'horizontal') update(point.x, value.rect.left, value.rect.width); },
  end(value) { tracking = false; const from = touchCenter(value.start), point = touchCenter(value.points); if (gestureAxis(point.x - from.x, point.y - from.y) !== 'vertical') update(point.x, value.rect.left, value.rect.width); if (draft !== initial) emit('change', draft); axis = 'pending'; visual.stop(visualConfig()); },
  cancel() { tracking = false; axis = 'pending'; visual.stop(props.disabled ? null : visualConfig()); },
});
function beginNative(event: unknown) { if (!(event as { touches?: unknown })?.touches) visual.stop(null); input.begin({ event, space: 'lynx-view' }); }
function moveNative(event: unknown) { input.move({ event, space: 'lynx-view' }); }
function finishNative(event: unknown) { input.finish({ event, space: 'lynx-view' }); }
function finishTouch(event: unknown) { visual.finish(event, () => finishNative(event)); }
watch(() => [props.disabled, props.min, props.max, props.step], () => { input.cancel(); visual.stop(props.disabled ? null : visualConfig()); });
watch(() => props.value, value => { if (visual.native && tracking && value !== draft) { input.cancel(); visual.stop(visualConfig()); } else visual.sync(visualConfig()); });
</script>
<template>
  <view v-if="visual.native" v-bind="__mizarRpxAttrs({ ...$attrs, ...simultaneousTouch })" :id="controlId" :flatten="false" class="mz-slider-control" :class="{ 'mz-slider-control--disabled': disabled }" :consume-slide-event="disabled ? [] : horizontalSlideAngles" role="slider" :aria-label="label" :accessibility-label="label" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value" :aria-disabled="disabled ? 'true' : undefined" :main-thread-bindtouchstart="visual.start" :main-thread-bindtouchmove="visual.move" :main-thread-bindtouchend="visual.end" :main-thread-bindtouchcancel="visual.end" @touchstart="beginNative" :onTouchmove="visual.owned.value ? undefined : moveNative" @touchend="finishTouch" @touchcancel="input.cancel" @mousedown="beginNative" @mousemove="moveNative" @mouseup="finishNative" @mouseleave="input.cancel">
    <view class="mz-slider-control__track"><view :main-thread-ref="visual.first" :flatten="false" class="mz-slider-control__fill" :style="__mizarRpxStyle({ width: visual.owned.value ? '100%' : percentage + '%' })" /><view :main-thread-ref="visual.second" :flatten="false" class="mz-slider-control__thumb" :style="__mizarRpxStyle({ left: visual.owned.value ? '0%' : percentage + '%' })" /></view>
  </view>
  <MzGestureSurface v-else v-bind="__mizarRpxAttrs($attrs)" :id="controlId" class="mz-slider-control" :class="{ 'mz-slider-control--disabled': disabled }" axis="x" :enabled="!disabled" role="slider" :aria-label="label" :accessibility-label="label" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value" :aria-disabled="disabled ? 'true' : undefined" @begin="input.begin" @move="input.move" @finish="input.finish" @cancel="input.cancel"><view class="mz-slider-control__track"><view class="mz-slider-control__fill" :style="__mizarRpxStyle({ width: percentage + '%' })" /><view class="mz-slider-control__thumb" :style="__mizarRpxStyle({ left: percentage + '%' })" /></view></MzGestureSurface>
</template>
<style lang="scss">@use '../theme' as theme;.mz-slider-control { position: relative; height: 88rpx; min-height: 88rpx; }.mz-slider-control__track { position: absolute; left: 24rpx; right: 24rpx; top: 38rpx; height: 12rpx; border-radius: 6rpx; background-color: theme.$color-surface-muted; pointer-events: none; }.mz-slider-control__fill { height: 12rpx; border-radius: 6rpx; background-color: theme.$color-primary; pointer-events: none; }.mz-slider-control__thumb { position: absolute; top: -18rpx; width: 48rpx; height: 48rpx; margin-left: -24rpx; box-sizing: border-box; border: 4rpx solid theme.$color-primary; border-radius: 24rpx; background-color: theme.$color-surface; pointer-events: none; }.mz-slider-control--disabled { opacity: .45; }</style>
<style lang="scss">.mz-slider-control__fill { transform-origin: left center; }</style>
