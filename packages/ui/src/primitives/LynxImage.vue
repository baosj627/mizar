<script setup lang="ts">
import { usePrimitiveTap, type PrimitiveTapProps } from '../use-primitive-tap.ts';
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import type { MzImageProps } from '../image.ts';
import { watch } from '@mizar/vue';
import { useImageAdmission } from './use-image-admission.ts';
import { isAndroidHost } from '../native-viewport-capability.ts';
import { useImageReveal } from './use-image-reveal.ts';
import { useImageSource } from './use-image-source.ts';
defineOptions({ inheritAttrs: false });
// 原生图片使用图片渲染器自己的渐显，避免加载后追加 CSS opacity 动画
// 改变 Android 的绘制节点，导致已解码的缩略图或列表图片持续空白。
const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
const props = withDefaults(defineProps<MzImageProps & PrimitiveTapProps>(), { mode: 'aspectFit', alt: '', fade: true, lazyLoad: true, cache: false, cacheMaxCount: 100, cacheMaxAge: 86400000 });
const tapBinding = usePrimitiveTap(props);
const emit = defineEmits<{ loadstart: [source: string, fromCache: boolean]; load: [event: unknown]; error: [event: unknown]; cacheError: [error: unknown] }>();
// tap is a reactive listener prop, but refs retain the same public $emit overload.
defineExpose<{ $emit: typeof emit & ((name: 'tap', event?: unknown) => void) }>();
const { imageProps, viewportAttrs } = useImageAdmission(props, native);
const { source, sourceLoaded, cacheFailed } = useImageSource(imageProps,
  error => emit('cacheError', error), event => emit('error', event));
// 首参保持原 URL；额外告知本次是否交付了缓存文件，不向页面泄露本地路径。坏缓存回源时再通知一次。
watch(source, value => { if (value) emit('loadstart', props.src, value !== props.src); }, { immediate: true, flush: 'sync' });
const { revealAttrs, nativeTransition, events } = useImageReveal(props, () => source.value,
  event => { sourceLoaded(); emit('load', event); }, event => { if (!cacheFailed(event)) emit('error', event); }, native);
</script>
<!-- 单次绑定避免 Vue mergeProps 在曝光或换源时拷贝已归一化的稳定 style。 -->
<template><image v-bind="__mizarRpxAttrs({
  ...$attrs, ...viewportAttrs, ...events, ...tapBinding(),
  class: [$attrs.class, 'mz-image'],
  ...(native ? { 'image-transition-style': nativeTransition() } : revealAttrs()),
  ...(props.sharedBitmap && isAndroidHost() && source?.startsWith('data:image/png;base64,') ? { 'disable-default-resize': true } : {}),
  key: native ? undefined : source,
  src: source || undefined, mode,
  'accessibility-element': !!alt, 'accessibility-label': alt || undefined, 'aria-label': alt || undefined
})" /></template>
<style lang="scss">
@use './image-reveal.scss';
.mz-image { display: flex; flex-shrink: 0; }
/* #ifdef H5 */
@media (prefers-reduced-motion: reduce) {
  .mz-image--reveal { animation: none; }
}
/* #endif */
</style>
