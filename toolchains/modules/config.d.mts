export * from './config.cjs';
export function readModulePlan(root: string, configurationFile?: string, target?: 'app' | 'h5' | 'mp-weixin' | 'mp-alipay'): import('./config.cjs').ModulePlan;
