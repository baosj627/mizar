<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { useRowGap } from './layout.ts';
const props = withDefaults(defineProps<{ span?: number; offset?: number }>(), { span: 12, offset: 0 });
const gap = useRowGap(); const offset = computed(() => boundedInteger(props.offset, 0, 0, 11));
const span = computed(() => boundedInteger(props.span, 12, 1, 12 - offset.value));
</script>
<template><MzView class="mz-col" :style="{ width: span / 12 * 100 + '%', marginLeft: offset / 12 * 100 + '%', paddingLeft: gap / 2 + 'px', paddingRight: gap / 2 + 'px' }"><slot /></MzView></template>
<style lang="scss">.mz-col { display: flex; flex-direction: column; min-width: 0; flex-shrink: 0; box-sizing: border-box; }</style>
