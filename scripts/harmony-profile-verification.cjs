'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { signerEnvironment, resolveHarmonySigningTools } = require('./harmony-signing-tools.cjs');

const maximum = 16 * 1024 * 1024;
const messages = Object.freeze({
  tools: 'Harmony 签名校验工具不可用，请检查 DevEco Studio、SDK 和配套 JBR 的工具路径。',
  input: 'Harmony 签名 Profile 必须是有效的普通文件。',
  verify: 'Harmony 签名 Profile 的官方校验未通过，请检查 Profile 是否完整、有效。',
  report: 'Harmony 签名 Profile 校验报告无效，未继续构建。',
  cleanup: 'Harmony 签名校验临时文件清理失败，未继续构建。',
  keystore: 'Harmony 签名密钥库校验失败，请检查 PKCS12 文件、密码和配套 JDK。',
});

class HarmonyProfileVerificationError extends Error {
  constructor(category) {
    super(messages[category] || messages.verify);
    this.code = 'MIZAR_HARMONY_SIGNING_' + (messages[category] ? category : 'verify').toUpperCase();
  }
}
const fail = category => { throw new HarmonyProfileVerificationError(category); };

function ordinary(filename, limit, category) {
  let stat;
  try { stat = fs.lstatSync(filename); } catch { fail(category); }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !stat.size || stat.size > limit) fail(category);
  return stat;
}

function reportText(filename) {
  const before = ordinary(filename, maximum, 'report');
  let descriptor;
  try {
    descriptor = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(descriptor);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino) fail('report');
    const bytes = Buffer.alloc(maximum + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = fs.readSync(descriptor, bytes, length, bytes.length - length, null);
      if (!read) break;
      length += read;
    }
    if (!length || length > maximum || fs.fstatSync(descriptor).nlink !== 1) fail('report');
    return bytes.toString('utf8', 0, length);
  } catch { fail('report'); }
  finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
}

function selectedTools(environment, dependencies) {
  try { return (dependencies.resolveTools || resolveHarmonySigningTools)(environment); }
  catch { fail('tools'); }
}

/** 使用 DevEco 配套签名工具真正验签，不依赖 Windows 未内置的 OpenSSL。 */
function verifyHarmonyProfile(filename, dependencies = {}) {
  ordinary(filename, maximum, 'input');
  const environment = signerEnvironment(dependencies.environment || process.env);
  const { java, jar } = selectedTools(environment, dependencies);
  const run = dependencies.run || spawnSync;
  let temporary;
  try {
    temporary = fs.mkdtempSync(path.join(dependencies.tempDirectory || os.tmpdir(), 'mizar-profile-verify-'));
    fs.chmodSync(temporary, 0o700);
    const report = path.join(temporary, 'verification.json');
    // 先以私有权限创建报告，SDK 仅覆盖内容；任何工具诊断均不透传到日志。
    fs.writeFileSync(report, '', { flag: 'wx', mode: 0o600 });
    const result = run(java, ['-jar', jar, 'verify-profile', '-inFile', filename, '-outFile', report], {
      cwd: temporary, env: environment, shell: false, stdio: 'pipe', encoding: 'utf8',
      maxBuffer: maximum, timeout: 15000,
    });
    if (result?.status !== 0 || result.error || result.signal) fail('verify');
    let decoded;
    try { decoded = JSON.parse(reportText(report)); } catch { fail('report'); }
    // SDK 可能生成失败报告，不能仅凭退出码或报告存在就认定验签成功。
    if (decoded?.verifiedPassed !== true) fail('verify');
    if (!decoded.content || typeof decoded.content !== 'object' || Array.isArray(decoded.content)) fail('report');
    return decoded.content;
  } catch (error) {
    if (error instanceof HarmonyProfileVerificationError) throw error;
    fail('verify');
  } finally {
    if (temporary) {
      try { fs.rmSync(temporary, { recursive: true, force: true }); } catch { fail('cleanup'); }
    }
  }
}

/** 直接材料模式仅检查密钥库，不导出私钥；密码只进入短生命周期子进程环境。 */
function verifyHarmonyPkcs12(material, dependencies = {}) {
  const environment = signerEnvironment(dependencies.environment || process.env);
  const { java } = selectedTools(environment, dependencies);
  const paths = (dependencies.platform || process.platform) === 'win32' ? path.win32 : path.posix;
  const keytool = paths.join(paths.dirname(java), (dependencies.platform || process.platform) === 'win32' ? 'keytool.exe' : 'keytool');
  try {
    const result = (dependencies.run || spawnSync)(keytool, ['-list', '-storetype', 'PKCS12', '-keystore',
      material.storeFile, '-storepass:env', 'MIZAR_LOCAL_PKCS12_PASSWORD'], {
      env: { ...environment, MIZAR_LOCAL_PKCS12_PASSWORD: material.storePassword },
      shell: false, stdio: 'pipe', encoding: 'utf8', maxBuffer: 1024 * 1024, timeout: 15000,
    });
    if (result?.status !== 0 || result.error || result.signal) fail('keystore');
  } catch { fail('keystore'); }
}

module.exports = { verifyHarmonyProfile, verifyHarmonyPkcs12, HarmonyProfileVerificationError };
