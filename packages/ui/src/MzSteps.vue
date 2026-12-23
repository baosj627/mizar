<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
import { stepStatus } from './controls.ts';
import type { MzStepItem } from './controls.ts';
const props = withDefaults(defineProps<{ items: MzStepItem[]; current?: number; direction?: 'row' | 'column'; clickable?: boolean; label?: string }>(), { current: 0, direction: 'column', label: '步骤' });
const emit = defineEmits<{ select: [index: number] }>();
function select(index: number) { if (props.clickable && props.items[index] && !props.items[index].disabled) emit('select', index); }
</script>
<template><MzView class="mz-steps" :class="'mz-steps--' + direction" role="list" :aria-label="label"><MzView v-for="(item, index) in items" :key="index" class="mz-steps__item" :class="['mz-steps__item--' + stepStatus(item, index, current), { 'mz-steps__item--disabled': item.disabled }]" :role="clickable ? 'button' : 'listitem'" :aria-current="stepStatus(item, index, current) === 'process' ? 'step' : undefined" :aria-disabled="item.disabled ? 'true' : undefined" :accessibility-label="item.title" :aria-label="item.title" @tap="select(index)"><MzView class="mz-steps__marker"><MzText class="mz-steps__number">{{ stepStatus(item, index, current) === 'finish' ? '✓' : stepStatus(item, index, current) === 'error' ? '!' : index + 1 }}</MzText></MzView><MzView class="mz-steps__content"><MzText class="mz-steps__title">{{ item.title }}</MzText><MzText v-if="item.description" class="mz-steps__description">{{ item.description }}</MzText></MzView></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-steps { display: flex; flex-direction: column; }
.mz-steps__item { display: flex; flex-direction: row; align-items: flex-start; min-height: 108rpx; padding: 10rpx 0; box-sizing: border-box; }
.mz-steps__marker { display: flex; align-items: center; justify-content: center; width: 56rpx; height: 56rpx; flex-shrink: 0; border-radius: 28rpx; background-color: theme.$color-surface-muted; }
.mz-steps__number { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-steps__content { display: flex; flex-direction: column; flex: 1; min-width: 0; margin-left: 20rpx; padding: 4rpx 0 16rpx; }
.mz-steps__title { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 48rpx; }
.mz-steps__description { margin-top: 6rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.mz-steps__item--process .mz-steps__marker { background-color: theme.$color-primary; }
.mz-steps__item--process .mz-steps__number { color: theme.$color-on-primary; }
.mz-steps__item--process .mz-steps__title { color: theme.$color-primary; font-weight: 600; }
.mz-steps__item--finish .mz-steps__marker { background-color: theme.$color-primary-soft; }
.mz-steps__item--finish .mz-steps__number { color: theme.$color-primary; }
.mz-steps__item--error .mz-steps__marker { background-color: theme.$color-danger; }
.mz-steps__item--error .mz-steps__number { color: theme.$color-on-primary; }
.mz-steps__item--error .mz-steps__title { color: theme.$color-danger; }
.mz-steps__item--disabled { opacity: .4; }
.mz-steps--row { flex-direction: row; flex-wrap: wrap; }
.mz-steps--row .mz-steps__item { flex: 1; min-width: 240rpx; padding-right: 24rpx; }
</style>
