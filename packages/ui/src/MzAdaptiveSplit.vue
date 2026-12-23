<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { useAdaptiveSplit, type AdaptiveSplitLayout } from './adaptive-split.ts';
import { provideResponsiveStyle } from './responsive.ts';
const props = withDefaults(defineProps<{
  layout?: AdaptiveSplitLayout;
  disabled?: boolean;
  overlayWhenSingle?: boolean;
  /** 常驻副栏在单栏下是否有正在交互的浮层。不传时保留原有行为。 */
  overlayActive?: boolean;
}>(), { overlayActive: true });
// 可传入宿主同一份布局快照；未传时由组件自行订阅窗口。
const local = props.layout ? undefined : useAdaptiveSplit({ disabled: () => !!props.disabled });
const state = computed<AdaptiveSplitLayout>(() => props.layout ?? local?.layout.value
  ?? { split: false, units: {}, secondaryBodyHeight: 0 });
// event-through 只处理 Lynx 事件；空闲的全屏 UIView 仍会截住下层原生分页和滚动手势。
// 只让副栏退出命中，不卸载插槽，也不打断抽屉收起动画。真正分栏时右侧始终可操作。
const interactive = computed(() => state.value.split || props.overlayActive);
const rootStyle = computed(() => ({
  position: 'relative', width: '100%', height: '100%', overflow: 'hidden', ...state.value.units
}));
provideResponsiveStyle(computed(() => state.value.units));
</script>
<template>
  <MzView class="mz-adaptive-split" :style="rootStyle">
    <MzView class="mz-adaptive-split__primary" :style="{ width: state.split ? '50%' : '100%' }">
      <slot :split="state.split" />
    </MzView>
    <MzView v-if="state.split || overlayWhenSingle" class="mz-adaptive-split__secondary"
      :flatten="false" :native-interaction-enabled="interactive" :user-interaction-enabled="interactive"
      :event-through="!state.split" :style="{ width: state.split ? '50%' : '100%', pointerEvents: state.split ? 'auto' : 'none' }">
      <slot name="secondary" :split="state.split" :body-height="state.secondaryBodyHeight" />
    </MzView>
  </MzView>
</template>
<style lang="scss">
.mz-adaptive-split__primary { position: relative; height: 100%; overflow: hidden; }
.mz-adaptive-split__secondary { position: absolute; top: 0; right: 0; height: 100%; overflow: hidden; }
</style>
