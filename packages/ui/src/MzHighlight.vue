<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzText } from '@mizar/ui-platform';
import { highlightParts } from './feedback-display.ts';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ sourceString?: string; text?: string; keywords?: string | string[]; caseSensitive?: boolean; highlightClass?: string; unhighlightClass?: string }>(), { sourceString: '', keywords: '', caseSensitive: false });
const config = useUiConfig(); const parts = computed(() => highlightParts(props.text ?? props.sourceString, props.keywords, props.caseSensitive));
</script>
<template><MzText class="mz-highlight" :style="{ color: config.theme.text }"><MzText v-for="(part, index) in parts" :key="index" :class="part.highlight ? ['mz-highlight__marked', highlightClass] : unhighlightClass" :style="part.highlight ? { color: config.theme.primary, backgroundColor: config.theme.primarySoft } : undefined">{{ part.text }}</MzText></MzText></template>
<style lang="scss">.mz-highlight { font-size: 28rpx; line-height: 48rpx; }.mz-highlight__marked { font-weight: 600; }</style>
