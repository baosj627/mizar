<script setup lang="ts">
import { onUnmounted, provide, ref } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { createFormValidator } from './form.ts';
import type { FormModel, FormRules, FormValidationResult } from './form.ts';
import { formContextKey } from './form-context.ts';
const props = withDefaults(defineProps<{ model: FormModel; rules?: FormRules }>(), { rules: () => ({}) });
const emit = defineEmits<{ validate: [result: FormValidationResult] }>();
const errors = ref<Record<string, string>>({});
const validator = createFormValidator(() => props.model, () => props.rules, value => { errors.value = value; });
async function validate() { const result = await validator.validate(); if (!result.cancelled) emit('validate', result); return result; }
provide(formContextKey, { errors, validateField: validator.validateField });
defineExpose({ validate, validateField: validator.validateField, clearValidate: validator.clearValidate });
onUnmounted(validator.dispose);
</script>
<template><MzView class="mz-form"><slot /></MzView></template>
<style lang="scss">.mz-form { display: flex; flex-direction: column; width: 100%; }</style>
