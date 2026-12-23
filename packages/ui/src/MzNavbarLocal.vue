<script setup lang="ts">
import { inject } from '@mizar/vue';
import { navbarDockOwnership } from './trailing-dock-actions.ts';
const docked = inject(navbarDockOwnership, undefined)?.docked;
</script>
<template><slot v-if="!docked" /></template>
