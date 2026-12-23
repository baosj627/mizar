/** Portable clock selections. Vant 4's documented ranges and filtering are the
 * reference contract; this implementation has no DOM or platform dependency. */
export type MzTimePickerColumnType = 'hour' | 'minute' | 'second';
export interface MzTimePickerOption { value: string; text: string; disabled?: boolean }
export interface MzTimePickerConstraints {
  columnsType?: MzTimePickerColumnType[];
  minHour?: number; maxHour?: number; minMinute?: number; maxMinute?: number; minSecond?: number; maxSecond?: number;
  minTime?: string; maxTime?: string;
  filter?: (type: MzTimePickerColumnType, options: MzTimePickerOption[], values: string[]) => MzTimePickerOption[];
  formatter?: (type: MzTimePickerColumnType, option: MzTimePickerOption) => MzTimePickerOption;
}
export interface MzTimePickerResult { selectedValues: string[]; selectedOptions: MzTimePickerOption[]; selectedIndexes: number[]; columnIndex?: number }
const full: MzTimePickerColumnType[] = ['hour', 'minute', 'second'];
export function timeColumns(types: MzTimePickerColumnType[] | undefined): MzTimePickerColumnType[] {
  if (types === undefined) return ['hour', 'minute'];
  return types.length > 0 && types.length <= 3 && types.every(type => full.includes(type)) && new Set(types).size === types.length ? [...types] : [];
}
function clock(value: string | undefined, types: MzTimePickerColumnType[]): number[] | undefined {
  if (value === undefined) return undefined;
  if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)) return [];
  return value.split(':').map((entry, index) => types.includes(full[index]) ? Number(entry) : 0);
}
const pad = (value: number) => String(value).padStart(2, '0');
const seconds = (value: number[]) => value[0] * 3600 + value[1] * 60 + value[2];
function numericLimit(value: number | undefined, fallback: number, maximum: number) {
  return value === undefined ? fallback : Number.isInteger(value) && value >= 0 && value <= maximum ? value : NaN;
}
export function clockOptions(constraints: MzTimePickerConstraints, values: string[], type: MzTimePickerColumnType): MzTimePickerOption[] {
  const types = timeColumns(constraints.columnsType);
  if (!types.includes(type)) return [];
  const minimum = clock(constraints.minTime, types), maximum = clock(constraints.maxTime, types);
  if ((minimum && !minimum.length) || (maximum && !maximum.length) || (minimum && maximum && seconds(minimum) > seconds(maximum))) return [];
  const selected = full.map(column => Number(values[types.indexOf(column)] ?? 0));
  const index = full.indexOf(type), end = index === 0 ? 23 : 59;
  const title = type[0].toUpperCase() + type.slice(1);
  let low = numericLimit(constraints[('min' + title) as 'minHour'], 0, end);
  let high = numericLimit(constraints[('max' + title) as 'maxHour'], end, end);
  if (minimum) low = selected.slice(0, index).every((value, position) => value === minimum[position]) ? minimum[index] : 0;
  if (maximum) high = selected.slice(0, index).every((value, position) => value === maximum[position]) ? maximum[index] : end;
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) return [];
  const source: MzTimePickerOption[] = Array.from({ length: high - low + 1 }, (_, index) => ({ value: pad(low + index), text: pad(low + index) }));
  const filtered = constraints.filter ? constraints.filter(type, source.map(option => ({ ...option })), [...values]) : source;
  if (!Array.isArray(filtered)) return [];
  const allowed = new Set(source.map(option => option.value)), seen = new Set<string>();
  return filtered.filter(option => option && allowed.has(option.value) && !seen.has(option.value) && (seen.add(option.value), true)).map(option => {
    const formatted = constraints.formatter?.(type, { ...option }) ?? option;
    return { value: option.value, text: typeof formatted.text === 'string' ? formatted.text : option.value, disabled: !!option.disabled || !!formatted.disabled };
  });
}
export function normalizeClockValues(constraints: MzTimePickerConstraints, input: string[] = []): string[] | undefined {
  const types = timeColumns(constraints.columnsType);
  if (!types.length) return undefined;
  const values = types.map((type, index) => /^\d{1,2}$/.test(String(input[index] ?? '')) ? pad(Math.min(type === 'hour' ? 23 : 59, Number(input[index]))) : '00');
  // Apply dependencies in clock order even if display columns are reordered.
  for (let pass = 0; pass < 3; pass++) for (const type of full.filter(type => types.includes(type))) {
    const index = types.indexOf(type), options = clockOptions(constraints, values, type).filter(option => !option.disabled);
    if (!options.length) return undefined;
    if (!options.some(option => option.value === values[index])) values[index] = options.reduce((nearest, option) => Math.abs(Number(option.value) - Number(values[index])) < Math.abs(Number(nearest.value) - Number(values[index])) ? option : nearest).value;
  }
  if (types.some((type, index) => !clockOptions(constraints, values, type).some(option => !option.disabled && option.value === values[index]))) return undefined;
  return values;
}
export function clockResult(constraints: MzTimePickerConstraints, values: string[], columnIndex?: number): MzTimePickerResult | undefined {
  const types = timeColumns(constraints.columnsType), selectedOptions: MzTimePickerOption[] = [], selectedIndexes: number[] = [];
  for (let index = 0; index < types.length; index++) {
    const options = clockOptions(constraints, values, types[index]), selected = options.findIndex(option => !option.disabled && option.value === values[index]);
    if (selected < 0) return undefined;
    selectedOptions.push({ ...options[selected] }); selectedIndexes.push(selected);
  }
  return types.length ? { selectedValues: [...values], selectedOptions, selectedIndexes, ...(columnIndex === undefined ? {} : { columnIndex }) } : undefined;
}
