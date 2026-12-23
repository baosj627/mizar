import { MizarError } from '../../packages/core/src/errors.ts';
export type { LunarDateOptions, LunarDateInfo } from '../../packages/core/src/calendar-data.ts';
export function lunarDateInfo(): never { throw new MizarError('UNSUPPORTED', 'Enable lunar in mizar.modules.json and rebuild', { operation: 'getLunarDate' }); }
