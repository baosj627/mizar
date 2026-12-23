<script setup lang="ts">
import { computed, ref } from '@mizar/vue';
import { MzView, MzText, MzInput, MzButton } from '@mizar/ui-platform';
import MzCoupon from './MzCoupon.vue';
import { businessItems, businessMoney } from './business.ts';
import type { MzBusinessId, MzCouponInfo } from './business.ts';
const props = withDefaults(defineProps<{ modelValue?: MzBusinessId | null; code?: string; coupons?: MzCouponInfo[]; disabledCoupons?: MzCouponInfo[]; disabled?: boolean; showExchangeBar?: boolean; exchangeButtonLoading?: boolean; exchangeButtonDisabled?: boolean; exchangeMinLength?: number; showCloseButton?: boolean; enabledTitle?: string; disabledTitle?: string; exchangeButtonText?: string; closeButtonText?: string; inputPlaceholder?: string; currency?: string }>(), { modelValue: null, code: '', coupons: () => [], disabledCoupons: () => [], showExchangeBar: true, exchangeMinLength: 1, showCloseButton: true, enabledTitle: '可用优惠券', disabledTitle: '不可用优惠券', exchangeButtonText: '兑换', closeButtonText: '不使用优惠券', inputPlaceholder: '请输入优惠码', currency: '¥' });
const emit = defineEmits<{ 'update:modelValue': [id: MzBusinessId | null]; 'update:code': [code: string]; change: [id: MzBusinessId | null, coupon: MzCouponInfo | null]; exchange: [code: string] }>();
const active = ref<'enabled' | 'disabled'>('enabled'); const items = computed(() => businessItems(props.coupons)); const unavailable = computed(() => businessItems(props.disabledCoupons));
const minimum = computed(() => Number.isInteger(props.exchangeMinLength) && props.exchangeMinLength >= 1 ? props.exchangeMinLength : 1);
const exchangeBlocked = computed(() => props.disabled || props.exchangeButtonDisabled || props.exchangeButtonLoading || props.code.trim().length < minimum.value);
function select(coupon: MzCouponInfo) { const item = items.value.find(item => item.id === coupon.id); if (props.disabled || !item || item.disabled || businessMoney(item.value) === null) return; emit('update:modelValue', item.id); emit('change', item.id, { ...item }); }
function remove() { if (props.disabled) return; emit('update:modelValue', null); emit('change', null, null); }
function exchange() { if (!exchangeBlocked.value) emit('exchange', props.code.trim()); }
</script>
<template><MzView class="mz-coupon-list"><MzView v-if="showExchangeBar" class="mz-coupon-list__exchange"><MzInput class="mz-coupon-list__code" :model-value="code" :disabled="disabled || exchangeButtonLoading" :placeholder="inputPlaceholder" :maxlength="100" @update:model-value="!disabled && !exchangeButtonLoading && emit('update:code',$event)" /><MzButton class="mz-coupon-list__exchange-button" size="small" :disabled="exchangeBlocked" :loading="exchangeButtonLoading" @tap="exchange">{{ exchangeButtonText }}</MzButton></MzView><MzView class="mz-coupon-list__tabs"><MzView class="mz-coupon-list__tab" :class="{ 'mz-coupon-list__tab--active': active === 'enabled' }" role="tab" :aria-selected="active === 'enabled' ? 'true' : 'false'" :accessibility-label="enabledTitle" @tap="active = 'enabled'"><MzText class="mz-coupon-list__tab-text">{{ enabledTitle }} ({{ items.length }})</MzText></MzView><MzView class="mz-coupon-list__tab" :class="{ 'mz-coupon-list__tab--active': active === 'disabled' }" role="tab" :aria-selected="active === 'disabled' ? 'true' : 'false'" :accessibility-label="disabledTitle" @tap="active = 'disabled'"><MzText class="mz-coupon-list__tab-text">{{ disabledTitle }} ({{ unavailable.length }})</MzText></MzView></MzView><MzView v-if="active === 'enabled'" class="mz-coupon-list__items"><MzCoupon v-for="coupon in items" :key="coupon.id" :coupon="coupon" :currency="currency" :chosen="modelValue === coupon.id" :disabled="disabled" @select="select" /><MzText v-if="!items.length" class="mz-coupon-list__empty">暂无可用优惠券</MzText><slot name="list-footer" /></MzView><MzView v-else class="mz-coupon-list__items"><MzCoupon v-for="coupon in unavailable" :key="coupon.id" :coupon="coupon" :currency="currency" disabled /><MzText v-if="!unavailable.length" class="mz-coupon-list__empty">暂无不可用优惠券</MzText><slot name="disabled-list-footer" /></MzView><slot name="list-button"><MzButton v-if="showCloseButton" class="mz-coupon-list__close" variant="outline" :disabled="disabled" @tap="remove">{{ closeButtonText }}</MzButton></slot></MzView></template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-coupon-list { @include business.list; }
.mz-coupon-list__exchange { display: flex; flex-direction: row; align-items: center; margin-bottom: 32rpx; }
.mz-coupon-list__code { flex: 1; min-width: 0; width: 0; }
.mz-coupon-list__exchange-button { width: 144rpx; max-width: 144rpx; flex: 0 0 144rpx; margin-left: 20rpx; }
.mz-coupon-list__tabs { display: flex; flex-direction: row; margin-bottom: 32rpx; }
.mz-coupon-list__tab { display: flex; align-items: center; justify-content: center; flex: 1; min-height: 88rpx; border-bottom: 4rpx solid transparent; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-coupon-list__tab--active { border-bottom-color: theme.$color-primary; color: theme.$color-primary; }
.mz-coupon-list__tab-text { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-coupon-list__tab--active .mz-coupon-list__tab-text { color: theme.$color-primary; font-weight: 600; }
.mz-coupon-list__items { display: flex; flex-direction: column; }
.mz-coupon-list__empty { @include business.secondary; text-align: center; padding: 56rpx 24rpx; }
.mz-coupon-list__close { margin-top: 16rpx; }
</style>
