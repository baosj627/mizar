<script setup lang="ts">
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import MzEmpty from './MzEmpty.vue';
import { useUiAnimation } from './use-ui-animation.ts';
const spinnerAnimation = useUiAnimation('mz-state-turn', 800);
withDefaults(defineProps<{ status?: 'loading' | 'empty' | 'error'; title?: string; description?: string; retryText?: string }>(), { status: 'loading', title: '', description: '', retryText: '重试' });
const emit = defineEmits<{ retry: [] }>();
</script>
<template><MzView v-if="status === 'loading'" class="mz-loading-state" role="status" aria-live="polite"><MzView :flatten="false" class="mz-loading-state__spinner" :style="spinnerAnimation" /><MzText class="mz-loading-state__text">{{ title || '加载中' }}</MzText></MzView><MzEmpty v-else :title="title || (status === 'error' ? '暂时无法加载' : '暂无内容')" :description="description"><MzButton v-if="status === 'error'" variant="outline" @tap="emit('retry')">{{ retryText }}</MzButton><slot v-else /></MzEmpty></template>
<style lang="scss">
@use './theme' as theme;
.mz-loading-state { display: flex; flex-direction: row; align-items: center; justify-content: center; padding: 60rpx 32rpx; }
.mz-loading-state__spinner { width: 40rpx; height: 40rpx; margin-right: 20rpx; border: 4rpx solid theme.$color-primary-soft; border-top-color: theme.$color-primary; border-radius: 24rpx; }
.mz-loading-state__text { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 48rpx; }
@keyframes mz-state-turn { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
</style>
