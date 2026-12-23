<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('viewpager-item');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<viewpager-item ref="element" v-bind="renderAttrs()"><slot /></viewpager-item>
<!-- #endif -->
<!-- #ifdef MP -->
<swiper-item ref="element" v-bind="renderAttrs()"><slot /></swiper-item>
<!-- #endif -->
</template>
