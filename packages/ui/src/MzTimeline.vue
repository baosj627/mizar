<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
import type { MzTimelineItem } from './content.ts';
withDefaults(defineProps<{ items: MzTimelineItem[]; label?: string }>(), { label: '时间线' });
</script>
<template><MzView class="mz-timeline" role="list" :aria-label="label"><MzView v-for="(item, index) in items" :key="index" class="mz-timeline__item" :class="'mz-timeline__item--' + (item.status || 'normal')" role="listitem"><MzView class="mz-timeline__rail"><MzView class="mz-timeline__dot" /><MzView v-if="index < items.length - 1" class="mz-timeline__line" /></MzView><MzView class="mz-timeline__body"><slot name="item" :item="item" :index="index"><MzText v-if="item.time" class="mz-timeline__time">{{ item.time }}</MzText><MzText class="mz-timeline__title">{{ item.title }}</MzText><MzText v-if="item.content" class="mz-timeline__content">{{ item.content }}</MzText></slot></MzView></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-timeline { display: flex; flex-direction: column; }
.mz-timeline__item { display: flex; flex-direction: row; align-items: stretch; }
.mz-timeline__rail { display: flex; flex-direction: column; align-items: center; width: 40rpx; flex-shrink: 0; }
.mz-timeline__dot { width: 20rpx; height: 20rpx; margin-top: 14rpx; border-radius: 10rpx; background-color: theme.$color-border; flex-shrink: 0; }
.mz-timeline__line { width: 4rpx; flex: 1; min-height: 56rpx; margin-top: 8rpx; background-color: theme.$color-border; }
.mz-timeline__body { display: flex; flex-direction: column; flex: 1; min-width: 0; padding: 0 0 44rpx 20rpx; }
.mz-timeline__time { margin-bottom: 6rpx; color: theme.$color-text-muted; font-size: 22rpx; line-height: 36rpx; }
.mz-timeline__title { color: theme.$color-text; font-size: 28rpx; line-height: 48rpx; font-weight: 600; }
.mz-timeline__content { margin-top: 8rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-timeline__item--active .mz-timeline__dot { background-color: theme.$color-primary; }
.mz-timeline__item--success .mz-timeline__dot { background-color: theme.$color-success; }
.mz-timeline__item--error .mz-timeline__dot { background-color: theme.$color-danger; }
</style>
