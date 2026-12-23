<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import MzSafeArea from './MzSafeArea.vue';
import { businessMoney } from './business.ts';
const props = withDefaults(defineProps<{ price?: number; decimalLength?: number; currency?: string; label?: string; suffixLabel?: string; buttonText?: string; disabled?: boolean; loading?: boolean; tip?: string; safeAreaInsetBottom?: boolean }>(), { decimalLength: 2, currency: '¥', label: '合计：', buttonText: '提交订单', safeAreaInsetBottom: true });
const emit = defineEmits<{ submit: [] }>();
const amount = computed(() => businessMoney(props.price, props.decimalLength));
const blocked = computed(() => props.disabled || props.loading || (props.price !== undefined && amount.value === null));
function submit() { if (!blocked.value) emit('submit'); }
</script>
<template><MzSafeArea class="mz-submit-bar" :edges="safeAreaInsetBottom ? ['bottom'] : []"><slot name="top" /><MzView v-if="tip || $slots.tip" class="mz-submit-bar__tip"><MzText v-if="tip" class="mz-submit-bar__tip-text">{{ tip }}</MzText><slot name="tip" /></MzView><MzView class="mz-submit-bar__row"><MzView class="mz-submit-bar__left"><slot /></MzView><MzView class="mz-submit-bar__total"><MzView v-if="price !== undefined" class="mz-submit-bar__amount"><MzText class="mz-submit-bar__label">{{ label }}</MzText><MzText class="mz-submit-bar__price">{{ amount === null ? '—' : currency + amount }}</MzText></MzView><MzText v-if="suffixLabel" class="mz-submit-bar__suffix">{{ suffixLabel }}</MzText></MzView><slot name="button" :disabled="blocked" :submit="submit"><MzButton class="mz-submit-bar__button" :disabled="blocked" :loading="loading" @tap="submit">{{ buttonText }}</MzButton></slot></MzView></MzSafeArea></template>
<style lang="scss">
@use './theme' as theme;
.mz-submit-bar { width: 100%; background-color: theme.$color-surface; box-shadow: 0 -4rpx 24rpx rgba(31, 35, 48, .04); }
.mz-submit-bar__row { display: flex; flex-direction: row; align-items: center; min-height: 120rpx; padding: 16rpx 24rpx; box-sizing: border-box; }
.mz-submit-bar__left { flex-shrink: 0; display: flex; flex-direction: row; align-items: center; }
.mz-submit-bar__total { display: flex; flex-direction: column; flex: 1; min-width: 0; align-items: flex-end; padding: 0 20rpx; }
.mz-submit-bar__amount { display: flex; flex-direction: row; flex-wrap: wrap; justify-content: flex-end; align-items: baseline; }
.mz-submit-bar__label { color: theme.$color-text; font-size: 26rpx; line-height: 44rpx; }
.mz-submit-bar__price { color: theme.$color-primary; font-size: 40rpx; line-height: 56rpx; font-weight: 600; }
.mz-submit-bar__suffix { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; }
.mz-submit-bar__button { width: 220rpx; flex-shrink: 0; border-radius: 44rpx; }
.mz-submit-bar__tip { padding: 16rpx 24rpx; background-color: theme.$color-warning-soft; }
.mz-submit-bar__tip-text { color: theme.$color-warning; font-size: 24rpx; line-height: 40rpx; }
</style>
