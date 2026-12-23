'use strict';
// Pure shared configuration decoder, also used by Hvigor's CommonJS loader.
const nativePlatforms = Object.freeze(['android', 'ios', 'harmony']);
const nativeProfiles = Object.freeze(['app', 'explorer']);
function validateNativeBundleId(bundleId, platform) {
  if (!nativePlatforms.includes(platform)) throw new Error('Unknown native identity platform');
  const pattern = platform === 'ios'
    ? /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/
    : /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
  if (typeof bundleId !== 'string' || bundleId.length > 255 || !pattern.test(bundleId)) {
    throw new Error(`Invalid ${platform} bundleId in mizar.workspace.json`);
  }
  return bundleId;
}
function resolveProduct(workspace, platform, profile) {
  const product = workspace?.profiles?.[profile];
  if (!product || typeof product !== 'object' || Array.isArray(product)) throw new Error(`Missing native profile: ${profile}`);
  const configured = product.bundleId;
  let bundleId;
  if (typeof configured === 'string') bundleId = configured; // Legacy shared ID remains supported.
  else if (configured && typeof configured === 'object' && !Array.isArray(configured)) {
    if (Object.keys(configured).some(key => !nativePlatforms.includes(key))) throw new Error(`Unknown bundleId platform in ${profile}`);
    bundleId = configured[platform]; // Never borrow another platform's ID or a fixed fallback.
  }
  return { ...product, bundleId: validateNativeBundleId(bundleId, platform) };
}
function getNativeProduct(workspace, platform, profile) {
  if (!nativePlatforms.includes(platform) || !nativeProfiles.includes(profile)) throw new Error('Unknown native product');
  const product = resolveProduct(workspace, platform, profile);
  const other = resolveProduct(workspace, platform, profile === 'app' ? 'explorer' : 'app');
  if (workspace.sharedNativeIdentity !== undefined && typeof workspace.sharedNativeIdentity !== 'boolean') throw new Error('sharedNativeIdentity must be an explicit boolean');
  if (product.bundleId === other.bundleId && workspace.sharedNativeIdentity !== true) throw new Error(`App and Explorer must have different ${platform} bundleId values unless sharedNativeIdentity is explicitly enabled for an existing application`);
  return product;
}
function iosIdentityConfig(workspace) {
  const app = getNativeProduct(workspace, 'ios', 'app').bundleId;
  const explorer = getNativeProduct(workspace, 'ios', 'explorer').bundleId;
  return '// Generated from mizar.workspace.json; run pnpm prepare:native-identities after editing iOS identities.\n'
    + `MIZAR_IOS_APP_BUNDLE_ID = ${app}\nMIZAR_IOS_EXPLORER_BUNDLE_ID = ${explorer}\n`;
}
module.exports = { nativePlatforms, nativeProfiles, validateNativeBundleId, getNativeProduct, iosIdentityConfig };
