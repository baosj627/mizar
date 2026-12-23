<script setup lang="ts">
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ status?: 'more' | 'loading' | 'finished' | 'error'; disabled?: boolean; moreText?: string; loadingText?: string; finishedText?: string; errorText?: string }>(), { status: 'more', moreText: '加载更多', loadingText: '加载中…', finishedText: '没有更多了', errorText: '加载失败，点击重试' });
const emit = defineEmits<{ load: []; retry: [] }>();
function activate() { if (props.disabled) return; if (props.status === 'more') emit('load'); if (props.status === 'error') emit('retry'); }
</script>
<template><MzView class="mz-load-more"><MzButton v-if="status === 'more' || status === 'error'" class="mz-load-more__action" variant="text" :disabled="disabled" @tap="activate">{{ status === 'error' ? errorText : moreText }}</MzButton><MzText v-else class="mz-load-more__status" role="status" :aria-busy="status === 'loading' ? 'true' : undefined">{{ status === 'loading' ? loadingText : finishedText }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-load-more { display: flex; align-items: center; justify-content: center; min-height: 100rpx; padding: 16rpx 0; }
.mz-load-more__status { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
</style>
