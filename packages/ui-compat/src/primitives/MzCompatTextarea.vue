<script setup lang="ts">
import { useCompatInput, type CompatInputProps } from './input.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<CompatInputProps>();
const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>();
const { element, renderAttrs, exposed } = useCompatInput('textarea', props, emit);
defineExpose(exposed);
</script>
<template>
<!-- #ifdef H5 -->
<x-textarea ref="element" v-bind="renderAttrs()"><slot /></x-textarea>
<!-- #endif -->
<!-- #ifdef APP -->
<textarea ref="element" v-bind="renderAttrs()"><slot /></textarea>
<!-- #endif -->
<!-- #ifdef MP -->
<textarea ref="element" v-bind="renderAttrs()"><slot /></textarea>
<!-- #endif -->
</template>
