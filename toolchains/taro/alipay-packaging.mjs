import { normalizeWechatPackaging } from './packaging.mjs';

const plainRecord = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function ownValues(record, label, validKey) {
  if (!plainRecord(record)) throw new Error(`${label} must be a plain object`);
  const values = Object.create(null);
  for (const key of Reflect.ownKeys(record)) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (typeof key !== 'string' || !validKey(key) || !descriptor?.enumerable || !('value' in descriptor)) throw new Error(`Invalid ${label} declaration`);
    values[key] = descriptor.value;
  }
  return values;
}

/** Shared path/asset ownership rules, with a separate platform declaration.
 * Account privacy and menu declarations never leak from WeChat into Alipay.
 */
export function normalizeAlipayPackaging(application) {
  const alipay = application.alipay ?? {};
  if (!plainRecord(alipay)) throw new Error('alipay must be a plain configuration object');
  const allowed = ['subPackages', 'preloadRule', 'runtimePackage', 'assetPackages', 'pageOptions'];
  for (const key of Reflect.ownKeys(alipay)) {
    const descriptor = Object.getOwnPropertyDescriptor(alipay, key);
    if (!allowed.includes(key) || !descriptor?.enumerable || !('value' in descriptor)) throw new Error('Unknown alipay configuration field or accessor');
  }
  const { pageOptions = {}, ...packaging } = alipay;
  const normalized = normalizeWechatPackaging({ ...application, wechat: packaging });
  const known = new Set(normalized.pagePlan.entries.map(page => page.path));
  const normalizedPageOptions = ownValues(pageOptions, 'alipay.pageOptions', route => known.has(route));
  for (const [route, value] of Object.entries(normalizedPageOptions)) {
    const options = ownValues(value, 'alipay.pageOptions', key => key === 'enableShareAppMessage');
    if (Object.values(options).some(value => typeof value !== 'boolean')) throw new Error('Invalid alipay.pageOptions declaration');
    normalizedPageOptions[route] = Object.freeze(options);
  }
  return { ...normalized, pageOptions: Object.freeze(normalizedPageOptions) };
}
