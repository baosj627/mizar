<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import type { ImageSignatureStroke } from '@mizar/core';
import type { SignatureControlProps } from '../signature.ts';
import { useSignatureInput } from '../use-signature-input.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<SignatureControlProps>();
const emit = defineEmits<{ stroke: [value: ImageSignatureStroke]; drawing: [value: boolean]; unavailable: [error: unknown]; limit: [] }>();
const web = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web';
const input = useSignatureInput(props, { stroke: value => emit('stroke', value), drawing: value => emit('drawing', value), unavailable: error => emit('unavailable', error), limit: () => emit('limit') }, web ? 'viewport' : 'lynx-view');
defineExpose({ cancel: input.cancel });
</script>
<template><view :id="input.ancestorId" class="mz-signature-control"><view v-bind="__mizarRpxAttrs($attrs)" :id="input.surfaceId" class="mz-signature-pad" data-test="signature-pad" :data-mizar-gesture-surface="web ? (input.enabled.value ? 'true' : 'false') : undefined" :style="__mizarRpxStyle({ height: surfaceHeight + 'px', ...(web ? { touchAction: input.enabled.value ? 'none' : 'auto', userSelect: 'none' } : {}) })" :flatten="false" :consume-slide-event="input.enabled.value ? [[-180, 180]] : []" :ios-enable-simultaneous-touch="true" :aria-label="label" :accessibility-label="label" :aria-disabled="disabled ? 'true' : undefined" @layoutchange="input.invalidate" @touchstart="input.begin" @touchmove="input.move" @touchend="input.finish" @touchcancel="input.cancel" @mousedown="input.begin" @mousemove="input.move" @mouseup="input.finish" @mouseleave="input.cancel"><view class="mz-signature-sheet" :event-through="true" :style="__mizarRpxStyle(input.sheetStyle.value)" :accessibility-hidden="true" aria-hidden="true"><view v-for="group in input.groups.value" :key="group.key" class="mz-signature-stroke" :style="__mizarRpxStyle(group.style)" :flatten="false" :event-through="true"><view v-for="segment in group.segments" :key="segment.key" class="mz-signature-segment" :event-through="true" :style="__mizarRpxStyle(segment.style)" /></view></view></view></view></template>
<style lang="scss">@use '../signature-surface';</style>
