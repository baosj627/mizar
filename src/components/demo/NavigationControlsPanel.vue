<script setup lang="ts">
import PageNavigationControlsPanel from './PageNavigationControlsPanel.vue';
import TabBarControlsPanel from './TabBarControlsPanel.vue';
import { useNavigationControlsDemo } from './useNavigationControlsDemo.ts';
withDefaults(defineProps<{ mode: 'page' | 'tab'; title?: string }>(), { title: '能力详情' });
// Keep one owner/queue and the original folded/result state for mode/title users.
// App entrypoints import a specific leaf instead of this compatibility wrapper.
const session = useNavigationControlsDemo();
</script>
<template><PageNavigationControlsPanel v-if="mode === 'page'" :title="title" :session="session" /><TabBarControlsPanel v-else :session="session" /></template>
