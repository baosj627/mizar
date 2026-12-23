<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

defineOptions({ inheritAttrs: false });
defineProps<{ target?: string }>();
defineEmits<{ unavailable: [error: Error] }>();
</script>
<template><root-portal :enable="true"><view class="mz-portal-surface" v-bind="__mizarRpxAttrs($attrs)"><slot /></view></root-portal></template>
<style lang="scss">.mz-portal-surface { position: fixed; overflow: hidden; display: flex; flex-direction: column; min-width: 0; min-height: 0; box-sizing: border-box; pointer-events: auto; }</style>
