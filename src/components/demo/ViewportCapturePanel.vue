<script setup lang="ts">
import { createViewportCaptureDemo } from './viewport-capture-demo.ts';
import type { ViewportCaptureDemoSnapshot } from './viewport-capture-demo.ts';
import DemoResult from './DemoResult.vue';
const props = defineProps<{ disabled?: boolean }>();
const state = ref<ViewportCaptureDemoSnapshot>(); let retired = false;
const controller = createViewportCaptureDemo(mz, value => { if (!retired) state.value = value; });
state.value = controller.snapshot();
const blocked = computed(() => !!props.disabled || !state.value || state.value.busy || state.value.hidden || state.value.retired);
function dispose() { retired = true; controller.dispose(); }
onHide(controller.hide); onShow(controller.show); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzCard class="viewport-capture-panel">
  <MzText class="viewport-capture-panel__title">页面截图</MzText>
  <MzText class="viewport-capture-panel__hint">截取当前 App 页面，查看截图尺寸后清理临时图片。不截整个屏幕，不保存相册、不上传。视频、相机或内嵌网页可能不在截图中。</MzText>
  <MzButton class="viewport-capture-panel__capture" variant="outline" :disabled="blocked" @tap="controller.capture">查看截图尺寸</MzButton>
  <MzButton class="viewport-capture-panel__release" variant="text" :disabled="blocked || !state?.pendingRelease" @tap="controller.release">重试清理临时截图</MzButton>
  <DemoResult v-if="state?.output" class="viewport-capture-panel__result" :value="state.output" />
</MzCard></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.viewport-capture-panel { margin-top: 36rpx; }.viewport-capture-panel__title { color: theme.$color-text; font-size: 32rpx; font-weight: 600; line-height: 50rpx; }.viewport-capture-panel__hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 42rpx; margin-top: 16rpx; }.viewport-capture-panel__result { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; margin-top: 20rpx; }.viewport-capture-panel > .mz-button { margin-top: 16rpx; }</style>
