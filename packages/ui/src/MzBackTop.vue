<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { initialScrollOffset } from './scroll.ts';
import type { MzScrollHandle } from './scroll.ts';
import { boundedInteger } from './controls.ts';
const props = withDefaults(defineProps<{ scrollTop?: number; threshold?: number; target?: MzScrollHandle | null; animated?: boolean; disabled?: boolean; right?: number; bottom?: number; label?: string }>(), { scrollTop: 0, threshold: 240, animated: true, label: '返回顶部' });
const emit = defineEmits<{ tap: []; unavailable: [] }>();
const visible = computed(() => (initialScrollOffset(props.scrollTop) ?? 0) >= Math.max(1, initialScrollOffset(props.threshold) ?? 240));
function activate() { if (!visible.value || props.disabled) return; if (!props.target?.scrollTo({ top: 0, animated: props.animated })) { emit('unavailable'); return; } emit('tap'); }
</script>
<template><MzView v-if="visible" class="mz-back-top" :event-through="false" :class="{ 'mz-back-top--disabled': disabled }" :style="{ right: right === undefined ? '32rpx' : boundedInteger(right, 16, 0, 1000) + 'px', bottom: bottom === undefined ? '32rpx' : boundedInteger(bottom, 16, 0, 1000) + 'px' }" role="button" :aria-label="label" :accessibility-label="label" :aria-disabled="disabled ? 'true' : undefined" @tap="activate"><UiGlyph class="mz-back-top__icon" name="arrow-upward" /><MzText class="mz-back-top__label">{{ label }}</MzText></MzView></template>
<style lang="scss">@use './theme' as theme;@use './layers' as layers;.mz-back-top { position: absolute; z-index: layers.$floating; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 128rpx; min-height: 128rpx; border-radius: 40rpx; background-color: theme.$color-surface; box-shadow: 0 8rpx 32rpx rgba(31, 35, 48, .1); }.mz-back-top__icon { color: theme.$color-primary; font-size: 42rpx; line-height: 56rpx; }.mz-back-top__label { color: theme.$color-text-secondary; font-size: 20rpx; line-height: 36rpx; }.mz-back-top--disabled { opacity: .45; }</style>
