<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzImage } from '@mizar/ui-platform';
import { productPrice } from './business.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ title?: string; desc?: string; thumb?: string; tag?: string; num?: number | string; price?: number | string; originPrice?: number | string; currency?: string; centered?: boolean; disabled?: boolean }>(), { title: '', desc: '', currency: '¥' });
const emit = defineEmits<{ tap: []; 'thumb-tap': [] }>();
const amount = computed(() => productPrice(props.price)); const original = computed(() => productPrice(props.originPrice));
function tap() { if (!props.disabled) emit('tap'); }
function thumbTap() { if (!props.disabled) emit('thumb-tap'); }
</script>
<template>
  <MzView v-bind="$attrs" class="mz-product-card" :class="{ 'mz-product-card--disabled': disabled, 'mz-product-card--centered': centered }">
    <MzView class="mz-product-card__row">
      <MzView class="mz-product-card__thumb" role="button" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="title + '图片'" @tap="thumbTap"><slot name="thumb"><MzImage v-if="thumb" :src="thumb" :alt="title" mode="aspectFill" class="mz-product-card__image" /><MzText v-else class="mz-product-card__placeholder">商品</MzText></slot><slot name="tag"><MzText v-if="tag" class="mz-product-card__tag">{{ tag }}</MzText></slot></MzView>
      <MzView class="mz-product-card__main" role="button" :aria-disabled="disabled ? 'true' : undefined" :accessibility-label="title" @tap="tap"><slot name="title"><MzText class="mz-product-card__title">{{ title }}</MzText></slot><slot name="desc"><MzText v-if="desc" class="mz-product-card__desc">{{ desc }}</MzText></slot><MzView class="mz-product-card__tags"><slot name="tags" /></MzView><slot name="price-top" /><MzView class="mz-product-card__bottom"><slot name="price"><MzText v-if="amount !== null" class="mz-product-card__price">{{ currency }}{{ amount }}</MzText></slot><slot name="origin-price"><MzText v-if="original !== null" class="mz-product-card__original">{{ currency }}{{ original }}</MzText></slot><MzView class="mz-product-card__space" /><slot name="num"><MzText v-if="num !== undefined" class="mz-product-card__num">×{{ num }}</MzText></slot></MzView><slot name="bottom" /></MzView>
    </MzView><MzView v-if="$slots.footer" class="mz-product-card__footer"><slot name="footer" /></MzView>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-product-card { display: flex; flex-direction: column; padding: 24rpx; width: 100%; box-sizing: border-box; border-radius: 32rpx; background-color: theme.$color-surface; }
.mz-product-card__row { display: flex; flex-direction: row; align-items: flex-start; }
.mz-product-card--centered .mz-product-card__row { align-items: center; }
.mz-product-card__thumb { position: relative; width: 200rpx; height: 200rpx; flex-shrink: 0; border-radius: 20rpx; background-color: theme.$color-surface-muted; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.mz-product-card__image { width: 200rpx; height: 200rpx; }
.mz-product-card__placeholder { color: theme.$color-primary; font-size: 28rpx; line-height: 48rpx; }
.mz-product-card__tag { position: absolute; top: 12rpx; left: 12rpx; padding: 2rpx 12rpx; border-radius: 8rpx; background-color: theme.$color-primary; color: theme.$color-on-primary; font-size: 20rpx; line-height: 32rpx; }
.mz-product-card__main { display: flex; flex-direction: column; flex: 1; min-width: 0; padding-left: 24rpx; }
.mz-product-card__title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.mz-product-card__desc { color: theme.$color-text-secondary; font-size: 23rpx; line-height: 36rpx; margin-top: 8rpx; }
.mz-product-card__tags { display: flex; flex-direction: row; flex-wrap: wrap; gap: 8rpx; margin-top: 10rpx; }
.mz-product-card__bottom { display: flex; flex-direction: row; align-items: baseline; flex-wrap: wrap; margin-top: 20rpx; }
.mz-product-card__price { color: theme.$color-primary; font-size: 36rpx; line-height: 52rpx; font-weight: 600; }
.mz-product-card__original { color: theme.$color-text-muted; text-decoration: line-through; font-size: 22rpx; line-height: 36rpx; margin-left: 12rpx; }
.mz-product-card__space { flex: 1; }
.mz-product-card__num { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-left: 16rpx; }
.mz-product-card__footer { display: flex; flex-direction: row; justify-content: flex-end; padding-top: 12rpx; margin-top: 20rpx; gap: 16rpx; }
.mz-product-card--disabled { opacity: .5; }
</style>
