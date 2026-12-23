<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

defineOptions({ inheritAttrs: false });
defineProps<{ viewId: string; poster?: string; controls?: boolean }>();
const emit = defineEmits<{ state: [value: unknown] }>();
function state(event: unknown) { emit('state', (event as { detail?: unknown })?.detail ?? event); }
</script>
<template><mizar-video v-bind="__mizarRpxAttrs($attrs)" :video-token="viewId" :video-poster="poster" :video-controls="controls ? 'true' : 'false'" :flatten="false" @videostate="state" /></template>
