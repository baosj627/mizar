<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { normalizeInputValue, readInputValue } from '../input.ts';
import type { MzInputProps } from '../input.ts';
import { useFormField } from '../form-context.ts';
import { normalizeStyle, useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useTaroInputFocus } from './use-taro-input-focus.ts';
import type { MizarError } from '@mizar/core';
import { inputFontStyle } from '../font-scale.ts';
import { useUiConfig } from '../ui-config.ts';
import { useDesignPx } from '../responsive.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzInputProps & { height?: number }>(), { modelValue: '', placeholder: '', maxlength: -1 });
const designPx = useDesignPx();
const emit = defineEmits<{ 'update:modelValue': [value: string]; input: [value: string]; blur: [value: string]; focus: [value: string]; confirm: [value: string]; unavailable: [error: MizarError] }>();
const validateField = useFormField();
const attrs = useAttrs();
const config = useUiConfig();
function surfaceStyle() { return normalizeStyle([attrs.style, inputFontStyle(config.value.fontScale, true), { height: Math.max(designPx(44) * (config.value.fontScale ?? 1), props.height ?? designPx(120)) + 'px' }]); }
const focusOwner = useTaroInputFocus(props, attrs, error => emit('unavailable', error));
function focused(event: unknown) { focusOwner.observe(true); emit('focus', normalizeInputValue(event)); }
function blurred(event: unknown) { focusOwner.observe(false); blur(event); }
function input(event: unknown) { if (props.disabled) return; const value = normalizeInputValue(event); emit('update:modelValue', value); emit('input', value); }
function blur(event: unknown) { emit('blur', readInputValue(event) ?? props.modelValue); validateField(); }
</script>
<template><textarea v-bind="__mizarRpxAttrs({ ...taroAccessibilityAttrs(attrs, { 'aria-role': 'textbox' }), 'aria-disabled': !!disabled, ...focusOwner.props(), style: surfaceStyle() })" :id="focusOwner.id" class="mz-textarea" :class="{ 'mz-textarea--disabled': disabled }" :value="modelValue" :placeholder="placeholder" :maxlength="maxlength" :disabled="disabled" @input="input" @blur="blurred" @focus="focused" @confirm="emit('confirm', normalizeInputValue($event))" /></template>
<style lang="scss">
@use '../theme' as theme;
.mz-textarea { @include theme.input-surface; padding: 24rpx 32rpx; }
.mz-textarea--disabled { opacity: .5; }
</style>
