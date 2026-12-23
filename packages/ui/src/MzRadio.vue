<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
import { useFormField } from './form-context.ts';
import { mz } from '@mizar/core';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ modelValue?: string | number; value: string | number; label?: string; disabled?: boolean }>(), { label: '' });
const emit = defineEmits<{ 'update:modelValue': [value: string | number]; change: [value: string | number] }>();
const validateField = useFormField();
function select() {
  if (props.disabled || props.modelValue === props.value) return;
  emit('update:modelValue', props.value); emit('change', props.value);
  mz?.uiHaptic?.('selection');
  validateField();
}
</script>
<template><MzView class="mz-radio" role="radio" :aria-checked="modelValue === value ? 'true' : 'false'" :aria-disabled="disabled ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" :accessibility-label="label" v-bind="$attrs" :class="{ 'mz-radio--selected': modelValue === value, 'mz-radio--disabled': disabled }" @tap="select"><MzView class="mz-radio__circle"><MzView v-if="modelValue === value" class="mz-radio__dot" /></MzView><MzText class="mz-radio__label"><slot>{{ label }}</slot></MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-radio { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; }
.mz-radio__circle { display: flex; align-items: center; justify-content: center; width: 44rpx; height: 44rpx; flex-shrink: 0; border: 3rpx solid theme.$color-text-muted; border-radius: 24rpx; box-sizing: border-box; background-color: theme.$color-surface; }
.mz-radio__dot { width: 20rpx; height: 20rpx; border-radius: 10rpx; background-color: theme.$color-primary; }
.mz-radio__label { margin-left: 18rpx; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-radio--selected .mz-radio__circle { border-color: theme.$color-primary; }
.mz-radio--disabled { opacity: .4; }
</style>
