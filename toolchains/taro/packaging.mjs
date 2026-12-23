import { createWechatPagePlan } from './page-plan.mjs';
import { createWechatResourcePlanFromPagePlan } from './resource-plan.mjs';
import { normalizeWechatBudgetOptions } from './package-budget.mjs';
import { createWechatAssetPackagePlan } from './asset-packages.mjs';

function dataObject(value, fields, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error(`${label} must be a plain configuration object`);
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || fields && !fields.includes(key) || !descriptor.enumerable || !('value' in descriptor)) throw new Error(`${label} contains an unknown field or accessor`);
    result[key] = descriptor.value;
  }
  return result;
}

/** 分享是页面级显式能力，不能因为框架导出了 hook 就替所有页面打开菜单。 */
function normalizePageOptions(value, plan) {
  const declarations = dataObject(value === undefined ? {} : value, null, 'WeChat pageOptions');
  const known = new Set(plan.entries.map(page => page.path));
  const result = {};
  for (const [path, declaration] of Object.entries(declarations)) {
    if (!known.has(path)) throw new Error('WeChat pageOptions must name registered logical routes');
    const options = dataObject(declaration, ['enableShareAppMessage', 'enableShareTimeline'], 'WeChat pageOptions entry');
    if (Object.values(options).some(value => typeof value !== 'boolean')) throw new Error('WeChat share page options must be booleans');
    if (options.enableShareTimeline && !options.enableShareAppMessage) throw new Error('WeChat timeline sharing also requires enableShareAppMessage');
    result[path] = { ...options };
  }
  return result;
}

/** One build-only plan for wrapper paths, fixed resource ownership and strict
 * budgets. No account files, filesystem page discovery or service-realm code. */
export function normalizeWechatPackaging(application) {
  const app = dataObject(application, null, 'Application');
  const wechat = dataObject(app.wechat === undefined ? {} : app.wechat, ['subPackages', 'preloadRule', 'runtimePackage', 'assetPackages', 'packageBudget', 'permission', 'requiredPrivateInfos', 'pageOptions'], 'WeChat packaging configuration');
  const tabBar = app.tabBar === undefined ? undefined : dataObject(app.tabBar, null, 'Application tabBar');
  const pagePlan = createWechatPagePlan(app.pages, wechat.subPackages, {
    preloadRule: wechat.preloadRule,
    protectedMainRoutes: tabBar === undefined ? [] : [tabBar.url],
  });
  const pageOptions = normalizePageOptions(wechat.pageOptions, pagePlan);
  const resources = createWechatResourcePlanFromPagePlan(pagePlan, { runtimePackage: wechat.runtimePackage });
  const assetPackages = createWechatAssetPackagePlan(pagePlan, wechat.assetPackages);
  // Keep the original positive-integer hard limits and diagnostics validator.
  // Project declarations cannot smuggle its build-directory option through.
  const requestedBudget = dataObject(wechat.packageBudget === undefined ? {} : wechat.packageBudget, ['budgets', 'warningUsageRatio', 'largestCount'], 'WeChat packageBudget');
  const budgetOptions = normalizeWechatBudgetOptions(requestedBudget);
  if (budgetOptions.budgets.subPackages !== undefined) {
    const identifiers = new Map();
    for (const declaration of pagePlan.subPackages) {
      identifiers.set(declaration.root, declaration.root);
      if (declaration.name !== undefined) identifiers.set(declaration.name, declaration.root);
    }
    const budgets = Object.create(null);
    for (const [identifier, bytes] of Object.entries(budgetOptions.budgets.subPackages)) {
      const root = identifiers.get(identifier);
      if (root === undefined) throw new Error('Project budget names an unknown subpackage root or name');
      if (Object.prototype.hasOwnProperty.call(budgets, root)) throw new Error('Project budget cannot declare the same subpackage by both root and name');
      budgets[root] = bytes;
    }
    budgetOptions.budgets.subPackages = budgets;
  }
  return { pagePlan, resources, assetPackages, budgetOptions, pageOptions };
}
