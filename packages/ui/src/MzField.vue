<script setup lang="ts">
import { computed, inject, nextTick, ref } from '@mizar/vue';
import { MzView, MzText, MzInput, MzTextarea } from '@mizar/ui-platform';
import { formContextKey } from './form-context.ts';
import type { FormContext } from './form-context.ts';
import { fieldText, portableSize } from './vant-forms-navigation.ts';
import { useUiConfig } from './ui-config.ts';
import type { MizarError } from '@mizar/core';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ modelValue?: string; name?: string; inputId?: string; label?: string; type?: 'text' | 'digit' | 'number' | 'password' | 'textarea'; placeholder?: string; readonly?: boolean; disabled?: boolean; required?: boolean; clearable?: boolean; clearTrigger?: 'focus' | 'always'; formatter?: (value: string) => string; formatTrigger?: 'onChange' | 'onBlur'; error?: boolean; errorMessage?: string; labelWidth?: number | string; labelAlign?: 'left' | 'center' | 'right' | 'top'; inputAlign?: 'left' | 'center' | 'right'; maxlength?: number; showWordLimit?: boolean; colon?: boolean; border?: boolean; textareaHeight?: number }>(), { modelValue: '', label: '', type: 'text', placeholder: '', readonly: false, disabled: undefined, required: false, clearable: false, clearTrigger: 'focus', formatTrigger: 'onChange', errorMessage: '', labelAlign: 'left', inputAlign: 'left', maxlength: -1, showWordLimit: false, colon: false, border: false });
const emit = defineEmits<{ 'update:modelValue': [value: string]; input: [value: string]; focus: [value: string]; blur: [value: string]; confirm: [value: string]; clear: []; tap: []; unavailable: [error: MizarError] }>();
const config = useUiConfig();
const disabled = computed(() => props.disabled ?? config.value.disabled);
const focused = ref(false);
const form = inject<FormContext | undefined>(formContextKey, undefined);
const message = computed(() => props.errorMessage || (props.name ? form?.errors.value[props.name] : '') || '');
const invalid = computed(() => props.error || !!message.value);
const text = computed(() => fieldText(props.modelValue, props.maxlength));
const canClear = computed(() => props.clearable && !disabled.value && !props.readonly && !!text.value && (props.clearTrigger === 'always' || focused.value));
const inputStyle = computed(() => ({ textAlign: props.inputAlign, color: invalid.value ? config.value.theme.danger : config.value.theme.text, backgroundColor: config.value.theme.surface, borderWidth: '0px', paddingLeft: '0px', paddingRight: '0px' }));
function normalized(value: string, trigger: 'onChange' | 'onBlur') {
  let next = fieldText(value, props.maxlength);
  if (props.formatter && props.formatTrigger === trigger) next = fieldText(props.formatter(next), props.maxlength);
  return next;
}
function input(value: string) { if (disabled.value || props.readonly) return; const next = normalized(value, 'onChange'); emit('update:modelValue', next); emit('input', next); }
function focus(value: string) { if (disabled.value || props.readonly) return; focused.value = true; emit('focus', value); }
function blur(value: string) { focused.value = false; if (disabled.value || props.readonly) return; const next = normalized(value, 'onBlur'); if (next !== props.modelValue) emit('update:modelValue', next); emit('blur', next); if (props.name) void nextTick(() => form?.validateField(props.name!)); }
function clear() { if (!canClear.value) return; emit('update:modelValue', ''); emit('input', ''); emit('clear'); }
function confirm(value: string) { if (!disabled.value && !props.readonly) emit('confirm', normalized(value, 'onChange')); }
</script>
<template>
  <MzView v-bind="$attrs" class="mz-field" :class="{ 'mz-field--top': labelAlign === 'top', 'mz-field--disabled': disabled, 'mz-field--border': border, 'mz-field--invalid': invalid }" @tap="!disabled && emit('tap')">
    <MzView class="mz-field__label" :style="{ width: labelAlign === 'top' ? '100%' : labelWidth === undefined ? '168rpx' : portableSize(labelWidth, 84), justifyContent: labelAlign === 'right' ? 'flex-end' : labelAlign === 'center' ? 'center' : 'flex-start' }"><slot name="left-icon" /><MzText v-if="required" class="mz-field__required">*</MzText><slot name="label"><MzText class="mz-field__label-text">{{ label }}{{ colon && label ? '：' : '' }}</MzText></slot></MzView>
    <MzView class="mz-field__main"><MzView class="mz-field__body"><slot name="input" :value="text" :update="input">
      <MzText v-if="readonly" class="mz-field__readonly" :style="{ textAlign: inputAlign }">{{ text || placeholder }}</MzText>
      <component :is="type === 'textarea' ? MzTextarea : MzInput" v-else class="mz-field__control" :model-value="text" :input-id="inputId" :placeholder="placeholder" :disabled="disabled" :type="type === 'digit' || type === 'number' ? type : 'text'" :password="type === 'password'" :maxlength="maxlength" :height="textareaHeight === undefined ? designPx(96) : textareaHeight" :style="inputStyle" :aria-label="label || placeholder" :accessibility-label="label || placeholder" :aria-required="required ? 'true' : undefined" :aria-invalid="invalid ? 'true' : undefined" @input="input" @focus="focus" @blur="blur" @confirm="confirm" @unavailable="emit('unavailable', $event)" />
    </slot><MzView v-if="canClear" class="mz-field__clear" role="button" aria-label="清空输入" accessibility-label="清空输入" @tap="clear"><MzText class="mz-field__clear-text">×</MzText></MzView><slot name="right-icon" /><MzView v-if="$slots.button" class="mz-field__button"><slot name="button" /></MzView></MzView><MzText v-if="showWordLimit && maxlength >= 0" class="mz-field__limit">{{ Array.from(text).length }} / {{ maxlength }}</MzText><slot name="error-message" :message="message"><MzText v-if="message" class="mz-field__error" role="alert">{{ message }}</MzText></slot><slot name="extra" /></MzView>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-field { display: flex; flex-direction: row; align-items: flex-start; padding: 16rpx 24rpx; background-color: theme.$color-surface; min-width: 0; box-sizing: border-box; }.mz-field--border { border-bottom: 1px solid theme.$color-surface-border-soft; }.mz-field--top { flex-direction: column; }.mz-field__label { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; flex-shrink: 0; padding-right: 20rpx; box-sizing: border-box; }.mz-field--top .mz-field__label { min-height: 56rpx; }.mz-field__label-text { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }.mz-field__required { color: theme.$color-danger; margin-right: 8rpx; }.mz-field__main { display: flex; flex-direction: column; flex: 1; min-width: 0; }.mz-field--top .mz-field__main { width: 100%; }.mz-field__body { display: flex; flex-direction: row; align-items: center; min-width: 0; }.mz-field__control { flex: 1; width: 0; min-width: 0; }.mz-field__readonly { flex: 1; min-height: 88rpx; color: theme.$color-text-secondary; font-size: 28rpx; line-height: 88rpx; }.mz-field__clear { width: 88rpx; min-height: 88rpx; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }.mz-field__clear-text { color: theme.$color-text-muted; font-size: 48rpx; }.mz-field__button { margin-left: 16rpx; flex-shrink: 0; }.mz-field__button .mz-button { width: auto; }.mz-field__error { color: theme.$color-danger; font-size: 24rpx; line-height: 40rpx; margin-top: 8rpx; }.mz-field__limit { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; text-align: right; }.mz-field--disabled { opacity: .5; }
</style>
<style lang="scss">
// A top label changes the main axis. Retaining flex: 1 here gives the native
// textarea a zero-height parent and lets the following field overlap it.
.mz-field--top .mz-field__main { flex: 0 0 auto; width: 100%; min-height: 0; }
.mz-field__body { width: 100%; flex-shrink: 0; }
.mz-field__error, .mz-field__limit { width: 100%; flex-shrink: 0; }
.mz-field__button { display: flex; flex-direction: row; align-items: center; }
</style>
