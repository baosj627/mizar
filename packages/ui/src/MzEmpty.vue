<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText } from '@mizar/ui-platform';
withDefaults(defineProps<{ title?: string; description?: string }>(), { title: '暂无内容', description: '' });
</script>
<template><MzView class="mz-empty" role="status"><slot name="icon"><MzView class="mz-empty__illustration"><UiGlyph class="mz-empty__glyph" name="empty-page" /></MzView></slot><MzText class="mz-empty__title">{{ title }}</MzText><MzText v-if="description" class="mz-empty__description">{{ description }}</MzText><MzView v-if="$slots.default" class="mz-empty__action"><slot /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-empty { display: flex; flex-direction: column; align-items: center; padding: 64rpx 40rpx; }
.mz-empty__illustration { display: flex; align-items: center; justify-content: center; width: 144rpx; height: 144rpx; margin-bottom: 32rpx; border-radius: 48rpx; background-color: theme.$color-surface-muted; }
.mz-empty__glyph { color: theme.$color-text-muted; font-size: 92rpx; line-height: 112rpx; }
.mz-empty__title { color: theme.$color-text; font-size: 30rpx; line-height: 48rpx; text-align: center; }
.mz-empty__description { margin-top: 12rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; text-align: center; }
.mz-empty__action { margin-top: 36rpx; }
</style>
