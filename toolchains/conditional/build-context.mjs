import { createHash } from 'node:crypto';
import { BUILTIN_CONDITIONAL_FLAGS, createConditionalContext } from './transform.mjs';

import { appPlatforms } from './app-platform.mjs';
export { appPlatforms, parseConditionalPlatform } from './app-platform.mjs';

/** Native runners own this value; generic App commands may select it explicitly. */
export function conditionalBuildContext(target, configuration = {}, environment = process.env) {
  const options = configuration.conditionalCompilation ?? {};
  if (!options || typeof options !== 'object' || Array.isArray(options)
      || Object.keys(options).some(key => key !== 'defines')) throw new Error('conditionalCompilation accepts only a defines object');
  return createConditionalContext({
    target,
    mode: environment.NODE_ENV === 'development' ? 'development' : 'production',
    ...(target === 'app' && environment.MIZAR_APP_PLATFORM ? { platform: environment.MIZAR_APP_PLATFORM } : {}),
    defines: options.defines ?? {},
  });
}

function flagsIdentity(flags) {
  return JSON.stringify(Object.fromEntries(Object.entries(flags).sort(([a], [b]) => a.localeCompare(b))));
}

export function conditionalBuildReceipt(context, bundle, bundleRevision = Date.now()) {
  return { schema: 1, bundleRevision, target: context.target, mode: context.mode, platform: context.platform ?? null,
    flags: context.flags, sha256: createHash('sha256').update(bundle).digest('hex') };
}

/** Validate the recorded target, flags and exact bytes before consuming output. */
export function conditionalReceiptContext(receipt, bundle) {
  const invalid = () => new Error('Conditional compilation receipt is stale or invalid; run build:app again before consuming this bundle');
  if (!receipt || receipt.schema !== 1 || receipt.target !== 'app'
      || !Number.isSafeInteger(receipt.bundleRevision) || receipt.bundleRevision <= 0
      || !['development', 'production'].includes(receipt.mode)
      || receipt.platform !== null && !appPlatforms.includes(receipt.platform)
      || !receipt.flags || typeof receipt.flags !== 'object' || Array.isArray(receipt.flags)
      || receipt.sha256 !== createHash('sha256').update(bundle).digest('hex')) throw invalid();
  let context;
  try {
    const defines = Object.fromEntries(Object.entries(receipt.flags).filter(([name]) => !BUILTIN_CONDITIONAL_FLAGS.includes(name)));
    context = createConditionalContext({ target: 'app', mode: receipt.mode, platform: receipt.platform ?? undefined, defines });
  } catch { throw invalid(); }
  if (flagsIdentity(receipt.flags) !== flagsIdentity(context.flags)) throw invalid();
  return context;
}

/** A platform bundle uses its own update directory; universal hosts keep the original URL. */
export function conditionalBundleBaseURL(baseURL, platform) {
  if (platform !== undefined && platform !== null && !appPlatforms.includes(platform)) throw new Error('Invalid bundle update platform');
  if (typeof baseURL !== 'string') throw new Error('Bundle update baseURL must be a trusted HTTPS directory');
  if (!baseURL) return '';
  const url = new URL(baseURL);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Bundle update baseURL must be a trusted HTTPS directory without credentials, query or fragment');
  if (!platform) return baseURL;
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${platform}/`;
  return url.href;
}

/** Never stage an OS-specific bundle into another platform's resource directory. */
export function conditionalStagePlatforms(receipt, context, bundle, requestedPlatform) {
  conditionalReceiptContext(receipt, bundle);
  if (flagsIdentity(receipt.flags) !== flagsIdentity(context.flags)) {
    throw new Error('Conditional compilation receipt is stale or invalid; run build:app again before stage:hosts');
  }
  if (requestedPlatform !== undefined && (!appPlatforms.includes(requestedPlatform)
      || receipt.platform !== null && requestedPlatform !== receipt.platform)) {
    throw new Error('The compiled App platform does not match the selected native host');
  }
  return requestedPlatform ? [requestedPlatform] : receipt.platform ? [receipt.platform] : [...appPlatforms];
}
