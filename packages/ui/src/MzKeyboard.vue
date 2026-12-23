<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import { applyKeypadKey, normalizeKeypad, applyCustomKeyboardKey, customKeyboardKeys, customKeyboardValue } from './keypad.ts';
import type { MzKeyboardKey } from './keypad.ts';
import { boundedInteger } from './controls.ts';
const props = withDefaults(defineProps<{ modelValue?: string; maxlength?: number; decimal?: boolean; disabled?: boolean; confirmText?: string; showConfirm?: boolean; keys?: MzKeyboardKey[]; columns?: number; label?: string }>(), { modelValue: '', maxlength: 32, decimal: false, confirmText: '完成', showConfirm: true, columns: 3, label: '键盘' });
const emit = defineEmits<{ 'update:modelValue': [value: string]; change: [value: string]; confirm: [value: string] }>();
const keys = computed<MzKeyboardKey[]>(() => props.keys ? customKeyboardKeys(props.keys) : ['1', '2', '3', '4', '5', '6', '7', '8', '9', props.decimal ? '.' : '', '0', 'delete'].map(value => ({ value, label: value === 'delete' ? '删除' : value, action: value === 'delete' ? 'delete' : undefined })));
function keyLabel(key: MzKeyboardKey) { return key.label || (key.action === 'delete' ? '删除一位' : key.value); }
function press(key: MzKeyboardKey) {
  if (props.disabled || key.disabled || !key.value || !keys.value.includes(key)) return;
  const next = props.keys ? applyCustomKeyboardKey(props.modelValue, key, props.maxlength) : applyKeypadKey(props.modelValue, key.value, props.decimal, props.maxlength);
  if (next === props.modelValue) return;
  emit('update:modelValue', next); emit('change', next);
}
function confirm() { if (!props.disabled) emit('confirm', props.keys ? customKeyboardValue(props.modelValue, props.maxlength) : normalizeKeypad(props.modelValue, props.decimal, props.maxlength)); }
</script>
<template><MzView class="mz-keyboard" role="group" :aria-label="label" :accessibility-label="label"><MzView class="mz-keyboard__keys"><MzView v-for="(key, index) in keys" :key="key.value || 'blank-' + index" class="mz-keyboard__cell" :style="{ width: 100 / boundedInteger(columns, 3, 1, 6) + '%' }"><MzView v-if="key.value" class="mz-keyboard__key" :class="{ 'mz-keyboard__key--disabled': disabled || key.disabled }" role="button" :aria-label="!props.keys && key.action === 'delete' ? '删除一位' : !props.keys && key.value === '.' ? '小数点' : keyLabel(key)" :accessibility-label="keyLabel(key)" :aria-disabled="disabled || key.disabled ? 'true' : undefined" @tap="press(key)"><MzText class="mz-keyboard__label">{{ keyLabel(key) }}</MzText></MzView></MzView></MzView><MzButton v-if="showConfirm" class="mz-keyboard__confirm" :disabled="disabled" @tap="confirm">{{ confirmText }}</MzButton></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-keyboard { display: flex; flex-direction: column; }
.mz-keyboard__keys { display: flex; flex-direction: row; flex-wrap: wrap; }
.mz-keyboard__cell { width: 33.333333%; padding: 8rpx; box-sizing: border-box; }
.mz-keyboard__key { display: flex; align-items: center; justify-content: center; min-height: 96rpx; border-radius: 20rpx; background-color: theme.$color-surface-muted; }
.mz-keyboard__label { color: theme.$color-text; font-size: 38rpx; line-height: 56rpx; font-weight: 600; }
.mz-keyboard__key--disabled { opacity: .4; }
.mz-keyboard__confirm { margin-top: 16rpx; }
</style>
