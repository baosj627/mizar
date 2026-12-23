<script setup lang="ts">
import { useCompatElement } from './element.ts';
defineOptions({ inheritAttrs: false });
const { renderAttrs, exposed } = useCompatElement('lynx-view', true);
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP-WEIXIN -->
<lynx-view v-bind="renderAttrs()"><slot /></lynx-view>
<!-- #endif -->
<!-- #ifdef MP-WEIXIN -->
<view v-bind="renderAttrs()"><slot /></view>
<!-- #endif -->
</template>
