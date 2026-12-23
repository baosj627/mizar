import { inject } from '@mizar/vue';
import type { MzSelectionValue } from './selection.ts';
export type MzPickerGroupSelection = MzSelectionValue | null | string[];
export interface MzPickerGroupContext {
  disabled(): boolean;
  /** Retain the last valid selection when a tab is unmounted. */
  register(read: () => string[] | undefined, settle?: () => void): () => void;
}
export const pickerGroupContextKey = 'mizar.ui.picker-group';
export function usePickerGroupContext() { return inject<MzPickerGroupContext | undefined>(pickerGroupContextKey, undefined); }
