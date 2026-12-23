<script setup lang="ts">
import { useNavigationEvent } from '../use-navigation-event.ts';
const navigationEvent = useNavigationEvent();
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { canActivateButton } from '../button.ts';
import { mz } from '@mizar/core';
import type { MzButtonOpenType, MzGetPhoneNumberEvent } from '../button.ts';
import { computed, useAttrs, useSlots } from '@mizar/vue';
import type { VNode } from '@mizar/vue';
import Taro from '@tarojs/taro';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useUiConfig } from '../ui-config.ts';
import { uiButtonColors } from '../ui-theme.ts';
import { buttonFontStyle } from '../font-scale.ts';
import { buttonSlotLabel } from '../button-accessibility.ts';
import { useLightMotion, useReducedMotion } from '../motion-preference.ts';
import { pressMotionVars } from '../surface-motion.ts';
const light = useLightMotion();
const reduced = useReducedMotion();
import { useUiAnimation } from '../use-ui-animation.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ disabled?: boolean; loading?: boolean; accessibilityLabel?: string; variant?: 'primary' | 'outline' | 'text'; size?: 'small' | 'medium' | 'large'; openType?: MzButtonOpenType }>(), { variant: 'primary', disabled: undefined });
const config = useUiConfig();
const attrs = useAttrs();
const isAlipay = Taro.getEnv?.() === 'ALIPAY';
const spinnerAnimation = useUiAnimation('mz-taro-button-turn', 800);
const disabled = computed(() => props.disabled ?? config.value.disabled);
const size = computed(() => props.size ?? config.value.buttonSize);
const colors = computed(() => uiButtonColors(config.value.theme, props.variant, disabled.value || props.loading));
// Alipay's default native button has its own fixed height and typography.
// Apply our existing metrics explicitly without changing the public size scale.
const scaleStyle = computed(() => ({ ...(isAlipay ? { height: 'auto' } : {}), ...buttonFontStyle(config.value.fontScale ?? (isAlipay ? 1 : undefined), size.value) }));
const emit = defineEmits<{ tap: [event?: unknown]; getphonenumber: [event: MzGetPhoneNumberEvent] }>();
function tap(event: unknown) {
  if (!canActivateButton(disabled.value, props.loading)) return;
  navigationEvent(() => emit('tap', event));
  if (props.variant === 'primary') mz?.uiHaptic?.('press');
}
function getPhoneNumber(event: MzGetPhoneNumberEvent) {
  if (props.openType === 'getPhoneNumber' && canActivateButton(disabled.value, props.loading)) emit('getphonenumber', event);
}
const slots = useSlots();
const ButtonSlotNodes = (value: { nodes: VNode[] }) => value.nodes;
function content() { const nodes = slots.default?.() ?? []; return { nodes, label: buttonSlotLabel(nodes, props.accessibilityLabel) }; }
function buttonAttrs(label: string | undefined) { const result = taroAccessibilityAttrs(attrs, { 'aria-role': 'button', 'aria-label': label }); if (props.accessibilityLabel?.trim() && label) result['aria-label'] = label; return { ...result, 'aria-disabled': !!(disabled.value || props.loading) }; }
</script>
<template><button v-for="snapshot in [content()]" :key="'button'" v-bind="__mizarRpxAttrs(buttonAttrs(snapshot.label))" class="mz-button" :style="__mizarRpxStyle({ ...colors, ...scaleStyle, ...pressMotionVars })" :class="['mz-button--' + variant, 'mz-button--' + size, { 'mz-button--disabled': disabled || loading, 'mz-button--fluid': !light && !reduced && !disabled && !loading }]" :disabled="disabled || loading" :loading="!isAlipay && loading" :open-type="canActivateButton(disabled, loading) ? openType : undefined" @tap="tap" @getphonenumber="getPhoneNumber"><view v-if="isAlipay && loading" class="mz-button__spinner" :style="__mizarRpxStyle({ ...spinnerAnimation, borderTopColor: colors.color, borderRightColor: colors.color })" aria-hidden="true" /><ButtonSlotNodes :nodes="snapshot.nodes" /></button></template>
<style lang="scss">
@use '../theme' as theme;
.mz-button { @include theme.button-surface; @include theme.control-text; margin: 0; color: theme.$color-surface; }
.mz-button::after { border: none; }
.mz-button--fluid { @include theme.fluid-press; }
.mz-button--small { min-height: 64rpx; padding: 12rpx 20rpx; font-size: 24rpx; line-height: 36rpx; }
.mz-button--large { min-height: 96rpx; padding: 22rpx 28rpx; font-size: 30rpx; line-height: 44rpx; }
.mz-button--outline { background-color: theme.$color-surface; border: 1px solid theme.$color-primary; color: theme.$color-primary; }
.mz-button--text { background-color: transparent; border: none; color: theme.$color-primary; }
.mz-button--disabled { opacity: .5; }
.mz-button__spinner { flex-shrink: 0; width: 28rpx; height: 28rpx; margin-right: 12rpx; border: 4rpx solid transparent; border-radius: 50%; box-sizing: border-box; }
@keyframes mz-taro-button-turn { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
</style>
