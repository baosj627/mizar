<script setup lang="ts">
import { createImageCacheDemo } from './image-cache-demo.ts';
import type { ImageCacheDemoState } from './image-cache-demo.ts';
const props = defineProps<{ disabled?: boolean }>();
const state = ref<ImageCacheDemoState>(); let retired = false;
const controller = createImageCacheDemo(mz, value => { if (!retired) state.value = value; }); state.value = controller.snapshot();
const blocked = computed(() => !!props.disabled || !state.value || state.value.busy || state.value.hidden || state.value.retired);
function consent(value: boolean) { if (!props.disabled) controller.setConsent(value); }
function dispose() { retired = true; controller.dispose(); }
onShow(controller.show); onHide(controller.hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzCard v-if="state" class="image-cache-panel">
  <MzText class="image-cache-panel__title">图片渲染缓存 · 共享范围明确</MzText>
  <MzText class="image-cache-panel__hint">只操作真正的图片渲染器缓存，不涉及 MMKV、业务文件、相册、上传或下载文件。缓存属于当前 App 进程，多页面共享；App 与 Explorer 的安装容器各自独立。</MzText>
  <MzButton class="image-cache-panel__caps" variant="outline" :disabled="blocked" @tap="controller.capabilities">查询渲染器真实缓存能力</MzButton>
  <MzButton class="image-cache-panel__query" variant="outline" :disabled="blocked || !state.capabilities || (!state.capabilities.memoryInfo && !state.capabilities.diskInfo)" @tap="controller.query">读取 SDK 缓存统计</MzButton>
  <MzText class="image-cache-panel__hint">不支持和未知统计显示 false／null，不冒充零。内存是 SDK 缓存计费，不是整个进程内存；iOS 没有公开内存占用统计，Harmony 当前渲染 SDK 没有公开缓存控制接口。</MzText>
  <MzCheckbox class="image-cache-panel__consent" :model-value="state.consent" :disabled="blocked || state.clearUnknown || !state.capabilities || (!state.capabilities.memoryClear && !state.capabilities.diskClear)" label="我接受影响当前进程内其他页面的图片缓存" @update:model-value="consent" />
  <MzView class="image-cache-panel__actions"><MzButton class="image-cache-panel__memory" variant="text" :disabled="blocked || !state.consent || state.clearUnknown || !state.capabilities?.memoryClear" @tap="controller.clear('memory')">清理共享内存图片缓存</MzButton><MzButton class="image-cache-panel__disk" variant="text" :disabled="blocked || !state.consent || state.clearUnknown || !state.capabilities?.diskClear" @tap="controller.clear('disk')">清理共享磁盘图片缓存</MzButton></MzView>
  <MzText class="image-cache-panel__hint">清理按钮必须单独勾选确认。SDK 完成回执不承诺为零：显示中的引用不会强制释放，并发图片加载可以重新写入；退出本页面不会自动清缓存。</MzText>
  <MzText v-if="state.clearUnknown" class="image-cache-panel__hint">清理物理状态未知，本面板不重试。</MzText>
  <MzText class="image-cache-panel__result" :selectable="true">{{ JSON.stringify({ capabilities: state.capabilities, info: state.info, receipt: state.receipt, output: state.output }, null, 2) }}</MzText>
</MzCard></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.image-cache-panel{margin-top:36rpx;}.image-cache-panel__title{font-size:32rpx;line-height:50rpx;font-weight:600;color:theme.$color-text;}.image-cache-panel__hint{margin-top:16rpx;font-size:24rpx;line-height:42rpx;color:theme.$color-text-secondary;}.image-cache-panel__result{margin-top:20rpx;font-size:22rpx;line-height:40rpx;white-space:pre-wrap;word-break:break-all;color:theme.$color-text-secondary;}.image-cache-panel__actions{display:flex;flex-direction:column;}.image-cache-panel__caps,.image-cache-panel__query,.image-cache-panel__consent{margin-top:20rpx;}</style>
