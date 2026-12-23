import { selectionOptions, selectedOption } from './selection.ts';
import type { MzPickerOption, MzSelectionValue } from './selection.ts';
export interface MzDropdownMenu { key: string; label: string; options: MzPickerOption[]; disabled?: boolean }
export type MzDropdownValue = Record<string, MzSelectionValue | null>;
export function dropdownMenus(menus: readonly MzDropdownMenu[]): MzDropdownMenu[] { return selectionOptions(menus.map(menu => ({ ...menu, value: menu.key }))).filter(menu => !!menu.key); }
export function dropdownDraft(menus: readonly MzDropdownMenu[], values: MzDropdownValue): MzDropdownValue { return Object.fromEntries(dropdownMenus(menus).map(menu => [menu.key, selectedOption(menu.options, values[menu.key])?.value ?? null])); }
