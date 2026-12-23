'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSON5 = require('json5');
const { getNativeProduct } = require('./native-identity.cjs');
const localConfiguration = require('./native-local.cjs');
const profileVerification = require('./harmony-profile-verification.cjs');
const controls = /[\u0000-\u001f\u007f-\u009f]/;

const materialKeys = Object.freeze([
  'storeFile', 'certpath', 'profile', 'keyAlias', 'signAlg', 'keyPassword', 'storePassword',
]);

function ordinaryFile(filename, description, maximum = 16 * 1024 * 1024) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename) || controls.test(filename)) {
    throw new Error(`Harmony local signing ${description} must be an absolute file`);
  }
  let information, directory;
  try {
    directory = fs.lstatSync(path.dirname(filename));
    information = fs.lstatSync(filename);
  } catch { /* Report no private filename or operating-system diagnostic. */ }
  if (!directory?.isDirectory() || directory.isSymbolicLink()
    || !information?.isFile() || information.isSymbolicLink() || information.nlink !== 1
    || information.size === 0 || information.size > maximum) {
    throw new Error(`Harmony local signing ${description} must be an ordinary nonempty file`);
  }
  return filename;
}

function readJson5(filename, description) {
  const source = readBoundedText(filename, description, 1024 * 1024);
  try { return JSON5.parse(source); }
  catch { throw new Error(`Harmony local signing ${description} has invalid JSON5`); }
}

function readBoundedText(filename, description, maximum) {
  ordinaryFile(filename, description, maximum);
  let fd;
  try {
    fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.size === 0 || opened.size > maximum) throw new Error();
    const bytes = Buffer.alloc(maximum + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (!read) break;
      length += read;
    }
    if (length > maximum || fs.fstatSync(fd).nlink !== 1) throw new Error();
    return bytes.toString('utf8', 0, length);
  }
  catch { throw new Error(`Harmony local signing ${description} could not be read safely`); }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

function sourceBundleName(source, reference, profile) {
  const appScope = path.resolve(path.dirname(reference.buildProfilePath), 'AppScope/app.json5');
  if (fs.existsSync(appScope)) {
    const bundleName = readJson5(appScope, 'source AppScope').app?.bundleName;
    if (typeof bundleName !== 'string' || !bundleName) throw new Error('Harmony local signing source AppScope bundle is missing');
    return bundleName;
  }
  const products = source.app?.products;
  if (!Array.isArray(products)) throw new Error('Harmony local signing source bundle is missing');
  const exact = products.filter(product => product?.name === profile && typeof product.bundleName === 'string');
  if (exact.length === 1) return exact[0].bundleName;
  const matching = products.filter(product => product?.signingConfig === reference.signingConfigName
    && typeof product.bundleName === 'string');
  const candidates = matching.length ? matching : products.filter(product => product?.name === 'default'
    && typeof product.bundleName === 'string');
  const names = [...new Set(candidates.map(product => product.bundleName))];
  if (names.length !== 1 || !names[0]) throw new Error('Harmony local signing source product bundle is missing or ambiguous');
  return names[0];
}

function validatePasswordMaterial(storeFile) {
  // DevEco 用密钥库同目录的 material 解密引用配置中的密码，不能只迁移 P12 和加密字段。
  const invalid = () => { throw new Error('Harmony 引用签名的密码解密材料缺失或无效，请完整保留密钥库同目录的 material（fd/ac/ce），不会自动生成或替换。'); };
  try {
    const directory = filename => {
      const stat = fs.lstatSync(filename);
      if (!stat.isDirectory() || stat.isSymbolicLink()) invalid();
      return fs.readdirSync(filename);
    };
    const leaf = filename => {
      const entries = directory(filename);
      if (entries.length !== 1) invalid();
      const stat = fs.lstatSync(path.join(filename, entries[0]));
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !stat.size || stat.size > 4096) invalid();
    };
    const root = path.join(path.dirname(storeFile), 'material');
    const members = directory(root).filter(name => name !== '.DS_Store');
    if (members.length !== 3 || ['fd', 'ac', 'ce'].some(name => !members.includes(name))) invalid();
    const components = directory(path.join(root, 'fd')).filter(name => name !== '.DS_Store');
    if (components.length !== 3) invalid();
    for (const name of components) leaf(path.join(root, 'fd', name));
    leaf(path.join(root, 'ac')); leaf(path.join(root, 'ce'));
  } catch { invalid(); }
}

function signingMaterial(reference) {
  const source = readJson5(reference.buildProfilePath, 'source build profile');
  const matches = Array.isArray(source?.app?.signingConfigs)
    ? source.app.signingConfigs.filter(config => config?.name === reference.signingConfigName) : undefined;
  if (!Array.isArray(matches) || matches.length !== 1 || matches[0].type !== 'HarmonyOS') {
    throw new Error('Harmony local signing source configuration is missing, duplicate or not HarmonyOS');
  }
  const original = matches[0].material;
  if (!original || typeof original !== 'object' || Array.isArray(original)
    || Object.keys(original).some(key => !materialKeys.includes(key))
    || materialKeys.some(key => typeof original[key] !== 'string' || !original[key]
      || controls.test(original[key]))) {
    throw new Error('Harmony local signing source material has missing or unsupported fields');
  }
  const material = Object.fromEntries(materialKeys.map(key => [key, original[key]]));
  for (const key of ['storeFile', 'certpath', 'profile']) {
    material[key] = ordinaryFile(path.resolve(path.dirname(reference.buildProfilePath), material[key]), `source ${key}`);
  }
  validatePasswordMaterial(material.storeFile);
  // Referenced input must exist, but it is never sourced or evaluated as shell.
  if (reference.localEnvPath) ordinaryFile(reference.localEnvPath, 'local environment');
  return { source, material };
}

function validateProfile(decoded, bundleName, now) {
  if (!decoded || !['debug', 'release'].includes(decoded.type)
    || decoded['bundle-info']?.['bundle-name'] !== bundleName) {
    throw new Error('Harmony local signing profile does not match the configured bundle');
  }
  const begin = decoded.validity?.['not-before'], end = decoded.validity?.['not-after'];
  if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin >= end
    || !Number.isFinite(now) || now < begin * 1000 || now >= end * 1000) {
    throw new Error('Harmony local signing profile validity is missing, expired or not active');
  }
}

function hasDirectHarmonySigning(root, profile, dependencies) {
  const providers = { ...localConfiguration, ...dependencies };
  return !!providers.getLocalSigning(root, 'harmony', profile)?.material;
}

function directMaterial(reference) {
  const original = reference.material;
  if (!original || typeof original !== 'object' || Array.isArray(original)
    || Object.keys(original).some(key => !materialKeys.includes(key))
    || materialKeys.some(key => typeof original[key] !== 'string' || !original[key] || controls.test(original[key]))) {
    throw new Error('Harmony direct signing material has missing or unsupported fields');
  }
  if (!['SHA256withECDSA', 'SHA384withECDSA', 'SHA256withRSA', 'SHA384withRSA'].includes(original.signAlg)) {
    throw new Error('Harmony direct signing algorithm is unsupported');
  }
  const material = Object.fromEntries(materialKeys.map(key => [key, original[key]]));
  for (const key of ['storeFile', 'certpath', 'profile']) material[key] = ordinaryFile(material[key], `direct ${key}`);
  if (path.extname(material.storeFile).toLowerCase() !== '.p12'
    || path.extname(material.profile).toLowerCase() !== '.p7b') {
    throw new Error('Harmony direct signing requires a PKCS12 keystore and CMS profile');
  }
  return material;
}

function resolveSigning(root, profile, dependencies) {
  const providers = { ...localConfiguration, ...dependencies };
  const reference = providers.getLocalSigning(root, 'harmony', profile);
  if (!reference) return undefined;
  const bundleId = getNativeProduct(providers.loadNativeWorkspace(root), 'harmony', profile).bundleId;
  const isDirect = !!reference.material;
  const resolved = isDirect ? { material: directMaterial(reference) } : signingMaterial(reference);
  if (!isDirect && sourceBundleName(resolved.source, reference, profile) !== bundleId) {
    throw new Error('Harmony local signing source bundle does not match the configured product');
  }
  let decoded;
  const validationOptions = { environment: dependencies?.environment || process.env };
  try { decoded = (dependencies?.decodeProfile || profileVerification.verifyHarmonyProfile)(resolved.material.profile, validationOptions); }
  catch (error) {
    if (error instanceof profileVerification.HarmonyProfileVerificationError) throw error;
    throw new Error('Harmony local signing profile could not be verified');
  }
  validateProfile(decoded, bundleId, dependencies?.now ? dependencies.now() : Date.now());
  if (isDirect) (dependencies?.validatePkcs12 || profileVerification.verifyHarmonyPkcs12)(resolved.material, validationOptions);
  // 只提供已验证调试签名的匹配函数，不把设备名单写入配置、回执或日志。
  if (dependencies?.onDebugUdidCheck && decoded.type === 'debug') {
    const info = decoded['debug-info'], ids = info?.['device-ids'];
    if (info?.['device-id-type'] === 'udid' && Array.isArray(ids) && ids.length
      && ids.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/i.test(id))) {
      const allowed = new Set(ids.map(id => id.toUpperCase()));
      dependencies.onDebugUdidCheck(id => allowed.has(id.toUpperCase()));
    }
  }
  return { kind: isDirect ? 'direct' : 'reference', material: resolved.material, bundleId, profileType: decoded.type };
}

function validateHarmonyLocalSigning(root, profile, dependencies) {
  const signing = resolveSigning(root, profile, dependencies);
  return signing ? { kind: signing.kind, bundleId: signing.bundleId, profileType: signing.profileType } : undefined;
}

// Build-tool internal resolver: never return its result to logs, UI or receipts.
function resolveDirectHarmonySigning(root, profile, dependencies) {
  const providers = { ...localConfiguration, ...dependencies };
  if (!providers.getLocalSigning(root, 'harmony', profile)?.material) return undefined;
  return resolveSigning(root, profile, dependencies);
}

/**
 * Overlay local referenced signing in memory; never write the developer profile,
 * local environment or a public material receipt. The optional dependencies are
 * for synthetic contract tests, not native CLI configuration.
 */
function mergeHarmonyLocalSigning(root, buildProfile, dependencies, selectedProfile) {
  const providers = { ...localConfiguration, ...dependencies };
  if (selectedProfile !== undefined && !['app', 'explorer'].includes(selectedProfile)) throw new Error('Unknown native product');
  const configurations = ['app', 'explorer'].flatMap(profile => {
    if (selectedProfile !== undefined && selectedProfile !== profile) return [];
    const reference = providers.getLocalSigning(root, 'harmony', profile);
    return reference ? [{ profile, reference }] : [];
  });
  if (!configurations.length) return buildProfile;
  if (!buildProfile?.app || !Array.isArray(buildProfile.app.products)
    || !Array.isArray(buildProfile.app.signingConfigs)) {
    throw new Error('Harmony local signing target build profile is invalid');
  }
  const additions = [], selected = new Map(), removedBindings = new Set();
  for (const { profile, reference } of configurations) {
    const targets = buildProfile.app.products.filter(product => product?.name === profile);
    if (targets.length !== 1) throw new Error('Harmony local signing target product is missing or duplicate');
    const signing = resolveSigning(root, profile, dependencies);
    const name = `mizar-local-${profile}`;
    if (signing.kind === 'direct') {
      // Direct passwords must never enter Hvigor's encrypted-password model.
      // Assemble this product unsigned; the official SDK signer runs afterward.
      selected.set(profile, null);
      removedBindings.add(name);
      for (const product of buildProfile.app.products) {
        if (product.name === profile || profile === 'app' && product.name === 'default') {
          if (product.signingConfig) removedBindings.add(product.signingConfig);
        }
      }
      continue;
    }
    const material = signing.material;
    const addition = { name, type: 'HarmonyOS', material };
    const existing = buildProfile.app.signingConfigs.filter(config => config?.name === name);
    if (existing.length > 1 || (existing.length === 1 && JSON.stringify(existing[0]) !== JSON.stringify(addition))) {
      throw new Error('Harmony local signing reserved configuration name is already in use');
    }
    if (!existing.length) additions.push(addition);
    selected.set(profile, name);
  }
  const products = buildProfile.app.products.map(product => {
    const profile = product.name === 'default' ? 'app' : product.name;
    if (!selected.has(profile)) return product;
    const name = selected.get(profile);
    if (name) return { ...product, signingConfig: name };
    const { signingConfig, ...unsigned } = product;
    return unsigned;
  });
  const retainedBindings = new Set(products.map(product => product.signingConfig));
  return {
    ...buildProfile,
    app: {
      ...buildProfile.app,
      signingConfigs: [...buildProfile.app.signingConfigs.filter(configuration =>
        !removedBindings.has(configuration.name) || retainedBindings.has(configuration.name)), ...additions],
      products,
    },
  };
}

module.exports = { mergeHarmonyLocalSigning, hasDirectHarmonySigning, validateHarmonyLocalSigning, resolveDirectHarmonySigning };
