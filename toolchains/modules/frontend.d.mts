import type { ModulePlan } from './config.cjs';
export function frontendModuleConfiguration(root: string, options?: { configurationFile?: string }): { plan: ModulePlan; aliases: Record<string, string> };
