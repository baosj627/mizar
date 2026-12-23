<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { ref, useAttrs } from '@mizar/vue';
import { initialScrollOffset } from '../scroll.ts';
import type { MzScrollProps, MzScrollToOptions } from '../scroll.ts';
import { provideScrollOwner, scrollNodeId } from '../scroll-owner.ts';
import { canQueryLynxRects, queryLynxRects } from './scroll-query.ts';
import { usePublicScroll } from '../use-public-scroll.ts';
import type { MizarError } from '@mizar/core';
defineOptions({ inheritAttrs: false });
const props = defineProps<MzScrollProps>();
const initialTop = initialScrollOffset(props.initialScrollTop);
const element = ref<{ invoke?: (options: { method: string; params: Record<string, unknown>; fail: (error: unknown) => void }) => { exec(): void } } | null>(null);
const emit = defineEmits<{ scrollError: [error: unknown]; scroll: [event: unknown]; unavailable: [error: MizarError] }>();
const attrs = useAttrs(); const internalId = scrollNodeId(); const originId = scrollNodeId('origin');
const contentId = scrollNodeId('content');
const measurement = provideScrollOwner((ids, signal) => queryLynxRects([typeof attrs.id === 'string' ? attrs.id : internalId, originId, ...ids], signal), scrollTo, initialTop ?? 0);
usePublicScroll(() => props.scrollId, measurement.owner, contentId, canQueryLynxRects, error => emit('unavailable', error));
function scroll(event: unknown) { measurement.scroll(event); emit('scroll', event); }
function scrollTo(options: MzScrollToOptions) {
  if (!element.value?.invoke) return false;
  try { element.value.invoke({ method: 'scrollTo', params: { index: 0, offset: initialScrollOffset(options.top) ?? 0, smooth: !!options.animated }, fail: error => emit('scrollError', error) }).exec(); return true; }
  catch (error) { emit('scrollError', error); return false; }
}
defineExpose({ scrollTo });
</script>
<template><scroll-view ref="element" :id="internalId" v-bind="__mizarRpxAttrs(initialTop === undefined ? $attrs : { ...$attrs, 'initial-scroll-offset': initialTop })" class="mz-scroll" scroll-orientation="vertical" :enable-scroll="!measurement.inputLocked.value" @scroll="scroll"><view :id="contentId" class="mz-scroll__content" :flatten="false"><view :id="originId" class="mz-scroll__origin" :flatten="false" /><slot /></view></scroll-view></template>
<style lang="scss">.mz-scroll { width: 100%; flex: 1; min-height: 0; }</style>
<style lang="scss">.mz-scroll__origin { width: 100%; height: 0; min-height: 0; flex-shrink: 0; }</style>
<style lang="scss">.mz-scroll__content { width: 100%; min-height: 100%; display: flex; flex-direction: column; flex-shrink: 0; }</style>
