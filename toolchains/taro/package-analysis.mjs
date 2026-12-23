import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureWechatPackages, getWechatCompilationBudget, persistWechatDiagnostic, wechatAssetIgnored } from './package-budget.mjs';
/** Read-only final-compilation diagnostics. Asset bytes are actual emitted
 * sources after minimization. Module source bytes are explicitly pre-minify;
 * they locate dependencies, not a made-up per-module compressed attribution.
 */
export function analyzeWechatCompilation(compilation, root = '', options = {}) {
  const assets = compilation.getAssets().map(({ name, source }) => ({ name, bytes: source.size() })).sort((a, b) => b.bytes - a.bytes);
  const assetSizes = new Map(assets.map(asset => [asset.name, asset.bytes]));
  let budget = getWechatCompilationBudget(compilation), budgetError;
  if (!budget) {
    const app = compilation.getAsset?.('app.json');
    if (app) try { budget = measureWechatPackages(assets, JSON.parse(app.source.source().toString()), options); }
    catch { budgetError = 'Invalid emitted app.json declaration or budget; no configuration content is included'; }
  }
  const owner = name => budget ? budget.packages.find(entry => entry.root && name.startsWith(entry.root + '/'))?.root ?? '' : null;
  const packageOwnership = assets.filter(asset => !wechatAssetIgnored(asset.name)).map(asset => ({ ...asset, ownerRoot: owner(asset.name) }));
  const chunks = [];
  for (const chunk of compilation.chunks ?? []) {
    const files = [...chunk.files].map(name => ({ name, bytes: assetSizes.get(name) ?? 0 }));
    const modules = [];
    const iterable = compilation.chunkGraph?.getChunkModulesIterable(chunk) ?? [];
    const leaves=new Set(), visited=new Set();
    const add=module=>{if(!module||visited.has(module))return;visited.add(module);if(module.modules){for(const child of module.modules)add(child);}else leaves.add(module);};
    for(const module of iterable)add(module);
    for (const module of leaves) {
      const bytes = module.originalSource?.()?.size?.();
      if (!Number.isSafeInteger(bytes) || bytes < 0) continue;
      const resource = module.resource ?? module.rootModule?.resource ?? module.identifier?.() ?? '';
      let normalized = String(resource).replaceAll('\\', '/').split(/[?#]/)[0];
      if (normalized.startsWith('file:')) { try { normalized = fileURLToPath(normalized).replaceAll('\\', '/'); } catch { normalized = '[unresolved-module]'; } }
      const normalizedRoot = root.replaceAll('\\', '/');
      const relative = normalizedRoot && normalized.startsWith(`${normalizedRoot}/`) ? normalized.slice(normalizedRoot.length + 1) : normalized.includes('/node_modules/') ? 'node_modules/' + normalized.split('/node_modules/').at(-1) : path.isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized) ? '[external]/' + path.basename(normalized) : normalized.includes('!') || normalized.includes('|') ? '[unresolved-module]' : normalized;
      const safe = /(?:^|\/)(?:project(?:\.private)?\.config|mizar\.local|\.env)(?:\.|$)/i.test(relative) ? '[private-settings-module]' : relative;
      modules.push({ resource: safe, compiledSourceBytesBeforeMinify: bytes });
    }
    modules.sort((a, b) => b.compiledSourceBytesBeforeMinify - a.compiledSourceBytesBeforeMinify);
    const checkpointAndOwnFontModules = modules.filter(module => /(?:download-checkpoint|owned-font-(?:demo|fixture))/.test(module.resource));
    chunks.push({ name: chunk.name ?? String(chunk.id), files, ownerRoots: [...new Set(files.map(file => owner(file.name)))], compiledSourceModules: modules.slice(0, 12), checkpointAndOwnFontModules });
  }
  return { schema: 2, evidence: 'actual final compilation assets; module bytes are before minification, never compressed per-module attribution', assets, chunks, packageOwnership, budget: budget ?? null, budgetError: budgetError ?? null,
    compilationStatus: { errors: compilation.errors?.length ?? 0, warnings: compilation.warnings?.length ?? 0 }, sourceConfigIncluded: false };
}

export class WechatPackageAnalysisPlugin {
  constructor(root, options = {}) { this.root = root; this.options = options; }
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('MizarWechatPackageAnalysis', compilation => {
      compilation.hooks.processAssets.tap({ name: 'MizarWechatPackageAnalysis', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT + 1 }, () => {
        const root = this.root ?? compiler.context ?? compiler.options.context ?? '', report = analyzeWechatCompilation(compilation, root, this.options);
        report.mode = compiler.options.mode ?? 'unknown'; report.watch = compiler.watchMode === true || compiler.options.watch === true;
        let saved;
        try { saved = persistWechatDiagnostic(root, 'analysis', report, compiler.options.output?.path); }
        catch { process.stdout.write('[Mizar] 微信构建分析已生成，但 .cache/taro 诊断保存失败\n'); }
        // Keep the actual-analysis marker, but avoid dumping a large module
        // graph into every watch rebuild. Detailed JSON is the cache artifact.
        process.stdout.write(`[Mizar:actual-package-analysis] ${JSON.stringify({ evidence: report.evidence, assets: report.assets.length, chunks: report.chunks.length, budgetPassed: report.budget?.passed ?? null, report: saved ? '.cache/taro/wechat-package-analysis.json' : null, sourceConfigIncluded: false })}\n`);
        process.stdout.write(`[Mizar] 微信实际构建分析：${report.assets.length}个文件，${report.chunks.length}个代码块；${saved ? '完整归属/模块明细已保存 .cache/taro' : '当前未保存构建诊断'}（模块字节是压缩前统计）\n`);
      });
    });
  }
}
