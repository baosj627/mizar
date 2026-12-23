import type { ModulePlan } from '../modules/config.mjs';
export class WechatModuleReceiptPlugin {
  constructor(plan: ModulePlan);
  apply(compiler: unknown): void;
}
