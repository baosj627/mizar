import type { WechatPreloadRule, WechatSubpackage, createWechatPagePlan } from './page-plan.mjs';
export interface WechatResourcePlanOptions {
  /** Declared ordinary subpackage root/name; defaults to the first package.
   * With no packages the resource is part of the main package. */
  readonly runtimePackage?: string;
  readonly preloadRule?: Readonly<Record<string, WechatPreloadRule>>;
}
export interface WechatResourcePlan {
  readonly qrModuleRequest: string;
  readonly qrOutputPath: string;
  readonly licenseOutputPath: string;
  readonly qrInSubpackage: boolean;
}
export function createWechatResourcePlan<T extends { readonly path: string }>(pages: readonly T[], declarations?: readonly WechatSubpackage[], options?: WechatResourcePlanOptions): WechatResourcePlan;
export function createWechatResourcePlanFromPagePlan(plan: ReturnType<typeof createWechatPagePlan>, options?: { readonly runtimePackage?: string }): WechatResourcePlan;
