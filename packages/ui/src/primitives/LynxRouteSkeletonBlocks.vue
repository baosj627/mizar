<script lang="ts">
declare const lynx: { __globalProps?: { mizarRouteSkeleton?: unknown } } | undefined;
// 只复用静态布局的结果，不引用组件实例。折叠、旋转和分栏改变单位时重新投影。
const staticRects = new WeakMap<object, { unit: number; fullUnit: number; json: string }>();
</script>

<script setup lang="ts">
import { computed, h } from '@mizar/vue';
import { useRpxRenderer } from '../use-rpx-renderer.ts';

const props = defineProps<{ blocks: readonly { style: Readonly<Record<string, string>> }[] }>();
const { style: blockStyle, units } = useRpxRenderer();
// 首次挂载时同步确认版本；旧基座和非矩形样式仍用 Lynx view，不等待桥接。
const native = typeof lynx !== 'undefined' && lynx?.__globalProps?.mizarRouteSkeleton === 1;
const rects = computed(() => {
  if (!native || !props.blocks.length || props.blocks.length > 32) return;
  const scale = Object.isFrozen(props.blocks) && units?.();
  const cached = scale && staticRects.get(props.blocks);
  if (scale && cached && cached.unit === scale.unit && cached.fullUnit === scale.fullUnit) return cached.json;
  const values: number[] = [];
  for (const block of props.blocks) {
    const style = blockStyle(block.style);
    const color = style['background-color'];
    if (Object.keys(style).length !== 6 || typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return;
    for (const key of ['left', 'top', 'width', 'height', 'border-radius']) {
      const v = style[key];
      if (typeof v !== 'string' || !/^\d+(?:\.\d+)?px$/.test(v)) return;
      const dp = parseFloat(v);
      if (!Number.isFinite(dp) || dp > 16384) return;
      values.push(dp);
    }
    values.push(parseInt(color.slice(1), 16));
  }
  const json = JSON.stringify(values);
  if (scale && props.blocks.every(block => Object.isFrozen(block) && Object.isFrozen(block.style))) {
    staticRects.set(props.blocks, { ...scale, json });
  }
  return json;
});
const NativeBlocks = () => h('mizar-route-skeleton', { class: 'mz-route-skeleton-layer', rects: rects.value });
</script>

<template>
  <NativeBlocks v-if="rects" />
  <template v-else>
    <view v-for="(block, index) in blocks" :key="index" class="mz-route-skeleton-block" :style="blockStyle(block.style)" />
  </template>
</template>

<style lang="scss">
.mz-route-skeleton-block { position: absolute; pointer-events: none; }
.mz-route-skeleton-layer { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
