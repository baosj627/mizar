<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import type { ImageSignatureStroke } from '@mizar/core';
import type { SignatureControlProps } from '../signature.ts';
import { useSignatureInput } from '../use-signature-input.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<SignatureControlProps>();
const emit = defineEmits<{ stroke: [value: ImageSignatureStroke]; drawing: [value: boolean]; unavailable: [error: unknown]; limit: [] }>();
const input = useSignatureInput(props, { stroke: value => emit('stroke', value), drawing: value => emit('drawing', value), unavailable: error => emit('unavailable', error), limit: () => emit('limit') }, 'viewport');
defineExpose({ cancel: input.cancel });
</script>
<template><view :id="input.ancestorId" class="mz-signature-control"><view v-bind="__mizarRpxAttrs($attrs)" :id="input.surfaceId" class="mz-signature-pad" data-test="signature-pad" :style="__mizarRpxStyle({ height: surfaceHeight + 'px' })" :catch-move="input.enabled.value" :aria-label="label" :aria-disabled="disabled ? 'true' : undefined" @touchstart="input.begin" @touchmove="input.move" @touchend="input.finish" @touchcancel="input.cancel"><view class="mz-signature-sheet" :style="__mizarRpxStyle(input.sheetStyle.value)" aria-hidden="true"><view v-for="group in input.groups.value" :key="group.key" class="mz-signature-stroke" :style="__mizarRpxStyle(group.style)"><view v-for="segment in group.segments" :key="segment.key" class="mz-signature-segment" :style="__mizarRpxStyle(segment.style)" /></view></view></view></view></template>
<style lang="scss">@use '../signature-surface';</style>
