<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

defineOptions({ inheritAttrs: false });
import { horizontalSlideAngles } from '../gesture.ts';
defineProps<{ enabled?: boolean; axis?: 'x' | 'y' | 'xy' | 'pull'; pulling?: boolean }>();
const emit = defineEmits<{ begin: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; move: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; finish: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; cancel: []; longpress: [] }>();
const web = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web';
const space = web ? 'viewport' : 'lynx-view';
</script>
<template><view v-bind="__mizarRpxAttrs($attrs)" :flatten="false" :data-mizar-gesture-surface="web ? (enabled ? 'true' : 'false') : undefined" :consume-slide-event="enabled ? (axis === 'x' ? horizontalSlideAngles : axis === 'pull' ? [[45, 135]] : axis === 'y' ? [[45, 135], [-135, -45]] : [[-180, 180]]) : []" :ios-enable-simultaneous-touch="true" :style="__mizarRpxStyle(web ? { touchAction: enabled ? (axis === 'x' ? 'pan-y' : axis === 'pull' ? 'pan-x pan-up' : axis === 'y' ? 'pan-x' : 'none') : 'auto', userSelect: 'none' } : {})" @touchstart="emit('begin', { event: $event, space })" @touchmove="emit('move', { event: $event, space })" @touchend="emit('finish', { event: $event, space })" @longpress="emit('longpress')" @touchcancel="emit('cancel')" @mousedown="emit('begin', { event: $event, space })" @mousemove="emit('move', { event: $event, space })" @mouseup="emit('finish', { event: $event, space })" @mouseleave="emit('cancel')"><slot /></view></template>
