/** Application-owned option data; no bundled business or region dataset. */
export type MzSelectionValue = string | number;
export interface MzPickerOption {
  value: MzSelectionValue;
  label: string;
  disabled?: boolean;
}
export interface MzCascaderOption extends MzPickerOption {
  children?: MzCascaderOption[];
}

export function selectionOptions<T extends MzPickerOption>(options: readonly T[] | undefined): T[] {
  if (!Array.isArray(options)) return [];
  const valid = options.filter(option => option && typeof option.label === 'string' && option.label.trim().length > 0
    && (typeof option.value === 'string' || (typeof option.value === 'number' && Number.isFinite(option.value))));
  const counts = new Map<MzSelectionValue, number>();
  for (const option of valid) counts.set(option.value, (counts.get(option.value) ?? 0) + 1);
  // Ambiguous sibling identifiers cannot be selected safely by a controlled value.
  return valid.filter(option => counts.get(option.value) === 1);
}

export function selectedOption<T extends MzPickerOption>(options: readonly T[] | undefined, value: unknown): T | undefined {
  return selectionOptions(options).find(option => option.value === value && !option.disabled);
}

export function hasCascaderChildren(option: MzCascaderOption): boolean {
  return Array.isArray(option.children) && option.children.length > 0;
}

export function resolveCascaderPath(options: readonly MzCascaderOption[], value: readonly MzSelectionValue[] | undefined): MzCascaderOption[] {
  const path: MzCascaderOption[] = [];
  let siblings = options;
  for (const entry of Array.isArray(value) ? value : []) {
    const option = selectedOption(siblings, entry);
    if (!option) break;
    path.push(option);
    siblings = option.children ?? [];
  }
  return path;
}

export function completeCascaderPath(options: readonly MzCascaderOption[], value: readonly MzSelectionValue[]): boolean {
  const path = resolveCascaderPath(options, value);
  return path.length > 0 && path.length === value.length && !hasCascaderChildren(path[path.length - 1]);
}
