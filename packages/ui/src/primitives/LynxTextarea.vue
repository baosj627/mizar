<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs, style: __mizarRpxStyle } = __mizarUseRpxRenderer();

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
import { useDesignPx } from '../responsive.ts';
import { createLynxInputSelection } from './lynx-input-selection.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzInputProps & { height?: number }>(), { modelValue: '', placeholder: '', maxlength: -1 });
const designPx = useDesignPx();
const emit = defineEmits<{ 'update:modelValue': [value: string]; input: [value: string]; blur: [value: string]; focus: [value: string]; confirm: [value: string]; unavailable: [error: MizarError] }>();
const { element, input, blur, compositionStart, compositionEnd, nativeMaxlength, valueProps, composing } = useLynxInput(props, emit);
const config = useUiConfig();
const attrs = useAttrs();
const focusOwner = useInputFocus({ inputId: () => props.inputId, nativeId: typeof attrs.id === 'string' ? attrs.id : undefined, enabled: () => !props.disabled, available: canQueryLynxRects, request: requestLynxInputFocus, selection: createLynxInputSelection(undefined, undefined, () => composing.value), unavailable: error => emit('unavailable', error) });
function focused(event: unknown) { focusOwner.observe(true); emit('focus', normalizeInputValue(event)); }
function blurred(event: unknown) { focusOwner.observe(false); blur(event); }
// Web Core's built-in alias table maps input but not textarea. Reuse its
// actual x-textarea value/IME/event/method implementation rather than a generic
// HTML textarea whose value attribute does not update its live property.
const textareaTag = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? 'x-textarea' : 'textarea';
function surfaceStyle() {
  const style = normalizeStyle([{ color: config.value.theme.text, backgroundColor: config.value.theme.surface, borderColor: config.value.theme.border }, attrs.style, inputFontStyle(config.value.fontScale, true)]);
  return typeof style === 'object' && style !== null ? style : {};
}
</script>
<template><component :is="textareaTag" ref="element" v-bind="__mizarRpxAttrs({ ...$attrs, ...valueProps, style: surfaceStyle() })" :id="focusOwner.id" class="mz-textarea" :style="__mizarRpxStyle({ height: Math.max(designPx(44) * (config.fontScale ?? 1), height ?? designPx(120)) + 'px' })" :class="{ 'mz-textarea--disabled': disabled }" :placeholder="placeholder" :placeholder-color="config.theme.textMuted" :text-color="surfaceStyle().color" :maxlength="nativeMaxlength" :disabled="disabled ? true : undefined" @input="input" @compositionstart="compositionStart" @compositionend="compositionEnd" @blur="blurred" @focus="focused" @confirm="emit('confirm', normalizeInputValue($event))" /></template>
<style lang="scss">
@use '../theme' as theme;
.mz-textarea { @include theme.input-surface; padding: 24rpx 32rpx; }
.mz-textarea--disabled { opacity: .5; }
</style>
