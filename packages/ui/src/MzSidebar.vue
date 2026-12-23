<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { portableSize, selectionIndex } from './vant-forms-navigation.ts';
import type { MzSidebarItem } from './vant-forms-navigation.ts';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ modelValue?: number; items?: MzSidebarItem[]; disabled?: boolean; width?: number | string }>(), { modelValue: 0, items: () => [], disabled: undefined });
const emit = defineEmits<{ 'update:modelValue': [value: number]; change: [value: number]; select: [value: number] }>();
const config = useUiConfig();
const disabled = computed(() => props.disabled ?? config.value.disabled);
function select(index: number) { if (disabled.value || selectionIndex(index, props.items.length) < 0 || props.items[index].disabled) return; emit('select', index); if (index !== props.modelValue) { emit('update:modelValue', index); emit('change', index); } }
</script>
<template><MzView class="mz-sidebar" role="tablist" aria-orientation="vertical" :style="{ width: width === undefined ? '192rpx' : portableSize(width, 96) }"><MzView v-for="(item, index) in items" :key="index" class="mz-sidebar__item" :class="{ 'mz-sidebar__item--active': index === modelValue, 'mz-sidebar__item--disabled': disabled || item.disabled }" role="tab" :aria-selected="index === modelValue ? 'true' : 'false'" :aria-disabled="disabled || item.disabled ? 'true' : undefined" :aria-label="item.title" :accessibility-label="item.title" @tap="select(index)"><MzView v-if="index === modelValue" class="mz-sidebar__indicator" /><slot name="item" :item="item" :index="index" :active="index === modelValue"><MzText class="mz-sidebar__text">{{ item.title }}</MzText></slot><MzView v-if="item.dot || item.badge !== undefined" class="mz-sidebar__badge" :class="{ 'mz-sidebar__badge--dot': item.dot }"><MzText v-if="!item.dot" class="mz-sidebar__badge-text">{{ item.badge }}</MzText></MzView></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-sidebar { display: flex; flex-direction: column; flex-shrink: 0; background-color: theme.$color-surface-muted; border-radius: 16rpx; overflow: hidden; }
.mz-sidebar__item { position: relative; display: flex; flex-direction: row; align-items: center; flex-shrink: 0; min-height: 104rpx; padding: 24rpx 24rpx 24rpx 28rpx; box-sizing: border-box; }
.mz-sidebar__item--active { background-color: theme.$color-surface; }
.mz-sidebar__text { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; flex: 1; min-width: 0; }
.mz-sidebar__item--active .mz-sidebar__text { color: theme.$color-primary; font-weight: 600; }
.mz-sidebar__indicator { position: absolute; left: 0; top: 36rpx; width: 6rpx; height: 32rpx; border-radius: 4rpx; background-color: theme.$color-primary; }
.mz-sidebar__badge { display: flex; min-width: 32rpx; min-height: 32rpx; flex-shrink: 0; border-radius: 16rpx; padding: 0 8rpx; box-sizing: border-box; background-color: theme.$color-primary; align-items: center; justify-content: center; margin-left: 8rpx; }
.mz-sidebar__badge--dot { min-width: 12rpx; width: 12rpx; min-height: 12rpx; height: 12rpx; padding: 0; }
.mz-sidebar__badge-text { color: theme.$color-on-primary; font-size: 20rpx; line-height: 32rpx; }
.mz-sidebar__item--disabled { opacity: .4; }
</style>
