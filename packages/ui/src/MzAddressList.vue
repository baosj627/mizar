<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import { businessItems } from './business.ts';
import type { MzAddressItem, MzBusinessId } from './business.ts';
const props = withDefaults(defineProps<{ modelValue?: MzBusinessId | null; list?: MzAddressItem[]; disabledList?: MzAddressItem[]; disabledText?: string; disabled?: boolean; switchable?: boolean; showAddButton?: boolean; addButtonText?: string; defaultTagText?: string }>(), { list: () => [], disabledList: () => [], disabledText: '以下地址暂不支持配送', switchable: true, showAddButton: true, addButtonText: '新增地址', defaultTagText: '默认' });
const emit = defineEmits<{ 'update:modelValue': [id: MzBusinessId]; select: [item: MzAddressItem, index: number]; edit: [item: MzAddressItem, index: number]; add: []; 'select-disabled': [item: MzAddressItem, index: number]; 'edit-disabled': [item: MzAddressItem, index: number] }>();
const items = computed(() => businessItems(props.list)); const unavailable = computed(() => businessItems(props.disabledList));
function select(item: MzAddressItem, index: number, unavailable = false) { if (props.disabled || !props.switchable || (unavailable ? props.disabledList[index] : props.list[index]) !== item) return; if (unavailable || item.disabled) { emit('select-disabled', { ...item }, index); return; } emit('update:modelValue', item.id); emit('select', { ...item }, index); }
function edit(item: MzAddressItem, index: number, unavailable = false) { if (props.disabled || (unavailable ? props.disabledList[index] : props.list[index]) !== item) return; if (unavailable || item.disabled) emit('edit-disabled', { ...item }, index); else emit('edit', { ...item }, index); }
</script>
<template>
  <MzView class="mz-address-list">
    <MzView v-for="(item, index) in items" :key="item.id" class="mz-address-list__item" :class="{ 'mz-address-list__item--selected': modelValue === item.id, 'mz-address-list__item--disabled': disabled || item.disabled }"><MzView class="mz-address-list__select" role="radio" :aria-checked="modelValue === item.id ? 'true' : 'false'" :aria-disabled="disabled || item.disabled || !switchable ? 'true' : undefined" :accessibility-label="item.name + ' ' + item.address" @tap="select(item, index)"><MzView v-if="switchable" class="mz-address-list__mark"><MzText v-if="modelValue === item.id" class="mz-address-list__mark-text">✓</MzText></MzView><MzView class="mz-address-list__copy"><MzView class="mz-address-list__heading"><MzText class="mz-address-list__name">{{ item.name }}</MzText><MzText class="mz-address-list__tel">{{ item.tel }}</MzText><MzText v-if="item.isDefault" class="mz-address-list__tag">{{ defaultTagText }}</MzText></MzView><MzText class="mz-address-list__address">{{ item.address }}</MzText></MzView></MzView><MzButton class="mz-address-list__edit" size="small" variant="text" :disabled="disabled" @tap="edit(item, index)">编辑</MzButton></MzView>
    <MzText v-if="unavailable.length" class="mz-address-list__hint">{{ disabledText }}</MzText><MzView v-for="(item, index) in unavailable" :key="item.id" class="mz-address-list__item mz-address-list__item--disabled"><MzView class="mz-address-list__select" :accessibility-label="item.name + '，不可配送'" @tap="select(item, index, true)"><MzView class="mz-address-list__copy"><MzText class="mz-address-list__name">{{ item.name }}</MzText><MzText class="mz-address-list__tel">{{ item.tel }}</MzText><MzText class="mz-address-list__address">{{ item.address }}</MzText></MzView></MzView><MzButton size="small" variant="text" :disabled="disabled" @tap="edit(item, index, true)">编辑</MzButton></MzView>
    <MzText v-if="!items.length && !unavailable.length" class="mz-address-list__hint">暂无收货地址</MzText><slot /><MzButton v-if="showAddButton" class="mz-address-list__add" :disabled="disabled" @tap="!disabled && emit('add')">{{ addButtonText }}</MzButton>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-address-list { @include business.list; }
.mz-address-list__item { @include business.row; padding: 28rpx 24rpx; border: 0; border-radius: 32rpx; margin-bottom: 20rpx; }
.mz-address-list__select { display: flex; flex-direction: row; align-items: center; flex: 1; min-width: 0; }
.mz-address-list__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mz-address-list__heading { display: flex; flex-direction: row; align-items: center; flex-wrap: wrap; }
.mz-address-list__name { @include business.name; font-size: 28rpx; line-height: 44rpx; }
.mz-address-list__tel { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; margin-left: 20rpx; }
.mz-address-list__address, .mz-address-list__hint { @include business.secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 10rpx; }
.mz-address-list__hint { margin-bottom: 24rpx; }
.mz-address-list__tag { @include business.tag; padding: 0 10rpx; border-radius: 8rpx; font-size: 20rpx; line-height: 30rpx; }
.mz-address-list__mark { @include business.mark; width: 38rpx; height: 38rpx; margin-right: 20rpx; }
.mz-address-list__mark-text { color: theme.$color-on-primary; font-size: 26rpx; line-height: 40rpx; }
.mz-address-list__edit, .mz-address-list__item > .mz-button { width: 96rpx; max-width: 96rpx; min-height: 88rpx; flex: 0 0 96rpx; padding: 16rpx 8rpx; margin-left: 16rpx; }
.mz-address-list__item--selected { background-color: theme.$color-primary-soft; }
.mz-address-list__item--selected .mz-address-list__mark { background-color: theme.$color-primary; border-color: theme.$color-primary; }
.mz-address-list__item--disabled { opacity: .5; }
.mz-address-list__add { margin-top: 12rpx; border-radius: 48rpx; }
</style>
