import { inject, nextTick } from '@mizar/vue';
import type { Ref } from '@mizar/vue';
import type { FormValidationResult } from './form.ts';
export const formContextKey = 'mizar.ui.form';
export const formFieldKey = 'mizar.ui.form.field';
export interface FormContext { errors: Ref<Record<string, string>>; validateField(name: string): Promise<FormValidationResult> }
export function useFormField() {
  const blur = inject<(() => void) | undefined>(formFieldKey, undefined);
  return () => { void nextTick(() => blur?.()); };
}
