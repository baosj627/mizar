<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
const props = withDefaults(defineProps<{ loading?: boolean; rows?: number; title?: boolean; avatar?: boolean; animated?: boolean; label?: string }>(), { loading: true, rows: 3, title: true, avatar: false, animated: true, label: '加载中' });
const rows = computed(() => boundedInteger(props.rows, 3, 0, 20));
</script>
<template><MzView v-if="loading" class="mz-skeleton" :class="{ 'mz-skeleton--animated': animated }" role="status" aria-busy="true" :accessibility-label="label"><MzView v-if="avatar" class="mz-skeleton__avatar" :accessibility-element="false" /><MzView class="mz-skeleton__body" :accessibility-element="false"><MzView v-if="title" class="mz-skeleton__title" /><MzView v-for="index in rows" :key="index" class="mz-skeleton__row" :style="{ width: index === rows ? '62%' : '100%' }" /></MzView></MzView><slot v-else /></template>
<style lang="scss">
@use './theme' as theme;
.mz-skeleton { display: flex; flex-direction: row; align-items: flex-start; width: 100%; }
.mz-skeleton__avatar { width: 88rpx; height: 88rpx; margin-right: 24rpx; border-radius: 44rpx; background-color: theme.$color-surface-muted; flex-shrink: 0; }
.mz-skeleton__body { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-skeleton__title { width: 40%; height: 40rpx; margin-bottom: 36rpx; border-radius: 10rpx; background-color: theme.$color-surface-muted; }
.mz-skeleton__row { height: 28rpx; margin-bottom: 24rpx; border-radius: 8rpx; background-color: theme.$color-surface-muted; }
.mz-skeleton--animated { animation: mz-skeleton-pulse 1.4s ease-in-out infinite; }
@keyframes mz-skeleton-pulse { 0% { opacity: .55; } 50% { opacity: 1; } 100% { opacity: .55; } }
</style>
