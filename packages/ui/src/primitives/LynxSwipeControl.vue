<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { computed, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { gestureAxis, gesturePoint, horizontalSlideAngles, simultaneousTouch, webGestureStyle } from '../gesture.ts';
import type { GesturePoint } from '../gesture.ts';
import { swipeOffset } from '../swipe-action.ts';
import type { SwipeControlProps } from '../swipe-action.ts';
import { useGestureAncestor } from '../gesture-ownership.ts';
import { useNativeGestureVisual } from './use-native-gesture-visual.ts';
const claimAncestor = useGestureAncestor();
const props = defineProps<SwipeControlProps>(); const emit = defineEmits<{ change: [open: boolean]; contentTap: [] }>();
const dragging = ref(false); const offset = ref(0); let start: GesturePoint | null = null; let axis = 'pending'; let base = 0; let suppressUntil = 0;
const visual = useNativeGestureVisual({ cancel });
const visualConfig = () => ({ kind: 'swipe' as const, value: props.open ? -props.width : 0, width: props.width, left: 0, inset: 0, min: 0, max: 1, step: 1 });
function cancel() { start = null; dragging.value = false; offset.value = 0; axis = 'pending'; visual.stop(props.disabled ? null : visualConfig()); }
function begin(event: unknown) { if (props.disabled || !props.width) return; const point = gesturePoint(event); if (!point) { cancel(); return; } if (start) return; if (point.kind === "mouse") visual.stop(null); claimAncestor?.(); start = point; base = props.open ? -props.width : 0; offset.value = base; dragging.value = true; axis = 'pending'; if (point.kind === 'touch') void visual.begin(visualConfig(), point); }
function move(event: unknown) { if (!start) return; const point = gesturePoint(event, start.id); if (!point || point.kind !== start.kind) { cancel(); return; } const dx = point.x - start.x; if (axis === 'pending') axis = gestureAxis(dx, point.y - start.y); if (axis === 'vertical') { cancel(); return; } if (axis === 'horizontal') offset.value = swipeOffset(base + dx, props.width); }
function finish(event: unknown) { if (!start) return; const point = gesturePoint(event, start.id, start.kind === 'touch'); if (!point || point.kind !== start.kind) { cancel(); return; } const dx = point.x - start.x; if (axis === 'pending') axis = gestureAxis(dx, point.y - start.y); const horizontal = axis === 'horizontal'; const next = -swipeOffset(base + dx, props.width) >= props.width / 2; if (horizontal) suppressUntil = Date.now() + 300; cancel(); if (!props.disabled && horizontal && next !== props.open) emit('change', next); }
function finishTouch(event: unknown) { visual.finish(event, value => { if (value) axis = value; finish(event); }); }
function contentTap() { if (!props.disabled && !dragging.value && Date.now() >= suppressUntil) emit('contentTap'); }
const style = computed(() => ({ transform: 'translateX(' + (visual.owned.value ? 0 : dragging.value ? offset.value : props.open ? -props.width : 0) + 'px)', transitionDuration: visual.owned.value || dragging.value ? '0ms' : '180ms' }));
watch(() => [props.open, props.width, props.disabled], cancel); onHide(cancel); onUnmounted(cancel);
</script>
<template><view v-bind="__mizarRpxAttrs(simultaneousTouch)" class="mz-swipe-control" :style="__mizarRpxStyle({ height: height + 'px', ...webGestureStyle })" :flatten="false" :consume-slide-event="disabled ? [] : horizontalSlideAngles" :main-thread-bindtouchstart="visual.native ? visual.start : undefined" :main-thread-bindtouchmove="visual.native ? visual.move : undefined" :main-thread-bindtouchend="visual.native ? visual.end : undefined" :main-thread-bindtouchcancel="visual.native ? visual.end : undefined" @touchstart="begin" :onTouchmove="visual.owned.value ? undefined : move" @touchend="finishTouch" @touchcancel="cancel" @mousedown="begin" @mousemove="move" @mouseup="finish" @mouseleave="finish"><view class="mz-swipe-control__actions" :style="__mizarRpxStyle({ width: width + 'px' })"><slot name="actions" /></view><view v-if="visual.native" :main-thread-ref="visual.first" class="mz-swipe-control__motion" :flatten="false"><view class="mz-swipe-control__content" :style="__mizarRpxStyle(style)" @tap="contentTap"><slot /></view></view><view v-else class="mz-swipe-control__content" :style="__mizarRpxStyle(style)" @tap="contentTap"><slot /></view></view></template>
<style lang="scss">@use '../theme' as theme;.mz-swipe-control { position: relative; width: 100%; flex-shrink: 0; overflow: hidden; border-radius: 24rpx; }.mz-swipe-control__actions { position: absolute; top: 0; right: 0; bottom: 0; display: flex; flex-direction: row; }.mz-swipe-control__content { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; background-color: theme.$color-surface; transition-property: transform; transition-timing-function: ease-out; }</style>
<style lang="scss">.mz-swipe-control__motion { width: 100%; height: 100%; transition-property: transform; transition-timing-function: ease-out; }</style>
