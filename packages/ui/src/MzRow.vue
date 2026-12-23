<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { provideRowGap, justifyValue, alignValue } from './layout.ts';
import type { MzAlign, MzJustify } from './layout.ts';
const props = withDefaults(defineProps<{ gutter?: number; justify?: MzJustify; align?: MzAlign; wrap?: boolean }>(), { gutter: 0, justify: 'start', align: 'stretch', wrap: true });
const gap = computed(() => boundedInteger(props.gutter, 0, 0, 80));
provideRowGap(() => gap.value);
</script>
<template><MzView class="mz-row" :style="{ marginLeft: -gap / 2 + 'px', marginRight: -gap / 2 + 'px', justifyContent: justifyValue(justify), alignItems: alignValue(align), flexWrap: wrap ? 'wrap' : 'nowrap' }"><slot /></MzView></template>
<style lang="scss">.mz-row { display: flex; flex-direction: row; min-width: 0; }</style>
