<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ modelValue?: boolean; show?: boolean; background?: string; lockScroll?: boolean; scope?: 'page' | 'app' }>(), { modelValue: false, show: undefined, lockScroll: true, scope: 'page' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; click: []; close: [reason: 'back' | 'page-hide']; unavailable: [error: unknown] }>();
const config = useUiConfig(), closing = ref(false); const visible = computed(() => (props.show ?? props.modelValue) && !closing.value);
watch(() => [props.show, props.modelValue], () => { closing.value = false; });
function close(reason: 'back' | 'page-hide') { if (!visible.value) return; closing.value = true; emit('update:modelValue', false); emit('close', reason); }
</script>
<template><MzRootPortal :model-value="visible" :scope="scope" :passthrough="!lockScroll" :back-handler="() => close('back')" @close="close('page-hide')" @unavailable="emit('unavailable', $event)"><MzView class="mz-overlay"><MzView class="mz-overlay__mask" :event-through="false" :style="{ backgroundColor: background || config.theme.overlay }" @tap="emit('click')" /><MzView class="mz-overlay__content" :event-through="true"><slot /></MzView></MzView></MzRootPortal></template>
<style lang="scss">.mz-overlay, .mz-overlay__mask, .mz-overlay__content { position: absolute; left: 0; top: 0; right: 0; bottom: 0; }.mz-overlay__content { display: flex; align-items: center; justify-content: center; pointer-events: none; }</style>
