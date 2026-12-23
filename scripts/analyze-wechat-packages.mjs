import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import application from '../mizar.config.ts';
import { normalizeWechatPackaging } from '../toolchains/taro/packaging.mjs';
import { measureWechatPackages, normalizeWechatBudgetOptions, persistWechatDiagnostic, formatWechatBudgetSummary } from '../toolchains/taro/package-budget.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
/** Reads sizes and emitted app.json only, never project/AppID/private settings.
 * This is on-disk package evidence, not Webpack chunk/module attribution.
 */
export function analyzeWechatOutput(input, options = {}) {
  const directory = path.resolve(input), root = options.root ?? projectRoot;
  if (!fs.existsSync(directory) || fs.lstatSync(directory).isSymbolicLink() || !fs.statSync(directory).isDirectory()) throw new Error('WeChat output must be an existing regular directory');
  const app = path.join(directory, 'app.json');
  if (!fs.existsSync(app) || !fs.lstatSync(app).isFile() || fs.lstatSync(app).isSymbolicLink() || fs.statSync(app).size > 1024 * 1024) throw new Error('Missing or invalid bounded emitted app.json');
  let config;
  try { config = JSON.parse(fs.readFileSync(app, 'utf8')); if (!config || typeof config !== 'object' || Array.isArray(config)) throw 0; }
  catch { throw new Error('Invalid emitted app.json; private/configuration contents are not reported'); }
  const assets = [];
  function visit(relative = '') {
    for (const entry of fs.readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not accepted in WeChat output analysis');
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) { const size = fs.statSync(path.join(directory, name)).size; assets.push({ name, bytes: size }); if (assets.length > 100000) throw new Error('Unexpected WeChat output file count'); }
      else throw new Error('Unsupported WeChat output file type');
    }
  }
  visit();
  const budget = measureWechatPackages(assets, config, options), relative = path.relative(root, directory);
  return { schema: 1, kind: 'actual-output-files', evidence: 'actual on-disk emitted sizes; conservative pre-IDE package and preload budget, no module graph or upload acceptance',
    input: relative.startsWith('..') || path.isAbsolute(relative) ? '[external-output]' : relative.replaceAll('\\', '/'),
    generatedAt: new Date().toISOString(), sourceConfigIncluded: false, measuredFileCount: assets.length, budget };
}
export function parseWechatAnalysisArguments(args) {
  let input = path.join(projectRoot, 'dist/mp-weixin'), options = {}, help = false;
  const keys = { '--main-budget': 'mainBytes', '--subpackage-budget': 'subpackageBytes', '--total-budget': 'totalBytes', '--preload-budget': 'preloadBytes' };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--help' || flag === '-h') { help = true; continue; }
    if (flag !== '--input' && flag !== '--warn-ratio' && !Object.prototype.hasOwnProperty.call(keys, flag)) throw new Error('Unknown WeChat analysis argument');
    const value = args[++index]; if (typeof value !== 'string' || !value || value.startsWith('--')) throw new Error('Missing WeChat analysis argument value');
    if (flag === '--input') input = path.resolve(value);
    else if (flag === '--warn-ratio') { if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) throw new Error('Invalid warning ratio'); options.warningUsageRatio = Number(value); }
    else { if (!/^[1-9]\d*$/.test(value)) throw new Error('Budgets must use positive integer bytes'); options.budgets ??= {}; options.budgets[keys[flag]] = Number(value); }
  }
  normalizeWechatBudgetOptions(options); return { input, options, help };
}
export function mergeWechatAnalysisBudgets(defaults = {}, overrides = {}) {
  const base = normalizeWechatBudgetOptions(defaults), incoming = normalizeWechatBudgetOptions(overrides);
  const budgets = { ...base.budgets };
  for (const key of ['mainBytes', 'subpackageBytes', 'totalBytes', 'preloadBytes']) if (overrides.budgets && Object.prototype.hasOwnProperty.call(overrides.budgets, key)) budgets[key] = Math.min(base.budgets[key] ?? Number.MAX_SAFE_INTEGER, incoming.budgets[key]);
  return { budgets, warningUsageRatio: overrides.warningUsageRatio === undefined ? base.warningUsageRatio : Math.min(base.warningUsageRatio, incoming.warningUsageRatio), largestCount: base.largestCount };
}
export function runWechatPackageAnalysis(args = process.argv.slice(2), root = projectRoot, defaults = normalizeWechatPackaging(application).budgetOptions) {
  const parsed = parseWechatAnalysisArguments(args);
  if (parsed.help) { process.stdout.write('微信包体分析：node scripts/analyze-wechat-packages.mjs [--input dist/mp-weixin] [--main-budget 字节] [--subpackage-budget 字节] [--total-budget 字节] [--preload-budget 字节] [--warn-ratio 0.9]\n报告保存在 .cache/taro/wechat-package-output.json；不会构建、启动开发者工具或上传。预算只能更严格。\n'); return { exitCode: 0 }; }
  const report = analyzeWechatOutput(parsed.input, { ...mergeWechatAnalysisBudgets(defaults, parsed.options), root });
  report.budgetConfiguration = 'Current project mizar.config.wechat.packageBudget plus only stricter CLI overrides; applies also to explicitly selected external output';
  const file = persistWechatDiagnostic(root, 'output', report, parsed.input);
  process.stdout.write(formatWechatBudgetSummary(report.budget) + '\n');
  for (const entry of report.budget.packages) if (entry.largestFiles.length) process.stdout.write(`[Mizar] ${entry.root || '主包'}最大文件：${entry.largestFiles.slice(0, 3).map(asset => `${asset.name} ${asset.bytes}B`).join('；')}\n`);
  if (report.budget.packages.some(entry => entry.warning) || report.budget.preloads.some(entry => entry.warning) || report.budget.totalWarning) process.stdout.write('[Mizar] 包体接近预算；告警不会提高硬上限。\n');
  process.stdout.write('[Mizar] JSON 报告：.cache/taro/wechat-package-output.json（现有产物，不是本次编译/上传验收）\n');
  return { exitCode: report.budget.passed ? 0 : 1, report, file };
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { process.exitCode = runWechatPackageAnalysis().exitCode; }
  catch { process.stderr.write('[Mizar] 微信包体分析失败：请检查现有输出目录、app.json、分包/预载声明与严格预算；未输出私密配置。\n'); process.exitCode = 1; }
}
