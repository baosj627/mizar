<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('viewpager');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<viewpager ref="element" v-bind="renderAttrs()"><slot /></viewpager>
<!-- #endif -->
<!-- #ifdef MP -->
<swiper ref="element" v-bind="renderAttrs()"><slot /></swiper>
<!-- #endif -->
</template>
