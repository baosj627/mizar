<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzImage } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { cssLength } from './length.ts';
import type { MzLength } from './length.ts';
const props = withDefaults(defineProps<{ src?: string; text?: string; alt?: string; size?: MzLength; shape?: 'circle' | 'square' }>(), { src: '', text: '人', alt: '', shape: 'circle' });
const emit = defineEmits<{ tap: []; error: [] }>();
const failed = ref(false);
const size = computed(() => cssLength(typeof props.size === 'number' ? boundedInteger(props.size, 44, 20, 240) : props.size, 44, 20, 240));
const unit = computed(() => size.value.endsWith('rpx') ? 'rpx' : 'px');
const style = computed(() => ({ width: size.value, height: size.value, borderRadius: (props.shape === 'circle' ? Number.parseFloat(size.value) / 2 : Math.min(unit.value === 'rpx' ? 32 : 16, Number.parseFloat(size.value) / 5)) + unit.value }));
const fontStyle = computed(() => ({ fontSize: Math.max(unit.value === 'rpx' ? 24 : 12, Math.floor(Number.parseFloat(size.value) * .36 / (unit.value === 'rpx' ? 2 : 1)) * (unit.value === 'rpx' ? 2 : 1)) + unit.value, lineHeight: size.value }));
const initials = computed(() => Array.from(props.text.trim() || '人').slice(0, 2).join(''));
watch(() => props.src, () => { failed.value = false; });
function fail() { if (failed.value) return; failed.value = true; emit('error'); }
</script>
<template><MzView class="mz-avatar" :style="style" role="img" :aria-label="alt || text" @tap="emit('tap')"><MzImage v-if="src && !failed" class="mz-avatar__image" :style="style" :src="src" :alt="alt" mode="aspectFill" @error="fail" /><MzText v-else class="mz-avatar__text" :style="fontStyle">{{ initials }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-avatar { display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden; background-color: theme.$color-primary-soft; }
.mz-avatar__text { color: theme.$color-primary; text-align: center; font-weight: 600; }
</style>
