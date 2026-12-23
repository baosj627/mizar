import { MizarError } from '../../packages/core/src/errors.ts';
export type { RegionOption, RegionDataOptions, RegionData } from '../../packages/core/src/regions.ts';
export function regionData(): never { throw new MizarError('UNSUPPORTED', 'Enable regionData in mizar.modules.json and rebuild', { operation: 'getRegionData' }); }
