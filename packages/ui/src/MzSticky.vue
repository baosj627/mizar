<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
withDefaults(defineProps<{ top?: number; zIndex?: number; disabled?: boolean }>(), { top: 0, zIndex: 10 });
</script>
<template><MzView class="mz-sticky" :style="{ position: disabled ? 'relative' : 'sticky', top: disabled ? '0px' : boundedInteger(top, 0, 0, 10000) + 'px', zIndex: boundedInteger(zIndex, 10, 0, 999) }"><slot /></MzView></template>
<style lang="scss">.mz-sticky { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; }</style>
