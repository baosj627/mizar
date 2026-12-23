<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { businessMoney, couponDates } from './business.ts';
import type { MzCouponInfo } from './business.ts';
const props = withDefaults(defineProps<{ coupon: MzCouponInfo; chosen?: boolean; disabled?: boolean; currency?: string }>(), { currency: '¥' });
const emit = defineEmits<{ select: [coupon: MzCouponInfo] }>();
const amount = computed(() => businessMoney(props.coupon.value)); const blocked = computed(() => props.disabled || props.coupon.disabled || amount.value === null); const date = computed(() => couponDates(props.coupon));
function select() { if (!blocked.value) emit('select', { ...props.coupon }); }
</script>
<template><MzView class="mz-coupon" :class="{ 'mz-coupon--chosen': chosen, 'mz-coupon--disabled': blocked }" role="radio" :aria-checked="chosen ? 'true' : 'false'" :aria-disabled="blocked ? 'true' : undefined" :accessibility-label="coupon.name + ' ' + (coupon.valueDesc ?? amount ?? '')" @tap="select"><MzView class="mz-coupon__row"><MzView class="mz-coupon__head"><MzView class="mz-coupon__amount-row"><MzText v-if="!coupon.valueDesc" class="mz-coupon__currency">{{ currency }}</MzText><MzText class="mz-coupon__amount">{{ coupon.valueDesc ?? amount ?? '—' }}</MzText><MzText v-if="coupon.unitDesc" class="mz-coupon__unit">{{ coupon.unitDesc }}</MzText></MzView><MzText v-if="coupon.condition" class="mz-coupon__condition">{{ coupon.condition }}</MzText></MzView><MzView class="mz-coupon__copy"><MzText class="mz-coupon__name">{{ coupon.name }}</MzText><MzText v-if="date" class="mz-coupon__date">{{ date }}</MzText><slot /></MzView><MzView v-if="!blocked" class="mz-coupon__mark"><MzText v-if="chosen" class="mz-coupon__mark-text">✓</MzText></MzView></MzView><MzText v-if="blocked && coupon.reason" class="mz-coupon__description">{{ coupon.reason }}</MzText><MzText v-else-if="coupon.description" class="mz-coupon__description">{{ coupon.description }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-coupon { width: 100%; background-color: theme.$color-surface; border-radius: 32rpx; margin-bottom: 24rpx; box-sizing: border-box; }
.mz-coupon__row { display: flex; flex-direction: row; align-items: center; padding: 32rpx 24rpx; }
.mz-coupon__head { width: 192rpx; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; padding-right: 20rpx; border-right: 1px dashed theme.$color-border; box-sizing: border-box; }
.mz-coupon__amount-row { display: flex; flex-direction: row; align-items: baseline; }
.mz-coupon__amount { font-size: 56rpx; line-height: 72rpx; font-weight: 600; color: theme.$color-primary; }
.mz-coupon__currency, .mz-coupon__unit { font-size: 24rpx; line-height: 40rpx; color: theme.$color-primary; }
.mz-coupon__condition { @include business.secondary; font-size: 22rpx; line-height: 36rpx; text-align: center; }
.mz-coupon__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; padding-left: 24rpx; }
.mz-coupon__name { @include business.name; font-size: 28rpx; }
.mz-coupon__date { @include business.secondary; font-size: 20rpx; line-height: 36rpx; margin-top: 8rpx; }
.mz-coupon__mark { @include business.mark; margin-left: 16rpx; margin-right: 0; }
.mz-coupon__mark-text { color: theme.$color-on-primary; font-size: 26rpx; line-height: 40rpx; }
.mz-coupon__description { @include business.secondary; border-top: 1px dashed theme.$color-border; padding: 16rpx 28rpx; }
.mz-coupon--chosen { background-color: theme.$color-primary-soft; }
.mz-coupon--chosen .mz-coupon__mark { background-color: theme.$color-primary; border-color: theme.$color-primary; }
.mz-coupon--disabled { opacity: .5; }
.mz-coupon--disabled .mz-coupon__amount, .mz-coupon--disabled .mz-coupon__currency, .mz-coupon--disabled .mz-coupon__unit { color: theme.$color-text-secondary; }
</style>
