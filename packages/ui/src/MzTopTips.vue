<script setup lang="ts">
import { computed, onHide, ref, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import MzAlert from './MzAlert.vue';
import { useOverlayBack } from './use-overlay-back.ts';
import { boundedInteger } from './controls.ts';
import { useUiTicker } from './use-ui-ticker.ts';
import { useWindowInfo } from './use-window-info.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ modelValue?: boolean; message: string; type?: 'info' | 'success' | 'warning' | 'error'; duration?: number; offsetTop?: number; closable?: boolean }>(), { modelValue: false, type: 'info', duration: 2000, closable: true });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; close: [reason: 'timeout' | 'close' | 'back' | 'page-hide'] }>();
const windowInfo = useWindowInfo(), designPx = useDesignPx();
const surfaceStyle = computed(() => {
  const safe = windowInfo.value?.safeAreaInsets;
  return {
    top: `${(safe?.top ?? 0) + (props.offsetTop === undefined ? designPx(8) : boundedInteger(props.offsetTop, 8, 0, 1000))}px`,
    left: `${(safe?.left ?? 0) + designPx(16)}px`,
    right: `${(safe?.right ?? 0) + designPx(16)}px`,
  };
});
const duration = computed(() => boundedInteger(props.duration, 2000, 0, 3600000)); const closing = ref(false);
function close(reason: 'timeout' | 'close' | 'back' | 'page-hide') { if (closing.value || !props.modelValue) return; closing.value = true; emit('update:modelValue', false); emit('close', reason); }
const ticker = useUiTicker(() => close('timeout'), () => duration.value, () => props.modelValue && !closing.value && duration.value > 0);
watch(() => [props.modelValue, props.message], () => { if (props.modelValue) { closing.value = false; ticker.restart(); } });
useOverlayBack({ enabled: () => props.modelValue && !closing.value, dismiss: () => close('back'), priority: () => 700 });
onHide(() => close('page-hide'));
</script>
<template><MzView v-if="modelValue && !closing" :event-through="false" class="mz-top-tips" :style="surfaceStyle"><MzAlert class="mz-top-tips__alert" :title="message" :type="type" :closable="closable" @close="close('close')" /></MzView></template>
<style lang="scss">@use './layers' as layers;.mz-top-tips { position: absolute; left: 32rpx; right: 32rpx; z-index: layers.$floating; display: flex; flex-direction: column; align-items: center; }.mz-top-tips__alert { width: 100%; max-width: 560px /* mz-rpx: physical maximum */; box-sizing: border-box; }</style>
