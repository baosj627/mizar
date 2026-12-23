<script setup lang="ts">
import { computed, onHide, onShow, onUnload, onUnmounted, ref, shallowRef, usePageContext, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { MzView, MzText, MzButton, MzImage, MzGestureSurface } from '@mizar/ui-platform';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
import { createAvatarCropController } from './avatar-crop-controller.ts';
import { gestureCrop } from './avatar-crop-geometry.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { useUiConfig } from './ui-config.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import type { MzAvatarCropRect } from './avatar-cropper.ts';
import type { MzAvatarCropError, MzAvatarCropReceipt, MzAvatarCropSnapshot, MzAvatarCropperProps } from './avatar-cropper.ts';
const props = withDefaults(defineProps<MzAvatarCropperProps>(), { outputSize: 512, format: 'png', quality: 80, maxZoom: 8, gestures: true });
const emit = defineEmits<{ change: [state: MzAvatarCropSnapshot]; confirm: [receipt: MzAvatarCropReceipt]; error: [event: MzAvatarCropError] }>();
const state = shallowRef<MzAvatarCropSnapshot>({ source: null, info: null, preview: null, rect: null, result: null, status: 'idle', hidden: false, disposed: false, cleanupPending: 0 });
const error = ref(''); let mounted = true;
const controller = createAvatarCropController(mz, () => props, {
  change(value) { if (mounted) { state.value = value; emit('change', value); } },
  confirm(receipt) { if (mounted) emit('confirm', receipt); },
  error(event) { if (mounted) { error.value = String((event.error as { message?: unknown })?.message ?? event.error); emit('error', event); } else if (event.operation === 'release') console.warn('[Mizar:cropper:cleanup]', event.error); },
});
if (!usePageContext().visible) controller.hide();
watch(() => props.source?.id, () => { error.value = ''; void controller.setSource(props.source); }, { immediate: true });
watch(() => props.disabled, value => { if (value) controller.cancel(); });
const busy = computed(() => ['choosing', 'reading', 'cropping'].includes(state.value.status));
const locked = computed(() => props.disabled || state.value.hidden || state.value.disposed || busy.value);
const ready = computed(() => !!state.value.preview && !!state.value.rect);
const config = useUiConfig(), bounds = useUiBounds(), ancestorId = uiMeasureId('cropper'), viewportId = uiMeasureId('cropper-viewport');
let startRect: MzAvatarCropRect | null = null;
const gesture = useMeasuredGesture({ enabled: () => props.gestures && ready.value && !locked.value, ids: () => [viewportId], ancestorId, multiple: true,
  start() { startRect = state.value.rect ? { ...state.value.rect } : null; },
  move(value) { const info = state.value.info; if (!info || !startRect) return; const next = gestureCrop(startRect, info.width, info.height, value.rect, value.start, value.points, props.maxZoom); if (next) controller.adjustRect(next); },
  cancel() { startRect = null; }, end() { startRect = null; }, unavailable(value) { error.value = String((value as Error)?.message ?? value); },
});
watch(() => props.source?.id, gesture.cancel); watch(() => props.maxZoom, gesture.cancel);
watch(bounds, (next, previous) => { if (!next || !previous || ['left', 'top', 'width', 'height'].some(key => next[key as keyof typeof next] !== previous[key as keyof typeof previous])) gesture.cancel(); });
const previewStyle = computed(() => {
  const { info, rect } = state.value; if (!info || !rect) return {};
  const scale = designPx(192) / rect.width;
  return { width: `${info.width * scale}px`, height: `${info.height * scale}px`, left: `${-rect.x * scale}px`, top: `${-rect.y * scale}px` };
});
const statusText = computed(() => ({ idle: '请选择图片', choosing: '正在选择图片', selected: '图片已选择，请读取预览', reading: '正在读取图片', ready: props.gestures ? '拖动图片或双指捏合，也可使用方向与缩放按钮' : '使用方向与缩放按钮调整正方形裁切区域', cropping: '正在裁切原图', error: '处理失败，可调整后重试或重新读取' })[state.value.status]);
async function choose() { error.value = ''; return controller.choose(); }
async function load() { error.value = ''; return controller.load(); }
async function crop() { error.value = ''; return controller.crop(); }
onHide(controller.hide); onShow(controller.show); onUnload(() => { void controller.dispose(); });
onUnmounted(() => { mounted = false; void controller.dispose(); });
defineExpose({ choose, load, crop, move: controller.move, zoom: controller.zoom, reset: controller.reset, takeResult: controller.takeResult, cancel: controller.cancel, clear: controller.clear, retryCleanup: controller.retryCleanup, getSnapshot: controller.snapshot });
</script>
<template>
  <MzView :id="ancestorId" class="mz-avatar-cropper">
    <MzText class="mz-avatar-cropper__status" :style="{ color: config.theme.textSecondary }" role="status">{{ statusText }}</MzText>
    <MzGestureSurface v-if="ready" :id="viewportId" class="mz-avatar-cropper__viewport" :style="{ backgroundColor: config.theme.surfaceMuted }" :enabled="gestures && !locked" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel">
      <MzImage class="mz-avatar-cropper__preview" :style="previewStyle" :src="state.preview!.path" mode="scaleToFill" alt="头像裁切预览" />
    </MzGestureSurface>
    <MzText v-if="state.rect" class="mz-avatar-cropper__coordinates">原图区域 {{ state.rect.x }}, {{ state.rect.y }} · {{ state.rect.width }} × {{ state.rect.height }} 像素</MzText>
    <MzView v-if="ready" class="mz-avatar-cropper__controls">
      <MzView class="mz-avatar-cropper__row"><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__left" variant="outline" :disabled="locked" aria-label="裁切区域左移" accessibility-label="裁切区域左移" @tap="controller.move(-1, 0)">左移</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__right" variant="outline" :disabled="locked" aria-label="裁切区域右移" accessibility-label="裁切区域右移" @tap="controller.move(1, 0)">右移</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__up" variant="outline" :disabled="locked" aria-label="裁切区域上移" accessibility-label="裁切区域上移" @tap="controller.move(0, -1)">上移</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__down" variant="outline" :disabled="locked" aria-label="裁切区域下移" accessibility-label="裁切区域下移" @tap="controller.move(0, 1)">下移</MzButton></MzView>
      <MzView class="mz-avatar-cropper__row"><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__zoom-in" variant="outline" :disabled="locked" @tap="controller.zoom(true)">放大</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__zoom-out" variant="outline" :disabled="locked" @tap="controller.zoom(false)">缩小</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__reset" variant="text" :disabled="locked" @tap="controller.reset()">居中重置</MzButton></MzView>
    </MzView>
    <MzView class="mz-avatar-cropper__row"><MzButton v-if="!source" class="mz-avatar-cropper__action mz-avatar-cropper__choose" variant="outline" :disabled="locked" @tap="choose">选择图片</MzButton><MzButton v-if="state.source || source" class="mz-avatar-cropper__action mz-avatar-cropper__load" variant="text" :disabled="locked" @tap="load">读取预览</MzButton><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__crop" :disabled="locked || !ready" @tap="crop">确认裁切</MzButton></MzView>
    <MzButton v-if="busy" class="mz-avatar-cropper__action mz-avatar-cropper__cancel" variant="text" @tap="controller.cancel()">取消处理</MzButton>
    <MzText v-if="state.result" class="mz-avatar-cropper__result" role="status">裁切完成 · {{ state.result.width }} × {{ state.result.height }} 像素，等待调用者领取</MzText>
    <MzText v-if="error" class="mz-avatar-cropper__error" role="alert">{{ error }}</MzText>
    <MzView v-if="state.cleanupPending"><MzText class="mz-avatar-cropper__status">有 {{ state.cleanupPending }} 个资源等待清理</MzText><MzButton class="mz-avatar-cropper__action mz-avatar-cropper__cleanup" variant="text" @tap="controller.retryCleanup()">重试清理</MzButton></MzView>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-avatar-cropper { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.mz-avatar-cropper__viewport { position: relative; width: 384rpx; height: 384rpx; flex-shrink: 0; align-self: center; overflow: hidden; background-color: theme.$color-surface; margin-top: 24rpx; }
.mz-avatar-cropper__preview { position: absolute; }
.mz-avatar-cropper__row { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; }
.mz-avatar-cropper__action { flex: 1; width: auto; min-width: 88rpx; padding-left: 8rpx; padding-right: 8rpx; }
.mz-avatar-cropper__status, .mz-avatar-cropper__coordinates, .mz-avatar-cropper__result { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.mz-avatar-cropper__coordinates, .mz-avatar-cropper__result { margin-top: 16rpx; }
.mz-avatar-cropper__error { color: theme.$color-danger; font-size: 26rpx; line-height: 44rpx; margin-top: 16rpx; }
</style>
