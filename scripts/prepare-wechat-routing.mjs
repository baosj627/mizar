import { lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { normalizeWechatPackaging } from '../toolchains/taro/packaging.mjs';
import { normalizeAlipayPackaging } from '../toolchains/taro/alipay-packaging.mjs';
import { normalizeRouteStackPolicy } from '../packages/core/src/route-stack-policy.ts';

/** Packaging belongs to the build realm; the service realm gets only a route map. */
export function createWechatRoutingModule(application, target = 'mp-weixin') {
  if (!application || typeof application.appId !== 'string' || !application.appId.trim()) throw new Error('Application storage namespace is required');
  if (!['mp-weixin', 'mp-alipay'].includes(target)) throw new Error('Invalid mini-program target');
  const packaging = target === 'mp-alipay' ? normalizeAlipayPackaging(application) : normalizeWechatPackaging(application);
  const plan = packaging.pagePlan;
  if (application.tabBar && !plan.mainPages.includes(application.tabBar.url?.slice(1))) throw new Error('The tabBar host page must remain in the main package');
  const stackPolicies = Object.fromEntries(plan.entries.filter(page => page.stack !== undefined).map(page => [page.path, normalizeRouteStackPolicy(page.stack)]));
  const source = `// Generated build-time routing. No accounts, package validators or business page imports.\nexport const applicationId = ${JSON.stringify(application.appId)};\nexport const stackPolicies = ${JSON.stringify(stackPolicies, null, 2)} as const;\nexport const routes: Record<string, string> = ${JSON.stringify(plan.routes, null, 2)};\n`;
  return { plan, source, packaging };
}

/** Source-only preparation for both build and clean-install typecheck. */
export async function prepareWechatRouting(projectRoot, application, target = 'mp-weixin') {
  const generated = createWechatRoutingModule(application, target);
  const root = await realpath(resolve(projectRoot)), directory = resolve(root, target === 'mp-alipay' ? '.generated/taro-alipay' : '.generated/taro');
  for (const path of [resolve(root, '.generated'), directory, resolve(directory, 'navigation.ts')]) {
    try { if ((await lstat(path)).isSymbolicLink()) throw new Error('Generated WeChat routing paths cannot be symbolic links'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  await mkdir(directory, { recursive: true });
  const temporary = await mkdtemp(resolve(directory, '.navigation-'));
  try {
    const candidate = resolve(temporary, 'navigation.ts');
    await writeFile(candidate, generated.source);
    await rename(candidate, resolve(directory, 'navigation.ts'));
  } finally { await rm(temporary, { recursive: true, force: true }); }
  return generated.plan;
}
