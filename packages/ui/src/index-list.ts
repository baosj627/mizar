import type { MzPickerOption, MzSelectionValue } from './selection.ts';
export type MzIndexGroup = MzPickerOption;
export interface MzIndexListProps { groups: MzIndexGroup[]; modelValue?: MzSelectionValue; offsetTop?: number; animated?: boolean; disabled?: boolean; label?: string; /** Top buttons remain the compatibility default. Side rail is a measured root overlay. */ position?: 'top' | 'side' }
