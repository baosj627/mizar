import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../mizar.config.ts';
import { createWechatRoutingModule, prepareWechatRouting } from './prepare-wechat-routing.mjs';
import { createTabBarModule, prepareTabBar } from './prepare-tabbar.mjs';

/** Application declarations are explicit, never inferred from SDK imports. */
export function wechatPrivacyConfig(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('wechat configuration must be an object');
  const result = {};
  if (value.permission !== undefined) {
    if (!value.permission || typeof value.permission !== 'object' || Array.isArray(value.permission)) throw new Error('wechat.permission must be an object');
    const permission = {};
    for (const [scope, entry] of Object.entries(value.permission)) {
      if (!/^scope\.[A-Za-z]+$/.test(scope) || !entry || typeof entry.desc !== 'string' || !entry.desc.trim()) throw new Error('Each WeChat permission requires a scope and non-empty desc');
      permission[scope] = { desc: entry.desc.trim() };
    }
    result.permission = permission;
  }
  if (value.requiredPrivateInfos !== undefined) {
    if (!Array.isArray(value.requiredPrivateInfos) || value.requiredPrivateInfos.some(name => typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(name))) throw new Error('wechat.requiredPrivateInfos must contain API names');
    result.requiredPrivateInfos = [...new Set(value.requiredPrivateInfos)];
    if (result.requiredPrivateInfos.some(name => ['getLocation', 'chooseLocation', 'onLocationChange', 'startLocationUpdate'].includes(name)) && !result.permission?.['scope.userLocation']) throw new Error('Location APIs require scope.userLocation usage description');
  }
  return result;
}

/** Generated wrappers contain mounting/lifecycle only; shared pages are never copied. */
export async function resolveWechatAppId(root, environmentAppId = process.env.MIZAR_WECHAT_APPID) {
  if (environmentAppId) {
    if (!/^wx[0-9a-f]{16}$/i.test(environmentAppId)) throw new Error('MIZAR_WECHAT_APPID must be a WeChat mini-program AppID');
    return environmentAppId;
  }
  try {
    const local = JSON.parse(await readFile(resolve(root, '.mizar.local.json'), 'utf8'));
    if (typeof local.wechatAppId !== 'string' || !/^wx[0-9a-f]{16}$/i.test(local.wechatAppId)) throw new Error('Invalid wechatAppId in .mizar.local.json');
    return local.wechatAppId;
  } catch (error) {
    if (error.code === 'ENOENT') return 'touristappid';
    throw error;
  }
}

/** Compile/import without an account is allowed; upload/auth require your own AppID. */
export async function resolveAlipayAppId(root, environmentAppId = process.env.MIZAR_ALIPAY_APPID) {
  if (environmentAppId !== undefined && environmentAppId !== '') {
    if (!/^\d{16}$/.test(environmentAppId)) throw new Error('MIZAR_ALIPAY_APPID must be a 16-digit Alipay mini-program AppID');
    return environmentAppId;
  }
  try {
    const local = JSON.parse(await readFile(resolve(root, '.mizar.local.json'), 'utf8'));
    if (local.alipayAppId === undefined) return undefined;
    if (typeof local.alipayAppId !== 'string' || !/^\d{16}$/.test(local.alipayAppId)) throw new Error('Invalid alipayAppId in .mizar.local.json');
    return local.alipayAppId;
  } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

export async function prepareTaro(root, { development = false, checkOnly = false, target = process.env.MIZAR_BUILD_TARGET || 'mp-weixin' } = {}) {
  if (!['mp-weixin', 'mp-alipay'].includes(target)) throw new Error('Unknown Taro preparation target');
  const alipay = target === 'mp-alipay', generatedTarget = alipay ? 'taro-alipay' : 'taro';
  const source = resolve(root, '.generated', generatedTarget, 'src');
  const { plan, packaging } = createWechatRoutingModule(config, target);
  const appid = alipay ? await resolveAlipayAppId(root) : await resolveWechatAppId(root);
  const applicationConfig = { ...(alipay ? {} : wechatPrivacyConfig(config.wechat)), pages: plan.mainPages, ...(plan.subPackages.length ? { subPackages: plan.subPackages } : {}), ...(Object.keys(plan.preloadRule ?? {}).length ? { preloadRule: plan.preloadRule } : {}), window: alipay ? { defaultTitle: ' ', transparentTitle: 'always', titlePenetrate: 'YES', titleBarColor: '#ffffff', backgroundColor: '#ffffff' } : { navigationStyle: 'custom', navigationBarTextStyle: 'black', backgroundColor: '#ffffff' } };
  if (checkOnly) {
    // Fresh-process, read-only preflight: do not retire a healthy watcher for
    // invalid budgets, routes, resource owners, icons or missing source pages.
    await createTabBarModule(root, generatedTarget, config);
    const pagesRoot = await realpath(resolve(root, 'src/pages'));
    for (const page of plan.entries) {
      if (typeof page.source !== 'string' || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.vue$/.test(page.source)) throw new Error('WeChat page source must be a safe Vue path relative to src/pages');
      const sourceFile = await realpath(resolve(pagesRoot, page.source));
      const local = relative(pagesRoot, sourceFile);
      if (isAbsolute(local) || local === '..' || local.startsWith('../') || !(await stat(sourceFile)).isFile()) throw new Error('WeChat page source must remain inside src/pages');
    }
    return { appid };
  }
  const wrappers = plan.entries.map(page => {
    const file = resolve(source, `${page.physicalPath}.vue`);
    const business = relative(resolve(file, '..'), resolve(root, 'src/pages', page.source)).replaceAll('\\', '/');
    const runtime = relative(resolve(file, '..'), resolve(root, 'toolchains/taro/runtime')).replaceAll('\\', '/');
    // Match app.ts: visit the shared overlay/widget graph before business UI.
    // Otherwise common CSS receives opposing app/page traversal constraints.
    return { file, content: `<script lang="ts">\nimport { createTaroPage } from '${runtime}';\nimport Page from '${business}';\nexport default createTaroPage(Page, '${page.path}');\n</script>\n` };
  });
  // Validate privacy, account and page declarations before replacing the menu.
  await prepareTabBar(root, generatedTarget, config);
  await mkdir(source, { recursive: true });
  // Environment overrides are build-scoped; never overwrite another platform's account.
  const project = {
    description: 'Mizar shared-source application', projectname: config.name,
    appid,
    compileType: 'miniprogram', miniprogramRoot: './',
    setting: { es6: true, minified: true, urlCheck: !development }
  };
  if (alipay) {
    const alipayProject = { format: 2, ...(appid ? { appid } : {}), projectname: config.name,
      miniprogramRoot: './', compileType: 'miniprogram', component2: true,
      enableAppxNg: true, globalObjectMode: 'enable',
      compileOptions: { transpile: { ignore: ['**/*.js'] } } };
    await writeFile(resolve(root, 'project.alipay.json'), JSON.stringify(alipayProject, null, 2) + '\n');
  } else await writeFile(resolve(root, 'project.config.json'), JSON.stringify(project, null, 2) + '\n');
  await writeFile(resolve(source, 'app.ts'), `import { createApp } from 'vue';\nimport { installTaroRuntime, notifyTaroAppLaunch, notifyTaroError, notifyTaroUnhandledRejection, notifyTaroPageNotFound } from '../../../toolchains/taro/runtime';\nconst app = createApp({ onLaunch(options) { notifyTaroAppLaunch(options); }, onShow() {}, onHide() {}, onError(error) { notifyTaroError(error); }, onUnhandledRejection(event) { notifyTaroUnhandledRejection(event); }, onPageNotFound(event) { notifyTaroPageNotFound(event); } });\ninstallTaroRuntime(app);\nexport default app;\n`);
  await writeFile(resolve(source, 'app.scss'), `page { height: 100%; background: #fff; }\n`);
  for (const [index, { file, content }] of wrappers.entries()) {
    await mkdir(resolve(file, '..'), { recursive: true });
    await writeFile(file, content);
    // 显式重写空配置，取消分享开关后不遗留旧的原生 Page 分享入口。
    await writeFile(file.replace(/\.vue$/, '.config.ts'), `export default ${JSON.stringify(packaging.pageOptions[plan.entries[index].path] ?? {}, null, 2)};\n`);
  }
  // New roots/pages must exist before the watcher sees a new route table or
  // app configuration. Publish the platform page manifest last.
  await prepareWechatRouting(root, config, target);
  await writeFile(resolve(source, 'app.config.ts'), `export default ${JSON.stringify(applicationConfig, null, 2)};\n`);
  return { appid };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (new Set(args).size !== args.length || args.some(arg => !['--development', '--check'].includes(arg))) throw new Error('Usage: node scripts/prepare-taro.mjs [--development] [--check]');
  await prepareTaro(resolve(fileURLToPath(new URL('..', import.meta.url))), { development: args.includes('--development'), checkOnly: args.includes('--check') });
}
