import { accessSync, closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { extname, isAbsolute } from 'node:path';

const maxBytes = 64 * 1024;
const common = ['schema', 'platform', 'profile', 'configuration'];
const keystore = ['storeFile', 'keyAlias', 'storePassword', 'keyPassword'];
const fields = {
  android: [...common, ...keystore],
  ios: [...common, 'teamId', 'identity', 'provisioningProfilePath'],
  harmony: [...common, ...keystore, 'certpath', 'provisioningProfilePath']
};

function check(ok) {
  if (!ok) throw new Error('Invalid signing input');
}

function text(value) {
  return typeof value === 'string' && value.length <= 4096 && value.trim().length > 0
    && value.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(value);
}

function requireFile(path, ...extensions) {
  check(isAbsolute(path) && extensions.includes(extname(path).toLowerCase()));
  const info = lstatSync(path);
  check(info.isFile() && info.size > 0);
  accessSync(path, constants.R_OK);
}

function privateFile(info) {
  check(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= maxBytes);
  if (process.platform !== 'win32') check(info.uid === process.getuid() && (info.mode & 0o7777) === 0o600);
}

// 只读 IDE 为本次任务创建的文件。打开前后核对同一文件，避免链接替换及读取无界输入。
function readPrivate(filename) {
  check(text(filename) && isAbsolute(filename));
  const initial = lstatSync(filename);
  privateFile(initial);
  const bytes = Buffer.alloc(initial.size);
  const fd = openSync(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const opened = fstatSync(fd);
    privateFile(opened);
    check(opened.dev === initial.dev && opened.ino === initial.ino && opened.size === initial.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      check(count > 0);
      offset += count;
    }
    const final = fstatSync(fd);
    privateFile(final);
    check(final.size === bytes.length && final.ctimeMs === opened.ctimeMs);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } finally {
    bytes.fill(0);
    closeSync(fd);
  }
}

export function readDevtoolsSigning(filename, target) {
  try {
    const { platform, profile, configuration } = target;
    check(Object.hasOwn(fields, platform) && ['app', 'explorer'].includes(profile) && ['debug', 'release'].includes(configuration));
    const input = readPrivate(filename);
    const expected = fields[platform];
    check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === expected.length);
    check(expected.every(key => Object.hasOwn(input, key) && (key === 'schema' ? input[key] === 1 : text(input[key]))));
    check(input.platform === platform && input.profile === profile && input.configuration === configuration);

    const { storeFile, certpath, keyAlias, storePassword, keyPassword, teamId, identity, provisioningProfilePath } = input;
    if (platform === 'android') {
      requireFile(storeFile, '.keystore', '.jks', '.p12', '.pfx');
      return { androidFile: filename };
    }
    if (platform === 'ios') {
      check(/^[A-Za-z0-9]{10}$/.test(teamId));
      requireFile(provisioningProfilePath, '.mobileprovision');
      return { ios: { profile, configuration, teamId, identity, provisioningProfilePath } };
    }
    requireFile(storeFile, '.p12');
    requireFile(certpath, '.cer');
    requireFile(provisioningProfilePath, '.p7b');
    return { harmony: { material: {
      storeFile, certpath, profile: provisioningProfilePath, keyAlias, storePassword, keyPassword, signAlg: 'SHA256withECDSA'
    } } };
  } catch {
    // 不传递 JSON 解析片段、材料内容、文件路径或异常链。
    throw new Error('Invalid DevTools signing configuration. 请检查本次打包的签名材料、权限与目标。');
  }
}
