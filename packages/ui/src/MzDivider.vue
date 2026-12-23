<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
defineProps<{ label?: string }>();
</script>
<template><MzView class="mz-divider"><MzView class="mz-divider__line" /><MzText v-if="label" class="mz-divider__label">{{ label }}</MzText><MzView v-if="label" class="mz-divider__line" /></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-divider { display: flex; flex-direction: row; align-items: center; width: 100%; margin: 32rpx 0; }
.mz-divider__line { flex: 1; min-width: 0; height: 2rpx; background-color: theme.$color-border; }
.mz-divider__label { margin: 0 24rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
</style>
