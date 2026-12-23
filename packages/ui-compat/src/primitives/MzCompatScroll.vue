<script setup lang="ts">
import { useCompatElement } from './element.ts';
// #ifdef MP
import { useTaroCompatRefresher } from './taro-refresh.ts';
// #endif
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('scroll-view');
// #ifdef MP
const scrollAttrs = useTaroCompatRefresher(renderAttrs);
// #endif
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<scroll-view ref="element" v-bind="renderAttrs()"><slot /></scroll-view>
<!-- #endif -->
<!-- #ifdef MP -->
<scroll-view ref="element" v-bind="scrollAttrs()"><slot /></scroll-view>
<!-- #endif -->
</template>
