<script setup lang="ts">
import { computed, inject, provide } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { formContextKey, formFieldKey } from './form-context.ts';
import type { FormContext } from './form-context.ts';
const props = withDefaults(defineProps<{ name: string; label?: string; required?: boolean; error?: string }>(), { label: '', error: '' });
const form = inject<FormContext | undefined>(formContextKey, undefined);
const message = computed(() => props.error || form?.errors.value[props.name] || '');
provide(formFieldKey, () => { void form?.validateField(props.name); });
</script>
<template><MzView class="mz-form-item" :class="{ 'mz-form-item--invalid': !!message }"><MzView v-if="label" class="mz-form-item__heading"><MzText v-if="required" class="mz-form-item__required">*</MzText><MzText class="mz-form-item__label">{{ label }}</MzText></MzView><slot /><MzText v-if="message" class="mz-form-item__error" role="alert" aria-live="polite">{{ message }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-form-item { display: flex; flex-direction: column; width: 100%; margin-bottom: 36rpx; }
.mz-form-item__heading { display: flex; flex-direction: row; margin-bottom: 16rpx; }
.mz-form-item__label { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-form-item__required { color: theme.$color-danger; margin-right: 8rpx; }
.mz-form-item__error { margin-top: 12rpx; color: theme.$color-danger; font-size: 24rpx; line-height: 40rpx; }
</style>
