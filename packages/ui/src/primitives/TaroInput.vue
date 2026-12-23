<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { normalizeInputValue, readInputValue } from '../input.ts';
import type { MzInputProps } from '../input.ts';
import { useFormField } from '../form-context.ts';
import { normalizeStyle, useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { useTaroInputFocus } from './use-taro-input-focus.ts';
import { createTaroTextInputMode } from './taro-text-input-mode.ts';
import type { MizarError } from '@mizar/core';
import { inputFontStyle } from '../font-scale.ts';
import { useUiConfig } from '../ui-config.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzInputProps>(), { modelValue: '', placeholder: '', type: 'text', maxlength: -1 });
const emit = defineEmits<{ 'update:modelValue': [value: string]; input: [value: string]; blur: [value: string]; focus: [value: string]; confirm: [value: string]; unavailable: [error: MizarError] }>();
const validateField = useFormField();
const attrs = useAttrs();
const inputMode = createTaroTextInputMode();
const config = useUiConfig();
function surfaceStyle() { return normalizeStyle([attrs.style, inputFontStyle(config.value.fontScale)]); }
const focusOwner = useTaroInputFocus(props, attrs, error => emit('unavailable', error));
function focused(event: unknown) { focusOwner.observe(true); emit('focus', normalizeInputValue(event)); }
function blurred(event: unknown) { focusOwner.observe(false); blur(event); }
function input(event: unknown) { if (props.disabled) return; const value = normalizeInputValue(event); emit('update:modelValue', value); emit('input', value); }
function blur(event: unknown) { emit('blur', readInputValue(event) ?? props.modelValue); validateField(); }
</script>
<template><input v-bind="__mizarRpxAttrs(inputMode({ ...taroAccessibilityAttrs(attrs, { 'aria-role': 'textbox' }), 'aria-disabled': !!disabled, ...focusOwner.props(), style: surfaceStyle() }, props))" :id="focusOwner.id" class="mz-input" :class="{ 'mz-input--disabled': disabled }" :value="modelValue" :placeholder="placeholder" placeholder-class="mz-input__placeholder" :type="type" :password="password" :disabled="disabled" :maxlength="maxlength" @input="input" @blur="blurred" @focus="focused" @confirm="emit('confirm', normalizeInputValue($event))" /></template>
<style lang="scss">
@use '../theme' as theme;
.mz-input { @include theme.input-surface; }
.mz-input__placeholder { color: theme.$color-text-muted; }
.mz-input--disabled { opacity: .5; }
</style>
