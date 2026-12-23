export interface WechatSubpackage {
  readonly root: string;
  /** Explicit logical routes take precedence over directory grouping. At least
   * one of pages/sourceDirs must resolve to a non-main-protected page. */
  readonly pages?: readonly string[];
  /** Safe directories relative to src/pages, matched against manifest.source.
   * No globs, filesystem scanning or additional business-page declarations. */
  readonly sourceDirs?: readonly string[];
  readonly name?: string;
  /** Shared Mizar bootstrap supports ordinary packages only. */
  readonly independent?: false;
}
export interface WechatPreloadRule {
  readonly packages: readonly string[];
  /** Defaults to wifi, as in the WeChat/Taro configuration. */
  readonly network?: 'all' | 'wifi';
}
export interface WechatPagePlanOptions {
  /** Registered absolute logical page routes, before target packaging. */
  readonly preloadRule?: Readonly<Record<string, WechatPreloadRule>>;
  /** Entry is always protected. Automatic groups skip these main routes;
   * explicit subpackage assignment of them is rejected. */
  readonly protectedMainRoutes?: readonly string[];
}
export function createWechatPagePlan<T extends { readonly path: string }>(pages: readonly T[], declarations?: readonly WechatSubpackage[], options?: WechatPagePlanOptions): {
  entries: (T & { physicalPath: string })[];
  mainPages: string[];
  subPackages: { root: string; pages: string[]; name?: string }[];
  routes: Record<string, string>;
  /** Physical WeChat page paths without a leading slash. */
  preloadRule: Record<string, { network: 'all' | 'wifi'; packages: string[] }>;
};
