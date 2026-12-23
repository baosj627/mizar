<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { ref, watch } from '@mizar/vue';
import { MzView, MzText, MzInput } from '@mizar/ui-platform';
import { normalizeNumber, stepNumber } from './number-box.ts';
import { useFormField } from './form-context.ts';
const props = withDefaults(defineProps<{ modelValue: number; min?: number; max?: number; step?: number; disabled?: boolean; label?: string }>(), { min: 0, max: Number.MAX_SAFE_INTEGER, step: 1, label: '数量' });
const emit = defineEmits<{ 'update:modelValue': [value: number]; change: [value: number] }>();
const draft = ref(String(props.modelValue));
const validateField = useFormField();
watch(() => props.modelValue, value => { draft.value = String(value); });
function update(value: number) { draft.value = String(value); if (props.disabled || value === props.modelValue) return; emit('update:modelValue', value); emit('change', value); validateField(); }
function step(direction: 1 | -1) { if (!props.disabled) update(stepNumber(props.modelValue, direction, props.step, props.min, props.max)); }
function commit() { if (props.disabled) { draft.value = String(props.modelValue); return; } update(normalizeNumber(draft.value, props.min, props.max, props.modelValue)); }
</script>
<template><MzView class="mz-number-box" :class="{ 'mz-number-box--disabled': disabled }"><MzView class="mz-number-box__button" role="button" :aria-disabled="disabled || modelValue <= min ? 'true' : undefined" :accessibility-label="'减少' + label" @tap="step(-1)"><UiGlyph class="mz-number-box__sign" name="minus" /></MzView><MzInput v-model="draft" class="mz-number-box__input" type="digit" :disabled="disabled" :accessibility-label="label" @blur="commit" @confirm="commit" /><MzView class="mz-number-box__button" role="button" :aria-disabled="disabled || modelValue >= max ? 'true' : undefined" :accessibility-label="'增加' + label" @tap="step(1)"><UiGlyph class="mz-number-box__sign" name="plus" /></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-number-box { display: flex; flex-direction: row; align-items: center; align-self: flex-start; border-radius: 32rpx; background-color: theme.$color-surface-muted; overflow: hidden; }
.mz-number-box__button { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; }
.mz-number-box__sign { font-size: 34rpx; line-height: 48rpx; color: theme.$color-primary; }
.mz-number-box__input { width: 128rpx; min-width: 0; height: 88rpx; min-height: 88rpx; padding: 0 8rpx; border: none; border-radius: 24rpx; text-align: center; background-color: theme.$color-surface; }
.mz-number-box--disabled { opacity: .5; }
</style>
