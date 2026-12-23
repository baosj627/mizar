<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import { businessItems } from './business.ts';
import type { MzContactItem, MzBusinessId } from './business.ts';
const props = withDefaults(defineProps<{ modelValue?: MzBusinessId | null; list?: MzContactItem[]; disabledList?: MzContactItem[]; disabled?: boolean; showAddButton?: boolean; addText?: string; defaultTagText?: string }>(), { list: () => [], disabledList: () => [], showAddButton: true, addText: '新建联系人', defaultTagText: '默认' });
const emit = defineEmits<{ 'update:modelValue': [id: MzBusinessId]; select: [item: MzContactItem, index: number]; edit: [item: MzContactItem, index: number]; add: [] }>();
const items = computed(() => businessItems(props.list)); const unavailable = computed(() => businessItems(props.disabledList));
function select(item: MzContactItem, index: number) { if (props.disabled || item.disabled || props.list[index] !== item) return; emit('update:modelValue', item.id); emit('select', { ...item }, index); }
function edit(item: MzContactItem, index: number) { if (!props.disabled && !item.disabled && props.list[index] === item) emit('edit', { ...item }, index); }
</script>
<template><MzView class="mz-contact-list"><MzView v-for="(item,index) in items" :key="item.id" class="mz-contact-list__item" :class="{ 'mz-contact-list__item--selected': item.id === modelValue, 'mz-contact-list__item--disabled': disabled || item.disabled }"><MzView class="mz-contact-list__select" role="radio" :aria-checked="item.id === modelValue ? 'true' : 'false'" :aria-disabled="disabled || item.disabled ? 'true' : undefined" :accessibility-label="item.name + ' ' + item.tel" @tap="select(item,index)"><MzView class="mz-contact-list__mark"><MzText v-if="item.id === modelValue" class="mz-contact-list__mark-text">✓</MzText></MzView><MzView class="mz-contact-list__copy"><MzView class="mz-contact-list__heading"><MzText class="mz-contact-list__name">{{ item.name }}</MzText><MzText v-if="item.isDefault" class="mz-contact-list__tag">{{ defaultTagText }}</MzText></MzView><MzText class="mz-contact-list__tel">{{ item.tel }}</MzText></MzView></MzView><MzButton size="small" variant="text" class="mz-contact-list__edit" :disabled="disabled || item.disabled" @tap="edit(item,index)">编辑</MzButton></MzView><MzView v-for="item in unavailable" :key="item.id" class="mz-contact-list__item mz-contact-list__item--disabled"><MzView class="mz-contact-list__copy"><MzText class="mz-contact-list__name">{{ item.name }}</MzText><MzText class="mz-contact-list__tel">{{ item.tel }} · 暂不可选</MzText></MzView></MzView><MzText v-if="!items.length && !unavailable.length" class="mz-contact-list__empty">暂无联系人</MzText><slot /><MzButton v-if="showAddButton" class="mz-contact-list__add" :disabled="disabled" @tap="!disabled && emit('add')">{{ addText }}</MzButton></MzView></template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-contact-list { @include business.list; }
.mz-contact-list__item { @include business.row; border: 0; }
.mz-contact-list__select { display: flex; flex-direction: row; align-items: center; flex: 1; min-width: 0; }
.mz-contact-list__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-contact-list__heading { display: flex; flex-direction: row; align-items: center; }
.mz-contact-list__name { @include business.name; }
.mz-contact-list__tel, .mz-contact-list__empty { @include business.secondary; }
.mz-contact-list__empty { padding: 48rpx; text-align: center; }
.mz-contact-list__tag { @include business.tag; }
.mz-contact-list__mark { @include business.mark; }
.mz-contact-list__mark-text { color: theme.$color-on-primary; font-size: 26rpx; line-height: 40rpx; }
.mz-contact-list__edit { width: 96rpx; max-width: 96rpx; min-height: 88rpx; flex: 0 0 96rpx; padding: 16rpx 8rpx; margin-left: 16rpx; }
.mz-contact-list__item--selected { background-color: theme.$color-primary-soft; }
.mz-contact-list__item--selected .mz-contact-list__mark { background-color: theme.$color-primary; border-color: theme.$color-primary; }
.mz-contact-list__item--disabled { opacity: .5; }
</style>
