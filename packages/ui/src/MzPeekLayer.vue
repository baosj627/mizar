<script setup lang="ts">
import MzRootPortal from './MzRootPortal.vue';
import { usePortalHost } from './portal-context.ts';
defineProps<{ local: boolean; passthrough: boolean }>();
// 独立触发器必须逃离滚动、裁剪区。外置宿主已在壳的应用层，避免再挂一个原生浮层。
const portal = !!usePortalHost() || (typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'taro');
</script>
<template>
  <MzRootPortal v-if="local && portal" :passthrough="passthrough"><slot /></MzRootPortal>
  <slot v-else />
</template>
