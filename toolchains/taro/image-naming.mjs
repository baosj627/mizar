import path from 'node:path';
import { createHash } from 'node:crypto';
import { ownedWechatAsset, wechatAssetSourcePath } from './asset-packages.mjs';

function retainedModules(compilation) {
  const result = new Set();
  const visit = module => {
    if (!module || result.has(module)) return;
    result.add(module);
    if (module.modules) for (const child of module.modules) visit(child);
  };
  for (const chunk of compilation.chunks) for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) visit(module);
  return result;
}

/** Only raster assets with identical final loader bytes, extension and package
 * ownership share a filename. SVG/query variants and inline assets stay intact. */
export class WechatImageNamingPlugin {
  constructor(root, plan, sourceRoot) { this.root = root; this.plan = plan; this.sourceRoot = sourceRoot; this.names = new Map(); this.duplicates = []; }
  outputForSource(source) {
    return this.names.get(source) ?? ownedWechatAsset(this.root, source, this.plan)?.output ?? source;
  }
  filename({ filename, module }) {
    const resource = module?.resource ?? filename;
    const clean = typeof resource === 'string' ? resource.split('?')[0] : resource;
    if (typeof clean === 'string' && (path.isAbsolute(clean) ? !path.relative(this.root, clean).startsWith('..' + path.sep) : !clean.startsWith('../'))) {
      const owner = ownedWechatAsset(this.root, clean, this.plan);
      if (owner && resource.includes('?')) throw new Error('WeChat owned images do not support processing queries');
      const source = wechatAssetSourcePath(this.root, clean);
      if (!resource.includes('?')) return this.outputForSource(source);
    }
    return filename.replace(this.sourceRoot + '/', '');
  }
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('MizarWechatImageNaming', compilation => {
      // Recompute on every watch compilation; changed active-icon pixels must
      // immediately stop sharing the old file rather than reuse a stale alias.
      this.names = new Map(); this.duplicates = [];
      compilation.hooks.afterOptimizeChunks.tap({ name: 'MizarWechatImageNaming', stage: Number.MAX_SAFE_INTEGER }, () => {
        const candidates = [];
        for (const module of retainedModules(compilation)) {
          const resource = module.resource;
          if (typeof resource !== 'string' || !path.isAbsolute(resource) || resource.includes('?') || !/\.(?:png|jpe?g|gif|bpm|webp)$/i.test(resource)) continue;
          if (module.type !== 'asset/resource' && !(module.type === 'asset' && module.buildInfo?.dataUrl === false)) continue;
          const relative = path.relative(this.root, resource);
          if (relative === '..' || relative.startsWith('..' + path.sep)) continue;
          const source = wechatAssetSourcePath(this.root, resource);
          const owner = ownedWechatAsset(this.root, resource, this.plan);
          const output = owner?.output ?? source, ownerRoot = owner?.ownerRoot ?? '';
          const bytes = module.originalSource()?.buffer?.();
          if (!bytes) continue;
          const key = ownerRoot + '\0' + path.extname(resource).toLowerCase() + '\0' + createHash('sha256').update(bytes).digest('hex');
          candidates.push({ source, output, ownerRoot, bytes, key });
        }
        candidates.sort((a, b) => a.output.localeCompare(b.output, 'en'));
        const canonical = new Map();
        for (const candidate of candidates) {
          const previous = canonical.get(candidate.key);
          if (!previous || !previous.bytes.equals(candidate.bytes)) { canonical.set(candidate.key, candidate); this.names.set(candidate.source, candidate.output); continue; }
          this.names.set(candidate.source, previous.output);
          if (candidate.output !== previous.output) this.duplicates.push({ source: candidate.source, output: previous.output, originalOutput: candidate.output, ownerRoot: candidate.ownerRoot, bytes: candidate.bytes.length });
        }
      });
      compilation.hooks.processAssets.tap({ name: 'MizarWechatImageNaming', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT - 2 }, () => {
        for (const item of this.duplicates) if (!compilation.getAsset(item.output) || compilation.getAsset(item.originalOutput)) {
          compilation.errors.push(new Error(`WeChat image ${item.source} was not emitted once at its canonical byte-identical URL`));
        }
        process.stdout.write(`[Mizar:image-naming] ${JSON.stringify({ deduplicatedImages: this.duplicates })}\n`);
      });
    });
  }
}
