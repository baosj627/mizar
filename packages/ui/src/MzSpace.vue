<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { portableSize } from './vant-forms-navigation.ts';
import type { MzSpaceSize } from './vant-forms-navigation.ts';
const props = withDefaults(defineProps<{ direction?: 'horizontal' | 'vertical'; size?: MzSpaceSize | [MzSpaceSize, MzSpaceSize]; align?: 'start' | 'center' | 'end' | 'baseline'; wrap?: boolean; fill?: boolean }>(), { direction: 'horizontal', wrap: false, fill: false });
const style = computed(() => {
  const sizes = Array.isArray(props.size) ? props.size : [props.size, props.size];
  const align = props.align ?? (props.direction === 'horizontal' ? 'center' : 'stretch');
  return { flexDirection: props.direction === 'vertical' ? 'column' : 'row', flexWrap: props.direction === 'horizontal' && props.wrap ? 'wrap' : 'nowrap', alignItems: align === 'start' ? 'flex-start' : align === 'end' ? 'flex-end' : align, columnGap: sizes[0] === undefined ? '16rpx' : portableSize(sizes[0]), rowGap: sizes[1] === undefined ? '16rpx' : portableSize(sizes[1]), width: props.fill ? '100%' : undefined };
});
</script>
<template><MzView class="mz-space" :class="{ 'mz-space--fill': fill }" :style="style"><slot /></MzView></template>
<style lang="scss">.mz-space { display: flex; min-width: 0; box-sizing: border-box; }.mz-space .mz-button { width: auto; }.mz-space--fill { width: 100%; }.mz-space--fill .mz-space { width: 100%; }</style>
