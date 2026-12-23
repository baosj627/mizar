'use strict';

const { resolve } = require('node:path');
const { getNativeProduct } = require('../../../scripts/native-identity.cjs');
const { loadNativeWorkspace } = require('../../../scripts/native-local.cjs');
const { mergeHarmonyLocalSigning } = require('../../../scripts/harmony-local-signing.cjs');

/** Apply the shared workspace identity through public Hvigor context APIs only.
 * Never rewrite a developer's JSON5, signing material, SDK selection or labels. */
function applyHarmonyWorkspaceIdentity(context, workspace) {
  const identities = {
    app: getNativeProduct(workspace, 'harmony', 'app').bundleId,
    explorer: getNativeProduct(workspace, 'harmony', 'explorer').bundleId,
  };
  if (!context || ['getCurrentProduct', 'getBuildProfileOpt', 'setBuildProfileOpt', 'getAppJsonOpt', 'setAppJsonOpt'].some(name => typeof context[name] !== 'function')) {
    throw new Error('Harmony identity requires the public OHOS app build context.');
  }
  const current = context.getCurrentProduct();
  const selected = current && typeof current.getProductName === 'function' ? current.getProductName() : undefined;
  if (!['default', 'app', 'explorer'].includes(selected)) throw new Error('Harmony identity requires the default, app or explorer product.');
  const profile = context.getBuildProfileOpt();
  const appJson = context.getAppJsonOpt();
  if (!profile || !profile.app || !Array.isArray(profile.app.products) || !appJson || !appJson.app) throw new Error('Harmony app/product configuration is missing.');
  for (const name of ['app', 'explorer', selected]) {
    if (profile.app.products.filter(product => product && product.name === name).length !== 1) throw new Error('Harmony identity requires unique app/explorer and selected product declarations.');
  }
  const selectedProfile = selected === 'default' ? 'app' : selected;
  const nextProfile = {
    ...profile,
    app: {
      ...profile.app,
      products: profile.app.products.map(product => ['default', 'app', 'explorer'].includes(product.name)
        ? { ...product, bundleName: identities[product.name === 'default' ? 'app' : product.name] }
        : product),
    },
  };
  const nextAppJson = { ...appJson, app: { ...appJson.app, bundleName: identities[selectedProfile] } };
  // Public setters refresh the SDK build model in memory. They retain each
  // product's existing signingConfig and the complete signingConfigs array.
  context.setAppJsonOpt(nextAppJson);
  context.setBuildProfileOpt(nextProfile);
  return { product: selected, profile: selectedProfile, bundleId: identities[selectedProfile] };
}

function configureHarmonyWorkspaceIdentity(context, hostDirectory, { emulator = false, devtoolsDirect } = {}) {
  let workspace;
  const root = resolve(hostDirectory, '../..');
  if (devtoolsDirect !== undefined) {
    // 临时工程不再读取本机签名配置；只沿用外层已解析的实际产品身份。
    const { profile, bundleId } = devtoolsDirect;
    const current = context.getCurrentProduct().getProductName();
    const app = context.getBuildProfileOpt().app;
    if (emulator || !['app', 'explorer'].includes(profile) || profile !== (current === 'default' ? 'app' : current)
        || app.signingConfigs?.length || app.products.some(product => product.signingConfig)) {
      throw new Error('DevTools Harmony direct signing requires an isolated unsigned product.');
    }
    workspace = JSON.parse(require('node:fs').readFileSync(resolve(root, 'mizar.workspace.json'), 'utf8'));
    workspace.profiles[profile].bundleId = bundleId;
    return applyHarmonyWorkspaceIdentity(context, workspace);
  }
  try { workspace = loadNativeWorkspace(root); }
  catch (_) { throw new Error('Harmony identity requires the root mizar.workspace.json.'); }
  // 仅模拟器 Debug 的临时工程已移除签名绑定，仍必须注入所选产品的真实包名。
  if (emulator) return applyHarmonyWorkspaceIdentity(context, workspace);
  const profile = context.getBuildProfileOpt();
  const current = context.getCurrentProduct();
  const selected = current && typeof current.getProductName === 'function' ? current.getProductName() : undefined;
  const merged = mergeHarmonyLocalSigning(root, profile, undefined, selected === 'default' ? 'app' : selected);
  if (merged !== profile) context.setBuildProfileOpt(merged);
  return applyHarmonyWorkspaceIdentity(context, workspace);
}

module.exports = { applyHarmonyWorkspaceIdentity, configureHarmonyWorkspaceIdentity };
