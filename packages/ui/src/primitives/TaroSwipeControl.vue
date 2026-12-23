<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { nextTick, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { gesturePoint } from '../gesture.ts';
import { nativeSwipeOffset } from '../swipe-action.ts';
import type { SwipeControlProps } from '../swipe-action.ts';
const props = defineProps<SwipeControlProps>(); const emit = defineEmits<{ change: [open: boolean]; contentTap: [] }>();
const position = ref(props.open ? -props.width : 0); let active = false; let moved = false; let base = 0; let last = position.value; let suppressUntil = 0; let revision = 0; let alive = true;
function settle() { const version = ++revision; active = false; position.value = last; void nextTick(() => { if (alive && version === revision) position.value = props.open ? -props.width : 0; }); }
function begin(event: unknown) { if (props.disabled || !props.width) return; if (!gesturePoint(event)) { cancel(); return; } active = true; moved = false; base = props.open ? -props.width : 0; last = base; }
function change(event: unknown) { if (!active || props.disabled) return; const value = nativeSwipeOffset(event, props.width); if (value === null) return; last = value; position.value = value; moved ||= Math.abs(value - base) >= 6; }
function finish() { if (!active) return; const next = -last >= props.width / 2; if (moved) suppressUntil = Date.now() + 300; active = false; if (moved && !props.disabled && next !== props.open) emit('change', next); settle(); }
function cancel() { if (moved) suppressUntil = Date.now() + 300; settle(); }
function contentTap() { if (!props.disabled && !active && Date.now() >= suppressUntil) emit('contentTap'); }
watch(() => [props.open, props.width, props.disabled], () => { ++revision; active = false; position.value = props.open ? -props.width : 0; last = position.value; });
onHide(cancel); onUnmounted(() => { alive = false; ++revision; active = false; });
</script>
<template><movable-area class="mz-swipe-control" :style="__mizarRpxStyle({ height: height + 'px' })"><movable-view class="mz-swipe-control__track" :style="__mizarRpxStyle({ width: 'calc(100% + ' + width + 'px)', height: height + 'px' })" direction="horizontal" :x="position" :y="0" :disabled="disabled" :inertia="false" :out-of-bounds="false" :animation="true" :damping="40" @touchstart="begin" @change="change" @touchend="finish" @touchcancel="cancel"><view class="mz-swipe-control__content" :style="__mizarRpxStyle({ width: 'calc(100% - ' + width + 'px)' })" @tap="contentTap"><slot /></view><view class="mz-swipe-control__actions" :style="__mizarRpxStyle({ width: width + 'px' })"><slot name="actions" /></view></movable-view></movable-area></template>
<style lang="scss">@use '../theme' as theme;.mz-swipe-control { display: flex; flex-shrink: 0; width: 100%; overflow: hidden; border-radius: 24rpx; }.mz-swipe-control__track { display: flex; flex-direction: row; }.mz-swipe-control__content { display: flex; flex-shrink: 0; height: 100%; flex-direction: column; justify-content: center; background-color: theme.$color-surface; }.mz-swipe-control__actions { display: flex; flex-direction: row; flex-shrink: 0; height: 100%; }</style>
