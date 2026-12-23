<script setup lang="ts">
import { computed, nextTick, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzInput } from '@mizar/ui-platform';
import { codeLength, normalizeCode } from './keypad.ts';
import { useFormField } from './form-context.ts';
const props = withDefaults(defineProps<{ modelValue?: string; length?: number; disabled?: boolean; masked?: boolean; label?: string; placeholder?: string }>(), { modelValue: '', length: 6, label: '验证码', placeholder: '请输入验证码' });
const emit = defineEmits<{ 'update:modelValue': [value: string]; change: [value: string]; complete: [value: string] }>();
const length = computed(() => codeLength(props.length));
const draft = ref(normalizeCode(props.modelValue, length.value));
const validate = useFormField();
let lastComplete = '';
watch(() => [props.modelValue, props.length], () => { draft.value = normalizeCode(props.modelValue, length.value); if (draft.value.length !== length.value) lastComplete = ''; });
function input(value: string) {
  if (props.disabled) return;
  const next = normalizeCode(value, length.value);
  draft.value = value;
  if (next !== props.modelValue) { emit('update:modelValue', next); emit('change', next); validate(); if (next.length === length.value && next !== lastComplete) { lastComplete = next; emit('complete', next); } }
  if (next.length !== length.value) lastComplete = '';
  // Reconcile filtered characters even if the normalized controlled value did not change.
  void nextTick(() => { draft.value = normalizeCode(props.modelValue, length.value); });
}
</script>
<template><MzView class="mz-code-input"><MzInput class="mz-code-input__input" :model-value="draft" type="text" inputmode="numeric" autocomplete="one-time-code" :maxlength="length" :password="masked" :disabled="disabled" :placeholder="placeholder" :aria-label="label" :accessibility-label="label" @update:model-value="input" /><MzText class="mz-code-input__hint">{{ draft.replace(/\D/g, '').length }} / {{ length }} 位</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-code-input { display: flex; flex-direction: column; }
.mz-code-input__input { text-align: center; font-size: 40rpx; letter-spacing: 12rpx; }
.mz-code-input__hint { margin-top: 12rpx; color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; text-align: right; }
</style>
