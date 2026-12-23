import type { WechatSubpackage, WechatPreloadRule } from './page-plan.mjs';
import type { WechatResourcePlan } from './resource-plan.mjs';
import type { WechatBudgetOptions, WechatProjectBudgets } from './package-budget.mjs';
import { createWechatPagePlan } from './page-plan.mjs';
import type { WechatAssetPackageDeclaration, WechatAssetPackageOwner } from './asset-packages.mjs';

/** Build-only project policy. Framework platform hard limits cannot be raised. */
export interface WechatPackagingConfig {
  readonly subPackages?: readonly WechatSubpackage[];
  readonly preloadRule?: Readonly<Record<string, WechatPreloadRule>>;
  readonly runtimePackage?: string;
  /** Local imported image directories used only by their owning subpackage. */
  readonly assetPackages?: readonly WechatAssetPackageDeclaration[];
  readonly packageBudget?: Omit<WechatBudgetOptions, 'root'>;
  /** Explicit application privacy declarations; not embedded in service routing. */
  readonly permission?: Readonly<Record<string, { readonly desc: string }>>;
  readonly requiredPrivateInfos?: readonly string[];
  /** 微信专用页面菜单；key 为逻辑路径，打包时自动落到对应分包页面。 */
  readonly pageOptions?: Readonly<Record<string, WechatPageOptions>>;
}

export interface WechatPageOptions {
  readonly enableShareAppMessage?: boolean;
  /** 微信要求同时开启转发给朋友。 */
  readonly enableShareTimeline?: boolean;
}

/** Structural application shape: no second page or native application manifest. */
export interface WechatPackagingApplication<T extends { readonly path: string }> {
  readonly pages: readonly T[];
  readonly tabBar?: { readonly url: string };
  readonly wechat?: WechatPackagingConfig;
}

export function normalizeWechatPackaging<T extends { readonly path: string }>(application: WechatPackagingApplication<T>): {
  pagePlan: ReturnType<typeof createWechatPagePlan<T>>;
  resources: WechatResourcePlan;
  assetPackages: readonly WechatAssetPackageOwner[];
  budgetOptions: { budgets: WechatProjectBudgets; warningUsageRatio: number; largestCount: number };
  pageOptions: Record<string, WechatPageOptions>;
};
