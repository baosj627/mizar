<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import { canActivateButton } from './button.ts';
import { useFormField } from './form-context.ts';
import { mz } from '@mizar/core';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ modelValue: boolean; disabled?: boolean; label?: string }>(), { disabled: false, label: '开关' });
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
  <MzView class="mz-switch" role="switch" :aria-label="label" :aria-checked="modelValue ? 'true' : 'false'"
    :aria-disabled="disabled ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button"
    :accessibility-label="label + (modelValue ? '，已开启' : '，已关闭') + (disabled ? '，不可用' : '')"
    v-bind="$attrs" :class="{ 'mz-switch--checked': modelValue, 'mz-switch--disabled': disabled }" @tap="toggle">
    <MzView class="mz-switch__track" :accessibility-element="false">
      <MzView class="mz-switch__thumb" :accessibility-element="false" />
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use './theme' as theme;
.mz-switch { display: flex; align-items: center; justify-content: center; width: 88rpx; min-height: 88rpx; flex-shrink: 0; }
.mz-switch__track { display: flex; align-items: center; justify-content: flex-start; width: 88rpx; height: 52rpx; padding: 6rpx; box-sizing: border-box; border-radius: 28rpx; background-color: theme.$color-text-muted; }
.mz-switch__thumb { width: 40rpx; height: 40rpx; flex-shrink: 0; border-radius: 20rpx; background-color: theme.$color-surface; }
.mz-switch--checked .mz-switch__track { justify-content: flex-end; background-color: theme.$color-primary; }
.mz-switch--disabled { opacity: .4; }
</style>
