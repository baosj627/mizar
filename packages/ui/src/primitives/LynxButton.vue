<script setup lang="ts">
import { usePrimitiveTap, type PrimitiveTapProps } from '../use-primitive-tap.ts';
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { canActivateButton } from '../button.ts';
import { mz } from '@mizar/core';
import { computed, useSlots } from '@mizar/vue';
import type { VNode } from '@mizar/vue';
import { useUiConfig } from '../ui-config.ts';
import { uiButtonColors } from '../ui-theme.ts';
import { buttonFontStyle, buttonLabelStyle } from '../font-scale.ts';
import { buttonSlotLabel } from '../button-accessibility.ts';
import { useUiAnimation } from '../use-ui-animation.ts';
import { useLightMotion, useReducedMotion } from '../motion-preference.ts';
import { pressMotionVars } from '../surface-motion.ts';
const light = useLightMotion();
const reduced = useReducedMotion();
const spinnerAnimation = useUiAnimation('mz-button-turn', 800);
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<PrimitiveTapProps & { disabled?: boolean; loading?: boolean; accessibilityLabel?: string; variant?: 'primary' | 'outline' | 'text'; size?: 'small' | 'medium' | 'large' }>(), { variant: 'primary', disabled: undefined });
const config = useUiConfig();
const disabled = computed(() => props.disabled ?? config.value.disabled);
const size = computed(() => props.size ?? config.value.buttonSize);
const colors = computed(() => uiButtonColors(config.value.theme, props.variant, disabled.value || props.loading));
const scaleStyle = computed(() => buttonFontStyle(config.value.fontScale, size.value)), labelStyle = computed(() => buttonLabelStyle(config.value.fontScale, size.value));
const tapBinding = usePrimitiveTap(props, () => canActivateButton(disabled.value, props.loading), () => {
  if (props.variant === 'primary') mz?.uiHaptic?.('press');
});
const slots = useSlots();
const ButtonSlotNodes = (value: { nodes: VNode[] }) => value.nodes;
function content() { const nodes = slots.default?.() ?? []; return { nodes, label: buttonSlotLabel(nodes, props.accessibilityLabel) }; }
</script>
<template><view v-for="snapshot in [content()]" :key="'button'" v-bind="{ ...__mizarRpxAttrs($attrs), ...tapBinding() }" class="mz-button" :style="__mizarRpxStyle({ ...colors, ...scaleStyle, ...pressMotionVars })" role="button" :aria-label="snapshot.label" :aria-disabled="disabled || loading ? 'true' : undefined" :aria-busy="loading ? 'true' : undefined" :accessibility-element="!!snapshot.label" accessibility-traits="button" :accessibility-label="snapshot.label" :class="['mz-button--' + variant, 'mz-button--' + size, { 'mz-button--disabled': disabled || loading, 'mz-button--still': reduced || light }]"><view v-if="loading" :flatten="false" class="mz-button__spinner" :style="__mizarRpxStyle({ ...spinnerAnimation, borderColor: 'transparent', borderTopColor: colors.color, borderRightColor: colors.color })" :accessibility-element="false" aria-hidden="true" /><text class="mz-button__label" v-bind="__mizarRpxAttrs(config.fontScale === undefined ? {} : { 'enable-font-scaling': false })" :style="__mizarRpxStyle({ color: colors.color, ...labelStyle })" :accessibility-element="snapshot.label ? false : undefined"><ButtonSlotNodes :nodes="snapshot.nodes" /></text></view></template>
<style lang="scss">
@use '../theme' as theme;
.mz-button { @include theme.button-surface; @include theme.press-feedback; @include theme.fluid-press; flex-direction: row; }
.mz-button--still, .mz-button--still:active { transform: none; transition-duration: 0ms; }
.mz-button__label { @include theme.control-text; color: theme.$color-on-primary; }
.mz-button--small { min-height: 64rpx; padding: 12rpx 20rpx; }
.mz-button--small .mz-button__label { font-size: 24rpx; line-height: 36rpx; }
.mz-button--large { min-height: 96rpx; padding: 22rpx 28rpx; }
.mz-button--large .mz-button__label { font-size: 30rpx; line-height: 44rpx; }
.mz-button--outline { background-color: theme.$color-surface; border: 1px solid theme.$color-primary; }
.mz-button--outline .mz-button__label, .mz-button--text .mz-button__label { color: theme.$color-primary; }
.mz-button--text { background-color: transparent; border: none; }
.mz-button--disabled { opacity: .5; }
.mz-button--disabled:active { transform: none; opacity: .5; }
.mz-button--outline.mz-button--disabled { background-color: theme.$color-primary-soft; }
.mz-button__spinner { width: 28rpx; height: 28rpx; flex-shrink: 0; margin-right: 12rpx; box-sizing: border-box; border: 4rpx solid transparent; border-radius: 16rpx; }
@keyframes mz-button-turn { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
</style>
