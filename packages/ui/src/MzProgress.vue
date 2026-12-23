<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { boundedInteger, progressPercentage } from './controls.ts';
import type { MzProgressStatus } from './controls.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ percentage?: number; status?: MzProgressStatus; showText?: boolean; height?: number; label?: string }>(), { percentage: 0, status: 'normal', showText: true, label: '进度' });
const designPx = useDesignPx();
const percentage = computed(() => progressPercentage(props.percentage));
const height = computed(() => props.height === undefined ? designPx(8) : boundedInteger(props.height, 8, 2, 32));
</script>
<template><MzView class="mz-progress" :class="'mz-progress--' + status" role="progressbar" :aria-label="label" :aria-valuemin="0" :aria-valuemax="100" :aria-valuenow="percentage" :aria-valuetext="percentage + '%'"><MzView class="mz-progress__track" :style="{ height: height + 'px', borderRadius: height + 'px' }"><MzView class="mz-progress__fill" :style="{ width: percentage + '%', height: height + 'px', borderRadius: height + 'px' }" /></MzView><MzText v-if="showText" class="mz-progress__text">{{ percentage }}%</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-progress { display: flex; flex-direction: row; align-items: center; min-height: 48rpx; }
.mz-progress__track { flex: 1; min-width: 0; overflow: hidden; background-color: theme.$color-surface-muted; }
.mz-progress__fill { background-color: theme.$color-primary; }
.mz-progress__text { width: 96rpx; flex-shrink: 0; margin-left: 16rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; text-align: right; }
.mz-progress--success .mz-progress__fill { background-color: theme.$color-success; }
.mz-progress--warning .mz-progress__fill { background-color: theme.$color-warning; }
.mz-progress--error .mz-progress__fill { background-color: theme.$color-danger; }
</style>
