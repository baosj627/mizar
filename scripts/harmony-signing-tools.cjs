'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const controls = /[\u0000-\u001f\u007f-\u009f]/;
const failure = message => new Error(`Harmony direct signing ${message}`);

function ordinaryFile(filename, maximum = 256 * 1024 * 1024) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename) || controls.test(filename)) throw failure('input is invalid');
  let stat;
  try { stat = fs.lstatSync(filename); } catch { /* 不回显工具路径或操作系统诊断。 */ }
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !stat.size || stat.size > maximum) {
    throw failure('input must be an ordinary bounded nonempty file');
  }
  return filename;
}

function signerEnvironment(environment) {
  const result = { ...environment };
  // 版本探测和签名共用隔离环境；Windows 环境变量名不区分大小写。
  const removed = new Set(['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'HARMONY_SIGN_PASSWORD']);
  for (const key of Object.keys(result)) if (removed.has(key.toUpperCase())) delete result[key];
  return result;
}

function hostPaths(platform) { return platform === 'win32' ? path.win32 : path.posix; }
function devecoHome(environment, platform) {
  return environment.MIZAR_DEVECO_HOME || environment.DEVECO_STUDIO_HOME
    || (platform === 'darwin' ? '/Applications/DevEco-Studio.app/Contents' : undefined);
}

/** 选择经过版本验证的 Java，不修改调用方环境，也不回显原始诊断。 */
function resolveHarmonySigningJava(environment, dependencies = {}) {
  const platform = dependencies.platform || process.platform, paths = hostPaths(platform);
  const exists = dependencies.exists || fs.existsSync;
  const validateFile = dependencies.validateFile || ordinaryFile;
  const run = dependencies.run || spawnSync;
  const executable = platform === 'win32' ? 'java.exe' : 'java';
  const fromHome = (home, label) => {
    if (typeof home !== 'string' || !home || !paths.isAbsolute(home) || controls.test(home)) {
      throw failure(`${label} must identify a JDK 21 or newer`);
    }
    return paths.resolve(home, 'bin', executable);
  };
  const qualified = (java, selected) => {
    try { validateFile(java, 256 * 1024 * 1024); }
    catch { throw failure(`${selected} is unavailable; configure a working JDK 21 or newer`); }
    let result;
    try {
      result = run(java, ['-version'], {
        env: signerEnvironment(environment), shell: false, stdio: 'pipe', encoding: 'utf8',
        maxBuffer: 16 * 1024, timeout: 10000,
      });
    } catch { throw failure(`${selected} version check failed; JDK 21 or newer is required`); }
    const versionOutput = String(result?.stdout || '') + '\n' + String(result?.stderr || '');
    const major = Number(versionOutput.match(/^(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)(?:[.\s+"'-]|$)/m)?.[1]);
    if (result?.status !== 0 || result.error || result.signal || Buffer.byteLength(versionOutput) > 16 * 1024
        || !Number.isSafeInteger(major) || major < 21) {
      throw failure(`${selected} must run JDK 21 or newer`);
    }
    return java;
  };
  if (Object.prototype.hasOwnProperty.call(environment, 'MIZAR_JAVA_HOME')) {
    return qualified(fromHome(environment.MIZAR_JAVA_HOME, 'explicit MIZAR_JAVA_HOME'), 'explicit MIZAR_JAVA_HOME');
  }
  // 保留合格的全局 Java；旧版默认 Java 可回退到 DevEco，但显式覆盖不可被静默替换。
  if (environment.JAVA_HOME) {
    try { return qualified(fromHome(environment.JAVA_HOME, 'global JAVA_HOME'), 'global JAVA_HOME'); }
    catch { /* 只在最终失败时给出固定诊断。 */ }
  }
  const deveco = devecoHome(environment, platform);
  if (typeof deveco === 'string' && paths.isAbsolute(deveco) && !controls.test(deveco)) {
    const bundled = paths.resolve(deveco, platform === 'darwin' ? 'jbr/Contents/Home/bin/java' : `jbr/bin/${executable}`);
    if (exists(bundled)) return qualified(bundled, 'DevEco bundled Java');
  }
  throw failure('requires JDK 21 or newer; configure JAVA_HOME or MIZAR_JAVA_HOME, or install DevEco Studio with its bundled JBR');
}

/** Profile 校验与正式签名共享官方 SDK 工具发现，始终使用独立参数而非 shell。 */
function resolveHarmonySigningTools(environment, dependencies = {}) {
  const platform = dependencies.platform || process.platform, paths = hostPaths(platform);
  const exists = dependencies.exists || fs.existsSync;
  const validateFile = dependencies.validateFile || ordinaryFile;
  const validPath = filename => typeof filename === 'string' && !!filename && paths.isAbsolute(filename) && !controls.test(filename);
  let jar;
  if (Object.prototype.hasOwnProperty.call(environment, 'MIZAR_HARMONY_SIGN_TOOL')) {
    // 显式错误配置必须报错，不能让另一份 SDK 掩盖它。
    jar = environment.MIZAR_HARMONY_SIGN_TOOL;
    if (!validPath(jar) || !exists(jar)) throw failure('explicit MIZAR_HARMONY_SIGN_TOOL is unavailable');
  } else {
    const candidates = [];
    const add = (root, suffixes) => {
      if (!root) return;
      if (!validPath(root)) throw failure('official SDK signer location is invalid');
      for (const suffix of suffixes) candidates.push(paths.resolve(root, suffix));
    };
    add(environment.DEVECO_SDK_HOME, ['default/openharmony/toolchains/lib/hap-sign-tool.jar', 'toolchains/lib/hap-sign-tool.jar']);
    add(environment.OHOS_SDK_HOME, ['toolchains/lib/hap-sign-tool.jar']);
    add(devecoHome(environment, platform), ['sdk/default/openharmony/toolchains/lib/hap-sign-tool.jar']);
    jar = candidates.find(file => exists(file));
    if (!jar) throw failure('official SDK signer is unavailable');
  }
  try { validateFile(jar, 256 * 1024 * 1024); }
  catch { throw failure('official SDK signer must be an ordinary bounded nonempty file'); }
  const java = resolveHarmonySigningJava(environment, dependencies);
  return { jar, java };
}

module.exports = { signerEnvironment, resolveHarmonySigningJava, resolveHarmonySigningTools };
