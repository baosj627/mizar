<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { renderAttrs, exposed } = useCompatElement('image', true);
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<image v-bind="renderAttrs()"><slot /></image>
<!-- #endif -->
<!-- #ifdef MP -->
<image v-bind="renderAttrs()"><slot /></image>
<!-- #endif -->
</template>
