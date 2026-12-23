<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
defineProps<{ title?: string; description?: string }>();
</script>
<template><MzView class="mz-card"><MzView v-if="title || description || $slots.header" class="mz-card__header"><slot name="header"><MzText v-if="title" class="mz-card__title">{{ title }}</MzText><MzText v-if="description" class="mz-card__description">{{ description }}</MzText></slot></MzView><slot /><MzView v-if="$slots.footer" class="mz-card__footer"><slot name="footer" /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-card { display: flex; flex-direction: column; padding: 32rpx; border-radius: theme.$radius-card; background-color: theme.$color-surface; box-sizing: border-box; }
.mz-card__header { display: flex; flex-direction: column; margin-bottom: 24rpx; }
.mz-card__title { color: theme.$color-text; font-size: 34rpx; line-height: 52rpx; font-weight: 700; }
.mz-card__description { margin-top: 8rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 42rpx; }
.mz-card__footer { margin-top: 28rpx; }
</style>
