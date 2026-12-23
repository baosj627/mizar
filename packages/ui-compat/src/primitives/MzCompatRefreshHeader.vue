<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('refresh-header');
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<refresh-header ref="element" v-bind="renderAttrs()"><slot /></refresh-header>
<!-- #endif -->
<!-- #ifdef MP -->
<!-- The existing scroll-view renders WeChat's native refresher. A plain
     refresh-header view must never reserve its 112rpx in normal page flow. -->
<view ref="element" v-bind="renderAttrs()" :style="[renderAttrs().style, { display: 'none' }]" />
<!-- #endif -->
</template>
