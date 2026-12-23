<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('x-swiper-item');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<x-swiper-item ref="element" v-bind="renderAttrs()"><slot /></x-swiper-item>
<!-- #endif -->
<!-- #ifdef MP -->
<swiper-item ref="element" v-bind="renderAttrs()"><slot /></swiper-item>
<!-- #endif -->
</template>
