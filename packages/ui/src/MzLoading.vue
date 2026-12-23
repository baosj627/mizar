<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { useUiConfig } from './ui-config.ts';
import { boundedInteger } from './controls.ts';
import { useDesignPx } from './responsive.ts';
import { useUiAnimation } from './use-ui-animation.ts';
const spinAnimation = useUiAnimation('mz-loading-icon-spin', 800);
const pulseAnimation = useUiAnimation('mz-loading-icon-pulse', 1050, 'ease-in-out');
const props = withDefaults(defineProps<{ type?: 'circular' | 'spinner' | 'dots'; size?: number; color?: string; textColor?: string; textSize?: number; vertical?: boolean; label?: string }>(), { type: 'circular', vertical: false, label: '加载中' });
const config = useUiConfig();
const designPx = useDesignPx();
const size = computed(() => props.size === undefined ? designPx(30) : boundedInteger(props.size, 30, 8, 128));
const textSize = computed(() => props.textSize === undefined ? designPx(14) : boundedInteger(props.textSize, 14, 8, 40));
const color = computed(() => props.color || config.value.theme.primary);
</script>
<template>
  <MzView class="mz-loading-icon" :class="{ 'mz-loading-icon--vertical': vertical }" role="status" aria-live="polite" :accessibility-label="label">
    <slot name="icon"><MzView :flatten="false" class="mz-loading-icon__animation" :class="'mz-loading-icon__animation--' + type" :style="{ width: size + 'px', height: size + 'px', ...(type === 'spinner' ? spinAnimation : {}) }" :accessibility-element="false" aria-hidden="true">
      <MzView v-if="type === 'circular'" :flatten="false" class="mz-loading-icon__ring" :style="{ ...spinAnimation, width: size + 'px', height: size + 'px', borderTopColor: color, borderRightColor: color, borderWidth: Math.max(2, size / 12) + 'px' }" />
      <template v-else-if="type === 'spinner'"><MzView v-for="index in 12" :key="index" class="mz-loading-icon__spoke" :style="{ width: Math.max(2, size / 15) + 'px', height: size / 4 + 'px', backgroundColor: color, opacity: index / 12, transform: 'rotate(' + index * 30 + 'deg) translateY(' + -size * .34 + 'px)' }" /></template>
      <template v-else><MzView v-for="index in 3" :key="index" :flatten="false" class="mz-loading-icon__dot" :style="{ ...pulseAnimation, width: Math.max(3, size / 6) + 'px', height: Math.max(3, size / 6) + 'px', backgroundColor: color, animationDelay: (index - 1) * .16 + 's' }" /></template>
    </MzView></slot>
    <MzText v-if="$slots.default" class="mz-loading-icon__text" :style="{ color: textColor || config.theme.textSecondary, fontSize: textSize + 'px' }"><slot /></MzText>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-loading-icon { display: flex; flex-direction: row; align-items: center; justify-content: center;
  &__animation { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  &__animation--dots { flex-direction: row; gap: 6rpx; }
  &__ring { box-sizing: border-box; border-style: solid; border-color: transparent; border-radius: 1998rpx; }
  &__spoke { position: absolute; border-radius: 4rpx; }
  &__dot { border-radius: 1998rpx; }
  &__text { margin-left: 16rpx; line-height: 44rpx; }
  &--vertical { flex-direction: column; .mz-loading-icon__text { margin-left: 0; margin-top: 16rpx; } }
}
@keyframes mz-loading-icon-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes mz-loading-icon-pulse { 0%, 100% { opacity: .35; transform: scale(.72); } 50% { opacity: 1; transform: scale(1); } }
</style>
