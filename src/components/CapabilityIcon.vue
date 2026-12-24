<script setup lang="ts">
import { demoIconAtlas, demoIconPositions } from '../icon-assets.ts';
import type { DemoIconName } from '../icon-assets.ts';
const props = withDefaults(defineProps<{ name: DemoIconName; size?: number; atlasSource?: string }>(), { size: 28 });
// Callers use the original 375-wide design-pixel size; CSS uses 750-based rpx.
const frameStyle = computed(() => ({ width: `${props.size * 2}rpx`, height: `${props.size * 2}rpx`, flexShrink: 0, position: 'relative', overflow: 'hidden' }));
const imageStyle = computed(() => {
  const [column, row] = demoIconPositions[props.name];
  const scale = props.size * 2 / demoIconAtlas.iconPixels;
  const cell = demoIconAtlas.cellPixels, inset = demoIconAtlas.gutterPixels;
  return { width: `${demoIconAtlas.columns * cell * scale}rpx`, height: `${demoIconAtlas.rows * cell * scale}rpx`, maxWidth: 'none', maxHeight: 'none', position: 'absolute', left: `${-(column * cell + inset) * scale}rpx`, top: `${-(row * cell + inset) * scale}rpx` };
});
</script>

<template><MzIcon v-if="name === 'back'" name="arrow-left" :size="`${size * 2}rpx`" color="var(--mz-color-text, #242629)" :style="{ width: `${size * 2}rpx`, height: `${size * 2}rpx`, flexShrink: 0, transform: 'scaleX(1.12) scaleY(0.96)' }" /><MzView v-else :style="frameStyle" :data-icon="name"><MzImage shared-bitmap :src="atlasSource || demoIconAtlas.source" alt="" mode="scaleToFill" :style="imageStyle" /></MzView></template>
