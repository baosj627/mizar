<script setup lang="ts">
import { computed, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzImage, MzGestureSurface } from '@mizar/ui-platform';
import { mz } from '@mizar/core';
import MzRootPortal from './MzRootPortal.vue';
import { MzMaterialBackdrop } from '@mizar/ui-platform';
import UiGlyph from './UiGlyph.vue';
import { previewImages, displayNumber } from './feedback-display.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import { usePaneFrame } from './pane-context.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { touchCenter, touchSpan } from './interactive-geometry.ts';
import { useWindowInfo } from './use-window-info.ts';
import { useDesignPx } from './responsive.ts';
import { createImagePreviewSaver } from './image-preview-save.ts';
const props = withDefaults(defineProps<{ modelValue: boolean; images?: string[]; fileIds?: (string | null)[]; startPosition?: number; showIndex?: boolean; closeable?: boolean; minZoom?: number; maxZoom?: number; nativePreview?: boolean; showSave?: boolean }>(), { images: () => [], fileIds: () => [], startPosition: 0, showIndex: true, closeable: true, minZoom: 1, maxZoom: 3, nativePreview: false, showSave: true });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; change: [index: number]; scale: [value: { index: number; scale: number }]; close: [value: { index: number; url?: string; reason: string }]; save: [value: { index: number; url: string }]; unavailable: [error: unknown] }>();
const images = computed(() => previewImages(props.images)), index = ref(0), scale = ref(1), offset = ref({ x: 0, y: 0 }), bounds = useUiBounds(), pane = usePaneFrame(), rootId = uiMeasureId('image-preview'), surfaceId = uiMeasureId('image-preview-surface'), closing = ref(false); let baselineScale = 1, baseline = { x: 0, y: 0 }, span = 0, suppressUntil = 0;
const headerTop = computed(() => Math.max(0, (bounds.value?.top ?? 0) - (pane?.value?.top ?? 0)));
const windowInfo = useWindowInfo(), designPx = useDesignPx();
const toolbarBottom = computed(() => (windowInfo.value?.safeAreaInsets?.bottom ?? 0) + designPx(16));
const saving = ref(false), saveMessage = ref(''), saver = createImagePreviewSaver(mz);
let saveVersion = 0;
function cancelSave() { saveVersion++; saving.value = false; saver.cancel(); }
async function saveImage() {
  if (!props.modelValue || saving.value || !images.value[index.value]) return;
  const version = ++saveVersion, selected = index.value, url = images.value[selected]!;
  // Match the unfiltered prop position so an empty URL cannot shift owned IDs.
  const sourceIndex = props.images.map((value, position) => ({ value, position })).filter(entry => typeof entry.value === 'string' && entry.value.length > 0).slice(0, 200)[selected]?.position;
  saving.value = true; saveMessage.value = '';
  try {
    await saver.save(url, sourceIndex === undefined ? undefined : props.fileIds[sourceIndex] ?? undefined);
    if (version !== saveVersion || !props.modelValue) return;
    saveMessage.value = '已保存到相册'; emit('save', { index: selected, url });
  } catch (error) {
    if (version !== saveVersion || !props.modelValue || (error as { code?: string })?.code === 'CANCELLED') return;
    const code = (error as { code?: string })?.code;
    if (code === 'PERMISSION_DENIED' && (error as { operation?: string }).operation === 'saveImageToPhotosAlbum') {
      const active = () => version === saveVersion && props.modelValue;
      const target = mz.getCapabilities().target;
      const permission = await mz.checkPermission({ name: 'photos-add-only' }).catch(() => undefined);
      if (!active()) return;
      if (permission?.status === 'restricted') {
        saveMessage.value = '系统限制了保存到相册';
        return;
      }
      const scope = permission?.status === 'denied' ? permission.scope
        : target === 'web' ? 'browser' : target === 'taro' && permission?.status !== 'granted' ? 'mini-program' : 'system';
      await mz.guidePermissionDenied({ scope, purpose: '需要相册写入权限才能保存图片。', active });
      return;
    }
    saveMessage.value = code === 'UNSUPPORTED' ? '当前图片或环境暂不支持保存' : '保存失败，请重试';
    emit('unavailable', error);
  } finally { if (version === saveVersion) saving.value = false; }
}
function close(reason = 'close') { if (!props.modelValue || closing.value) return; closing.value = true; cancelSave(); emit('update:modelValue', false); emit('close', { index: index.value, url: images.value[index.value], reason }); }
function change(value: number) { const next = Math.trunc(displayNumber(value, 0, 0, images.value.length - 1)); if (next === index.value) return; index.value = next; scale.value = 1; offset.value = { x: 0, y: 0 }; emit('change', next); }
function zoom(value: number) { const next = displayNumber(value, 1, displayNumber(props.minZoom, 1, 1, 3), displayNumber(props.maxZoom, 3, 1, 10)); if (scale.value === next) return; scale.value = next; if (next === 1) offset.value = { x: 0, y: 0 }; emit('scale', { index: index.value, scale: next }); }
const gesture = useMeasuredGesture({ enabled: () => props.modelValue && images.value.length > 0, ids: () => [surfaceId], ancestorId: rootId, multiple: true,
  start(value) { baselineScale = scale.value; baseline = { ...offset.value }; span = touchSpan(value.start); },
  move(value) { const start = touchCenter(value.start), point = touchCenter(value.points), dx = point.x - start.x, dy = point.y - start.y; if (value.points.length === 2 && span > 0) { zoom(baselineScale * touchSpan(value.points) / span); suppressUntil = Date.now() + 500; } else if (scale.value > 1) { const x = value.rect.width * (scale.value - 1) / 2, y = value.rect.height * (scale.value - 1) / 2; offset.value = { x: displayNumber(baseline.x + dx, 0, -x, x), y: displayNumber(baseline.y + dy, 0, -y, y) }; if (Math.hypot(dx, dy) > 6) suppressUntil = Date.now() + 500; } },
  end(value) { const start = touchCenter(value.start), point = touchCenter(value.points), dx = point.x - start.x, dy = point.y - start.y; if (value.start.length === 1 && scale.value === 1 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { change(index.value + (dx < 0 ? 1 : -1)); suppressUntil = Date.now() + 500; } }, unavailable: error => emit('unavailable', error),
});
async function openNative() { try { await mz.previewImage({ urls: images.value, current: index.value }); } catch (error) { emit('unavailable', error); } }
watch(() => props.modelValue, open => { closing.value = false; if (!open) return; index.value = Math.trunc(displayNumber(props.startPosition, 0, 0, images.value.length - 1)); scale.value = 1; offset.value = { x: 0, y: 0 }; }, { immediate: true });
watch(images, () => { if (index.value >= images.value.length) change(Math.max(0, images.value.length - 1)); }); onHide(() => close('page-hide'));
watch(() => props.modelValue, () => { cancelSave(); saveMessage.value = ''; });
watch(index, () => { cancelSave(); saveMessage.value = ''; });
watch(() => [props.images, props.fileIds], () => { cancelSave(); saveMessage.value = ''; }, { deep: true });
onUnmounted(() => { cancelSave(); saver.dispose(); });
defineExpose({ swipeTo: change, close });
</script>
<template><MzRootPortal :model-value="modelValue && !closing" :back-handler="() => close('back')" @close="close('page-hide')" @unavailable="emit('unavailable', $event)"><MzView :id="rootId" class="mz-image-preview"><MzGestureSurface :id="surfaceId" class="mz-image-preview__surface" :enabled="true" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel" @tap="Date.now() >= suppressUntil && close('tap')"><MzImage v-if="images[index]" :src="images[index]!" mode="aspectFit" :alt="'第 ' + (index + 1) + ' 张图片'" class="mz-image-preview__image" :style="{ transform: 'translate(' + offset.x + 'px,' + offset.y + 'px) scale(' + scale + ')' }" /><MzText v-else class="mz-image-preview__empty">暂无图片</MzText></MzGestureSurface><MzView class="mz-image-preview__header" :style="{ top: headerTop + 'px' }"><MzView v-if="showIndex" class="mz-image-preview__index-slot"><MzView class="mz-image-preview__count mz-glass-passive"><MzText class="mz-image-preview__index"><slot name="index" :index="index" :total="images.length">{{ images.length ? index + 1 : 0 }} / {{ images.length }}</slot></MzText></MzView></MzView><MzView v-if="closeable" class="mz-image-preview__close" role="button" aria-label="关闭图片预览" @tap="close()"><MzMaterialBackdrop /><UiGlyph name="close" class="mz-image-preview__glyph" /></MzView></MzView><MzView v-if="images.length" class="mz-image-preview__toolbar" :style="{ bottom: toolbarBottom + 'px' }"><MzMaterialBackdrop /><MzView class="mz-image-preview__button" role="button" aria-label="上一张" :aria-disabled="index === 0 ? 'true' : undefined" @tap="change(index - 1)"><UiGlyph name="arrow-left" class="mz-image-preview__glyph" /></MzView><MzView class="mz-image-preview__button" role="button" :aria-label="scale > 1 ? '缩小图片' : '放大图片'" @tap="zoom(scale > 1 ? 1 : 2)"><MzText class="mz-image-preview__label">{{ scale > 1 ? '还原' : '放大' }}</MzText></MzView><MzView v-if="nativePreview" class="mz-image-preview__button" role="button" aria-label="系统预览" @tap="openNative"><MzText class="mz-image-preview__label">系统</MzText></MzView><MzView class="mz-image-preview__button" role="button" aria-label="下一张" :aria-disabled="index >= images.length - 1 ? 'true' : undefined" @tap="change(index + 1)"><UiGlyph name="arrow-right" class="mz-image-preview__glyph" /></MzView><MzView v-if="showSave" class="mz-image-preview__button mz-image-preview__save" role="button" aria-label="保存图片" :aria-disabled="saving ? 'true' : undefined" @tap="saveImage"><MzText class="mz-image-preview__label">{{ saving ? '保存中' : '保存' }}</MzText></MzView></MzView><MzView v-if="saveMessage" class="mz-image-preview__save-message mz-glass-passive" :style="{ bottom: (toolbarBottom + designPx(60)) + 'px' }"><MzText class="mz-image-preview__save-text" role="status" aria-live="polite">{{ saveMessage }}</MzText></MzView><slot name="cover" /></MzView></MzRootPortal></template>
<style lang="scss">.mz-image-preview { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background-color: #101114; }.mz-image-preview__surface { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; overflow: hidden; }.mz-image-preview__image { width: 100%; height: 100%; }.mz-image-preview__header { position: absolute; left: 24rpx; right: 24rpx; display: flex; flex-direction: row; align-items: center; min-height: 96rpx; }.mz-image-preview__index-slot { flex: 1; align-items: center; }.mz-image-preview__count { align-self: center; padding: 0 16rpx; border-radius: 24rpx; }.mz-image-preview__index { text-align: center; font-size: 28rpx; line-height: 48rpx; color: #ffffff; }.mz-image-preview__close, .mz-image-preview__button { position: relative; width: 96rpx; height: 96rpx; display: flex; align-items: center; justify-content: center; }.mz-image-preview__glyph { position: relative; font-size: 44rpx; color: #ffffff; }.mz-image-preview__toolbar { position: absolute; left: 40rpx; right: 40rpx; bottom: 64rpx; display: flex; flex-direction: row; justify-content: center; border-radius: 48rpx; }.mz-image-preview__label, .mz-image-preview__empty { color: #ffffff; font-size: 28rpx; line-height: 48rpx; }</style>

<style lang="scss">
.mz-image-preview__save { width: 120rpx; }
.mz-image-preview__save-message { position: absolute; left: 32rpx; right: 32rpx; padding: 12rpx 16rpx; border-radius: 16rpx; }
.mz-image-preview__save-text { color: #ffffff; font-size: 26rpx; line-height: 40rpx; text-align: center; }
</style>
