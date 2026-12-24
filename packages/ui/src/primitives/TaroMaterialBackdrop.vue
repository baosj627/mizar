<script setup lang="ts">
// 这个节点只负责绘制底色，不透传父按钮的交互和读屏属性。
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ tone?: 'dark' | 'light'; dock?: boolean; variant?: 'live-glass' }>(), { tone: 'dark' });
</script>
<template>
  <view v-if="variant === 'live-glass'" class="mz-material-taro-fallback mz-material-taro-live" aria-hidden="true" />
  <view v-else class="mz-material-taro-fallback" :class="{ 'mz-material-taro-light': tone === 'light', 'mz-material-taro-dock': dock && tone === 'light' }" aria-hidden="true" />
</template>
<style lang="scss">
@use '../dock-capsule-light' as capsule;
@use '../live-glass' as live;
.mz-material-taro-dock { @include capsule.field; }
.mz-material-taro-fallback { position: absolute; top: 0; left: 0; width: 100%; height: 100%; border-radius: 1998rpx; pointer-events: none; background-color: rgba(24, 27, 32, .68); }
.mz-material-taro-light { background-color: rgba(250, 250, 252, .94); border: 1px solid rgba(32, 38, 48, .12); box-sizing: border-box; }
// 只画在胶囊内，不依赖小程序原生视频是否同层渲染。
.mz-material-taro-live { @include live.static-field; }
</style>
