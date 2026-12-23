<script setup lang="ts">
import { useCompatInput, type CompatInputProps } from './input.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<CompatInputProps>();
const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>();
const { element, renderAttrs, exposed } = useCompatInput('input', props, emit);
defineExpose(exposed);
</script>
<template>
<!-- #ifdef H5 -->
<x-input ref="element" v-bind="renderAttrs()"><slot /></x-input>
<!-- #endif -->
<!-- #ifdef APP -->
<input ref="element" v-bind="renderAttrs()"><slot /></input>
<!-- #endif -->
<!-- #ifdef MP -->
<input ref="element" v-bind="renderAttrs()"><slot /></input>
<!-- #endif -->
</template>
