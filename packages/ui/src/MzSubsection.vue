<script setup lang="ts">
import MzTabs from './MzTabs.vue';
import type { MzTabsItem } from './controls.ts';
import type { MzSelectionValue } from './selection.ts';
withDefaults(defineProps<{ modelValue?: MzSelectionValue; items: MzTabsItem[]; disabled?: boolean; label?: string }>(), { label: '分段选择' });
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue]; change: [value: MzSelectionValue] }>();
</script>
<template><MzTabs class="mz-subsection" :model-value="modelValue" :items="items" :disabled="disabled" :label="label" variant="segment" @update:model-value="emit('update:modelValue', $event)" @change="emit('change', $event)" /></template>
