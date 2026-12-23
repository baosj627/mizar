import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const receiptName = '.cache/ios-pod-inputs.json';
const sourceExtension = /\.(?:swift|h|hh|hpp|hxx|m|mm|c|cc|cpp|cxx|s|metal|modulemap)$/i;
const ignoredDirectory = /^(?:vendor|Pods|node_modules|build)$|\.(?:framework|xcframework|bundle|dSYM)$/;
const digest = value => createHash('sha256').update(value).digest('hex');
async function info(path) {
  return lstat(path).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
}
async function entries(path) {
  const value = await info(path);
  if (!value) return [];
  if (!value.isDirectory() || value.isSymbolicLink()) throw new Error('iOS Pod 输入目录必须是本项目的普通目录');
  return (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}
async function fileDigest(path) {
  const value = await info(path);
  if (!value) return null;
  if (!value.isFile() || value.isSymbolicLink() || value.size > 1024 * 1024) throw new Error('iOS Pod 配置必须是小型普通文件');
  return digest(await readFile(path));
}
async function sourcePaths(root, directory, result) {
  for (const item of await entries(resolve(root, directory))) {
    if (item.name.startsWith('.') || ignoredDirectory.test(item.name)) continue;
    const name = directory + '/' + item.name;
    if (item.isSymbolicLink()) throw new Error('iOS Pod 源文件不能使用符号链接');
    if (item.isDirectory()) await sourcePaths(root, name, result);
    else if (item.isFile() && sourceExtension.test(item.name)) result.push(name);
  }
}

/** CocoaPods 安装时展开 source_files 并投影宿主配置；源码只记录路径，配置记录内容，不扫描 vendor SDK。 */
export async function readIOSPodInputFingerprint(root) {
  const content = [];
  const add = async name => { content.push([name, await fileDigest(resolve(root, name))]); };
  // 安装钩子会从这两份源文件生成产品 Info/entitlements。
  // 即使 Pod 依赖没变，地图查询声明、权限文案或签名能力变化也必须刷新投影，
  // 否则原生源码已更新，实际打包仍可能使用旧的 .generated 配置。
  for (const name of ['hosts/ios/Podfile', 'hosts/ios/Mizar/Info.plist', 'hosts/ios/Mizar/Mizar.entitlements',
    'mizar.plugins.json', 'mizar.modules.json']) await add(name);
  for (const item of await entries(resolve(root, 'hosts/ios'))) {
    if (/\.(?:rb|podspec(?:\.json)?)$/.test(item.name)) await add('hosts/ios/' + item.name);
  }
  const sources = [];
  for (const plugin of await entries(resolve(root, 'plugins'))) {
    if (!plugin.isDirectory()) continue;
    const directory = 'plugins/' + plugin.name;
    const specs = (await entries(resolve(root, directory))).filter(item => /\.podspec(?:\.json)?$/.test(item.name));
    if (!specs.length) continue;
    for (const spec of specs) await add(directory + '/' + spec.name);
    // 本地 Pod 的 Ruby 安装钩子也是结构输入；不把业务配置、密钥或 SDK 内容写进记录。
    for (const item of await entries(resolve(root, directory, 'build'))) {
      if (item.name.endsWith('.rb')) await add(directory + '/build/' + item.name);
    }
    await sourcePaths(root, directory + '/native/ios', sources);
  }
  return digest(JSON.stringify({ schema: 1, content, sources }));
}

async function installedOutputs(root) {
  const project = await info(resolve(root, 'hosts/ios/Pods/Pods.xcodeproj/project.pbxproj'));
  const manifest = await fileDigest(resolve(root, 'hosts/ios/Pods/Manifest.lock'));
  const lock = await fileDigest(resolve(root, 'hosts/ios/Podfile.lock'));
  return project?.isFile() && !project.isSymbolicLink() && manifest && lock ? { manifest, lock } : undefined;
}
export async function needsIOSPodInstall(root) {
  const outputs = await installedOutputs(root);
  if (!outputs) return true;
  let receipt;
  try { receipt = JSON.parse(await readFile(resolve(root, receiptName), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return true; throw error; }
  return receipt?.schema !== 1 || receipt.input !== await readIOSPodInputFingerprint(root) ||
    receipt.manifest !== outputs.manifest || receipt.lock !== outputs.lock;
}

/** 只有实际安装成功且安装期间输入未变化，才提交回执；失败不认可旧 Pods 项目。 */
export async function installIOSPodsWithReceipt(root, install) {
  const input = await readIOSPodInputFingerprint(root);
  await install();
  if (input !== await readIOSPodInputFingerprint(root)) throw new Error('iOS Pod 输入在安装期间发生变化，请重新运行构建');
  const outputs = await installedOutputs(root);
  if (!outputs) throw new Error('iOS Pod 安装未生成完整工程与依赖锁，不能记录为成功');
  const directory = resolve(root, '.cache');
  await mkdir(directory, { recursive: true });
  const cache = await info(directory);
  if (!cache?.isDirectory() || cache.isSymbolicLink()) throw new Error('iOS Pod 安装记录目录不能使用符号链接');
  const destination = resolve(root, receiptName), previous = await info(destination);
  if (previous && (!previous.isFile() || previous.isSymbolicLink() || previous.nlink !== 1)) throw new Error('iOS Pod 安装记录必须是普通文件');
  const temporary = resolve(directory, '.ios-pod-inputs-' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, JSON.stringify({ schema: 1, input, ...outputs }) + '\n', { flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
