<script setup lang="ts">
import { onBeforeUnmount, shallowRef, useOptionalPageContext } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import type { OverlayController } from './overlays.ts';
import MzLaunchScreenSurface from './MzLaunchScreenSurface.vue';
import MzActionSheet from './MzActionSheet.vue';
import MzPromptSurface from './MzPromptSurface.vue';
import MzInteractionScope from './MzInteractionScope.vue';
import MzMediaCropScreen from './MzMediaCropScreen.vue';
import { useUiAnimation } from './use-ui-animation.ts';
const loadingAnimation = useUiAnimation('mz-loading-breathe', 1050, 'ease-in-out');
const props = defineProps<{ controller: OverlayController }>();
// 小程序保留的页面共用弹层控制器，只有可见页能启动解码。App/H5 的全局宿主没有页面上下文。
const page = useOptionalPageContext();
const state = shallowRef(props.controller.getSnapshot());
const stop = props.controller.subscribe(value => {
  state.value = value.mediaCrop && page && !page.visible ? { ...value, mediaCrop: null } : value;
});
function cancelOwnedCrop() {
  const crop = state.value.mediaCrop;
  if (crop) props.controller.cancelMediaCrop(crop.id);
}
const stopHide = page?.on('hide', cancelOwnedCrop);
const stopUnload = page?.on('unload', cancelOwnedCrop);
onBeforeUnmount(() => {
  stop(); stopHide?.(); stopUnload?.();
  cancelOwnedCrop();
});
</script>
<template>
  <MzLaunchScreenSurface v-if="state.launch" :key="state.launch.id" :screen="state.launch" @close="controller.closeLaunch" @ready="controller.markLaunchRendered" @pending="controller.markLaunchRenderPending" />
  <MzView v-for="modal in state.modal ? [state.modal] : []" :key="modal.id" class="mz-overlay-layer">
    <MzView class="mz-modal" role="dialog" aria-modal="true">
      <MzView class="mz-modal__heading"><MzText class="mz-modal__title">{{ modal.title }}</MzText></MzView>
      <MzView class="mz-modal__body"><MzText class="mz-modal__content">{{ modal.content }}</MzText></MzView>
      <MzView class="mz-modal__actions">
        <MzButton v-if="modal.showCancel !== false" variant="outline" class="mz-modal__action" :accessibility-label="modal.cancelText || '取消'" @tap="controller.cancelModal(modal.id)">{{ modal.cancelText || '取消' }}</MzButton>
        <MzButton class="mz-modal__action mz-modal__action--confirm" :accessibility-label="modal.confirmText || '确定'" @tap="controller.confirmModal(modal.id)">{{ modal.confirmText || '确定' }}</MzButton>
      </MzView>
    </MzView>
  </MzView>
  <MzInteractionScope v-for="sheet in state.actionSheet ? [state.actionSheet] : []" :key="sheet.id" :id="sheet.id"><MzActionSheet :model-value="true" scope="application" :title="sheet.title" :cancel-text="sheet.cancelText" :actions="sheet.itemList.map((label, index) => ({ value: String(index), label }))" @select="item => controller.selectAction(Number(item.value), sheet.id)" @cancel="controller.cancelActionSheet(sheet.id)" /></MzInteractionScope>
  <MzInteractionScope v-if="state.prompt" :key="state.prompt.id" :id="state.prompt.id"><MzPromptSurface :prompt="state.prompt" @confirm="controller.confirmPrompt" @cancel="controller.cancelPrompt" /></MzInteractionScope>
  <MzMediaCropScreen v-if="state.mediaCrop" :key="state.mediaCrop.id" :screen="state.mediaCrop" :controller="controller" />
  <MzView v-if="!state.modal && !state.actionSheet && !state.prompt && !state.mediaCrop && state.loading" class="mz-overlay-layer mz-overlay-layer--loading"><MzView class="mz-loading" role="status" aria-live="polite"><MzView class="mz-loading__animation" aria-hidden="true" :accessibility-element="false"><MzView v-for="index in 3" :key="index" :flatten="false" class="mz-loading__dot" :class="'mz-loading__dot--' + index" :style="loadingAnimation" /></MzView><MzText class="mz-loading__text">{{ state.loading.title || '加载中' }}</MzText></MzView></MzView>
  <MzView v-if="state.toast" class="mz-toast" :event-through="true" role="status" aria-live="polite"><MzView class="mz-toast__frame"><MzView class="mz-toast__body mz-glass-passive"><MzText class="mz-toast__text">{{ state.toast.title }}</MzText></MzView></MzView></MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-overlay-layer { position: fixed; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center; background-color: theme.$color-overlay; z-index: 1000; }
.mz-overlay-layer--loading { background-color: theme.$color-loading-overlay; }
.mz-modal {
  display: flex; flex-direction: column; width: 640rpx; max-width: 84%; box-sizing: border-box;
  border-radius: 40rpx; background-color: theme.$color-surface;
  &__heading { display: flex; align-items: center; justify-content: center; min-height: 120rpx; padding: 28rpx 56rpx; box-sizing: border-box; }
  &__title { width: 100%; color: theme.$color-text; font-size: 36rpx; line-height: 52rpx; font-weight: 700; text-align: center; word-break: break-all; }
  &__body { min-height: 60rpx; width: 100%; padding: 0 56rpx; box-sizing: border-box; }
  &__actions { display: flex; flex-direction: row; padding: 48rpx; gap: 32rpx; box-sizing: border-box; }
  &__action {
    flex: 1; min-width: 0; min-height: 88rpx; border-radius: 1998rpx; font-size: 30rpx; line-height: 44rpx;
    .mz-button__label { font-size: 30rpx; line-height: 44rpx; }
    &--confirm { background-image: linear-gradient(108deg, theme.$color-brand 1%, theme.$color-primary 100%); }
  }
}
// Keep full modal content readable, including uninterrupted JSON strings.
.mz-modal__content { width: 100%; color: theme.$color-text-secondary; font-size: 28.4rpx; line-height: 44rpx; word-break: break-all; }
.mz-loading {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  width: 440rpx; max-width: 84%; min-height: 320rpx; padding: 36rpx 24rpx; box-sizing: border-box;
  border-radius: 36rpx; background-color: transparent;
  &__animation { display: flex; flex-direction: row; align-items: center; justify-content: center; width: 172rpx; height: 172rpx; flex-shrink: 0; }
  &__dot {
    width: 26rpx; height: 26rpx; margin: 0 10rpx; border-radius: 14rpx; background-color: theme.$color-brand;
    &--2 { animation-delay: .16s; }
    &--3 { animation-delay: .32s; }
  }
  &__text { width: 100%; margin-top: 16rpx; color: #ffffff; font-size: 34rpx; line-height: 48rpx; font-weight: 500; text-align: center; word-break: break-all; }
}
.mz-toast {
  position: fixed; left: 0; right: 0; top: 0; bottom: 0; z-index: 1100;
  display: flex; align-items: center; justify-content: center; pointer-events: none;
  &__frame { display: flex; align-items: center; justify-content: center; width: 82%; max-width: 320px /* mz-rpx: physical maximum */; pointer-events: none; }
  &__body {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    min-width: 208rpx; max-width: 100%; min-height: 108rpx; border-radius: 28rpx; padding: 28rpx 40rpx;
    box-sizing: border-box; pointer-events: none;
  }
  &__text { color: #ffffff; font-size: 30rpx; line-height: 42rpx; text-align: center; word-break: break-all; }
}
@keyframes mz-loading-breathe { 0%, 100% { opacity: .35; transform: scale(.72); } 50% { opacity: 1; transform: scale(1.12); } }
</style>
