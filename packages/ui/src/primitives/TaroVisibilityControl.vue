<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import Taro from '@tarojs/taro';
import { onMounted, onHide, onReady, onShow, onUnmounted, watch } from '@mizar/vue';
import type { VisibilityControlProps } from '../lazy-load.ts';
const props = defineProps<VisibilityControlProps>(); const emit = defineEmits<{ change: [visible: boolean]; layout: [height: number]; unavailable: [error: unknown] }>();
let observer: ReturnType<typeof Taro.createIntersectionObserver> | undefined; let revision = 0; let alive = true; let shown = true;
function dispose() { ++revision; observer?.disconnect(); observer = undefined; }
function observe() {
  dispose(); if (!alive || !shown || !props.active) return; const version = revision;
  // Taro.nextTick waits for the mini-program render flush, not just Vue's VDOM.
  void Taro.nextTick(() => {
    if (!alive || !shown || !props.active || revision !== version) return;
    try {
      const page = Taro.getCurrentInstance().page;
      if (!page) throw new Error('Native page is not ready for visibility observation');
      observer = Taro.createIntersectionObserver(page, { thresholds: [0], initialRatio: 0 });
      observer.relativeToViewport().observe('#' + props.id, result => {
        if (!alive || !shown || !props.active || revision !== version) return;
        if (result.errMsg || typeof result.intersectionRatio !== 'number' || !Number.isFinite(result.intersectionRatio)) { emit('unavailable', new Error(result.errMsg || 'Invalid native visibility result')); return; }
        emit('change', result.intersectionRatio > 0);
      });
    } catch (error) { dispose(); emit('unavailable', error); }
  });
}
watch(() => [props.active, props.id], observe); onMounted(observe); onReady(observe);
onHide(() => { shown = false; dispose(); }); onShow(() => { shown = true; observe(); }); onUnmounted(() => { alive = false; dispose(); });
</script>
<template><view :id="id" class="mz-visibility-control" :style="__mizarRpxStyle({ height: height === undefined ? undefined : height + 'px', minHeight: minHeight === undefined ? undefined : minHeight + 'px' })"><slot /></view></template>
<style lang="scss">.mz-visibility-control { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; min-width: 0; }</style>
