<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText } from '@mizar/ui-platform';
withDefaults(defineProps<{ tone?: 'primary' | 'neutral' | 'success' | 'warning'; closable?: boolean; label?: string }>(), { tone: 'primary', label: '' });
const emit = defineEmits<{ close: [] }>();
</script>
<template><MzView class="mz-tag" :class="'mz-tag--' + tone"><MzText class="mz-tag__text"><slot>{{ label }}</slot></MzText><MzView v-if="closable" class="mz-tag__close" role="button" accessibility-label="移除标签" @tap="emit('close')"><UiGlyph class="mz-tag__text" name="close" /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-tag { display: flex; flex-direction: row; align-items: center; align-self: flex-start; flex-shrink: 0; max-width: 100%; padding: 6rpx 14rpx; border-radius: 10rpx; background-color: theme.$color-primary-soft; box-sizing: border-box; }
.mz-tag__text { min-width: 0; color: theme.$color-primary; font-size: 22rpx; line-height: 34rpx; }
.mz-tag__close { display: flex; align-items: center; justify-content: center; width: 56rpx; min-height: 56rpx; margin: -8rpx -14rpx -8rpx 4rpx; }
.mz-tag--neutral { background-color: theme.$color-surface-muted; .mz-tag__text { color: theme.$color-text-secondary; } }
.mz-tag--success { background-color: theme.$color-success-soft; .mz-tag__text { color: theme.$color-success; } }
.mz-tag--warning { background-color: theme.$color-warning-soft; .mz-tag__text { color: theme.$color-warning; } }
</style>
