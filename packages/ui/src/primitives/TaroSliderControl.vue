<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { sliderEventValue } from '../slider.ts';
import type { SliderControlProps } from '../slider.ts';
import { useUiConfig } from '../ui-config.ts';
import { useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useDesignPx } from '../responsive.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<SliderControlProps>();
const config = useUiConfig();
const attrs = useAttrs();
const designPx = useDesignPx();
const emit = defineEmits<{ changing: [value: number]; change: [value: number] }>();
function changing(event: unknown) { const value = sliderEventValue(event); if (!props.disabled && value !== null) emit('changing', value); }
function change(event: unknown) { const value = sliderEventValue(event); if (!props.disabled && value !== null) emit('change', value); }
</script>
<template><slider v-bind="__mizarRpxAttrs({ ...taroAccessibilityAttrs(attrs, { 'aria-role': 'slider', 'aria-label': label }), 'aria-disabled': !!disabled })" class="mz-slider-control" :value="value" :min="min" :max="max" :step="step" :disabled="disabled" :active-color="config.theme.primary" :background-color="config.theme.surfaceMuted" :block-color="config.theme.surface" :block-size="Math.max(12, Math.min(28, Math.round(designPx(24))))" @changing="changing" @change="change" /></template>
<style lang="scss">.mz-slider-control { min-height: 88rpx; margin: 0 24rpx; }</style>
