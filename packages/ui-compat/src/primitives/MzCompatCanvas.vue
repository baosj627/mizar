<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('canvas');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<canvas ref="element" v-bind="renderAttrs()"><slot /></canvas>
<!-- #endif -->
<!-- #ifdef MP -->
<canvas ref="element" v-bind="renderAttrs()"><slot /></canvas>
<!-- #endif -->
</template>
