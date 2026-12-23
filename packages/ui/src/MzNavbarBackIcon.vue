<script setup lang="ts">
import { MzView, MzMaterialBackdrop } from '@mizar/ui-platform';

// 仅提供沉浸式返回图案；点击、可访问名称及命中区域由外层导航按钮持有。
</script>

<template>
  <MzView class="mz-navbar-back-icon" aria-hidden="true" :accessibility-element="false">
    <MzMaterialBackdrop variant="live-glass" />
    <MzView class="mz-navbar-back-icon__arrow" />
  </MzView>
</template>

<style lang="scss">
.mz-navbar-back-icon {
  position: relative;
  display: flex;
  width: 64rpx;
  height: 64rpx;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border-radius: 32rpx;
}
.mz-navbar-back-icon__arrow {
  position: relative;
  width: 20rpx;
  height: 20rpx;
  margin-left: 8rpx;
  border-left: 4rpx solid #ffffff;
  border-bottom: 4rpx solid #ffffff;
  transform: rotate(45deg);
}
</style>
