<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzTabs from './MzTabs.vue';
import MzSwiper from './MzSwiper.vue';
import { selectionOptions } from './selection.ts';
import type { MzSelectionValue } from './selection.ts';
import type { MzTabsSwiperProps } from './tabs-swiper.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<MzTabsSwiperProps>(), { items: () => [], label: '滑动选项卡' });
const height = computed(() => props.height === undefined ? designPx(220) : props.height);
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue]; change: [value: MzSelectionValue, index: number] }>();
const items = computed(() => selectionOptions(props.items)); const pages = computed(() => items.value.filter(item => !item.disabled));
const current = computed(() => Math.max(0, pages.value.findIndex(item => item.value === props.modelValue))); const selected = computed(() => pages.value[current.value]?.value);
function select(value: MzSelectionValue) { if (props.disabled || selected.value === value || !pages.value.some(item => item.value === value)) return; emit('update:modelValue', value); emit('change', value, items.value.findIndex(item => item.value === value)); }
function swipe(index: number) { const item = pages.value[index]; if (item) select(item.value); }
</script>
<template><MzView class="mz-tabs-swiper"><MzTabs :model-value="selected" :items="items" :disabled="disabled" :label="label" @change="select" /><MzSwiper :model-value="current" :autoplay="false" :circular="false" :items="pages" :height="height" :disabled="disabled" :indicator="false" :label="label + '内容'" @change="swipe"><template #item="{ item, index }"><MzView class="mz-tabs-swiper__panel" role="tabpanel" :aria-label="item.label" :accessibility-label="item.label"><slot name="item" :item="item" :index="items.findIndex(entry => entry.value === item.value)" :active="index === current"><MzText class="mz-tabs-swiper__label">{{ item.label }}</MzText></slot></MzView></template></MzSwiper></MzView></template>
<style lang="scss">@use './theme' as theme;.mz-tabs-swiper { width: 100%; display: flex; flex-direction: column; min-width: 0; }.mz-tabs-swiper__panel { display: flex; flex-direction: column; width: 100%; height: 100%; box-sizing: border-box; padding: 24rpx; background-color: theme.$color-surface-muted; }.mz-tabs-swiper__label { color: theme.$color-text; font-size: 32rpx; line-height: 48rpx; }</style>
