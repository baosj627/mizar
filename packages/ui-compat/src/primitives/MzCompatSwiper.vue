<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('x-swiper');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<x-swiper ref="element" v-bind="renderAttrs()"><slot /></x-swiper>
<!-- #endif -->
<!-- #ifdef MP -->
<swiper ref="element" v-bind="renderAttrs()"><slot /></swiper>
<!-- #endif -->
</template>
