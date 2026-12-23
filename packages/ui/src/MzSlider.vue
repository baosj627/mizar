<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed } from '@mizar/vue';
import { MzView, MzText, MzButton, MzSliderControl } from '@mizar/ui-platform';
import { sliderRange, sliderValue } from './slider.ts';
import type { MzSliderProps } from './slider.ts';
import { useFormField } from './form-context.ts';
const props = withDefaults(defineProps<MzSliderProps>(), { modelValue: 0, min: 0, max: 100, step: 1, label: '滑动选择' });
const emit = defineEmits<{ 'update:modelValue': [value: number]; changing: [value: number]; change: [value: number] }>();
const range = computed(() => sliderRange(props.min, props.max, props.step));
const value = computed(() => sliderValue(props.modelValue, range.value.min, range.value.max, range.value.step));
const disabled = computed(() => !!props.disabled || !range.value.valid); const validate = useFormField();
function changing(next: number) { if (disabled.value || !Number.isFinite(next)) return; next = sliderValue(next, range.value.min, range.value.max, range.value.step); if (next !== value.value) { emit('update:modelValue', next); emit('changing', next); } }
function change(next: number) { if (disabled.value || !Number.isFinite(next)) return; next = sliderValue(next, range.value.min, range.value.max, range.value.step); if (next !== value.value) emit('update:modelValue', next); emit('change', next); validate(); }
function adjust(direction: number) { const next = sliderValue(value.value + direction * range.value.step, range.value.min, range.value.max, range.value.step); if (next !== value.value) change(next); }
</script>
<template><MzView class="mz-slider"><MzButton v-if="showButtons" class="mz-slider__decrease" variant="text" size="small" :disabled="disabled || value <= range.min" :accessibility-label="label + '：减少'" @tap="adjust(-1)"><UiGlyph class="mz-slider__sign" name="minus" /></MzButton><MzSliderControl class="mz-slider__control" :value="value" :min="range.min" :max="range.max" :step="range.step" :disabled="disabled" :label="label" @changing="changing" @change="change" /><MzButton v-if="showButtons" class="mz-slider__increase" variant="text" size="small" :disabled="disabled || value >= range.max" :accessibility-label="label + '：增加'" @tap="adjust(1)"><UiGlyph class="mz-slider__sign" name="plus" /></MzButton><MzText v-if="showValue" class="mz-slider__value">{{ value }}</MzText></MzView></template>
<style lang="scss">@use './theme' as theme;.mz-slider { display: flex; flex-direction: row; align-items: center; width: 100%; min-height: 88rpx; }.mz-slider__control { flex: 1; min-width: 0; }.mz-slider__value { min-width: 72rpx; margin-left: 16rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; text-align: right; }.mz-slider__sign { color: theme.$color-primary; font-size: 34rpx; line-height: 48rpx; }.mz-slider__decrease, .mz-slider__increase { width: 88rpx; min-width: 88rpx; padding: 0; flex-shrink: 0; }</style>
