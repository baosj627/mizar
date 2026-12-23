import { appInfoPlugin } from '../plugins/app-info/src/index.ts';

/** Add/remove SDK plugins here; both Lynx and Taro install this same list. */
export const applicationPlugins = [appInfoPlugin] as const;
