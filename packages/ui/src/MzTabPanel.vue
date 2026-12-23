<script setup lang="ts">
import { computed, createPageContext, onBeforeUnmount, providePageContext, ref, usePageContext, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { provideTabVisibility } from './tab-visibility.ts';
import { useTabPanelMotion } from './tab-motion.ts';
const props = defineProps<{ active: boolean; renderedId: string }>();
const parent = usePageContext(), context = createPageContext({ get key() { return parent.key; }, path: parent.path, url: parent.url, query: parent.query });
const shown = ref(parent.visible);
// Create a tab's business subtree only on its first visit, then retain its
// inputs and scroll owner while other tabs are active.
const rendered = ref(props.active);
const motion = useTabPanelMotion(() => props.active, () => shown.value && rendered.value);
providePageContext(context); provideTabVisibility(computed(() => props.active && shown.value));
const sync = () => { shown.value = parent.visible; if (!context.unloaded) context.emit(props.active && shown.value ? 'show' : 'hide'); };
if (parent.loaded) context.emit('load', parent.query); if (parent.ready) context.emit('ready'); sync();
const stops = [parent.on('load', query => context.emit('load', query)), parent.on('show', sync), parent.on('hide', sync), parent.on('ready', () => context.emit('ready')), parent.on('unload', () => context.emit('unload'))];
watch(() => props.active, active => { if (active) rendered.value = true; sync(); }, { flush: 'sync' });
onBeforeUnmount(() => { context.emit('hide'); context.emit('unload'); for (const stop of stops) stop(); });
</script>
<template><MzView :id="renderedId" :flatten="false" class="mz-tab-host__panel" :style="{ display: active ? 'flex' : 'none', ...motion }"><slot v-if="rendered" /></MzView></template>
