'use strict';
// Optional machine-local identities/signing references. Never read certificate or key contents here.
const fs = require('node:fs');
const path = require('node:path');
const { nativePlatforms, nativeProfiles, validateNativeBundleId, getNativeProduct } = require('./native-identity.cjs');

const localFileName = '.mizar.native.local.json';
const maximumLocalBytes = 64 * 1024;
const localPlatforms = Object.freeze(['ios', 'harmony']);
const controls = /[\u0000-\u001f\u007f-\u009f]/;
const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value;
}

function keys(value, allowed, label) {
  object(value, label);
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error(`Unknown ${label} field`);
}

function absolutePath(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || controls.test(value)) {
    throw new Error(`${label} must be an absolute path without control characters`);
  }
  return value;
}

function validateSigning(value, platform) {
  if (platform === 'ios' && !owns(object(value, 'iOS local signing'), 'sourceProject')) {
    keys(value, ['teamId', 'debug', 'release'], 'iOS direct signing');
    if (!/^[A-Za-z0-9]{10}$/.test(value.teamId || '')) throw new Error('iOS direct signing requires a ten-character teamId');
    for (const configuration of ['debug', 'release']) {
      const entry = value[configuration];
      keys(entry, ['identity', 'provisioningProfilePath'], 'iOS direct signing configuration');
      if (typeof entry.identity !== 'string' || !entry.identity.trim() || entry.identity.length > 512 || controls.test(entry.identity)) {
        throw new Error('iOS direct signing requires a certificate identity');
      }
      absolutePath(entry.provisioningProfilePath, 'iOS provisioning profile');
    }
    return;
  }
  if (platform === 'harmony' && owns(object(value, 'Harmony local signing'), 'material')) {
    keys(value, ['material'], 'Harmony direct signing');
    const fields = ['storeFile', 'certpath', 'profile', 'keyAlias', 'signAlg', 'keyPassword', 'storePassword'];
    keys(value.material, fields, 'Harmony direct signing material');
    if (fields.some(key => typeof value.material[key] !== 'string' || !value.material[key]
        || value.material[key].length > 16 * 1024 || controls.test(value.material[key]))) {
      throw new Error('Harmony direct signing requires complete nonempty material fields');
    }
    for (const key of ['storeFile', 'certpath', 'profile']) absolutePath(value.material[key], 'Harmony signing file');
    if (value.material.signAlg !== 'SHA256withECDSA') throw new Error('Unsupported Harmony signing algorithm');
    return;
  }
  const expected = platform === 'ios' ? ['sourceProject'] : ['buildProfilePath', 'signingConfigName', 'localEnvPath'];
  keys(value, expected, `${platform} local signing`);
  if (expected.some(key => !owns(value, key))) throw new Error(`Missing ${platform} local signing field`);
  if (platform === 'ios') absolutePath(value.sourceProject, 'iOS signing sourceProject');
  else {
    absolutePath(value.buildProfilePath, 'Harmony signing buildProfilePath');
    absolutePath(value.localEnvPath, 'Harmony signing localEnvPath');
    if (typeof value.signingConfigName !== 'string' || !value.signingConfigName.trim() || controls.test(value.signingConfigName)) {
      throw new Error('Harmony signingConfigName must be a non-empty name without control characters');
    }
  }
}

function decodeLocal(source) {
  let local;
  try { local = JSON.parse(source); }
  catch { throw new Error('Invalid JSON in .mizar.native.local.json'); }
  keys(local, ['schema', 'profiles'], 'native local configuration');
  if (local.schema !== 1) throw new Error('Native local configuration requires schema 1');
  keys(local.profiles, nativeProfiles, 'native local profiles');
  for (const [profile, platforms] of Object.entries(local.profiles)) {
    keys(platforms, localPlatforms, `${profile} native local platforms`);
    for (const [platform, configuration] of Object.entries(platforms)) {
      keys(configuration, ['bundleId', 'signing'], `${profile} ${platform} native local configuration`);
      if (owns(configuration, 'bundleId')) validateNativeBundleId(configuration.bundleId, platform);
      if (owns(configuration, 'signing')) validateSigning(configuration.signing, platform);
    }
  }
  return local;
}

function readNativeLocal(root) {
  const file = path.resolve(root, localFileName);
  let info;
  try { info = fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > maximumLocalBytes) {
    throw new Error('Native local configuration must be an ordinary unlinked file of at most 64 KiB');
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.size > maximumLocalBytes || opened.dev !== info.dev || opened.ino !== info.ino) {
      throw new Error('Native local configuration changed while opening');
    }
    // Read at most one extra byte, so a concurrent growth cannot allocate an unbounded buffer.
    const bytes = Buffer.alloc(maximumLocalBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (!read) break;
      length += read;
    }
    const after = fs.fstatSync(fd);
    if (length > maximumLocalBytes || after.size > maximumLocalBytes || after.nlink !== 1) {
      throw new Error('Native local configuration must remain an ordinary unlinked file of at most 64 KiB');
    }
    return decodeLocal(bytes.toString('utf8', 0, length));
  } finally { fs.closeSync(fd); }
}

function loadNativeWorkspace(root) {
  let base;
  try { base = JSON.parse(fs.readFileSync(path.resolve(root, 'mizar.workspace.json'), 'utf8')); }
  catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in mizar.workspace.json');
    throw error;
  }
  object(base, 'Native workspace');
  object(base.profiles, 'Native workspace profiles');
  const local = readNativeLocal(root);
  const workspace = { ...base, profiles: { ...base.profiles } };
  for (const profile of nativeProfiles) {
    const product = object(base.profiles[profile], `Native workspace ${profile}`);
    const configured = product.bundleId;
    let bundleId;
    if (typeof configured === 'string') bundleId = Object.fromEntries(nativePlatforms.map(platform => [platform, configured]));
    else bundleId = { ...object(configured, `Native workspace ${profile} bundleId`) };
    for (const platform of localPlatforms) {
      const override = local?.profiles?.[profile]?.[platform];
      if (override && owns(override, 'bundleId')) bundleId[platform] = override.bundleId;
    }
    workspace.profiles[profile] = { ...product, bundleId };
  }
  for (const platform of nativePlatforms) for (const profile of nativeProfiles) getNativeProduct(workspace, platform, profile);
  return workspace;
}

function getLocalSigning(root, platform, profile) {
  if (!nativePlatforms.includes(platform) || !nativeProfiles.includes(profile)) throw new Error('Unknown native product');
  return readNativeLocal(root)?.profiles?.[profile]?.[platform]?.signing;
}

module.exports = { readNativeLocal, loadNativeWorkspace, getLocalSigning };
