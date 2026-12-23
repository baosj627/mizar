<script setup lang="ts">
import { MzView, MzText } from '@mizar/ui-platform';
import { canActivateButton } from './button.ts';
import { useFormField } from './form-context.ts';
import { mz } from '@mizar/core';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ modelValue: boolean; disabled?: boolean; label?: string }>(), { disabled: false, label: '选择' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; change: [value: boolean] }>();
const validateField = useFormField();
function toggle() {
  if (!canActivateButton(props.disabled)) return;
  const next = !props.modelValue;
  emit('update:modelValue', next);
  emit('change', next);
  mz?.uiHaptic?.('selection');
  validateField();
}
</script>

<template>
  <MzView class="mz-checkbox" role="checkbox" :aria-label="label" :aria-checked="modelValue ? 'true' : 'false'"
    :aria-disabled="disabled ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button"
    :accessibility-label="label + (modelValue ? '，已选择' : '，未选择') + (disabled ? '，不可用' : '')"
    v-bind="$attrs" :class="{ 'mz-checkbox--checked': modelValue, 'mz-checkbox--disabled': disabled }" @tap="toggle">
    <MzView class="mz-checkbox__box" :accessibility-element="false">
      <MzView v-if="modelValue" class="mz-checkbox__tick" :accessibility-element="false" />
    </MzView>
    <MzView class="mz-checkbox__content" :accessibility-element="false"><slot><MzText class="mz-checkbox__label">{{ label }}</MzText></slot></MzView>
  </MzView>
</template>

<style lang="scss">
@use './theme' as theme;
.mz-checkbox { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; }
.mz-checkbox__box { display: flex; align-items: center; justify-content: center; width: 44rpx; height: 44rpx; flex-shrink: 0; box-sizing: border-box; border: 3rpx solid theme.$color-text-muted; border-radius: 14rpx; background-color: theme.$color-surface; }
.mz-checkbox__content { flex: 1; min-width: 0; margin-left: 18rpx; }
.mz-checkbox__label { font-size: 28rpx; line-height: 42rpx; color: theme.$color-text; }
.mz-checkbox__tick { width: 12rpx; height: 20rpx; margin-top: -6rpx; border-right: 4rpx solid theme.$color-surface; border-bottom: 4rpx solid theme.$color-surface; transform: rotate(45deg); }
.mz-checkbox--checked .mz-checkbox__box { border-color: theme.$color-primary; background-color: theme.$color-primary; }
.mz-checkbox--disabled { opacity: .4; }
</style>
