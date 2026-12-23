<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ show?: boolean; title?: string; description?: string; type?: 'info' | 'success' | 'warning' | 'error'; closable?: boolean }>(), { show: true, title: '', description: '', type: 'info' });
const emit = defineEmits<{ 'update:show': [value: boolean]; close: [] }>();
let closing = false;
watch(() => props.show, show => { if (show) closing = false; });
function close() { if (closing || !props.show) return; closing = true; emit('update:show', false); emit('close'); }
</script>
<template><MzView v-if="show" class="mz-alert" :class="'mz-alert--' + type" :role="type === 'error' || type === 'warning' ? 'alert' : 'status'"><MzView class="mz-alert__content"><slot><MzText v-if="title" class="mz-alert__title">{{ title }}</MzText><MzText v-if="description" class="mz-alert__description">{{ description }}</MzText></slot></MzView><MzView v-if="closable" class="mz-alert__close" role="button" aria-label="关闭提示" accessibility-label="关闭提示" @tap="close"><UiGlyph class="mz-alert__close-text" name="close" /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-alert { display: flex; flex-direction: row; align-items: flex-start; padding: 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.mz-alert__content { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-alert__title { color: theme.$color-text; font-size: 28rpx; line-height: 48rpx; font-weight: 600; }
.mz-alert__description { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-alert__close { display: flex; align-items: center; justify-content: center; width: 88rpx; min-height: 88rpx; flex-shrink: 0; margin: -20rpx -20rpx -20rpx 0; }
.mz-alert__close-text { color: theme.$color-text-secondary; font-size: 32rpx; line-height: 48rpx; }
.mz-alert--success { background-color: theme.$color-success-soft; }.mz-alert--success .mz-alert__title { color: theme.$color-success; }
.mz-alert--warning { background-color: theme.$color-warning-soft; }.mz-alert--warning .mz-alert__title { color: theme.$color-warning; }
.mz-alert--error { background-color: theme.$color-primary-soft; }.mz-alert--error .mz-alert__title { color: theme.$color-danger; }
</style>
