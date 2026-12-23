<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ title: string; description?: string; actionText?: string; disabled?: boolean }>(), { description: '', actionText: '' });
const emit = defineEmits<{ action: [] }>();
function action() { if (!props.disabled) emit('action'); }
</script>
<template><MzView class="mz-section"><MzView class="mz-section__heading"><MzView class="mz-section__titles"><slot name="title"><MzText class="mz-section__title">{{ title }}</MzText><MzText v-if="description" class="mz-section__description">{{ description }}</MzText></slot></MzView><MzView v-if="actionText || $slots.action" class="mz-section__action" role="button" :aria-label="actionText || '更多'" :accessibility-label="actionText || '更多'" :aria-disabled="disabled ? 'true' : undefined" @tap="action"><slot name="action"><MzText class="mz-section__action-text">{{ actionText }}</MzText><UiGlyph class="mz-section__action-icon" name="arrow-right" /></slot></MzView></MzView><slot /></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-section { display: flex; flex-direction: column; }
.mz-section__heading { display: flex; flex-direction: row; align-items: center; margin-bottom: 20rpx; }
.mz-section__titles { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-section__title { color: theme.$color-text; font-size: 32rpx; line-height: 48rpx; font-weight: 700; }
.mz-section__description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.mz-section__action { display: flex; flex-direction: row; align-items: center; justify-content: center; min-height: 88rpx; padding-left: 24rpx; }
.mz-section__action-icon { margin-left: 8rpx; color: theme.$color-primary; font-size: 24rpx; line-height: 44rpx; }
.mz-section__action-text { color: theme.$color-primary; font-size: 26rpx; line-height: 44rpx; }
</style>
