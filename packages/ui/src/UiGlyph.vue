<script setup lang="ts">
// Private control artwork. Keep the public MzIcon aliases and original font set intact.
import { MzText } from '@mizar/ui-platform';
import { fontIconGlyphs } from './font-icons.ts';
import type { MzFontIconName } from './font-icons.ts';
defineProps<{ name: MzFontIconName }>();
</script>
<template><MzText class="mz-ui-glyph" aria-hidden="true" :accessibility-element="false">{{ fontIconGlyphs[name] }}</MzText></template>
<style lang="scss">
@use './iconfont';
.mz-ui-glyph { font-family: 'mizar-uview-icons'; font-weight: 400; flex-shrink: 0; }
</style>
