<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import MzCheckbox from './MzCheckbox.vue';
import { checkboxBounds, selectedValues } from './controls.ts';
import { selectionOptions } from './selection.ts';
import type { MzCheckboxOption } from './controls.ts';
import type { MzSelectionValue } from './selection.ts';
const props = withDefaults(defineProps<{ modelValue?: MzSelectionValue[]; options: MzCheckboxOption[]; min?: number; max?: number; disabled?: boolean; direction?: 'row' | 'column'; label?: string }>(), { modelValue: () => [], min: 0, max: Number.MAX_SAFE_INTEGER, direction: 'column', label: '选择多项' });
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue[]]; change: [value: MzSelectionValue[]] }>();
const options = computed(() => selectionOptions(props.options));
const selected = computed(() => selectedValues(props.options, props.modelValue));
const bounds = computed(() => checkboxBounds(props.min, props.max));
function blocked(option: MzCheckboxOption) {
  return props.disabled || option.disabled || (selected.value.includes(option.value) ? selected.value.length <= bounds.value.min : selected.value.length >= bounds.value.max);
}
function toggle(option: MzCheckboxOption) {
  if (blocked(option) || !options.value.includes(option)) return;
  const next = selected.value.includes(option.value) ? selected.value.filter(value => value !== option.value) : [...selected.value, option.value];
  emit('update:modelValue', next); emit('change', [...next]);
}
</script>
<template><MzView class="mz-checkbox-group" :class="'mz-checkbox-group--' + direction" role="group" :aria-label="label"><MzCheckbox v-for="option in options" :key="option.value" class="mz-checkbox-group__item" :model-value="selected.includes(option.value)" :label="option.label" :disabled="blocked(option)" @update:model-value="toggle(option)" /></MzView></template>
<style lang="scss">
.mz-checkbox-group { display: flex; flex-direction: column; }
.mz-checkbox-group--row { flex-direction: row; flex-wrap: wrap; }
.mz-checkbox-group--row .mz-checkbox-group__item { margin-right: 40rpx; }
</style>
