import type { WechatPackagingConfig } from './packaging.mjs';
import { normalizeWechatPackaging } from './packaging.mjs';
export interface AlipayPackagingConfig extends Pick<WechatPackagingConfig, 'subPackages' | 'preloadRule' | 'runtimePackage' | 'assetPackages'> {
  readonly pageOptions?: Readonly<Record<string, { readonly enableShareAppMessage?: boolean }>>;
}
export function normalizeAlipayPackaging<T extends { readonly path: string }>(application: {
  readonly pages: readonly T[]; readonly tabBar?: { readonly url: string }; readonly alipay?: AlipayPackagingConfig;
}): ReturnType<typeof normalizeWechatPackaging<T>>;
