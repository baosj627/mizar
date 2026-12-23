<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
defineOptions({ inheritAttrs: false });
defineProps<{ enabled?: boolean; axis?: 'x' | 'y' | 'xy' | 'pull'; pulling?: boolean }>();
const attrs = useAttrs();
const emit = defineEmits<{ begin: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; move: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; finish: [value: { event: unknown; space: 'viewport' | 'lynx-view' }]; cancel: []; longpress: [] }>();
</script>
<template><view v-bind="__mizarRpxAttrs(taroAccessibilityAttrs(attrs))" :catch-move="enabled && (axis !== 'pull' || pulling)" @touchstart="emit('begin', { event: $event, space: 'viewport' })" @touchmove="emit('move', { event: $event, space: 'viewport' })" @touchend="emit('finish', { event: $event, space: 'viewport' })" @longpress="emit('longpress')" @touchcancel="emit('cancel')"><slot /></view></template>
