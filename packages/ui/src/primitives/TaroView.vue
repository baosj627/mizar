<script setup lang="ts">
import { useNavigationEvent } from '../use-navigation-event.ts';
const navigationEvent = useNavigationEvent();
import { useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
const { attrs: renderAttrs } = useRpxRenderer();
defineOptions({ inheritAttrs: false });
const attrs = useAttrs(); const emit = defineEmits<{ tap: [event?: unknown] }>();
function tap(event: unknown) { navigationEvent(() => emit('tap', event)); }
</script>
<template><view v-bind="renderAttrs(taroAccessibilityAttrs(attrs))" @tap="tap"><slot /></view></template>
<style lang="scss">
@use '../media-glass-utility';
</style>
