<script setup lang="ts">
import type { Component } from '@mizar/vue';
defineProps<{ component: Component }>();
const emit = defineEmits<{ mounted: [] }>();
// vnode hook 透传异步组件的真实内层；wrapper mounted 可能只有注释占位。
</script>
<template><component :is="component" @vue:mounted="emit('mounted')" /></template>
