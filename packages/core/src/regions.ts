import province from './region-data/province.ts';
import city from './region-data/city.ts';
import area from './region-data/area.ts';
import { MizarError } from './errors.ts';
export interface RegionOption {
  label: string;
  value: string;
  /** Existing children, including an empty array, take precedence over lazy loading. */
  children?: RegionOption[];
  disabled?: boolean;
  /** Additional row text, kept separate from the selected region's label. */
  description?: string;
}
export interface RegionDataOptions { depth?: 1 | 2 | 3; /** Return this province's full subtree, not just its children. */ provinceCode?: string }
export interface RegionData { version: 'uview-pro-0.6.15-snapshot'; live: false; options: RegionOption[] }
export function regionData(input: RegionDataOptions = {}): RegionData {
  if (!input || typeof input !== 'object' || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw new MizarError('INVALID_ARGUMENT', 'Region options must be a plain object', { operation: 'getRegionData' });
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if ((key !== 'depth' && key !== 'provinceCode') || !descriptor || !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Invalid region options', { operation: 'getRegionData' });
  }
  const depth = input.depth ?? 3;
  if (![1, 2, 3].includes(depth) || (input.provinceCode !== undefined && (typeof input.provinceCode !== 'string' || !province.some(item => item.value === input.provinceCode)))) throw new MizarError('INVALID_ARGUMENT', 'Invalid depth or provinceCode', { operation: 'getRegionData' });
  const options = province.flatMap((item, provinceIndex) => {
    if (input.provinceCode !== undefined && input.provinceCode !== item.value) return [];
    const parent: RegionOption = { ...item };
    if (depth > 1) parent.children = city[provinceIndex].map((item, cityIndex) => {
      const child: RegionOption = { ...item };
      if (depth > 2) child.children = area[provinceIndex][cityIndex].map(item => ({ ...item }));
      return child;
    });
    return [parent];
  });
  return { version: 'uview-pro-0.6.15-snapshot', live: false, options };
}
