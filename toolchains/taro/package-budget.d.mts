export interface WechatProjectBudgets { mainBytes?:number;subpackageBytes?:number;totalBytes?:number;preloadBytes?:number;subPackages?:Record<string,number> }
export interface WechatBudgetOptions { root?:string;budgets?:WechatProjectBudgets;warningUsageRatio?:number;largestCount?:number }
export interface WechatOwnedAsset { name:string;bytes:number;upperBoundBytes:number;owner:string;ownerRoot:string }
export interface WechatMeasuredPackage { root:string;files:number;contentBytes:number;upperBoundBytes:number;largestFiles:WechatOwnedAsset[];limitBytes:number;budgetLimitBytes:number;usageRatio:number;hardUsageRatio:number;remainingBytes:number;withinHardLimit:boolean;withinBudget:boolean;warning:boolean }
export interface WechatPreloadBudget { sourcePackage:string;sourceRoot:string;pages:string[];targetRoots:string[];upperBoundBytes:number;limitBytes:number;budgetLimitBytes:number;usageRatio:number;remainingBytes:number;withinHardLimit:boolean;withinBudget:boolean;warning:boolean }
export interface WechatPackageBudget { schema:2;evidenceLevel:string;packages:WechatMeasuredPackage[];preloads:WechatPreloadBudget[];totalBytes:number;totalLimitBytes:number;totalBudgetLimitBytes:number;totalUsageRatio:number;totalRemainingBytes:number;warningUsageRatio:number;totalWarning:boolean;ignored:string[];passed:boolean }
export const WECHAT_PACKAGE_HARD_LIMIT:number;
export const WECHAT_TOTAL_HARD_LIMIT:number;
export function normalizeWechatBudgetOptions(options?:WechatBudgetOptions):{budgets:WechatProjectBudgets;warningUsageRatio:number;largestCount:number};
export function wechatAssetIgnored(name:string):boolean;
export function measureWechatPackages(assets:{name:string;bytes:number}[],appConfig?:unknown,options?:WechatBudgetOptions):WechatPackageBudget;
export function getWechatCompilationBudget(compilation:unknown):WechatPackageBudget|undefined;
export function persistWechatDiagnostic(root:string|undefined,kind:'budget'|'analysis'|'output',report:unknown,outputDirectory?:string):string|undefined;
export function formatWechatBudgetSummary(budget:WechatPackageBudget):string;
export class WechatPackageBudgetPlugin { constructor(options?:WechatBudgetOptions);apply(compiler:unknown):void }
