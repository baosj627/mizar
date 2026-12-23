<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText, MzInput, MzButton } from '@mizar/ui-platform';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ modelValue?: string; placeholder?: string; disabled?: boolean; clearable?: boolean; showAction?: boolean; actionText?: string }>(), { modelValue: '', placeholder: '搜索', clearable: true, showAction: true, actionText: '搜索' });
const emit = defineEmits<{ 'update:modelValue': [value: string]; search: [value: string]; clear: [] }>();
function update(value: string) { if (!props.disabled) emit('update:modelValue', value); }
function search() { if (!props.disabled) emit('search', props.modelValue.trim()); }
function clear() { if (props.disabled) return; emit('update:modelValue', ''); emit('clear'); }
</script>
<template><MzView class="mz-search"><MzView class="mz-search__field"><MzInput v-bind="$attrs" class="mz-search__input" :model-value="modelValue" :placeholder="placeholder" :disabled="disabled" @update:model-value="update" @confirm="search" /><MzView v-if="clearable && modelValue && !disabled" class="mz-search__clear" role="button" accessibility-label="清空搜索" @tap="clear"><UiGlyph class="mz-search__clear-text" name="close-circle-fill" /></MzView></MzView><MzButton v-if="showAction" class="mz-search__action" :disabled="disabled" @tap="search">{{ actionText }}</MzButton></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-search { display: flex; flex-direction: row; align-items: center; width: 100%; }
.mz-search__field { display: flex; flex-direction: row; align-items: center; flex: 1; min-width: 0; border-radius: 999rpx; background-color: theme.$color-surface-muted; }
.mz-search__input { flex: 1; min-width: 0; width: 0; border: none; background-color: transparent; }
.mz-search__clear { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; }
.mz-search__clear-text { color: theme.$color-text-secondary; font-size: 36rpx; line-height: 48rpx; }
.mz-search__action { width: 140rpx; margin-left: 16rpx; padding: 24rpx 12rpx; flex-shrink: 0; }
</style>
