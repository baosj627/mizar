<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { style: __mizarRpxStyle } = __mizarUseRpxRenderer();

import { onHide, onShow, ref } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { swiperEventIndex } from '../swiper.ts';
import type { SwiperControlProps } from '../swiper.ts';
const props = defineProps<SwiperControlProps>(); const emit = defineEmits<{ change: [index: number]; select: [index: number] }>();
const visible = ref(true); onHide(() => { visible.value = false; }); onShow(() => { visible.value = true; });
function change(event: unknown) { const current = swiperEventIndex(event); if (!props.disabled && current !== null && current < props.items.length) emit('change', current); }
</script>
<template><MzView class="mz-swiper-control" :style="__mizarRpxStyle({ height: height + 'px' })"><swiper class="mz-swiper-control__native" :style="__mizarRpxStyle({ height: height + 'px' })" :current="current" :autoplay="autoplay && visible && !disabled && items.length > 1 && (circular || current < items.length - 1)" :interval="interval" :duration="220" :circular="circular && items.length > 1" :indicator-dots="false" @change="change"><swiper-item v-for="(item, index) in items" :key="item.value"><MzView class="mz-swiper-control__item" @tap="!disabled && emit('select', index)"><slot name="item" :item="item" :index="index" /></MzView></swiper-item></swiper><MzView v-if="disabled" class="mz-swiper-control__shield" /></MzView></template>
<style lang="scss">.mz-swiper-control { position: relative; width: 100%; overflow: hidden; border-radius: 28rpx; }.mz-swiper-control__native { width: 100%; }.mz-swiper-control__item { width: 100%; height: 100%; }.mz-swiper-control__shield { position: absolute; top: 0; left: 0; right: 0; bottom: 0; }</style>
