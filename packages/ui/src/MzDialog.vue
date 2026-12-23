<script setup lang="ts">
import { computed, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzButton, MzScroll } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import { useWindowInfo } from './use-window-info.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
export type MzDialogAction = 'confirm' | 'cancel';
const props = withDefaults(defineProps<{ modelValue: boolean; title?: string; message?: string; showCancel?: boolean; confirmText?: string; cancelText?: string; confirmDisabled?: boolean; closeOnMask?: boolean; beforeClose?: (action: MzDialogAction) => boolean | void | Promise<boolean | void> }>(), { title: '提示', message: '', showCancel: false, confirmText: '确认', cancelText: '取消', confirmDisabled: false, closeOnMask: false });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; confirm: []; cancel: []; close: [reason: MzDialogAction | 'back' | 'page-hide']; error: [error: unknown] }>();
const busy = ref(false), closing = ref(false); const windows = useWindowInfo();
let version = 0;
watch(() => props.modelValue, () => { version++; busy.value = false; closing.value = false; }, { immediate: true });
async function close(action: MzDialogAction, back = false) {
  if (!props.modelValue || closing.value || busy.value || action === 'confirm' && props.confirmDisabled || action === 'cancel' && !props.showCancel && !back) return;
  const current = version; busy.value = true;
  try { if (await props.beforeClose?.(action) === false || current !== version || !props.modelValue) return; version++; closing.value = true; emit('update:modelValue', false); if (!back) { if (action === 'confirm') emit('confirm'); else emit('cancel'); } emit('close', back ? 'back' : action); }
  catch (error) { if (current === version) emit('error', error); }
  finally { if (current === version) busy.value = false; }
}
function hide() { if (!props.modelValue || closing.value) return; version++; busy.value = false; closing.value = true; emit('update:modelValue', false); emit('close', 'page-hide'); }
onHide(hide); onUnmounted(() => { version++; });
const bodyHeight = computed(() => {
  const width = Math.min(designPx(320), (windows.value?.windowWidth ?? 375) * .84) - designPx(56);
  const lines = props.message.split('\n').reduce((count, line) => count + Math.max(1, Math.ceil(line.length / Math.max(8, Math.floor(width / designPx(12))))), 0);
  return Math.max(designPx(30), Math.min(lines * designPx(22), Math.max(designPx(40), (windows.value?.windowHeight ?? 640) - (windows.value?.safeAreaInsets?.top ?? 0) - (windows.value?.safeAreaInsets?.bottom ?? 0) - designPx(200)), designPx(264)));
});
</script>
<template><MzRootPortal :model-value="modelValue && !closing" :back-handler="() => close('cancel', true)" @close="hide"><MzView class="mz-dialog"><MzView class="mz-dialog__mask" @tap="closeOnMask && showCancel && close('cancel')" /><MzView class="mz-dialog__card" role="dialog" aria-modal="true" :accessibility-label="title">
  <MzView class="mz-dialog__heading"><MzText class="mz-dialog__title">{{ title }}</MzText></MzView>
  <MzScroll class="mz-dialog__body" :style="{ height: bodyHeight + 'px' }"><MzText class="mz-dialog__message">{{ message }}</MzText><slot /></MzScroll>
  <MzView class="mz-dialog__actions"><MzButton v-if="showCancel" class="mz-dialog__action" variant="outline" :disabled="busy" @tap="close('cancel')">{{ cancelText }}</MzButton><MzButton class="mz-dialog__action mz-dialog__action--confirm" :disabled="busy || confirmDisabled" :loading="busy" @tap="close('confirm')">{{ confirmText }}</MzButton></MzView>
</MzView></MzView></MzRootPortal></template>
<style lang="scss">
@use './theme' as theme;
.mz-dialog { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center;
  &__mask { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background-color: theme.$color-overlay; }
  &__card { position: relative; display: flex; flex-direction: column; width: 640rpx; max-width: 84%; border-radius: 40rpx; background-color: theme.$color-surface; }
  &__heading { display: flex; align-items: center; justify-content: center; min-height: 120rpx; padding: 28rpx 56rpx; box-sizing: border-box; }
  &__title { width: 100%; color: theme.$color-text; font-size: 36rpx; line-height: 52rpx; font-weight: 700; text-align: center; }
  &__body { width: 100%; flex: 0 0 auto; padding: 0 56rpx; box-sizing: border-box; }
  &__message { width: 100%; color: theme.$color-text-secondary; font-size: 28.4rpx; line-height: 44rpx; word-break: break-all; }
  &__actions { display: flex; flex-direction: row; padding: 48rpx; gap: 32rpx; box-sizing: border-box; }
  &__action { flex: 1; min-width: 0; min-height: 88rpx; border-radius: 1998rpx; &--confirm { background-image: linear-gradient(108deg, theme.$color-brand 1%, theme.$color-primary 100%); } }
}
</style>
