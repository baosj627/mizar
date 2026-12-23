<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('video');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<video ref="element" v-bind="renderAttrs()"><slot /></video>
<!-- #endif -->
<!-- #ifdef MP -->
<video ref="element" v-bind="renderAttrs()"><slot /></video>
<!-- #endif -->
</template>
