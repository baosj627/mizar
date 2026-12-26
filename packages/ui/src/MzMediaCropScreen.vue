<script setup lang="ts">
import { computed, createPageContext, onBeforeUnmount, providePageContext, ref, shallowRef } from '@mizar/vue';
import { mz } from '@mizar/core';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import MzImageCropper from './MzImageCropper.vue';
import MzRootPortal from './MzRootPortal.vue';
import MzIcon from './MzIcon.vue';
import { useWindowInfo } from './use-window-info.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import { provideResponsiveConfig } from './responsive.ts';
import type { MzImageCropError, MzImageCropReceipt, MzImageCropSnapshot } from './image-cropper.ts';
import type { OverlayController, OverlaySnapshot } from './overlays.ts';
import type { SystemBarsOptions, WindowController } from '@mizar/core';
const props = defineProps<{ screen: NonNullable<OverlaySnapshot['mediaCrop']>; controller: OverlayController }>();
const context = createPageContext({ key: `mizar:media-crop:${props.screen.id}`, path: '__mizar_media_crop__' });
providePageContext(context);
// A landscape screen keeps usable touch targets instead of scaling its chrome
// from the long screen edge. This policy is private to the full-screen editor.
provideResponsiveConfig({ rpxCalcMaxDeviceWidth: 375, rpxCalcBaseDeviceWidth: 375 });
const windowInfo = useWindowInfo(context), inheritedBounds = useUiBounds(context);
const cropper = ref<InstanceType<typeof MzImageCropper>>();
const snapshot = shallowRef<MzImageCropSnapshot>();
const error = ref(''); let alive = true;
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let systemBars: WindowController | undefined;
const safeStyle = computed(() => {
  const safe = windowInfo.value?.safeAreaInsets;
  return { paddingTop: `${safe?.top ?? 0}px`, paddingRight: `${safe?.right ?? 0}px`, paddingBottom: `${safe?.bottom ?? 0}px`, paddingLeft: `${safe?.left ?? 0}px` };
});
const frame = computed(() => {
  const info = windowInfo.value, safe = info?.safeAreaInsets;
  const width = info ? Math.max(0, info.windowWidth - (safe?.left ?? 0) - (safe?.right ?? 0)) : inheritedBounds.value?.width ?? 375;
  const height = info ? Math.max(0, info.windowHeight - (safe?.top ?? 0) - (safe?.bottom ?? 0)) : inheritedBounds.value?.height ?? 640;
  const scale = Math.min(1, (info?.windowWidth ?? 375) / 375);
  return { width: Math.max(24 * scale, width - 16 * scale), height: Math.max(24 * scale, height - (error.value ? 216 : 112) * scale) };
});
const busy = computed(() => ['reading', 'cropping'].includes(snapshot.value?.status ?? 'reading'));
const ready = computed(() => snapshot.value?.status === 'ready' && !!snapshot.value.preview && !!snapshot.value.rect);
function current() { return alive && !lifetime.getStats().disposed && props.controller.getSnapshot().mediaCrop?.id === props.screen.id; }
function changed(value: MzImageCropSnapshot) { if (alive) snapshot.value = value; }
function failed(event: MzImageCropError) {
  if (!alive || event.operation === 'release') return;
  const failure = event.error as { code?: string; message?: unknown } | null;
  const message = typeof failure?.message === 'string' ? failure.message : '';
  if (failure?.code === 'RESOURCE_EXHAUSTED' && message === 'Another image operation is still running') {
    error.value = '上一张图片仍在处理中，请稍后重新读取';
  } else if (failure?.code === 'TIMEOUT') {
    error.value = '图片处理超时，请重新读取';
  } else {
    error.value = /[\u4e00-\u9fff]/.test(message) ? message : '图片暂时无法处理，请重新读取或更换图片';
  }
}
function confirmed(receipt: MzImageCropReceipt) {
  if (!current()) return;
  const image = receipt.take(); if (!image) return;
  if (!props.controller.confirmMediaCrop(image, props.screen.id) && !lifetime.getStats().disposed) void mz.releaseMedia({ ids: [image.id] }).catch(() => {});
}
function cancel() { props.controller.cancelMediaCrop(props.screen.id); }
function usePhoto() { if (current() && ready.value) { error.value = ''; void cropper.value?.crop(); } }
function retry() { if (current() && !busy.value) { error.value = ''; void cropper.value?.load(); } }
function rotate() { if (current() && ready.value && !busy.value && snapshot.value?.canRotate) { error.value = ''; void cropper.value?.rotate(); } }
function keyAction(event: unknown, action: () => void) {
  const key = event as { key?: string; preventDefault?: () => void };
  if (key.key === 'Enter' || key.key === ' ') { key.preventDefault?.(); action(); }
}
// The editor owns only a temporary native-window lease. The original page's
// bar appearance is restored by the captured controller, never by guessing
// a color/style or dispatching old cleanup through a replacement runtime.
async function styleSystemBars() {
  if (typeof mz.getWindowControlCapabilities !== 'function' || typeof mz.createWindowController !== 'function') return;
  try {
    const capabilities = await mz.getWindowControlCapabilities(); if (!current()) return;
    const request: SystemBarsOptions = {};
    for (const name of ['statusBar', 'navigationBar'] as const) {
      const bar = capabilities.systemBars[name];
      if (bar.styles.includes('light')) request[name] = { style: 'light', ...(bar.color ? { color: '#000000' } : {}) };
    }
    if (!request.statusBar && !request.navigationBar) return;
    const controller = mz.createWindowController(); systemBars = controller;
    try { await controller.setSystemBars(request); }
    finally { if (!current()) await controller.dispose(); }
  } catch { /* A browser/older host may not provide native system-bar control. */ }
}
context.emit('load'); context.emit('show');
void styleSystemBars();
onBeforeUnmount(() => {
  alive = false; props.controller.cancelMediaCrop(props.screen.id);
  context.emit('hide'); context.emit('unload'); lifetime.dispose();
  void systemBars?.dispose().catch(() => {});
});
</script>
<template>
  <MzRootPortal :model-value="true" scope="app" :back-handler="cancel" @unavailable="cancel">
    <MzView class="mz-media-crop-screen" :style="safeStyle" role="dialog" aria-modal="true" aria-label="裁剪图片" accessibility-label="裁剪图片">
      <MzView class="mz-media-crop-screen__body">
        <MzImageCropper ref="cropper" :source="screen.source" :aspect-ratio="screen.aspectRatio" :output-width="screen.outputWidth" :quality="screen.quality" :format="screen.format" :show-confirm="false" :controls="false" masked :viewport-width="frame.width" :viewport-height="frame.height" @change="changed" @confirm="confirmed" @error="failed" />
        <MzText v-if="busy" class="mz-media-crop-screen__hint" role="status">{{ snapshot?.status === 'cropping' ? '正在处理图片…' : '正在读取图片…' }}</MzText>
        <MzText v-if="error" class="mz-media-crop-screen__error" role="alert">{{ error }}</MzText>
        <MzButton v-if="error" class="mz-media-crop-screen__retry" variant="text" :disabled="busy" @tap="retry">重新读取</MzButton>
      </MzView>
      <MzView class="mz-media-crop-screen__footer">
        <MzView class="mz-media-crop-screen__tool mz-media-crop-screen__cancel" role="button" tabindex="0" aria-label="取消裁剪" accessibility-label="取消裁剪" accessibility-trait="button" @tap="cancel" @keydown="keyAction($event, cancel)">
          <MzView class="mz-media-crop-screen__icon"><MzIcon name="font:close" size="40rpx" color="#e5e7eb" /></MzView>
          <MzText class="mz-media-crop-screen__label" aria-hidden="true" :accessibility-element="false">取消</MzText>
        </MzView>
        <MzView class="mz-media-crop-screen__tool mz-media-crop-screen__rotate" :class="{ 'mz-media-crop-screen__tool--disabled': !ready || !snapshot?.canRotate || busy }" role="button" :tabindex="!ready || !snapshot?.canRotate || busy ? -1 : 0" aria-label="顺时针旋转90度" accessibility-label="顺时针旋转90度" accessibility-trait="button" :aria-disabled="!ready || !snapshot?.canRotate || busy ? 'true' : undefined" @tap="rotate" @keydown="keyAction($event, rotate)">
          <MzView class="mz-media-crop-screen__icon"><MzIcon name="font:reload" size="46rpx" color="#f3f4f6" /></MzView>
          <MzText class="mz-media-crop-screen__label" aria-hidden="true" :accessibility-element="false">旋转 90°</MzText>
        </MzView>
        <MzView class="mz-media-crop-screen__tool mz-media-crop-screen__confirm" :class="{ 'mz-media-crop-screen__tool--disabled': !ready || busy }" role="button" :tabindex="!ready || busy ? -1 : 0" aria-label="使用照片" accessibility-label="使用照片" accessibility-trait="button" :aria-disabled="!ready || busy ? 'true' : undefined" @tap="usePhoto" @keydown="keyAction($event, usePhoto)">
          <MzView class="mz-media-crop-screen__icon"><MzIcon name="font:checkmark" size="46rpx" color="#ffffff" /></MzView>
          <MzText class="mz-media-crop-screen__label mz-media-crop-screen__label--primary" aria-hidden="true" :accessibility-element="false">完成</MzText>
        </MzView>
      </MzView>
    </MzView>
  </MzRootPortal>
</template>
<style lang="scss">
.mz-media-crop-screen { position: absolute; left: 0; top: 0; right: 0; bottom: 0; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; box-sizing: border-box; background-color: #000000; }
.mz-media-crop-screen__body { display: flex; flex: 1; min-height: 0; flex-direction: column; align-items: center; justify-content: center; padding: 16rpx; box-sizing: border-box; background-color: #000000; overflow: hidden; }
.mz-media-crop-screen__hint { color: #d2d4da; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; text-align: center; }
.mz-media-crop-screen__error { color: #ff9eaa; font-size: 24rpx; line-height: 36rpx; margin-top: 12rpx; text-align: center; }
.mz-media-crop-screen__retry { width: 240rpx; min-height: 72rpx; margin-top: 12rpx; }
.mz-media-crop-screen__footer { display: flex; flex-direction: row; align-items: center; justify-content: space-between; align-self: center; width: 100%; max-width: 640rpx; height: 144rpx; padding: 12rpx 24rpx 20rpx; flex-shrink: 0; box-sizing: border-box; }
// Icons remain visually light while the complete control keeps a 48 x 52
// design-pixel touch target. Landscape uses the same compact toolbar width.
.mz-media-crop-screen__tool { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 96rpx; height: 104rpx; border-radius: 24rpx; flex-shrink: 0; }
.mz-media-crop-screen__icon { display: flex; align-items: center; justify-content: center; width: 56rpx; height: 56rpx; flex-shrink: 0; }
.mz-media-crop-screen__label { margin-top: 6rpx; color: #b7bbc3; font-size: 22rpx; line-height: 30rpx; font-weight: 400; text-align: center; }
.mz-media-crop-screen__label--primary { color: #f3f4f6; }
.mz-media-crop-screen__tool--disabled { opacity: .3; }
</style>
