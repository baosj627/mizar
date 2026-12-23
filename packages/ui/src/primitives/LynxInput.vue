<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { normalizeInputValue } from '../input.ts';
import type { MzInputProps } from '../input.ts';
import { useLynxInput } from './use-lynx-input.ts';
import { useUiConfig } from '../ui-config.ts';
import { normalizeStyle, useAttrs } from '@mizar/vue';
import { useInputFocus } from '../use-input-focus.ts';
import { requestLynxInputFocus } from './lynx-input-focus.ts';
import { canQueryLynxRects } from './scroll-query.ts';
import type { MizarError } from '@mizar/core';
import { inputFontStyle } from '../font-scale.ts';
import { createLynxInputSelection } from './lynx-input-selection.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzInputProps>(), { modelValue: '', placeholder: '', type: 'text', maxlength: -1 });
const emit = defineEmits<{ 'update:modelValue': [value: string]; input: [value: string]; blur: [value: string]; focus: [value: string]; confirm: [value: string]; unavailable: [error: MizarError] }>();
const { element, input, blur, compositionStart, compositionEnd, nativeMaxlength, valueProps, composing } = useLynxInput(props, emit);
const config = useUiConfig();
const attrs = useAttrs();
const focusOwner = useInputFocus({ inputId: () => props.inputId, nativeId: typeof attrs.id === 'string' ? attrs.id : undefined, enabled: () => !props.disabled, available: canQueryLynxRects, request: requestLynxInputFocus, selection: createLynxInputSelection(undefined, undefined, () => composing.value), unavailable: error => emit('unavailable', error) });
function focused(event: unknown) { focusOwner.observe(true); emit('focus', normalizeInputValue(event)); }
function blurred(event: unknown) { focusOwner.observe(false); blur(event); }
// Resolve on render: Vue's attrs are current but deliberately not reactive.
function surfaceStyle() {
  const style = normalizeStyle([{ color: config.value.theme.text, backgroundColor: config.value.theme.surface, borderColor: config.value.theme.border }, attrs.style, inputFontStyle(config.value.fontScale)]);
  return typeof style === 'object' && style !== null ? style : {};
}
</script>
<template><input ref="element" v-bind="__mizarRpxAttrs({ ...$attrs, ...valueProps, style: surfaceStyle() })" :id="focusOwner.id" class="mz-input" :class="{ 'mz-input--disabled': disabled }" :placeholder="placeholder" :placeholder-color="config.theme.textMuted" :text-color="surfaceStyle().color" :type="password ? 'password' : type" :maxlength="nativeMaxlength" :disabled="disabled ? true : undefined" @input="input" @compositionstart="compositionStart" @compositionend="compositionEnd" @blur="blurred" @focus="focused" @confirm="emit('confirm', normalizeInputValue($event))" /></template>
<style lang="scss">
@use '../theme' as theme;
.mz-input { @include theme.input-surface; }
.mz-input--disabled { opacity: .5; }
</style>
