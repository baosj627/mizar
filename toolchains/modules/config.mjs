import configuration from './config.cjs';
export const { catalog, moduleNames, resolveModulePlan } = configuration;

// 对显式小程序配置也应用平台限制，保证编译常量、资源和产物回执一致。
export function readModulePlan(root, configurationFile, target) {
  const plan = configuration.readModulePlan(root, configurationFile);
  if (!['h5', 'mp-weixin', 'mp-alipay'].includes(target)) return plan;
  return resolveModulePlan({ schema: 1, modules: { ...plan.enabled, faceDetection: false } });
}
