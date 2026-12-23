<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import { paginationState } from './controls.ts';
const props = withDefaults(defineProps<{ modelValue?: number; total: number; pageSize?: number; disabled?: boolean }>(), { modelValue: 1, pageSize: 10 });
const emit = defineEmits<{ 'update:modelValue': [value: number]; change: [value: number] }>();
const state = computed(() => paginationState(props.total, props.pageSize, props.modelValue));
function change(offset: number) {
  const next = state.value.current + offset;
  if (props.disabled || next < 1 || next > state.value.pages) return;
  emit('update:modelValue', next); emit('change', next);
}
</script>
<template><MzView class="mz-pagination"><MzButton class="mz-pagination__previous" variant="outline" size="small" :disabled="disabled || state.current <= 1" @tap="change(-1)">上一页</MzButton><MzView class="mz-pagination__status" role="status" aria-live="polite"><MzText class="mz-pagination__page">{{ state.current }} / {{ state.pages }}</MzText><MzText class="mz-pagination__total">共 {{ state.total }} 条</MzText></MzView><MzButton class="mz-pagination__next" variant="outline" size="small" :disabled="disabled || state.current >= state.pages" @tap="change(1)">下一页</MzButton></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-pagination { display: flex; flex-direction: row; align-items: center; }
.mz-pagination__previous, .mz-pagination__next { width: 160rpx; min-width: 0; flex-shrink: 0; }
.mz-pagination__status { display: flex; flex-direction: column; align-items: center; flex: 1; min-width: 0; padding: 0 16rpx; }
.mz-pagination__page { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-pagination__total { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; }
</style>
