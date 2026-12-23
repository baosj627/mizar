<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzImage } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { iconPresentation } from './layout.ts';
import type { MzIconName } from './layout.ts';
import { cssLength } from './length.ts';
import type { MzLength } from './length.ts';
const props = withDefaults(defineProps<{ name?: MzIconName; src?: string; size?: MzLength; color?: string; label?: string; clickable?: boolean; disabled?: boolean }>(), { name: 'info', src: '', color: '', label: '' });
const emit = defineEmits<{ tap: [] }>();
const size = computed(() => cssLength(typeof props.size === 'number' ? boundedInteger(props.size, 20, 12, 128) : props.size, 20, 12, 128));
const lineHeight = computed(() => `${Number.parseFloat(size.value) + (size.value.endsWith('rpx') ? 8 : 4)}${size.value.endsWith('rpx') ? 'rpx' : 'px'}`);
const icon = computed(() => iconPresentation(props.name));
function tap() { if (props.clickable && !props.disabled) emit('tap'); }
</script>
<template><MzView class="mz-icon" :class="{ 'mz-icon--clickable': clickable, 'mz-icon--disabled': disabled }" :role="clickable ? 'button' : label ? 'img' : undefined" :aria-hidden="!label && !clickable ? 'true' : undefined" :aria-label="label || (clickable ? name : undefined)" :accessibility-label="label || (clickable ? name : undefined)" :aria-disabled="disabled ? 'true' : undefined" @tap="tap"><MzImage v-if="src" class="mz-icon__image" :src="src" :style="{ width: size, height: size }" alt="" /><MzText v-else class="mz-icon__glyph" :aria-hidden="true" :accessibility-element="false" :style="{ fontSize: size, lineHeight, color: color || undefined, fontFamily: icon.font ? 'mizar-uview-icons' : undefined }">{{ icon.glyph }}</MzText></MzView></template>
<style lang="scss">@use './theme' as theme;@use './iconfont';.mz-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }.mz-icon--clickable { min-width: 88rpx; min-height: 88rpx; }.mz-icon__glyph { color: theme.$color-primary; text-align: center; }.mz-icon--disabled { opacity: .4; }</style>
