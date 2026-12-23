<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import { completeCascaderPath, hasCascaderChildren, resolveCascaderPath, selectedOption, selectionOptions } from './selection.ts';
import type { MzCascaderOption, MzSelectionValue } from './selection.ts';
const props = withDefaults(defineProps<{ open: boolean; modelValue?: MzSelectionValue[]; options: MzCascaderOption[]; title?: string; disabled?: boolean; confirmText?: string; cancelText?: string; emptyText?: string }>(), { modelValue: () => [], title: '级联选择', emptyText: '该层级暂无可选项' });
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:modelValue': [value: MzSelectionValue[]]; confirm: [value: MzSelectionValue[]]; cancel: [] }>();
const draft = ref<MzSelectionValue[]>([]);
const level = ref(0);
const path = computed(() => resolveCascaderPath(props.options, draft.value));
const complete = computed(() => completeCascaderPath(props.options, draft.value));
const tabs = computed(() => {
  const labels = path.value.map(option => option.label);
  if (!path.value.length || hasCascaderChildren(path.value[path.value.length - 1])) labels.push('请选择');
  return labels;
});
const options = computed(() => selectionOptions(level.value === 0 ? props.options : path.value[level.value - 1]?.children));
let settling = false;
function reset() {
  draft.value = resolveCascaderPath(props.options, props.modelValue).map(option => option.value);
  level.value = Math.max(0, tabs.value.length - 1);
}
watch(() => [props.open, props.modelValue], () => { if (props.open) { settling = false; reset(); } }, { immediate: true, deep: true });
watch(() => props.options, () => {
  draft.value = resolveCascaderPath(props.options, draft.value).map(option => option.value);
  level.value = Math.min(level.value, Math.max(0, tabs.value.length - 1));
}, { deep: true });
function setLevel(value: number) { if (!props.disabled && !settling && props.open && value >= 0 && value < tabs.value.length) level.value = value; }
function select(option: MzCascaderOption) {
  // A queued tap from the previous level must not select a same-ID child.
  if (settling || !props.open || props.disabled || selectedOption(options.value, option.value) !== option) return;
  if (draft.value[level.value] !== option.value) draft.value = [...draft.value.slice(0, level.value), option.value];
  if (hasCascaderChildren(option)) level.value += 1;
}
function confirm() {
  if (settling || !props.open || props.disabled || !complete.value) return;
  settling = true;
  emit('update:modelValue', [...draft.value]); emit('update:open', false); emit('confirm', [...draft.value]);
}
function cancel() { if (settling || !props.open) return; settling = true; emit('update:open', false); emit('cancel'); }
</script>
<template>
  <MzSelectionPanel :open="open" :title="title" :item-count="options.length" :scroll-key="level" :confirm-disabled="disabled || !complete" :confirm-text="confirmText" :cancel-text="cancelText" @confirm="confirm" @cancel="cancel">
    <template #heading><MzView class="mz-selection__tabs"><MzView v-for="(label, index) in tabs" :key="index" class="mz-selection__tab mz-cascader__level" :class="{ 'mz-selection__tab--active': level === index }" role="tab" :aria-selected="level === index ? 'true' : 'false'" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="'第' + (index + 1) + '级：' + label" :aria-label="'第' + (index + 1) + '级：' + label" @tap="setLevel(index)"><MzText class="mz-selection__tab-text">{{ label }}</MzText></MzView></MzView></template>
    <MzView v-for="option in options" :key="option.value" class="mz-selection__row mz-cascader__option" :class="{ 'mz-selection__row--selected': draft[level] === option.value, 'mz-selection__row--disabled': disabled || option.disabled }" role="radio" :aria-checked="draft[level] === option.value ? 'true' : 'false'" :aria-disabled="disabled || option.disabled ? 'true' : undefined" :accessibility-label="option.label" :aria-label="option.label" @tap="select(option)"><MzText class="mz-selection__label">{{ option.label }}</MzText><MzText class="mz-selection__mark">{{ hasCascaderChildren(option) ? '›' : draft[level] === option.value ? '✓' : '' }}</MzText></MzView>
    <MzText v-if="!options.length" class="mz-selection__empty">{{ emptyText }}</MzText>
    <template #hint>{{ disabled ? '当前选择器已禁用' : complete ? '路径已完整，可确认保存' : '请选择至最后一级' }}</template>
  </MzSelectionPanel>
</template>
