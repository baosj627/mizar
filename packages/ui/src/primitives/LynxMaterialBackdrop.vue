<script setup lang="ts">
import { useNativeMaterialBackdrop } from '../use-material-backdrop.ts';
// 首帧和旧基座都显示可读底色；探测不阻塞父按钮或跳转。
const { nativeMaterial, nativeLiveMaterial } = useNativeMaterialBackdrop();
withDefaults(defineProps<{ tone?: 'dark' | 'light'; dock?: boolean; variant?: 'live-glass' }>(), { tone: 'dark' });
</script>
<template>
  <template v-if="variant === 'live-glass' && nativeLiveMaterial">
    <!-- 仅裁这两个小底面，原生材质自己响应系统偏好。边缘不叠底色，不影响高对比度降级。 -->
    <mizar-material class="mz-material-surface mz-material-clipped" :live-glass="true" :flatten="false" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" />
    <view class="mz-material-surface mz-material-clipped mz-material-live-rim" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
  </template>
  <view v-else-if="variant === 'live-glass'" class="mz-material-surface mz-material-clipped mz-material-live-fallback" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
  <template v-else-if="tone === 'light' && dock && nativeMaterial === 'both'">
    <!-- 静态光场只裁自身，不能让一个 overflow:hidden 的祖先切掉 UIKit 的光学边缘。 -->
    <view class="mz-material-surface mz-material-clipped mz-material-capsule-light" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
    <mizar-light-material v-bind="$attrs" class="mz-material-surface" :dock-glass="true" :flatten="false" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" />
  </template>
  <mizar-light-material v-else-if="tone === 'light' && nativeMaterial === 'both'" class="mz-material-surface mz-material-clipped" :dock-glass="false" :flatten="false" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" />
  <mizar-material v-else-if="tone === 'dark' && nativeMaterial !== 'none'" class="mz-material-surface mz-material-clipped" :flatten="false" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" />
  <view v-else class="mz-material-surface mz-material-clipped mz-material-fallback" :class="{ 'mz-material-light': tone === 'light', 'mz-material-capsule-light': dock && tone === 'light' }" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
</template>
<style lang="scss">
@use '../dock-capsule-light' as capsule;
@use '../live-glass' as live;
.mz-material-live-fallback {
  /* #ifdef APP-ANDROID || APP-HARMONY */
  @include live.rim;
  @include live.smoke;
  /* #else */
  @include live.static-field;
  /* #endif */
}
.mz-material-live-rim { @include live.rim; }
.mz-material-capsule-light { @include capsule.field; }
.mz-material-surface { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }
.mz-material-clipped { border-radius: 1998rpx; overflow: hidden; }
.mz-material-fallback {
  /* #ifdef APP-ANDROID || APP-HARMONY */
  background-color: rgba(58, 64, 74, .75);
  /* #else */
  background-color: rgba(24, 27, 32, .68);
  /* #endif */
}
// 降级不读取屏幕像素；单独的细边让白底页面也看得出胶囊轮廓，不依赖宿主阴影。
.mz-material-fallback.mz-material-light { background-color: rgba(250, 250, 252, .94); border: 1px solid rgba(32, 38, 48, .12); box-sizing: border-box; }
</style>
