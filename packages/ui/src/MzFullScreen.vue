<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { onHide, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import MzSafeArea from './MzSafeArea.vue';
import type { MzFullScreenProps, MzFullScreenCloseReason } from './portal.ts';
const props = withDefaults(defineProps<MzFullScreenProps>(), { scope: 'page', title: '', showClose: true, closeOnBack: true });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; close: [reason: MzFullScreenCloseReason]; unavailable: [error: unknown] }>();
const closing = ref(false);
function close(reason: MzFullScreenCloseReason) { if (closing.value || !props.modelValue) return; closing.value = true; emit('update:modelValue', false); emit('close', reason); }
function back() { if (props.closeOnBack) close('back'); }
watch(() => props.modelValue, () => { closing.value = false; });
onHide(() => close('page-hide'));
</script>
<template><MzRootPortal :model-value="modelValue && !closing" :scope="scope" :back-handler="back" @close="close('page-hide')" @unavailable="emit('unavailable', $event)"><MzSafeArea class="mz-full-screen" role="dialog" aria-modal="true" :aria-label="title || '全屏内容'" :accessibility-label="title || '全屏内容'"><MzView v-if="title || showClose" class="mz-full-screen__header"><MzView class="mz-full-screen__toolbar"><MzView v-if="showClose" class="mz-full-screen__close" role="button" aria-label="关闭全屏内容" accessibility-label="关闭全屏内容" @tap="close('close')"><UiGlyph class="mz-full-screen__close-label" name="close" /></MzView></MzView><MzText v-if="title" class="mz-full-screen__title">{{ title }}</MzText></MzView><MzView class="mz-full-screen__content"><slot /></MzView></MzSafeArea></MzRootPortal></template>
<style lang="scss">@use './theme' as theme;.mz-full-screen { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; background-color: theme.$color-surface; }.mz-full-screen__header { display: flex; flex-direction: column; flex-shrink: 0; padding: 16rpx 24rpx 24rpx; }.mz-full-screen__toolbar { display: flex; flex-direction: row; justify-content: flex-start; min-height: 88rpx; flex-shrink: 0; }.mz-full-screen__title { min-width: 0; margin-top: 8rpx; padding: 0 16rpx; color: theme.$color-text; font-size: 36rpx; line-height: 56rpx; font-weight: 600; }.mz-full-screen__close { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; }.mz-full-screen__close-label { color: theme.$color-text-secondary; font-size: 36rpx; line-height: 48rpx; }.mz-full-screen__content { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }</style>
