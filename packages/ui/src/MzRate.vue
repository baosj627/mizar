<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { normalizedRating, ratingCount } from './controls.ts';
import { useFormField } from './form-context.ts';
const props = withDefaults(defineProps<{ modelValue?: number; count?: number; allowHalf?: boolean; allowClear?: boolean; disabled?: boolean; readonly?: boolean; label?: string }>(), { modelValue: 0, count: 5, label: '评分' });
const emit = defineEmits<{ 'update:modelValue': [value: number]; change: [value: number] }>();
const count = computed(() => ratingCount(props.count));
const rating = computed(() => normalizedRating(props.modelValue, count.value, props.allowHalf));
const validate = useFormField();
function select(value: number) {
  if (props.disabled || props.readonly) return;
  const next = props.allowClear && value === rating.value ? 0 : value;
  if (next === props.modelValue) return;
  emit('update:modelValue', next); emit('change', next); validate();
}
function fill(index: number) { return Math.min(1, Math.max(0, rating.value - index + 1)) * 100 + '%'; }
</script>
<template>
  <MzView class="mz-rate" :class="{ 'mz-rate--disabled': disabled }" role="radiogroup" :aria-label="label + '：' + rating + '/' + count">
    <MzView v-for="index in count" :key="index" class="mz-rate__star">
      <UiGlyph class="mz-rate__empty" name="star" /><MzView class="mz-rate__fill" :style="{ width: fill(index) }" :accessibility-element="false"><UiGlyph class="mz-rate__filled" name="star-fill" /></MzView>
      <MzView class="mz-rate__targets"><MzView v-for="part in (allowHalf ? 2 : 1)" :key="part" class="mz-rate__choice" role="radio" :aria-checked="rating === index - 1 + part / (allowHalf ? 2 : 1) ? 'true' : 'false'" :aria-disabled="disabled || readonly ? 'true' : undefined" :accessibility-label="(index - 1 + part / (allowHalf ? 2 : 1)) + ' 星'" :aria-label="(index - 1 + part / (allowHalf ? 2 : 1)) + ' 星'" @tap="select(index - 1 + part / (allowHalf ? 2 : 1))" /></MzView>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-rate { display: flex; flex-direction: row; flex-wrap: wrap; }
.mz-rate__star { position: relative; width: 88rpx; height: 88rpx; flex-shrink: 0; }
.mz-rate__empty, .mz-rate__filled { width: 88rpx; height: 88rpx; font-size: 56rpx; line-height: 88rpx; text-align: center; }
.mz-rate__empty { color: theme.$color-text-muted; }
.mz-rate__filled { color: theme.$color-primary; }
.mz-rate__fill { position: absolute; left: 0; top: 0; height: 88rpx; overflow: hidden; }
.mz-rate__targets { position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; flex-direction: row; }
.mz-rate__choice { flex: 1; height: 88rpx; }
.mz-rate--disabled { opacity: .4; }
</style>
