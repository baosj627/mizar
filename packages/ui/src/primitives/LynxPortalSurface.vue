<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { Teleport, watch } from '@mizar/vue';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ target?: string }>();
const emit = defineEmits<{ unavailable: [error: Error] }>();
watch(() => props.target, target => { if (!target) emit('unavailable', new Error('MzRootPortal requires an MzAppShell portal host on Lynx')); }, { immediate: true });
</script>
<template><Teleport v-if="target" :to="'#' + target"><view class="mz-portal-surface" v-bind="__mizarRpxAttrs($attrs)"><slot /></view></Teleport></template>
<style lang="scss">.mz-portal-surface { position: absolute; overflow: hidden; display: flex; flex-direction: column; min-width: 0; min-height: 0; box-sizing: border-box; pointer-events: auto; }</style>
