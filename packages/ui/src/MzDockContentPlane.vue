<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { DockOpticalHost, hasDockExtensionHost, type DockOptics } from './dock-optical-host.ts';
const props = defineProps<{
  contentRight?: number; railLeft?: number; railWidth?: number;
  optics?: DockOptics;
  /** 已有延伸到右栏的品牌装饰时，直接沿用原画，避免再次模糊、取色产生竖缝。 */
  continuousArtwork?: boolean;
  /** Opaque route/tab revision for a fresh palette, never page parameters or content. */
  ambientScene?: string;
  /** 页面声明的全窗底色；业务列和 Dock 共用，不在交界处另画蒙层。 */
  surfaceColor?: string;
  /** @deprecated 原反光配色参数仍可传入，bodyColor 仅作为共享画布底色的回退。 */
  headerColor?: string; bodyColor?: string; accentColor?: string;
}>();
const active = computed(() => Number.isFinite(props.railLeft) && (props.railLeft ?? 0) > 0
  && Number.isFinite(props.contentRight) && (props.contentRight ?? 0) > 0
  && (props.railWidth === undefined || (Number.isFinite(props.railWidth) && props.railWidth > 0)));
const color = computed(() => props.surfaceColor ?? props.bodyColor);
const native = hasDockExtensionHost();
const opticalWidth = computed(() => active.value && props.optics !== 'none' ? props.railWidth ?? 0 : 0);
const extendArt = computed(() => props.continuousArtwork && props.optics === 'ambient' && opticalWidth.value > 0);
</script>
<template>
  <!-- Only the explicitly declared decorative canvas may enter the native sampling tree. -->
  <DockOpticalHost v-if="active" :native="native" :rail-width="extendArt ? 0 : opticalWidth"
    :ambient-content="!extendArt && opticalWidth > 0 && optics === 'ambient' && !!(color || $slots.surface)" :ambient-scene="ambientScene">
  <MzView v-if="active && (color || $slots.surface)" class="mz-dock-plane__surface" :style="{ backgroundColor: color }"
    :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true">
    <slot name="surface" />
  </MzView>
  </DockOpticalHost>
  <!-- 仅提亮靠近系统图标的一侧，左边缘透明，不覆盖真实页面。 -->
  <MzView v-if="extendArt || (!native && opticalWidth)" class="mz-dock-plane__coating" :class="{ 'mz-dock-plane__coating--art': extendArt }" :style="{ width: opticalWidth + 'px' }"
    :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
  <slot />
</template>
<style lang="scss">
.mz-dock-plane__host, .mz-dock-plane__source { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
.mz-dock-plane__surface { position: absolute; top: 0; bottom: 0; left: 0; right: 0; overflow: hidden; pointer-events: none; }
.mz-dock-plane__coating {
  position: absolute; top: 0; right: 0; bottom: 0; pointer-events: none;
  /* #ifdef APP-ANDROID */
  // 静态 48×1 透明渐变条，色标同下；不采集页面像素，不占用整屏缓存。
  background-image: url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAABCAYAAACYJC2PAAAAbUlEQVR4AQXBuWEDQBADMZNL9d+eC3Cs/L6hAf3+fUXrRw2YVlBD/YqhhppiqB8VrQFD3dYZOSPFckaOpYyckWMpI8c/zkixnJE/I8VyRo6ljLwvXed1H7ou3ed1XdjndR26Lt3ndV26D13n8Q/Z+2Zj2Q62UAAAAABJRU5ErkJggg==");
  background-size: 100% 100%; background-repeat: no-repeat;
  /* #else */
  background-image: linear-gradient(90deg, rgba(217, 229, 239, 0) 0%, rgba(181, 202, 218, .12) 34%, rgba(255, 249, 235, .24) 72%, rgba(167, 187, 203, .18) 100%);
  /* #endif */
}
.mz-dock-plane__coating--art {
  background-image: linear-gradient(90deg, rgba(255, 251, 249, 0) 0%, rgba(255, 251, 249, .2) 26%, rgba(255, 251, 249, .48) 100%);
}
</style>
