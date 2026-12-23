<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { collapseOptions } from './controls.ts';
import type { MzCollapseItem } from './controls.ts';
import type { MzSelectionValue } from './selection.ts';
const props = withDefaults(defineProps<{ modelValue?: MzSelectionValue[]; items: MzCollapseItem[]; accordion?: boolean; disabled?: boolean }>(), { modelValue: () => [] });
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue[]]; change: [value: MzSelectionValue[]] }>();
const items = computed(() => collapseOptions(props.items));
const expanded = computed(() => {
  const values = [...new Set(props.modelValue)].filter(value => items.value.some(item => item.value === value));
  return props.accordion ? values.slice(0, 1) : values;
});
function toggle(value: MzSelectionValue) {
  const item = items.value.find(item => item.value === value);
  if (!item || props.disabled || item.disabled) return;
  const next = expanded.value.includes(value) ? expanded.value.filter(entry => entry !== value) : props.accordion ? [value] : [...expanded.value, value];
  emit('update:modelValue', next); emit('change', [...next]);
}
</script>
<template><MzView class="mz-collapse"><MzView v-for="(item, index) in items" :key="item.value" class="mz-collapse__item"><MzView class="mz-collapse__header" :class="{ 'mz-collapse__header--disabled': disabled || item.disabled }" role="button" :aria-expanded="expanded.includes(item.value) ? 'true' : 'false'" :aria-disabled="disabled || item.disabled ? 'true' : undefined" :accessibility-label="item.title" :aria-label="item.title" @tap="toggle(item.value)"><MzText class="mz-collapse__title">{{ item.title }}</MzText><UiGlyph class="mz-collapse__arrow" :name="expanded.includes(item.value) ? 'arrow-up' : 'arrow-down'" /></MzView><MzView v-if="expanded.includes(item.value)" class="mz-collapse__content"><slot name="item" :item="item" :index="index" :expanded="true"><MzText class="mz-collapse__text">{{ item.content }}</MzText></slot></MzView></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-collapse { display: flex; flex-direction: column; }
.mz-collapse__item { margin-bottom: 12rpx; padding: 0 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.mz-collapse__header { display: flex; flex-direction: row; align-items: center; min-height: 96rpx; padding: 20rpx 0; box-sizing: border-box; }
.mz-collapse__title { flex: 1; min-width: 0; color: theme.$color-text; font-size: 30rpx; line-height: 48rpx; }
.mz-collapse__arrow { margin-left: 24rpx; color: theme.$color-primary; font-size: 30rpx; line-height: 48rpx; }
.mz-collapse__header--disabled { opacity: .4; }
.mz-collapse__content { padding: 0 0 28rpx; }
.mz-collapse__text { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 48rpx; }
</style>
