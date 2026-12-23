<script setup lang="ts">
import { createPageContext, onBeforeUnmount, providePageContext } from '@mizar/vue';
const props = defineProps<{ id: number }>();
// Reuse the launch surface's private lifecycle for global scroll/window owners.
// This is not registered in navigation and never declares a native-ready event.
const context = createPageContext({ key: `mizar:interaction:${props.id}`, path: '__mizar_interaction_overlay__' });
providePageContext(context);
context.emit('load'); context.emit('show');
onBeforeUnmount(() => { context.emit('hide'); context.emit('unload'); });
</script>
<template><slot /></template>
