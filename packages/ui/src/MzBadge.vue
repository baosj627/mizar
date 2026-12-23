<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { formatTabBadge } from './tab-bar.ts';
const props = withDefaults(defineProps<{ value?: number | string; dot?: boolean; showZero?: boolean }>(), { value: 0 });
const label = computed(() => props.showZero && props.value === 0 ? '0' : formatTabBadge(props.value));
</script>
<template><MzView v-if="dot || label" class="mz-badge" :class="{ 'mz-badge--dot': dot }" :accessibility-label="dot ? '有新消息' : label"><MzText v-if="!dot" class="mz-badge__text">{{ label }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-badge { display: flex; align-items: center; justify-content: center; align-self: flex-start; min-width: 40rpx; height: 40rpx; padding: 0 12rpx; border-radius: 20rpx; background-color: theme.$color-primary; box-sizing: border-box; }
.mz-badge__text { color: theme.$color-on-primary; font-size: 22rpx; line-height: 36rpx; }
.mz-badge--dot { width: 16rpx; min-width: 16rpx; height: 16rpx; padding: 0; }
</style>
