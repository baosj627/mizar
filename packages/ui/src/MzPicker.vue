<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import { selectedOption, selectionOptions } from './selection.ts';
import type { MzPickerOption, MzSelectionValue } from './selection.ts';
const props = withDefaults(defineProps<{ open: boolean; modelValue?: MzSelectionValue | null; options: MzPickerOption[]; title?: string; disabled?: boolean; confirmText?: string; cancelText?: string; emptyText?: string }>(), { modelValue: null, title: '请选择', emptyText: '暂无可选项' });
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:modelValue': [value: MzSelectionValue]; confirm: [value: MzSelectionValue]; cancel: [] }>();
const draft = ref<MzSelectionValue | null>(null);
const options = computed(() => selectionOptions(props.options));
const selected = computed(() => selectedOption(props.options, draft.value));
let settling = false;
watch(() => [props.open, props.modelValue], () => {
  if (!props.open) return;
  settling = false;
  draft.value = selectedOption(props.options, props.modelValue)?.value ?? null;
}, { immediate: true });
watch(() => props.options, () => { if (!selected.value) draft.value = null; }, { deep: true });
function select(value: MzSelectionValue) {
  if (settling || !props.open || props.disabled || !selectedOption(props.options, value)) return;
  draft.value = value;
}
function confirm() {
  const option = selected.value;
  if (settling || !props.open || props.disabled || !option) return;
  settling = true;
  emit('update:modelValue', option.value); emit('update:open', false); emit('confirm', option.value);
}
function cancel() {
  if (settling || !props.open) return;
  settling = true; emit('update:open', false); emit('cancel');
}
</script>
<template>
  <MzSelectionPanel :open="open" :title="title" :item-count="options.length" :confirm-disabled="disabled || !selected" :confirm-text="confirmText" :cancel-text="cancelText" @confirm="confirm" @cancel="cancel">
    <MzView v-for="option in options" :key="option.value" class="mz-selection__row mz-picker__option" :class="{ 'mz-selection__row--selected': draft === option.value, 'mz-selection__row--disabled': disabled || option.disabled }" role="radio" :aria-checked="draft === option.value ? 'true' : 'false'" :aria-disabled="disabled || option.disabled ? 'true' : undefined" :accessibility-label="option.label" :aria-label="option.label" @tap="select(option.value)">
      <MzText class="mz-selection__label">{{ option.label }}</MzText><MzText v-if="draft === option.value" class="mz-selection__mark">✓</MzText>
    </MzView>
    <MzText v-if="!options.length" class="mz-selection__empty">{{ emptyText }}</MzText>
    <template #hint>{{ disabled ? '当前选择器已禁用' : selected ? '已选：' + selected.label : '请选择一个可用选项' }}</template>
  </MzSelectionPanel>
</template>
