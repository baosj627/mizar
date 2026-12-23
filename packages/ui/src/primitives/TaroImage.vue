<script setup lang="ts">
import { useNavigationEvent } from '../use-navigation-event.ts';
const navigationEvent = useNavigationEvent();
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import type { MzImageProps } from '../image.ts';
import { useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useImageReveal } from './use-image-reveal.ts';
defineOptions({ inheritAttrs: false });
// WeChat retains its own image loading policy; cache props are consumed here
// rather than leaking framework-only attributes to the platform image node.
const props = withDefaults(defineProps<MzImageProps>(), { mode: 'aspectFit', alt: '', fade: true, cache: false, cacheMaxCount: 100, cacheMaxAge: 86400000 });
const emit = defineEmits<{ tap: [event?: unknown]; load: [event: unknown]; error: [event: unknown]; cacheError: [error: unknown] }>();
const attrs = useAttrs();
// auto-size 是跨渲染器的内部尺寸提示，不作为额外属性泄露到微信节点。
// useAttrs 不保证可追踪依赖，因此在 render 中读取，切换 widthFix/heightFix 也能立即生效。
function imageMode() {
  const autoSize = attrs['auto-size'] ?? attrs.autoSize;
  if (autoSize === 'heightFix') return 'heightFix';
  if (autoSize === true || autoSize === '' || autoSize === 'true' || autoSize === 'widthFix') return 'widthFix';
  return props.mode;
}
function imageAttrs() {
  const { 'auto-size': _autoSize, autoSize: _camelAutoSize, ...platformAttrs } = attrs;
  return __mizarRpxAttrs(taroAccessibilityAttrs({ ...platformAttrs, class: [attrs.class, 'mz-image'], ...revealAttrs() }, { 'aria-label': props.alt || undefined }));
}
function imageKey() {
  const mode = imageMode();
  // 微信同源图片切换自适应轴可能保留旧几何；仅轴/固定布局变化时重建尺寸节点。
  // 三种固定显示模式之间切换仍复用节点，不重复加载普通列表图片。
  return props.src + ':' + (mode === 'widthFix' || mode === 'heightFix' ? mode : 'fixed');
}
const { revealAttrs, events } = useImageReveal(props, () => props.src,
  event => emit('load', event), event => emit('error', event));
function tap(event: unknown) { navigationEvent(() => emit('tap', event)); }
</script>
<template><image v-bind="{ ...imageAttrs(), ...events }" :key="imageKey()" :src="src" :mode="imageMode()" @tap="tap" /></template>
<style lang="scss">
@use './image-reveal.scss';
.mz-image { display: flex; flex-shrink: 0; }
</style>
