<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ type?: 'add' | 'edit'; name?: string; tel?: string; addText?: string; editable?: boolean; disabled?: boolean }>(), { type: 'add', name: '', tel: '', addText: '添加联系人', editable: true });
const emit = defineEmits<{ tap: [] }>();
function tap() { if (props.editable && !props.disabled) emit('tap'); }
</script>
<template><MzView class="mz-contact-card" :class="{ 'mz-contact-card--disabled': disabled }" :role="editable ? 'button' : undefined" :aria-disabled="disabled || !editable ? 'true' : undefined" :accessibility-label="type === 'add' ? addText : name + ' ' + tel" @tap="tap"><MzView class="mz-contact-card__icon"><MzText class="mz-contact-card__icon-text">{{ type === 'add' ? '+' : '人' }}</MzText></MzView><MzView class="mz-contact-card__copy"><MzText class="mz-contact-card__name">{{ type === 'add' ? addText : name }}</MzText><MzText v-if="type === 'edit'" class="mz-contact-card__tel">{{ tel }}</MzText></MzView><MzText v-if="editable" class="mz-contact-card__arrow">›</MzText><slot /></MzView></template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-contact-card { @include business.row; border: 0; }
.mz-contact-card__icon { display: flex; align-items: center; justify-content: center; width: 72rpx; height: 72rpx; border-radius: 36rpx; background-color: theme.$color-primary-soft; color: theme.$color-primary; font-size: 48rpx; line-height: 72rpx; margin-right: 24rpx; }
.mz-contact-card__icon-text { color: theme.$color-primary; font-size: 48rpx; line-height: 72rpx; }
.mz-contact-card__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-contact-card__name { @include business.name; }
.mz-contact-card__tel { @include business.secondary; }
.mz-contact-card__arrow { color: theme.$color-text-muted; font-size: 48rpx; line-height: 64rpx; margin-left: 24rpx; }
.mz-contact-card--disabled { opacity: .5; }
</style>
