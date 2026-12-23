import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
/** Conservative, pre-IDE WeChat package budget. Not an account upload/CI result. */
const TWO_MIB = 2 * 1024 * 1024;
const TOTAL_MIB = 30 * 1024 * 1024;
export const WECHAT_PACKAGE_HARD_LIMIT = TWO_MIB;
export const WECHAT_TOTAL_HARD_LIMIT = TOTAL_MIB;
const pathBytes = name => Buffer.byteLength(`/${name}`, 'utf8');
const rootPattern = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const compilationBudgets = new WeakMap();
function record(value, allowed) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('Invalid WeChat budget options');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) { const d = Object.getOwnPropertyDescriptor(value, key); if (typeof key !== 'string' || allowed && !allowed.includes(key) || !d || !own(d, 'value')) throw new Error('Invalid WeChat budget options'); result[key] = d.value; }
  return result;
}
const strictLimit = (value, maximum) => { if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error('Project budgets must be positive integer bytes and cannot exceed WeChat hard limits'); return value; };
export function normalizeWechatBudgetOptions(input = {}) {
  const options = record(input, ['root', 'budgets', 'warningUsageRatio', 'largestCount']), raw = record(options.budgets ?? {}, ['mainBytes', 'subpackageBytes', 'totalBytes', 'preloadBytes', 'subPackages']), budgets = {};
  for (const key of ['mainBytes', 'subpackageBytes', 'totalBytes', 'preloadBytes']) if (own(raw, key)) budgets[key] = strictLimit(raw[key], key === 'totalBytes' ? TOTAL_MIB : TWO_MIB);
  if (raw.subPackages !== undefined) { budgets.subPackages = Object.create(null); for (const [key, value] of Object.entries(record(raw.subPackages))) { if (!rootPattern.test(key)) throw new Error('Invalid subpackage project budget root'); budgets.subPackages[key] = strictLimit(value, TWO_MIB); } }
  const warningUsageRatio = options.warningUsageRatio ?? 0.9, largestCount = options.largestCount ?? 12;
  if (typeof warningUsageRatio !== 'number' || !Number.isFinite(warningUsageRatio) || warningUsageRatio <= 0 || warningUsageRatio > 1 || !Number.isSafeInteger(largestCount) || largestCount < 1 || largestCount > 50) throw new Error('Invalid WeChat diagnostic threshold');
  return { budgets, warningUsageRatio, largestCount };
}
export function wechatAssetIgnored(name) { return /\.(?:txt|md)$/i.test(name) || /^(?:project\.config|project\.private\.config)\.json$/.test(name); }
function preloadBudgets(appConfig, declarations, roots, packages, options) {
  const aliases = new Map(), pages = new Map(), origins = new Map();
  for (let index = 0; index < roots.length; index++) {
    const root = roots[index], name = declarations[index].name;
    for (const alias of name === undefined ? [root] : [root, name]) { if (typeof alias !== 'string' || !rootPattern.test(alias) || aliases.has(alias) && aliases.get(alias) !== root) throw new Error('Subpackage name/root aliases must be unambiguous'); aliases.set(alias, root); }
    if (!Array.isArray(declarations[index].pages ?? [])) throw new Error('Invalid emitted WeChat page list');
    for (const page of declarations[index].pages ?? []) { if (typeof page !== 'string' || !rootPattern.test(page) || pages.has(`${root}/${page}`)) throw new Error('Invalid emitted WeChat page path'); pages.set(`${root}/${page}`, root); }
  }
  if (!Array.isArray(appConfig.pages ?? [])) throw new Error('Invalid emitted WeChat main pages');
  for (const page of appConfig.pages ?? []) { if (typeof page !== 'string' || !rootPattern.test(page) || pages.has(page)) throw new Error('Invalid emitted WeChat main page'); pages.set(page, ''); }
  for (const [page, declaration] of Object.entries(record(appConfig.preloadRule ?? {}))) {
    if (!pages.has(page)) throw new Error('Preload rule names an unknown emitted page');
    const rule = record(declaration, ['packages', 'network']);
    if (!Array.isArray(rule.packages) || !rule.packages.length || rule.network !== undefined && !['all', 'wifi'].includes(rule.network)) throw new Error('Invalid WeChat preload rule');
    const sourcePackage = pages.get(page); if (!origins.has(sourcePackage)) origins.set(sourcePackage, { sourcePackage, pages: [], roots: new Set() });
    const origin = origins.get(sourcePackage); origin.pages.push(page);
    for (const alias of rule.packages) { if (typeof alias !== 'string' || alias === '__ALL__' || !aliases.has(alias)) throw new Error('Preload target must name an explicit ordinary subpackage'); const root = aliases.get(alias); if (declarations[roots.indexOf(root)].independent === true) throw new Error('Independent preloading is outside this template contract'); origin.roots.add(root); }
  }
  const budgetLimitBytes = options.budgets.preloadBytes ?? TWO_MIB;
  return [...origins.values()].map(origin => { const targetRoots = [...origin.roots].sort(), upperBoundBytes = targetRoots.reduce((sum, root) => sum + packages.get(root).upperBoundBytes, 0); return { sourcePackage: origin.sourcePackage || 'main', sourceRoot: origin.sourcePackage, pages: origin.pages.sort(), targetRoots, upperBoundBytes, limitBytes: TWO_MIB, budgetLimitBytes, usageRatio: upperBoundBytes / budgetLimitBytes, remainingBytes: budgetLimitBytes - upperBoundBytes, withinHardLimit: upperBoundBytes <= TWO_MIB, withinBudget: upperBoundBytes <= budgetLimitBytes, warning: upperBoundBytes / budgetLimitBytes >= options.warningUsageRatio }; });
}

export function measureWechatPackages(assets, appConfig = {}, input = {}) {
  const options = normalizeWechatBudgetOptions(input), { budgets, largestCount, warningUsageRatio } = options;
  const declarations = appConfig.subPackages ?? appConfig.subpackages ?? [];
  if (!Array.isArray(assets) || !Array.isArray(declarations)) throw new Error('WeChat assets and subPackages must be arrays');
  const roots = declarations.map(item => item?.root);
  if (roots.some(root => typeof root !== 'string' || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(root))) throw new Error('Invalid WeChat subpackage root');
  if (roots.some((root, index) => roots.some((other, next) => next !== index && (root === other || root.startsWith(`${other}/`))))) throw new Error('WeChat subpackage roots must be distinct and non-overlapping');
  for (const key of Object.keys(budgets.subPackages ?? {})) if (!roots.includes(key)) throw new Error('Project budget names an unknown subpackage root');
  const packages = new Map([['', { root: '', files: 0, contentBytes: 0, upperBoundBytes: 18, largestFiles: [] }], ...roots.map(root => [root, { root, files: 0, contentBytes: 0, upperBoundBytes: 18, largestFiles: [] }])]);
  const ignored = [], seen = new Set();
  for (const asset of assets) {
    if (!asset || typeof asset.name !== 'string' || !asset.name || /[\\\u0000-\u001f\u007f?#]/.test(asset.name) || asset.name.startsWith('/') || asset.name.split('/').some(part => !part || part === '.' || part === '..') || seen.has(asset.name)) throw new Error('Invalid/duplicate WeChat asset path');
    seen.add(asset.name);
    if (!Number.isSafeInteger(asset.bytes) || asset.bytes < 0) throw new Error('Invalid WeChat asset size');
    // Licenses remain in the distributed output. The mini-program IDE's
    // file whitelist does not package .txt/.md or project settings. Unknown
    // extensions are counted conservatively, never silently discounted.
    if (wechatAssetIgnored(asset.name)) { ignored.push(asset.name); continue; }
    const root = roots.find(value => asset.name.startsWith(`${value}/`)) ?? '';
    const entry = packages.get(root);
    entry.files++; entry.contentBytes += asset.bytes;
    entry.upperBoundBytes += asset.bytes + pathBytes(asset.name) + 12;
    if (!Number.isSafeInteger(entry.upperBoundBytes)) throw new Error('WeChat package size overflow');
    entry.largestFiles.push({ name: asset.name, bytes: asset.bytes, upperBoundBytes: asset.bytes + pathBytes(asset.name) + 12, owner: root || 'main', ownerRoot: root });
  }
  const entries = [...packages.values()].map(entry => { const budgetLimitBytes = entry.root ? Math.min(budgets.subpackageBytes ?? TWO_MIB, budgets.subPackages?.[entry.root] ?? TWO_MIB) : budgets.mainBytes ?? TWO_MIB; return { ...entry, largestFiles: entry.largestFiles.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)).slice(0, largestCount), limitBytes: TWO_MIB, budgetLimitBytes, usageRatio: entry.upperBoundBytes / budgetLimitBytes, hardUsageRatio: entry.upperBoundBytes / TWO_MIB, remainingBytes: budgetLimitBytes - entry.upperBoundBytes, withinHardLimit: entry.upperBoundBytes <= TWO_MIB, withinBudget: entry.upperBoundBytes <= budgetLimitBytes, warning: entry.upperBoundBytes / budgetLimitBytes >= warningUsageRatio }; });
  const preloads = preloadBudgets(appConfig, declarations, roots, packages, options);
  const totalBytes = entries.reduce((sum, entry) => sum + entry.upperBoundBytes, 0);
  const totalBudgetLimitBytes = budgets.totalBytes ?? TOTAL_MIB;
  if (!Number.isSafeInteger(totalBytes)) throw new Error('WeChat total size overflow');
  return { schema: 2, evidenceLevel: 'conservative emitted-file budget before IDE/CI compilation', packages: entries, preloads, totalBytes, totalLimitBytes: TOTAL_MIB, totalBudgetLimitBytes, totalUsageRatio: totalBytes / totalBudgetLimitBytes, totalRemainingBytes: totalBudgetLimitBytes - totalBytes, warningUsageRatio, totalWarning: totalBytes / totalBudgetLimitBytes >= warningUsageRatio, ignored, passed: entries.every(entry => entry.withinBudget) && preloads.every(entry => entry.withinBudget) && totalBytes <= totalBudgetLimitBytes };
}

export function getWechatCompilationBudget(compilation) { return compilationBudgets.get(compilation); }
export function persistWechatDiagnostic(root, kind, report, outputDirectory) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return undefined;
  if (!['budget', 'analysis', 'output'].includes(kind)) throw new Error('Unknown WeChat diagnostic type');
  const cache = path.join(root, '.cache', 'taro'), destination = path.join(cache, `wechat-package-${kind}.json`);
  if (outputDirectory && (cache === path.resolve(outputDirectory) || cache.startsWith(path.resolve(outputDirectory) + path.sep))) throw new Error('WeChat diagnostics must remain outside packaged output');
  for (const directory of [path.join(root, '.cache'), cache]) { if (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink()) throw new Error('WeChat diagnostic directory must not be a symlink'); fs.mkdirSync(directory, { recursive: true }); }
  if (fs.existsSync(destination) && fs.lstatSync(destination).isSymbolicLink()) throw new Error('WeChat diagnostic report must not be a symlink');
  const temporary = path.join(cache, `.wechat-${kind}-${randomUUID()}.tmp`); let created = false;
  try { fs.writeFileSync(temporary, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); created = true; fs.renameSync(temporary, destination); }
  finally { if (created && fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  return destination;
}
export function formatWechatBudgetSummary(budget) {
  const entries = budget.packages.map(entry => `${entry.root || '主包'} ${entry.upperBoundBytes}/${entry.budgetLimitBytes}B (${(entry.usageRatio * 100).toFixed(1)}%)`), preloads = budget.preloads.map(entry => `${entry.sourcePackage}预载并集 ${entry.upperBoundBytes}/${entry.budgetLimitBytes}B`);
  return `[Mizar] 微信包预算${budget.passed ? '通过' : '未通过'}：${[...entries, ...preloads, `总计 ${budget.totalBytes}/${budget.totalBudgetLimitBytes}B`].join('；')}（保守计费，非上传验收）`;
}

export class WechatPackageBudgetPlugin {
  constructor(options = {}) { this.options = options; normalizeWechatBudgetOptions(options); }
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('MizarWechatPackageBudget', compilation => {
    // afterEmit has replaced Sources with SizeOnlySource. Inspect the public
    // final processAssets report stage while app.json still has real content.
    compilation.hooks.processAssets.tap({ name: 'MizarWechatPackageBudget', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT }, () => {
      if (compilation.errors.length) return;
      const app = compilation.getAsset('app.json');
      if (!app) { compilation.errors.push(new Error('[Mizar] WeChat app.json was not emitted')); return; }
      let budget;
      try {
        budget = measureWechatPackages(compilation.getAssets().map(({ name, source }) => ({ name, bytes: source.size() })), JSON.parse(app.source.source().toString()), this.options);
      } catch { compilation.errors.push(new Error('[Mizar] Invalid WeChat package declaration or budget options')); return; }
      compilationBudgets.set(compilation, budget);
      try { persistWechatDiagnostic(this.options.root ?? compiler.context ?? compiler.options.context, 'budget', budget, compiler.options.output?.path); }
      catch { compilation.warnings.push(new Error('[Mizar] 微信包预算已计算，但 .cache/taro 诊断保存失败')); }
      process.stdout.write(formatWechatBudgetSummary(budget) + '\n');
      if (!budget.passed) {
        const message = '[Mizar] 小程序包、同来源预载并集或项目严格预算超限；请分包/优化，未删除功能，也不代表开发者工具/账号发行验收。';
        // Watch builds remain usable for diagnosis; production must not report
        // success merely because Webpack generated an oversized main package.
        if (compiler.options.mode === 'production' && !compiler.watchMode) compilation.errors.push(new Error(message));
        else compilation.warnings.push(new Error(message));
      } else if (budget.packages.some(entry => entry.warning) || budget.preloads.some(entry => entry.warning) || budget.totalWarning) compilation.warnings.push(new Error('[Mizar] 微信包体接近项目预算；详见 .cache/taro/wechat-package-budget.json（告警不等于超限）'));
    });
    });
  }
}
