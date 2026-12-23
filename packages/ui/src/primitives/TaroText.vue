<script setup lang="ts">
import { useNavigationEvent } from '../use-navigation-event.ts';
const navigationEvent = useNavigationEvent();
import { useAttrs } from '@mizar/vue';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import { taroTextAttrs } from '../taro-text.ts';
import { useUiConfig } from '../ui-config.ts';
import { textFontStyle } from '../font-scale.ts';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
const { attrs: renderAttrs, style: renderStyle } = useRpxRenderer();
import type { MzLength } from '../length.ts';
defineOptions({ inheritAttrs: false });
const attrs = useAttrs(); const emit = defineEmits<{ tap: [event?: unknown] }>();
const props = defineProps<{ fontSize?: MzLength; lineHeight?: MzLength }>(), config = useUiConfig();
function textAttrs() { const normalized = taroTextAttrs(renderAttrs(taroAccessibilityAttrs(attrs))); if (props.fontSize === undefined && props.lineHeight === undefined) return normalized; return { ...normalized, style: renderStyle([normalized.style, textFontStyle(props.fontSize, props.lineHeight, config.value.fontScale)]) }; }
function tap(event: unknown) { navigationEvent(() => emit('tap', event)); }
</script>
<template><text v-bind="renderAttrs(textAttrs())" @tap="tap"><slot /></text></template>
