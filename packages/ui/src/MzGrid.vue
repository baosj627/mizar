<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzImage } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { selectionOptions } from './selection.ts';
import type { MzGridItem } from './content.ts';
const props = withDefaults(defineProps<{ items: MzGridItem[]; columns?: number; bordered?: boolean; disabled?: boolean }>(), { columns: 3, bordered: false });
const emit = defineEmits<{ select: [item: MzGridItem] }>();
const items = computed(() => selectionOptions(props.items));
const width = computed(() => 100 / boundedInteger(props.columns, 3, 1, 6) + '%');
function select(item: MzGridItem) { if (!props.disabled && !item.disabled && items.value.includes(item)) emit('select', item); }
</script>
<template><MzView class="mz-grid" :class="{ 'mz-grid--bordered': bordered }"><MzView v-for="(item, index) in items" :key="item.value" class="mz-grid__item" :class="{ 'mz-grid__item--disabled': disabled || item.disabled }" :style="{ width }" role="button" :aria-disabled="disabled || item.disabled ? 'true' : undefined" :accessibility-label="item.label" :aria-label="item.label" @tap="select(item)"><slot name="item" :item="item" :index="index"><MzImage v-if="item.icon" class="mz-grid__icon" :src="item.icon" alt="" /><MzText class="mz-grid__label">{{ item.label }}</MzText><MzText v-if="item.description" class="mz-grid__description">{{ item.description }}</MzText></slot></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-grid { display: flex; flex-direction: row; flex-wrap: wrap; }
.mz-grid__item { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; min-height: 152rpx; padding: 24rpx 16rpx; box-sizing: border-box; }
.mz-grid__icon { width: 60rpx; height: 60rpx; margin-bottom: 16rpx; }
.mz-grid__label { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; text-align: center; }
.mz-grid__description { margin-top: 6rpx; color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; text-align: center; }
.mz-grid--bordered { border-top: 1px solid theme.$color-border; border-left: 1px solid theme.$color-border; }
.mz-grid--bordered .mz-grid__item { border-right: 1px solid theme.$color-border; border-bottom: 1px solid theme.$color-border; }
.mz-grid__item--disabled { opacity: .4; }
</style>
