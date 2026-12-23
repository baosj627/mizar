<script setup lang="ts">
import { computed, onHide, onShow, onUnload, onUnmounted, ref, shallowRef, usePageContext, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { MzView, MzText, MzButton, MzImage, MzGestureSurface } from '@mizar/ui-platform';
import { createAvatarCropController } from './avatar-crop-controller.ts';
import { gestureCrop } from './avatar-crop-geometry.ts';
import { useDesignPx } from './responsive.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { useUiConfig } from './ui-config.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import type { MzImageCropperProps, MzImageCropRect, MzImageCropSnapshot, MzImageCropReceipt, MzImageCropError } from './image-cropper.ts';
const props = withDefaults(defineProps<MzImageCropperProps & { viewportWidth?: number; viewportHeight?: number; masked?: boolean }>(), { aspectRatio: 1, outputWidth: 1280, quality: 80, format: 'png', showConfirm: true, controls: true, maxZoom: 8, gestures: true, masked: false });
const emit = defineEmits<{ change: [state: MzImageCropSnapshot]; confirm: [receipt: MzImageCropReceipt]; error: [event: MzImageCropError] }>();
const state = shallowRef<MzImageCropSnapshot>({ source: null, info: null, preview: null, rect: null, result: null, status: 'idle', hidden: false, disposed: false, cleanupPending: 0 });
const error = ref(''); let mounted = true;
const ratio = computed(() => Number.isFinite(props.aspectRatio) && props.aspectRatio > 0 ? props.aspectRatio : 1);
const controller = createAvatarCropController(mz, () => ({ ...props, aspectRatio: ratio.value, interactiveTransforms: props.masked }), {
  change(value) { if (mounted) { state.value = value; emit('change', value); } },
  confirm(receipt) { if (mounted) emit('confirm', receipt); },
  error(event) { if (mounted) { error.value = String((event.error as { message?: unknown })?.message ?? event.error); emit('error', event); } else if (event.operation === 'release') console.warn('[Mizar:image-cropper:cleanup]', event.error); },
});
if (!usePageContext().visible) controller.hide();
watch(() => props.source?.id, () => { error.value = ''; void controller.setSource(props.source); }, { immediate: true });
watch(() => props.disabled, value => { if (value) controller.cancel(); });
const busy = computed(() => ['choosing', 'reading', 'cropping'].includes(state.value.status));
const locked = computed(() => props.disabled || state.value.hidden || state.value.disposed || busy.value);
const ready = computed(() => !!state.value.preview && !!state.value.rect);
const designPx = useDesignPx(), config = useUiConfig(), bounds = useUiBounds();
const ancestorId = uiMeasureId('image-cropper'), viewportId = uiMeasureId('image-cropper-viewport');
let startRect: MzImageCropRect | null = null, startBox: UiRect | null = null;
const gesture = useMeasuredGesture({ enabled: () => props.gestures && ready.value && !locked.value, ids: () => [viewportId], ancestorId, multiple: true,
  start(value) {
    controller.beginEdit();
    startRect = state.value.rect ? { ...state.value.rect } : null;
    // Input spans the whole photo, but crop math must use the bright window,
    // including its offset. Do not stretch crop coordinates over the mask.
    const frame = viewportFrame.value, stage = surfaceFrame.value, offset = cropOffset.value;
    const sx = value.rect.width / stage.width, sy = value.rect.height / stage.height;
    startBox = { left: value.rect.left + offset.left * sx, top: value.rect.top + offset.top * sy, width: frame.width * sx, height: frame.height * sy };
  },
  move(value) { const info = state.value.info; if (!info || !startRect || !startBox) return; const next = gestureCrop(startRect, info.width, info.height, startBox, value.start, value.points, props.maxZoom, ratio.value); if (next) controller.adjustRect(next); },
  cancel() { controller.endEdit(); startRect = null; startBox = null; }, end() { controller.endEdit(); startRect = null; startBox = null; }, unavailable(value) { error.value = String((value as Error)?.message ?? value); },
});
watch(() => props.source?.id, gesture.cancel); watch(() => props.maxZoom, gesture.cancel);
watch(ratio, () => { gesture.cancel(); controller.cancel(); if (state.value.preview) controller.reset(); else void controller.load(); });
watch(bounds, (next, previous) => { if (!next || !previous || ['left', 'top', 'width', 'height'].some(key => next[key as keyof typeof next] !== previous[key as keyof typeof previous])) gesture.cancel(); });
watch(() => [props.viewportWidth, props.viewportHeight, props.masked], gesture.cancel);
const availableFrame = computed(() => ({
  width: Number.isFinite(props.viewportWidth) && props.viewportWidth! > 0 ? props.viewportWidth! : designPx(192),
  height: Number.isFinite(props.viewportHeight) && props.viewportHeight! > 0 ? props.viewportHeight! : designPx(256),
}));
const viewportFrame = computed(() => {
  const rect = state.value.rect, shape = rect ? rect.width / rect.height : ratio.value;
  const width = availableFrame.value.width * (props.masked ? .9 : 1);
  const height = availableFrame.value.height * (props.masked ? .86 : 1);
  return shape >= width / height ? { width, height: width / shape } : { width: height * shape, height };
});
const surfaceFrame = computed(() => props.masked ? availableFrame.value : viewportFrame.value);
const cropOffset = computed(() => ({ left: (surfaceFrame.value.width - viewportFrame.value.width) / 2, top: (surfaceFrame.value.height - viewportFrame.value.height) / 2 }));
const viewportStyle = computed(() => ({ width: `${surfaceFrame.value.width}px`, height: `${surfaceFrame.value.height}px`, backgroundColor: props.masked ? '#000000' : config.value.theme.surfaceMuted }));
const gridStyle = computed(() => ({ pointerEvents: 'none', left: `${cropOffset.value.left}px`, top: `${cropOffset.value.top}px`, width: `${viewportFrame.value.width}px`, height: `${viewportFrame.value.height}px` }));
const masks = computed(() => {
  const { width, height } = surfaceFrame.value, { left, top } = cropOffset.value, crop = viewportFrame.value;
  return [
    { left: 0, top: 0, width, height: top },
    { left: 0, top: top + crop.height, width, height: height - top - crop.height },
    { left: 0, top, width: left, height: crop.height },
    { left: left + crop.width, top, width: width - left - crop.width, height: crop.height },
  ].map(rect => ({ left: `${rect.left}px`, top: `${rect.top}px`, width: `${Math.max(0, rect.width)}px`, height: `${Math.max(0, rect.height)}px`, backgroundColor: 'rgba(0, 0, 0, 0.64)', pointerEvents: 'none' }));
});
const previewStyle = computed(() => {
  const { info, rect } = state.value; if (!info || !rect) return {};
  const scale = viewportFrame.value.width / rect.width;
  const rotation = state.value.rotation ?? 0, swapped = rotation === 90 || rotation === 270;
  const width = (swapped ? info.height : info.width) * scale, height = (swapped ? info.width : info.height) * scale;
  const transform = rotation === 90 ? `matrix(0, 1, -1, 0, ${height}, 0)` : rotation === 180 ? `matrix(-1, 0, 0, -1, ${width}, ${height})` : `matrix(0, -1, 1, 0, 0, ${width})`;
  return { width: `${width}px`, height: `${height}px`, left: `${cropOffset.value.left - rect.x * scale}px`, top: `${cropOffset.value.top - rect.y * scale}px`, ...(rotation ? { transformOrigin: '0px 0px', transform } : {}) };
});
const statusText = computed(() => ({ idle: '准备图片中', choosing: '正在选择图片', selected: '图片已就绪', reading: '正在读取图片', ready: props.gestures ? '拖动图片调整位置，双指捏合缩放' : '使用方向与缩放按钮调整裁剪区域', cropping: '正在裁剪原图', error: '处理未完成，可重新读取图片' })[state.value.status]);
async function load() { error.value = ''; return controller.load(); }
async function crop() { error.value = ''; return controller.crop(); }
async function rotate() { gesture.cancel(); error.value = ''; return controller.rotate(); }
function undo() { gesture.cancel(); error.value = ''; return controller.undo(); }
onHide(controller.hide); onShow(() => { controller.show(); if (state.value.source && !state.value.preview && state.value.status === 'selected') void load(); }); onUnload(() => { void controller.dispose(); });
onUnmounted(() => { mounted = false; void controller.dispose(); });
defineExpose({ load, crop, rotate, undo, move: controller.move, zoom: controller.zoom, reset: controller.reset, adjustRect: controller.adjustRect, takeResult: controller.takeResult, cancel: controller.cancel, clear: controller.clear, retryCleanup: controller.retryCleanup, getSnapshot: controller.snapshot });
</script>
<template>
  <MzView :id="ancestorId" class="mz-image-cropper" :class="{ 'mz-image-cropper--compact': !controls }">
    <MzView v-if="controls" class="mz-image-cropper__heading"><MzText class="mz-image-cropper__title">裁剪区域</MzText><MzText class="mz-image-cropper__status" :style="{ color: config.theme.textSecondary }" role="status">{{ statusText }}</MzText></MzView>
    <MzView v-if="ready" class="mz-image-cropper__stage" :style="{ backgroundColor: controls ? config.theme.surfaceMuted : 'transparent' }">
      <MzGestureSurface :id="viewportId" class="mz-image-cropper__viewport" :style="viewportStyle" :enabled="gestures && !locked" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel">
        <MzImage class="mz-image-cropper__preview" :style="previewStyle" :src="state.preview!.path" mode="scaleToFill" alt="图片裁剪预览" />
        <MzView v-for="(mask, index) in masked ? masks : []" :key="index" class="mz-image-cropper__mask" :style="mask" aria-hidden="true" :accessibility-element="false" />
        <MzView class="mz-image-cropper__grid" :style="gridStyle" aria-hidden="true">
          <MzView class="mz-image-cropper__line mz-image-cropper__line--vertical" :style="{ left: '33.333%' }" /><MzView class="mz-image-cropper__line mz-image-cropper__line--vertical" :style="{ left: '66.667%' }" />
          <MzView class="mz-image-cropper__line mz-image-cropper__line--horizontal" :style="{ top: '33.333%' }" /><MzView class="mz-image-cropper__line mz-image-cropper__line--horizontal" :style="{ top: '66.667%' }" />
          <MzView class="mz-image-cropper__corner mz-image-cropper__corner--tl" /><MzView class="mz-image-cropper__corner mz-image-cropper__corner--tr" /><MzView class="mz-image-cropper__corner mz-image-cropper__corner--bl" /><MzView class="mz-image-cropper__corner mz-image-cropper__corner--br" />
        </MzView>
      </MzGestureSurface>
    </MzView>
    <MzText v-if="controls && state.rect" class="mz-image-cropper__coordinates">{{ state.rect.width }} × {{ state.rect.height }} 像素 · 原图 {{ state.rect.x }}, {{ state.rect.y }}</MzText>
    <MzView v-if="controls && ready" class="mz-image-cropper__controls">
      <MzView class="mz-image-cropper__row"><MzButton class="mz-image-cropper__action mz-image-cropper__left" variant="text" :disabled="locked" aria-label="裁剪区域左移" accessibility-label="裁剪区域左移" @tap="controller.move(-1, 0)">左移</MzButton><MzButton class="mz-image-cropper__action mz-image-cropper__right" variant="text" :disabled="locked" aria-label="裁剪区域右移" accessibility-label="裁剪区域右移" @tap="controller.move(1, 0)">右移</MzButton><MzButton class="mz-image-cropper__action mz-image-cropper__up" variant="text" :disabled="locked" aria-label="裁剪区域上移" accessibility-label="裁剪区域上移" @tap="controller.move(0, -1)">上移</MzButton><MzButton class="mz-image-cropper__action mz-image-cropper__down" variant="text" :disabled="locked" aria-label="裁剪区域下移" accessibility-label="裁剪区域下移" @tap="controller.move(0, 1)">下移</MzButton></MzView>
      <MzView class="mz-image-cropper__row"><MzButton class="mz-image-cropper__action mz-image-cropper__zoom-in" variant="text" :disabled="locked" @tap="controller.zoom(true)">放大</MzButton><MzButton class="mz-image-cropper__action mz-image-cropper__zoom-out" variant="text" :disabled="locked" @tap="controller.zoom(false)">缩小</MzButton><MzButton class="mz-image-cropper__action mz-image-cropper__reset" variant="text" :disabled="locked" @tap="controller.reset()">居中重置</MzButton></MzView>
    </MzView>
    <MzView v-if="showConfirm || controls && state.status === 'error'" class="mz-image-cropper__footer"><MzButton v-if="controls && state.status === 'error'" class="mz-image-cropper__action mz-image-cropper__load" variant="text" :disabled="locked" @tap="load">重新读取</MzButton><MzButton v-if="showConfirm" class="mz-image-cropper__confirm" :disabled="locked || !ready" :loading="state.status === 'cropping'" @tap="crop">确认裁剪</MzButton></MzView>
    <MzText v-if="controls && state.result" class="mz-image-cropper__result" role="status">裁剪完成 · {{ state.result.width }} × {{ state.result.height }} 像素</MzText>
    <MzText v-if="controls && error" class="mz-image-cropper__error" role="alert">{{ error }}</MzText>
    <MzView v-if="controls && state.cleanupPending"><MzText class="mz-image-cropper__status">有 {{ state.cleanupPending }} 个资源等待清理</MzText><MzButton class="mz-image-cropper__action" variant="text" @tap="controller.retryCleanup()">重试清理</MzButton></MzView>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-image-cropper { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.mz-image-cropper__heading { display: flex; flex-direction: column; gap: 8rpx; }
.mz-image-cropper__title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.mz-image-cropper__status, .mz-image-cropper__coordinates, .mz-image-cropper__result { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.mz-image-cropper__stage { display: flex; align-items: center; justify-content: center; padding: 32rpx; border-radius: 32rpx; margin-top: 24rpx; }
.mz-image-cropper--compact .mz-image-cropper__stage { padding: 0; border-radius: 0; margin-top: 0; background-color: transparent; }
.mz-image-cropper__viewport { position: relative; flex-shrink: 0; overflow: hidden; }
.mz-image-cropper__preview { position: absolute; }
.mz-image-cropper__mask { position: absolute; }
.mz-image-cropper__grid { position: absolute; }
.mz-image-cropper__line { position: absolute; background-color: #ffffff80; }
.mz-image-cropper__line--vertical { top: 0; bottom: 0; width: 1px; /* mz-rpx: physical hairline */ }
.mz-image-cropper__line--horizontal { left: 0; right: 0; height: 1px; /* mz-rpx: physical hairline */ }
.mz-image-cropper__corner { position: absolute; width: 28rpx; height: 28rpx; border-color: #ffffff; border-style: solid; border-width: 0; }
.mz-image-cropper__corner--tl { left: 0; top: 0; border-left-width: 4rpx; border-top-width: 4rpx; }
.mz-image-cropper__corner--tr { right: 0; top: 0; border-right-width: 4rpx; border-top-width: 4rpx; }
.mz-image-cropper__corner--bl { left: 0; bottom: 0; border-left-width: 4rpx; border-bottom-width: 4rpx; }
.mz-image-cropper__corner--br { right: 0; bottom: 0; border-right-width: 4rpx; border-bottom-width: 4rpx; }
.mz-image-cropper__coordinates { margin-top: 16rpx; align-self: center; }
.mz-image-cropper__controls { display: flex; flex-direction: column; gap: 12rpx; margin-top: 24rpx; }
.mz-image-cropper__row { display: flex; flex-direction: row; gap: 12rpx; background-color: theme.$color-surface-muted; border-radius: 28rpx; padding: 6rpx; }
.mz-image-cropper__action { flex: 1; width: auto; min-width: 88rpx; min-height: 76rpx; border-radius: 24rpx; padding: 14rpx 12rpx; background-color: theme.$color-surface-muted; }
.mz-image-cropper__footer { display: flex; flex-direction: row; gap: 16rpx; margin-top: 32rpx; }
.mz-image-cropper__confirm { flex: 1; width: auto; min-height: 84rpx; border-radius: 28rpx; }
.mz-image-cropper__result { margin-top: 20rpx; }
.mz-image-cropper__error { color: theme.$color-danger; font-size: 26rpx; line-height: 44rpx; margin-top: 16rpx; }
</style>
