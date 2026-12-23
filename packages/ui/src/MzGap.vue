<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { cssLength } from './length.ts';
import type { MzLength } from './length.ts';
withDefaults(defineProps<{ height?: MzLength; color?: string }>(), { color: 'transparent' });
</script>
<template><MzView class="mz-gap" :style="{ height: cssLength(typeof height === 'number' ? boundedInteger(height, 16, 0, 1000) : height, 16, 0, 1000), backgroundColor: color }" aria-hidden="true" :accessibility-element="false" /></template>
<style lang="scss">.mz-gap { width: 100%; flex-shrink: 0; }</style>
