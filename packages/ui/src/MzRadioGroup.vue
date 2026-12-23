<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import MzRadio from './MzRadio.vue';
export interface MzRadioOption { value: string | number; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{ modelValue?: string | number; options: MzRadioOption[]; disabled?: boolean; direction?: 'row' | 'column'; label?: string }>(), { direction: 'row', label: '选择一项' });
const emit = defineEmits<{ 'update:modelValue': [value: string | number]; change: [value: string | number] }>();
function select(value: string | number) { const option = props.options.find(item => item.value === value); if (!option || option.disabled || props.disabled || value === props.modelValue) return; emit('update:modelValue', value); emit('change', value); }
</script>
<template><MzView class="mz-radio-group" :class="'mz-radio-group--' + direction" role="radiogroup" :aria-label="label"><MzRadio v-for="item in options" :key="item.value" class="mz-radio-group__item" :model-value="modelValue" :value="item.value" :label="item.label" :disabled="disabled || item.disabled" @update:model-value="select" /></MzView></template>
<style lang="scss">
.mz-radio-group { display: flex; flex-direction: row; flex-wrap: wrap; }
.mz-radio-group__item { margin-right: 40rpx; }
.mz-radio-group--column { flex-direction: column; }
</style>
