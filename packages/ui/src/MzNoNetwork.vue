<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ isConnected?: boolean; loading?: boolean; tips?: string; showSettings?: boolean }>(), { isConnected: true, tips: '网络连接已断开，请检查后重试' });
const emit = defineEmits<{ retry: []; settings: [] }>();
function retry() { if (!props.isConnected && !props.loading) emit('retry'); }
function settings() { if (!props.isConnected && props.showSettings && !props.loading) emit('settings'); }
defineExpose({ retry });
</script>
<template><MzView v-if="!isConnected" class="mz-no-network" role="status" aria-live="polite"><MzView class="mz-no-network__illustration"><UiGlyph class="mz-no-network__icon" name="wifi-off" /></MzView><MzText class="mz-no-network__text">{{ tips }}</MzText><MzButton class="mz-no-network__retry" :loading="loading" :disabled="loading" @tap="retry">{{ loading ? '正在重试' : '重试连接' }}</MzButton><MzButton v-if="showSettings" class="mz-no-network__settings" variant="text" :disabled="loading" @tap="settings">网络设置</MzButton><slot name="offline" /></MzView><slot v-else /></template>
<style lang="scss">@use './theme' as theme;.mz-no-network { display: flex; flex-direction: column; align-items: center; padding: 56rpx 40rpx; background-color: theme.$color-surface; border-radius: 36rpx; }.mz-no-network__illustration { display: flex; align-items: center; justify-content: center; width: 128rpx; height: 128rpx; border-radius: 44rpx; background-color: theme.$color-primary-soft; }.mz-no-network__icon { font-size: 64rpx; line-height: 80rpx; color: theme.$color-primary; }.mz-no-network__text { font-size: 28rpx; line-height: 48rpx; color: theme.$color-text-secondary; text-align: center; margin: 24rpx 0 40rpx; }.mz-no-network__retry { min-width: 280rpx; }.mz-no-network__settings { margin-top: 16rpx; }</style>
