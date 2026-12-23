<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { MzView, MzText } from '@mizar/ui-platform';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ title: string; description?: string; value?: string | number; clickable?: boolean; disabled?: boolean; arrow?: boolean }>();
const emit = defineEmits<{ tap: [] }>();
function tap() { if (props.clickable && !props.disabled) emit('tap'); }
</script>
<template><MzView v-bind="$attrs" class="mz-cell" :class="{ 'mz-cell--disabled': disabled }" :role="clickable ? 'button' : undefined" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="title" @tap="tap"><slot name="icon" /><MzView class="mz-cell__main"><MzText class="mz-cell__title">{{ title }}</MzText><MzText v-if="description" class="mz-cell__description">{{ description }}</MzText></MzView><slot><MzText v-if="value !== undefined" class="mz-cell__value">{{ value }}</MzText></slot><UiGlyph v-if="arrow" class="mz-cell__arrow" name="arrow-right" /></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-cell { display: flex; flex-direction: row; align-items: center; width: 100%; min-width: 0; min-height: 104rpx; padding: 20rpx 0; box-sizing: border-box; }
.mz-cell__main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-cell__title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-cell__description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 38rpx; margin-top: 6rpx; }
.mz-cell__value { margin-left: 24rpx; max-width: 45%; flex-shrink: 1; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 42rpx; text-align: right; }
.mz-cell__arrow { margin-left: 24rpx; color: theme.$color-text-muted; font-size: 32rpx; line-height: 48rpx; }
.mz-cell--disabled { opacity: .5; }
</style>
