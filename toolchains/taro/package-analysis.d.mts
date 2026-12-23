import type { WechatBudgetOptions, WechatPackageBudget } from './package-budget.mjs';
export interface WechatCompilationAnalysis { schema:2;evidence:string;assets:{name:string;bytes:number}[];chunks:unknown[];packageOwnership:{name:string;bytes:number;ownerRoot:string|null}[];budget:WechatPackageBudget|null;budgetError:string|null;compilationStatus:{errors:number;warnings:number};sourceConfigIncluded:false;mode?:string;watch?:boolean }
export function analyzeWechatCompilation(compilation:unknown,root?:string,options?:WechatBudgetOptions):WechatCompilationAnalysis;
export class WechatPackageAnalysisPlugin {constructor(root?:string,options?:WechatBudgetOptions);apply(compiler:unknown):void;}
