<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

defineOptions({ inheritAttrs: false });
defineProps<{ viewId: string }>();
const emit = defineEmits<{ state: [value: unknown] }>();
function state(event: unknown) { emit('state', (event as { detail?: unknown })?.detail ?? event); }
</script>
<template><mizar-camera v-bind="__mizarRpxAttrs($attrs)" :camera-token="viewId" :flatten="false" @camerastate="state" /></template>
