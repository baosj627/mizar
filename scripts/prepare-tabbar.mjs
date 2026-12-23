import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeTabBarConfig } from '../packages/core/src/tab-host.ts';

const targets = new Set(['lynx', 'taro', 'taro-alipay']);
const iconLimit = 256 * 1024; // App assets below the configured data-URI limit travel in the bundle.
const inside = (root, file) => { const path = relative(root, file); return path !== '..' && !path.startsWith('../') && !isAbsolute(path); };
function localIconPath(value) {
  const path = value.startsWith('./') ? value.slice(2) : value;
  if (!path.startsWith('src/') || /[\\?#%\u0000-\u001f\u007f]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..') || !/\.(?:png|jpe?g|webp|gif)$/.test(path)) {
    throw new Error('tabBar icons must be packaged bitmap paths inside src/ (src/... or ./src/...), with a lowercase png/jpg/jpeg/webp/gif extension and no query or traversal');
  }
  return path;
}
function bitmapMatches(path, bytes) {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (extension === 'png') return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (extension === 'jpg' || extension === 'jpeg') return bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
  if (extension === 'gif') return /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'));
  return bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
}
async function verifyIcon(root, path) {
  let parent = root;
  for (const part of path.split('/')) {
    parent = resolve(parent, part);
    if ((await lstat(parent)).isSymbolicLink()) throw new Error('tabBar icon paths cannot contain symbolic links');
  }
  const actual = await realpath(parent), info = await lstat(actual);
  if (!inside(root, actual) || !info.isFile() || info.size === 0 || info.size > iconLimit) throw new Error('tabBar icons must be ordinary nonempty project bitmaps no larger than 256 KiB');
  if (!bitmapMatches(path, await readFile(actual))) throw new Error('tabBar icon content must match its bitmap extension');
  return actual;
}

/** Source-only preparation: resolve local declarations into real bundler imports. No network or host staging. */
export async function createTabBarModule(projectRoot, target, application) {
  if (!targets.has(target)) throw new Error('TabBar preparation target must be lynx, taro or taro-alipay');
  const root = await realpath(resolve(projectRoot)), directory = resolve(root, '.generated', target);
  if (application.tabBar === undefined) return { directory, source: "import type { TabBarConfig } from '@mizar/core';\nexport const tabBar: TabBarConfig | undefined = undefined;\n" };
  const value = normalizeTabBarConfig(application.tabBar);
  if (!Array.isArray(application.pages) || !application.pages.some(page => page.path === value.url)) throw new Error('tabBar.url must match a configured logical page route');
  const images = new Map();
  for (const item of value.items) for (const field of ['icon', 'activeIcon']) {
    if (item[field] === undefined) continue;
    const path = localIconPath(item[field]);
    if (!images.has(path)) images.set(path, { name: 'TabIcon' + images.size, path: await verifyIcon(root, path) });
    item[field] = path;
  }
  const imports = [...images.values()].map(image => {
    const path = relative(directory, image.path).replaceAll('\\', '/');
    return `import ${image.name} from ${JSON.stringify(path.startsWith('.') ? path : './' + path)};`;
  });
  const items = value.items.map(item => '    { ' + Object.entries(item).map(([key, field]) => `${JSON.stringify(key)}: ${key === 'icon' || key === 'activeIcon' ? images.get(field).name : JSON.stringify(field)}`).join(', ') + ' }');
  const source = `// Generated from mizar.config.ts. Edit the application declaration, not this file.\nimport type { TabBarConfig } from '@mizar/core';\n${imports.join('\n')}\nexport const tabBar: TabBarConfig = {\n  url: ${JSON.stringify(value.url)},\n  initialTab: ${JSON.stringify(value.initialTab)},\n  items: [\n${items.join(',\n')}\n  ],\n  style: ${JSON.stringify(value.style)},\n};\n`;
  return { directory, source };
}

export async function prepareTabBar(projectRoot, target, application) {
  const generated = await createTabBarModule(projectRoot, target, application);
  // Reject redirected output even when its existing symlink points inside the project.
  for (const directory of [resolve(generated.directory, '..'), generated.directory]) {
    try { if ((await lstat(directory)).isSymbolicLink()) throw new Error('Generated TabBar directories cannot be symbolic links'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  await mkdir(generated.directory, { recursive: true });
  const file = resolve(generated.directory, 'tabbar.ts');
  try { if ((await lstat(file)).isSymbolicLink()) throw new Error('Generated TabBar module cannot be a symbolic link'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temporary = await mkdtemp(resolve(generated.directory, '.tabbar-'));
  try {
    const candidate = resolve(temporary, 'tabbar.ts');
    await writeFile(candidate, generated.source);
    await rename(candidate, file);
  } finally { await rm(temporary, { recursive: true, force: true }); }
  return file;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--target' || !targets.has(args[1])) throw new Error('Usage: node scripts/prepare-tabbar.mjs --target lynx|taro|taro-alipay');
  const { default: application } = await import('../mizar.config.ts');
  await prepareTabBar(resolve(fileURLToPath(new URL('..', import.meta.url))), args[1], application);
}
