<script setup lang="ts">
defineProps<{ canvasId: string }>();
</script>

<!-- Keep a real static native tag here: Taro does not collect h('canvas')
     calls in runtime.ts into its generated base.wxml component templates. -->
<template><canvas :id="canvasId" :canvas-id="canvasId" type="2d" style="position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;opacity:0;pointer-events:none;" /></template>
