import type Taro from '@tarojs/taro';
import type { MizarAdapter, NavigationProvider } from '../../core/src/index.ts';
import { createTaroAdapter, createTaroNavigationProvider } from '../src/taro.ts';
import type { TaroRuntime } from '../src/taro.ts';

type Assert<T extends true> = T;
/** Compiles against the actual installed official TaroStatic, without casts. */
export type OfficialTaroFitsInjection = Assert<typeof Taro extends TaroRuntime ? true : false>;
export const adapterAcceptsOfficialTaro: (runtime: typeof Taro) => MizarAdapter = createTaroAdapter;
export const navigationAcceptsOfficialTaro: (runtime: typeof Taro) => NavigationProvider = createTaroNavigationProvider;
