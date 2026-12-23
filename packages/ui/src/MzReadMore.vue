<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzButton } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ modelValue?: boolean; collapsedHeight?: number; showToggle?: boolean; disabled?: boolean; expandText?: string; collapseText?: string }>(), { modelValue: false, showToggle: true, expandText: '展开阅读', collapseText: '收起' });
const designPx = useDesignPx();
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; change: [value: boolean] }>();
const contentStyle = computed(() => props.modelValue ? {} : { maxHeight: (props.collapsedHeight === undefined ? designPx(96) : boundedInteger(props.collapsedHeight, 96, 24, 10000)) + 'px' });
function toggle() { if (props.disabled) return; emit('update:modelValue', !props.modelValue); emit('change', !props.modelValue); }
</script>
<template><MzView class="mz-read-more"><MzView class="mz-read-more__content" :style="contentStyle"><slot /></MzView><MzButton v-if="showToggle" class="mz-read-more__toggle" variant="text" size="small" :disabled="disabled" :aria-expanded="modelValue ? 'true' : 'false'" @tap="toggle">{{ modelValue ? collapseText : expandText }}</MzButton></MzView></template>
<style lang="scss">.mz-read-more { display: flex; flex-direction: column; }.mz-read-more__content { overflow: hidden; }.mz-read-more__toggle { margin-top: 12rpx; }</style>
