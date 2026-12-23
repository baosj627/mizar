import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

export const toolsLocalFile = '.mizar.tools.local.json';
export const toolFields = Object.freeze(['wechatCli', 'alipayCli', 'alipayIde', 'androidSdk', 'javaHome', 'adb', 'developerDir', 'xcrun', 'pod',
  'devecoHome', 'harmonySdk', 'harmonyNode', 'hdc', 'ohpm', 'hvigor']);
const controls = /[\p{Cc}\p{Cf}]/u;
const environmentNames = {
  wechatCli: ['MIZAR_WECHAT_CLI'], alipayCli: ['MIZAR_ALIPAY_CLI'], alipayIde: ['MIZAR_ALIPAY_IDE'], androidSdk: ['ANDROID_HOME', 'ANDROID_SDK_ROOT'], javaHome: ['MIZAR_JAVA_HOME', 'JAVA_HOME'],
  adb: ['MIZAR_ADB'], developerDir: ['DEVELOPER_DIR'], xcrun: ['MIZAR_XCRUN'], pod: ['MIZAR_POD'],
  devecoHome: ['MIZAR_DEVECO_HOME', 'DEVECO_STUDIO_HOME'], harmonySdk: ['DEVECO_SDK_HOME', 'HARMONY_HOME', 'OHOS_SDK_HOME'],
  harmonyNode: ['MIZAR_HARMONY_NODE', 'NODE_HOME'], hdc: ['MIZAR_HDC'], ohpm: ['MIZAR_OHPM'], hvigor: ['MIZAR_HVIGOR'],
};
const object = value => value && typeof value === 'object' && !Array.isArray(value);

/** Machine paths are separate from application identity and signing material. */
export function readToolPaths(root, { platform = process.platform } = {}) {
  const file = path.resolve(root, toolsLocalFile);
  let info;
  try { info = fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 32 * 1024) throw new Error(`${toolsLocalFile} must be an ordinary file of at most 32 KiB`);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  let value;
  try {
    const opened = fs.fstatSync(fd);
    if (opened.dev !== info.dev || opened.ino !== info.ino || opened.nlink !== 1 || opened.size > 32 * 1024) throw new Error(`${toolsLocalFile} changed while opening`);
    const bytes = Buffer.alloc(32 * 1024 + 1);
    const length = fs.readSync(fd, bytes, 0, bytes.length, 0);
    if (length > 32 * 1024) throw new Error(`${toolsLocalFile} exceeds 32 KiB`);
    try { value = JSON.parse(bytes.toString('utf8', 0, length)); } catch { throw new Error(`Invalid JSON in ${toolsLocalFile}`); }
  } finally { fs.closeSync(fd); }
  if (!object(value) || value.schema !== 1 || Object.keys(value).some(key => !['schema', 'tools'].includes(key)) || !object(value.tools)
      || Object.keys(value.tools).some(key => !toolFields.includes(key))) throw new Error(`Invalid schema or tool field in ${toolsLocalFile}`);
  const p = platform === 'win32' ? path.win32 : path.posix;
  for (const [key, location] of Object.entries(value.tools)) {
    if (typeof location !== 'string' || !p.isAbsolute(location) || controls.test(location)) throw new Error(`${toolsLocalFile}: tools.${key} requires an absolute path`);
  }
  return value.tools;
}

/** Pure candidate selection: injected filesystem/platform make Windows resolution testable on macOS. */
export function resolveToolPaths({ root, environment = process.env, platform = process.platform, home = homedir(),
  local = root ? readToolPaths(root, { platform }) : {}, exists = fs.existsSync } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exe = name => platform === 'win32' ? `${name}.exe` : name;
  const safe = value => typeof value === 'string' && value.length > 0 && !controls.test(value) && p.isAbsolute(value);
  const search = (environment.PATH ?? environment.Path ?? environment.path ?? '').split(platform === 'win32' ? ';' : ':')
    .map(value => value.replace(/^"(.*)"$/, '$1')).filter(safe);
  const result = {};
  function pick(key, names = [], defaults = [], preferred = false) {
    const normalized = value => platform === 'darwin' && key === 'devecoHome' && /\.app\/?$/.test(value) ? p.join(value, 'Contents') : value;
    // IDE 明确选择的项目工具只在本次子进程优先，终端原有环境变量优先级不变。
    const fromIDE = environment.MIZAR_IDE_PATHS === '1' && local[key] !== undefined;
    const variable = !fromIDE && environmentNames[key].find(name => environment[name] !== undefined && environment[name] !== ''
      && !(key === 'javaHome' && name === 'JAVA_HOME' && local.javaHome !== undefined));
    if (variable) {
      if (!safe(environment[variable])) throw new Error(`${variable} requires an absolute path without control characters`);
      const value = key === 'harmonyNode' && variable === 'NODE_HOME'
        ? [p.join(environment[variable], 'bin', exe('node')), p.join(environment[variable], exe('node'))].find(exists)
          || p.join(environment[variable], platform === 'win32' ? '' : 'bin', exe('node')) : normalized(environment[variable]);
      return result[key] = { path: value, source: variable, explicit: true };
    }
    if (local[key] !== undefined) {
      if (!safe(local[key])) throw new Error(`${toolsLocalFile}: tools.${key} requires an absolute path`);
      return result[key] = { path: normalized(local[key]), source: toolsLocalFile, explicit: true };
    }
    if (preferred) for (const candidate of defaults.filter(safe)) if (exists(candidate)) return result[key] = { path: candidate, source: 'derived', explicit: false };
    for (const directory of search) for (const name of names) {
      const candidate = p.join(directory, name);
      if (exists(candidate)) return result[key] = { path: candidate, source: 'PATH', explicit: false };
    }
    for (const candidate of defaults.filter(safe)) if (exists(candidate)) return result[key] = { path: candidate, source: 'standard', explicit: false };
    return undefined;
  }
  const programFiles = environment.ProgramFiles || 'C:\\Program Files';
  const localAppData = environment.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
  pick('devecoHome', [], platform === 'darwin' ? ['/Applications/DevEco-Studio.app/Contents'] : platform === 'win32'
    ? [p.join(programFiles, 'Huawei', 'DevEco Studio')] : [p.join(home, 'deveco-studio'), '/opt/deveco-studio']);
  const deveco = result.devecoHome?.path;
  pick('androidSdk', [], platform === 'darwin' ? [p.join(home, 'Library', 'Android', 'sdk')] : platform === 'win32'
    ? [p.join(localAppData, 'Android', 'Sdk')] : [p.join(home, 'Android', 'Sdk'), p.join(home, 'Android', 'sdk')]);
  pick('javaHome', [], platform === 'darwin'
    ? ['/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home', '/Library/Java/JavaVirtualMachines/zulu-21.jdk/Contents/Home', '/Applications/Android Studio.app/Contents/jbr/Contents/Home']
    : platform === 'win32' ? [p.join(programFiles, 'Android', 'Android Studio', 'jbr')] : ['/usr/lib/jvm/java-21-openjdk-amd64', '/opt/android-studio/jbr']);
  // With no override, preserve the Xcode selected by xcode-select / xcrun.
  pick('developerDir');
  pick('harmonySdk', [], deveco ? [p.join(deveco, 'sdk')] : []);
  pick('adb', [exe('adb')], result.androidSdk ? [p.join(result.androidSdk.path, 'platform-tools', exe('adb'))] : [], result.androidSdk?.explicit);
  // ADB on PATH also identifies the SDK for Gradle when no SDK root was supplied.
  if (!result.androidSdk && result.adb) result.androidSdk = { path: p.dirname(p.dirname(result.adb.path)), source: result.adb.source, explicit: false };
  const sdk = result.harmonySdk?.path;
  pick('hdc', [exe('hdc')], sdk ? ['default/openharmony/toolchains', 'openharmony/toolchains', 'toolchains'].map(folder => p.join(sdk, folder, exe('hdc'))) : [], result.harmonySdk?.explicit || result.devecoHome?.explicit);
  // Hvigor/OHPM should use DevEco's matching runtime rather than an unrelated
  // global Node version; an explicit override still wins over this derivation.
  pick('harmonyNode', [exe('node')], deveco ? [p.join(deveco, 'tools', 'node', 'bin', exe('node')), p.join(deveco, 'tools', 'node', exe('node'))] : [], Boolean(deveco));
  pick('ohpm', platform === 'win32' ? ['ohpm.bat', 'ohpm.cmd'] : ['ohpm'], deveco ? [p.join(deveco, 'tools/ohpm/bin', platform === 'win32' ? 'ohpm.bat' : 'ohpm')] : [], result.devecoHome?.explicit);
  pick('hvigor', platform === 'win32' ? ['hvigorw.bat', 'hvigorw.cmd'] : ['hvigorw'], deveco ? [p.join(deveco, 'tools/hvigor/bin', platform === 'win32' ? 'hvigorw.bat' : 'hvigorw')] : [], result.devecoHome?.explicit);
  pick('xcrun', ['xcrun'], platform === 'darwin' ? ['/usr/bin/xcrun'] : []);
  pick('pod', platform === 'win32' ? [] : ['pod'], platform === 'darwin' ? ['/opt/homebrew/bin/pod', '/usr/local/bin/pod'] : []);
  pick('wechatCli', platform === 'win32' ? ['cli.bat', 'cli.cmd'] : [], platform === 'darwin'
    ? ['/Applications/wechatwebdevtools.app/Contents/MacOS/cli'] : platform === 'win32'
      ? [p.join(programFiles, 'Tencent', '微信web开发者工具', 'cli.bat'), p.join(programFiles, 'Tencent', '微信开发者工具', 'cli.bat'),
        p.join(environment['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Tencent', '微信web开发者工具', 'cli.bat')]
      : []);
  pick('alipayCli', platform === 'win32' ? ['minidev.cmd', 'minidev.exe'] : ['minidev']);
  pick('alipayIde', [], platform === 'darwin' ? ['/Applications/小程序开发者工具.app/Contents/MacOS/小程序开发者工具']
    : platform === 'win32' ? [p.join(programFiles, '小程序开发者工具', '小程序开发者工具.exe')] : []);
  return result;
}

/** Return a child-only environment; never change process.env or global IDE settings. */
export function toolEnvironment(root, environment = process.env, options = {}) {
  const tools = resolveToolPaths({ root, environment, ...options });
  const result = { ...environment };
  const put = (key, field) => { if (tools[field]) result[key] = tools[field].path; };
  put('MIZAR_WECHAT_CLI', 'wechatCli'); put('MIZAR_ALIPAY_CLI', 'alipayCli'); put('MIZAR_ALIPAY_IDE', 'alipayIde'); put('ANDROID_HOME', 'androidSdk'); put('MIZAR_ADB', 'adb');
  // JAVA_HOME may be another project's default; retain the existing native
  // launchers' qualified-JDK fallback unless a Mizar-specific selection exists.
  if (tools.javaHome?.source === 'MIZAR_JAVA_HOME' || tools.javaHome?.source === toolsLocalFile) put('MIZAR_JAVA_HOME', 'javaHome');
  put('JAVA_HOME', 'javaHome'); put('DEVELOPER_DIR', 'developerDir'); put('MIZAR_XCRUN', 'xcrun'); put('MIZAR_POD', 'pod');
  put('MIZAR_DEVECO_HOME', 'devecoHome'); put('DEVECO_SDK_HOME', 'harmonySdk'); put('MIZAR_HDC', 'hdc');
  put('MIZAR_OHPM', 'ohpm'); put('MIZAR_HVIGOR', 'hvigor'); put('MIZAR_HARMONY_NODE', 'harmonyNode');
  return result;
}

/** DevEco command wrappers launch node from PATH / NODE_HOME; use the same selected executable for both. */
export function harmonyToolEnvironment(environment, platform = process.platform) {
  const result = { ...environment }, p = platform === 'win32' ? path.win32 : path.posix;
  if (environment.MIZAR_HARMONY_NODE) {
    const directory = p.dirname(environment.MIZAR_HARMONY_NODE);
    const pathKey = platform === 'win32' ? Object.keys(result).find(key => key.toLowerCase() === 'path') || 'Path' : 'PATH';
    result[pathKey] = directory + (platform === 'win32' ? ';' : ':') + (result[pathKey] || '');
    result.NODE_HOME = p.basename(directory).toLowerCase() === 'bin' ? p.dirname(directory) : directory;
  }
  return result;
}

/** The Android runner and doctor qualify the same JDK 21 without global changes. */
export function androidJavaEnvironment(environment, { platform = process.platform, run = spawnSync } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const candidates = [];
  if (environment.MIZAR_JAVA_HOME) candidates.push({ home: environment.MIZAR_JAVA_HOME, explicit: true });
  else {
    if (platform === 'darwin') {
      const result = run('/usr/libexec/java_home', ['-v', '21'], { env: environment, encoding: 'utf8', timeout: 10000, maxBuffer: 16384, shell: false });
      const home = result.status === 0 ? result.stdout?.trim() : undefined;
      if (home && p.isAbsolute(home) && !controls.test(home)) candidates.push({ home });
    }
    if (environment.JAVA_HOME) candidates.push({ home: environment.JAVA_HOME });
    candidates.push({});
  }
  for (const candidate of candidates) {
    const java = candidate.home ? p.join(candidate.home, 'bin', platform === 'win32' ? 'java.exe' : 'java') : 'java';
    const env = { ...environment, ...(candidate.home ? { JAVA_HOME: candidate.home } : {}) };
    const result = run(java, ['-version'], { env, encoding: 'utf8', timeout: 10000, maxBuffer: 16384, shell: false });
    const major = Number((String(result.stderr || '') + '\n' + String(result.stdout || '')).match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)/)?.[1]);
    if (result.status === 0 && !result.error && major === 21) return { environment: env, java, major, home: candidate.home };
    if (candidate.explicit) break;
  }
  throw new Error('Android host requires JDK 21; configure tools.javaHome in .mizar.tools.local.json or MIZAR_JAVA_HOME');
}
