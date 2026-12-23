import { createWechatPagePlan } from './page-plan.mjs';

/** Build-time ownership for fixed framework resources, never caller URLs or
 * runtime module paths. Copy destinations and native call constants share this
 * validated plan so renaming/removing a subpackage cannot leave an orphan. */
function resourceSettings(options, allowed) {
  if (!options || typeof options !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(options))) throw new Error('WeChat resource options must be a plain configuration object');
  const settings = Object.create(null);
  for (const key of Reflect.ownKeys(options)) {
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor.enumerable || !('value' in descriptor)) throw new Error('WeChat resource options contain an unknown field or accessor');
    settings[key] = descriptor.value;
  }
  return settings;
}

export function createWechatResourcePlan(pages, declarations = [], options = {}) {
  const settings = resourceSettings(options, ['runtimePackage', 'preloadRule']);
  const plan = createWechatPagePlan(pages, declarations, settings.preloadRule === undefined ? {} : { preloadRule: settings.preloadRule });
  return createWechatResourcePlanFromPagePlan(plan, { runtimePackage: settings.runtimePackage });
}

/** The unified build normalizer supplies its already validated page plan. */
export function createWechatResourcePlanFromPagePlan(plan, options = {}) {
  const settings = resourceSettings(options, ['runtimePackage']);
  const safePath = value => typeof value === 'string' && /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value);
  if (!plan || !Array.isArray(plan.subPackages) || !Array.isArray(plan.entries) || plan.subPackages.some(entry => !safePath(entry.root)) || plan.entries.some(entry => !safePath(entry.physicalPath))) throw new Error('WeChat resources require a validated safe page plan');
  const requested = settings.runtimePackage;
  if (requested !== undefined && (typeof requested !== 'string' || !requested)) throw new Error('WeChat runtimePackage must name a declared subpackage root or name');
  const owner = requested === undefined ? plan.subPackages[0] : plan.subPackages.find(entry => entry.root === requested || entry.name === requested);
  if (requested !== undefined && !owner) throw new Error('WeChat runtimePackage names an unknown subpackage');
  const directory = `${owner ? `${owner.root}/` : ''}runtime/`;
  const qrOutputPath = `${directory}jsqr.js`;
  if (plan.entries.some(page => `${page.physicalPath}.js` === qrOutputPath)) throw new Error('WeChat QR resource collides with an emitted page');
  return Object.freeze({
    qrModuleRequest: `./${qrOutputPath}`,
    qrOutputPath,
    licenseOutputPath: `${directory}jsqr-LICENSE.txt`,
    qrInSubpackage: !!owner,
  });
}
