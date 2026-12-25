import type { ModulePlan } from './config.cjs';
export function frontendModuleConfiguration(root: string, options?: { configurationFile?: string; target?: 'app' | 'h5' | 'mp-weixin' | 'mp-alipay' }): { plan: ModulePlan; aliases: Record<string, string> };
