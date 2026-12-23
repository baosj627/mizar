<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import { computed } from '@mizar/vue';
import { provideUiConfig } from './ui-config.ts';
import { uiThemeVariables } from './ui-theme.ts';
import type { MzUiConfigOptions } from './ui-config.ts';
const props = withDefaults(defineProps<MzUiConfigOptions>(), { disabled: undefined });
const config = provideUiConfig(() => props);
const style = computed(() => ({ ...uiThemeVariables(config.value.theme), color: config.value.theme.text, ...(props.theme || props.colorMode ? { backgroundColor: config.value.theme.background } : {}) }));
</script>
<template><MzView class="mz-config-provider" :style="style"><slot :config="config" /></MzView></template>
<style lang="scss">.mz-config-provider { display: flex; flex-direction: column; min-width: 0; }</style>
