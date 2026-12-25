import path from 'node:path';

const safeDirectory = value => typeof value === 'string' && /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value);
function record(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('WeChat assetPackages entries must be plain objects');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !fields.includes(key) || !descriptor?.enumerable || !('value' in descriptor)) throw new Error('WeChat assetPackages contains an unknown field or accessor');
    result[key] = descriptor.value;
  }
  return result;
}
function array(value) {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) throw new Error('WeChat assetPackages requires dense arrays');
  return Array.from({ length: value.length }, (_, index) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor?.enumerable || !('value' in descriptor)) throw new Error('WeChat assetPackages arrays must not contain accessors or holes');
    return descriptor.value;
  });
}

/** Build-time image ownership; names resolve through the same validated page plan. */
export function createWechatAssetPackagePlan(pagePlan, declarations = []) {
  if (!pagePlan || !Array.isArray(pagePlan.subPackages)) throw new Error('WeChat assets require a validated page plan');
  const selected = [];
  for (const input of array(declarations)) {
    const declaration = record(input, ['package', 'sourceDirs']);
    const owner = typeof declaration.package === 'string' ? pagePlan.subPackages.find(item => item.root === declaration.package || item.name === declaration.package) : undefined;
    if (!owner) throw new Error('WeChat assetPackages package must name a declared ordinary subpackage');
    const directories = array(declaration.sourceDirs);
    if (!directories.length || directories.some(directory => !safeDirectory(directory))) throw new Error('WeChat assetPackages sourceDirs must be non-empty safe project-relative directories, without globs');
    for (const sourceDir of directories) {
      if (selected.some(item => sourceDir === item.sourceDir || sourceDir.startsWith(item.sourceDir + '/') || item.sourceDir.startsWith(sourceDir + '/'))) throw new Error('WeChat assetPackages sourceDirs must be distinct and non-overlapping');
      selected.push(Object.freeze({ sourceDir, ownerRoot: owner.root }));
    }
  }
  return Object.freeze(selected);
}

export function wechatAssetSourcePath(root, resource) {
  if (typeof resource !== 'string' || !resource || /[?\u0000-\u001f\u007f]/.test(resource)) throw new Error('WeChat asset source must be a local file');
  const source = path.isAbsolute(resource) ? path.relative(root, resource) : resource;
  const normalized = source.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('WeChat asset source must remain inside the project');
  return normalized;
}
export function ownedWechatAsset(root, resource, plan) {
  const source = wechatAssetSourcePath(root, resource);
  const owner = plan.find(item => source.startsWith(item.sourceDir + '/'));
  return owner ? { source, output: owner.ownerRoot + '/' + source, ownerRoot: owner.ownerRoot } : undefined;
}
export function wechatOwnedImageFilename(root, plan, resource) {
  // Webpack may pass the query to the filename generator before the final graph audit.
  if (typeof resource === 'string' && resource.includes('?')) throw new Error('WeChat owned images do not support processing queries');
  const result = ownedWechatAsset(root, resource, plan);
  if (!result) throw new Error('The owned image rule received an undeclared asset');
  return result.output;
}

/** Final retained chunk graph, including concatenated module children. A direct
 * importer check alone misses a main page that later imports a whole panel. */
export function auditWechatAssetPackages(compilation, root, plan, imageNaming) {
  const consumers = new Map(), selected = new Map();
  const addModules = (module, roots, seen) => {
    if (!module || seen.has(module)) return;
    seen.add(module);
    if (module.modules) for (const child of module.modules) addModules(child, roots, seen);
    const resource = module.resource;
    if (typeof resource !== 'string' || !path.isAbsolute(resource)) return;
    const clean = resource.split('?')[0], relative = path.relative(root, clean);
    if (relative.startsWith('..' + path.sep) || relative === '..') return;
    const asset = ownedWechatAsset(root, clean, plan);
    if (!asset || !/\.(?:png|jpe?g|gif|bpm|svg|webp)$/i.test(asset.source)) return;
    if (resource.includes('?')) throw new Error('WeChat owned images do not support processing queries');
    selected.set(asset.source, asset);
    const usedBy = consumers.get(asset.source) ?? new Set();
    for (const owner of roots) usedBy.add(owner);
    consumers.set(asset.source, usedBy);
  };
  const packageRoots = [...new Set(plan.map(item => item.ownerRoot))];
  for (const chunk of compilation.chunks ?? []) {
    const roots = new Set([...chunk.files].filter(file => /\.(?:js|wxss|acss)$/.test(file)).map(file => packageRoots.find(owner => file.startsWith(owner + '/')) ?? ''));
    if (!roots.size) continue;
    const seen = new Set();
    for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) addModules(module, roots, seen);
  }
  const receipts = [];
  for (const [source, asset] of selected) {
    const owners = [...consumers.get(source)];
    if (owners.some(owner => owner !== asset.ownerRoot)) throw new Error(`WeChat asset ${source} is reachable from main/another package; it cannot be placed only in ${asset.ownerRoot}`);
    const output = imageNaming?.outputForSource(source) ?? asset.output;
    if (!output.startsWith(asset.ownerRoot + '/') || !compilation.getAsset(output) || compilation.getAsset(asset.source) || output !== asset.output && compilation.getAsset(asset.output)) throw new Error(`WeChat asset ${source} must be emitted exactly once in its declared package`);
    receipts.push({ source, output, ownerRoot: asset.ownerRoot, consumerRoots: owners });
  }
  return receipts;
}

export class WechatAssetPackagesPlugin {
  constructor(root, plan, imageNaming) { this.root = root; this.plan = plan; this.imageNaming = imageNaming; }
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('MizarWechatAssetPackages', compilation => {
      compilation.hooks.processAssets.tap({ name: 'MizarWechatAssetPackages', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT - 1 }, () => {
        try {
          const assets = auditWechatAssetPackages(compilation, this.root, this.plan, this.imageNaming);
          process.stdout.write(`[Mizar:asset-packages] ${JSON.stringify({ assets })}\n`);
        } catch (error) { compilation.errors.push(error); }
      });
    });
  }
}
