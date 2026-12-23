<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import { changeDateSegment, dateRange, dateSegmentValues, formatDateValue, initialDate } from './selection-date.ts';
import type { MzDateParts, MzDateSegment } from './selection-date.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ open: boolean; modelValue?: string; min?: string; max?: string; title?: string; disabled?: boolean; confirmText?: string; cancelText?: string; emptyText?: string }>(), { modelValue: '', min: '1900-01-01', max: '2100-12-31', title: '选择日期', emptyText: '暂无可选日期，请检查日期范围' });
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:modelValue': [value: string]; confirm: [value: string]; cancel: [] }>();
const draft = ref<MzDateParts>();
const segment = ref<MzDateSegment>('year');
const segments: { value: MzDateSegment; label: string }[] = [{ value: 'year', label: '年' }, { value: 'month', label: '月' }, { value: 'day', label: '日' }];
const range = computed(() => dateRange(props.min, props.max));
const values = computed(() => dateSegmentValues(segment.value, draft.value, range.value));
const formatted = computed(() => draft.value ? formatDateValue(draft.value) : '');
const designPx = useDesignPx();
const scrollTop = computed(() => Math.max(0, values.value.indexOf(draft.value?.[segment.value] ?? 0)) * designPx(48));
const scrollKey = computed(() => segment.value + ':' + props.min + ':' + props.max);
let settling = false;
watch(() => [props.open, props.modelValue], () => {
  if (!props.open) return;
  settling = false; segment.value = 'year'; draft.value = initialDate(props.modelValue, range.value);
}, { immediate: true });
watch(() => [props.min, props.max], () => { draft.value = initialDate(formatted.value || props.modelValue, range.value); });
function setSegment(value: MzDateSegment) { if (!props.disabled && !settling && props.open) segment.value = value; }
function select(value: number) {
  if (settling || !props.open || props.disabled || !draft.value || !range.value || !values.value.includes(value)) return;
  draft.value = changeDateSegment(draft.value, segment.value, value, range.value);
}
function confirm() {
  const value = formatted.value; const bounds = range.value;
  if (settling || !props.open || props.disabled || !value || !bounds || value < bounds.minValue || value > bounds.maxValue) return;
  settling = true; emit('update:modelValue', value); emit('update:open', false); emit('confirm', value);
}
function cancel() { if (settling || !props.open) return; settling = true; emit('update:open', false); emit('cancel'); }
</script>
<template>
  <MzSelectionPanel :open="open" :title="title" :item-count="values.length" :initial-scroll-top="scrollTop" :scroll-key="scrollKey" :confirm-disabled="disabled || !draft || !range" :confirm-text="confirmText" :cancel-text="cancelText" @confirm="confirm" @cancel="cancel">
    <template #heading>
      <MzText v-if="draft" class="mz-selection__summary mz-date-picker__value">{{ formatted }}</MzText>
      <MzView class="mz-selection__tabs"><MzView v-for="part in segments" :key="part.value" class="mz-selection__tab mz-date-picker__segment" :class="{ 'mz-selection__tab--active': segment === part.value }" role="tab" :aria-selected="segment === part.value ? 'true' : 'false'" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="'选择' + part.label" :aria-label="'选择' + part.label" @tap="setSegment(part.value)"><MzText class="mz-selection__tab-text">{{ draft ? draft[part.value] : '—' }} {{ part.label }}</MzText></MzView></MzView>
    </template>
    <MzView v-for="value in values" :key="segment + '-' + value" class="mz-selection__row mz-date-picker__option" :class="{ 'mz-selection__row--selected': draft && draft[segment] === value, 'mz-selection__row--disabled': disabled }" role="radio" :aria-checked="draft && draft[segment] === value ? 'true' : 'false'" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="String(value)" :aria-label="String(value)" @tap="select(value)"><MzText class="mz-selection__label">{{ value }} {{ segment === 'year' ? '年' : segment === 'month' ? '月' : '日' }}</MzText><MzText v-if="draft && draft[segment] === value" class="mz-selection__mark">✓</MzText></MzView>
    <MzText v-if="!values.length" class="mz-selection__empty">{{ emptyText }}</MzText>
    <template #hint>{{ disabled ? '当前选择器已禁用' : '有效范围：' + min + ' 至 ' + max }}</template>
  </MzSelectionPanel>
</template>
