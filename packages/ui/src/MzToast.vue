<script setup lang="ts">
import { computed, onHide, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import MzLoading from './MzLoading.vue';
import UiGlyph from './UiGlyph.vue';
import { useUiTicker } from './use-ui-ticker.ts';
import { useWindowInfo } from './use-window-info.ts';
import { boundedInteger } from './controls.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ modelValue: boolean; message: string; type?: 'text' | 'success' | 'error' | 'loading'; position?: 'top' | 'center' | 'bottom'; duration?: number; mask?: boolean }>(), { type: 'text', position: 'center', duration: 2000, mask: false });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; close: [reason: 'timeout' | 'back' | 'page-hide'] }>();
const info = useWindowInfo();
const closing = ref(false);
const duration = computed(() => boundedInteger(props.duration, 2000, 0, 3600000));
function close(reason: 'timeout' | 'back' | 'page-hide') { if (!props.modelValue || closing.value) return; closing.value = true; emit('update:modelValue', false); emit('close', reason); }
const timer = useUiTicker(() => close('timeout'), () => duration.value, () => props.modelValue && !closing.value && duration.value > 0);
watch(() => [props.modelValue, props.message, props.type, props.position, props.duration], () => { closing.value = false; timer.restart(); });
onHide(() => close('page-hide'));
const surface = computed(() => ({ paddingTop: `${designPx(24) + (info.value?.safeAreaInsets?.top ?? 0)}px`, paddingBottom: `${designPx(24) + (info.value?.safeAreaInsets?.bottom ?? 0)}px` }));
</script>
<template><MzRootPortal :model-value="modelValue && !closing" :back-handler="() => close('back')" :passthrough="!mask" @close="close('page-hide')"><MzView class="mz-toast-widget" :class="'mz-toast-widget--' + position" :style="surface" :event-through="!mask"><MzView class="mz-toast-widget__card mz-glass-passive" :class="{ 'mz-toast-widget__card--icon': type !== 'text' }" role="status" aria-live="polite">
  <MzView v-if="type !== 'text'" class="mz-toast-widget__artwork" :accessibility-element="false" aria-hidden="true"><MzLoading v-if="type === 'loading'" color="#ffffff" type="circular" :size="designPx(34)" /><UiGlyph v-else class="mz-toast-widget__icon" :name="type === 'success' ? 'checkmark-circle' : 'close-circle'" /></MzView>
  <MzText class="mz-toast-widget__message">{{ message }}</MzText>
</MzView></MzView></MzRootPortal></template>
<style lang="scss">
.mz-toast-widget { position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box;
  &--top { justify-content: flex-start; }
  &--bottom { justify-content: flex-end; }
  &__card { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 208rpx; max-width: 82%; min-height: 108rpx; padding: 28rpx 40rpx; box-sizing: border-box; border-radius: 28rpx; }
  &__card--icon { min-width: 224rpx; min-height: 224rpx; }
  &__artwork { display: flex; flex-direction: row; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; }
  &__icon { color: #ffffff; font-size: 80rpx; line-height: 88rpx; }
  &__message { color: #ffffff; font-size: 30rpx; line-height: 42rpx; text-align: center; word-break: break-all; }
  &__card--icon .mz-toast-widget__message { margin-top: 16rpx; }
}
</style>
