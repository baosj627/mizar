import type { createWechatPagePlan } from './page-plan.mjs';
export interface WechatAssetPackageDeclaration { readonly package: string; readonly sourceDirs: readonly string[] }
export interface WechatAssetPackageOwner { readonly sourceDir: string; readonly ownerRoot: string }
export function createWechatAssetPackagePlan(pagePlan: ReturnType<typeof createWechatPagePlan>, declarations?: readonly WechatAssetPackageDeclaration[]): readonly WechatAssetPackageOwner[];
export function wechatAssetSourcePath(root: string, resource: string): string;
export function ownedWechatAsset(root: string, resource: string, plan: readonly WechatAssetPackageOwner[]): { source: string; output: string; ownerRoot: string } | undefined;
export function wechatOwnedImageFilename(root: string, plan: readonly WechatAssetPackageOwner[], resource: string): string;
export function auditWechatAssetPackages(compilation: any, root: string, plan: readonly WechatAssetPackageOwner[], imageNaming?: { outputForSource(source: string): string }): { source: string; output: string; ownerRoot: string; consumerRoots: string[] }[];
export class WechatAssetPackagesPlugin { constructor(root: string, plan: readonly WechatAssetPackageOwner[], imageNaming?: { outputForSource(source: string): string }); apply(compiler: any): void }
