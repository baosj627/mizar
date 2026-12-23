<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { computed, onHide, onShow, onUnmounted, ref, useOptionalPageContext, watch } from '@mizar/vue';
import { lazyLayoutHeight } from '../lazy-load.ts';
import type { VisibilityControlProps } from '../lazy-load.ts';
import { useNativeViewport } from '../native-viewport.ts';
const props = defineProps<VisibilityControlProps>();
const emit = defineEmits<{ change: [visible: boolean]; layout: [height: number]; unavailable: [error: unknown] }>();
const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
const page = native ? useOptionalPageContext() : null;
const shown = ref(true);
const viewport = native ? useNativeViewport(() => props.active) : undefined;
const layoutVersion = ref(0);
let alive = true;
watch(() => [props.height, props.minHeight, props.id], () => { layoutVersion.value++; }, { flush: 'sync' });
onUnmounted(() => { alive = false; layoutVersion.value++; });
if (viewport) watch(viewport.visible, value => { if (props.active) emit('change', value); });
else {
  // H5 保留既有曝光与页面显隐路径，不引入 App 调度策略。
  onHide(() => { shown.value = false; }); onShow(() => { shown.value = true; });
}
function change(visible: boolean) { if (props.active && shown.value) emit('change', visible); }
const visibilityAttrs = computed(() => viewport ? viewport.attrs.value : {
  'exposure-id': props.active && shown.value ? props.id : undefined,
  onUiappear: () => change(true), onUidisappear: () => change(false),
});
const layout = computed(() => {
  // 通过 v-bind 交付本轮闭包，避免模板缓存代理把旧事件转发给新的布局 epoch。
  const version = layoutVersion.value, natural = props.height === undefined;
  const exposure = viewport?.attrs.value;
  return (event: unknown) => {
    // 占位/上一轮挂载/旧曝光的迟到回调不得覆盖当前内容高度；不另增页面监听或测量任务。
    if (!native || !alive || !natural || version !== layoutVersion.value || page?.visible === false || page?.unloaded
        || exposure !== viewport?.attrs.value) return;
    const height = lazyLayoutHeight(event);
    if (height !== null) emit('layout', height);
  };
});
</script>
<template><view v-bind="{ ...visibilityAttrs, onLayoutchange: layout }" :id="id" class="mz-visibility-control"
  :style="__mizarRpxStyle({ height: height === undefined ? undefined : height + 'px', minHeight: minHeight === undefined ? undefined : minHeight + 'px' })"
  :flatten="false" :enable-exposure-ui-clip="native ? true : undefined"><slot /></view></template>
<style lang="scss">.mz-visibility-control { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; min-width: 0; }</style>
