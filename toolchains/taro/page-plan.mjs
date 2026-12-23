const safeRelativePath = path => typeof path === 'string' && /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path);
const safeLogicalPath = path => typeof path === 'string' && path[0] === '/' && safeRelativePath(path.slice(1));
const safePackageName = name => typeof name === 'string' && /^[A-Za-z0-9_-]+$/.test(name) && !['__APP__', '__ALL__'].includes(name);
const safeSourcePath = source => typeof source === 'string' && /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(source) && source.split('/').every(part => part !== '.' && part !== '..');

// Configuration is build-time data. Reject accessors rather than executing
// them while producing paths or silently ignoring misspelled platform options.
function dataObject(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error(`${label} must be a plain configuration object`);
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || allowed && !allowed.includes(key) || !descriptor.enumerable || !('value' in descriptor)) throw new Error(`${label} contains an unknown field or accessor`);
    result[key] = descriptor.value;
  }
  return result;
}

function dataArray(value, label) {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) throw new Error(`${label} must be a dense array`);
  const result = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) throw new Error(`${label} must not contain accessors or holes`);
    result.push(descriptor.value);
  }
  return result;
}

/** Target packaging metadata, not a second business-page or public-route set.
 * Preload byte limits are checked against actual emitted assets, not this plan.
 */
export function createWechatPagePlan(pages, declarations = [], options = {}) {
  const pageData = dataArray(pages, 'WeChat pages').map(page => dataObject(page, null, 'Page'));
  const packageData = dataArray(declarations, 'WeChat subPackages').map(declaration => dataObject(declaration, ['root', 'pages', 'sourceDirs', 'name', 'independent'], 'Subpackage'));
  const settings = dataObject(options, ['preloadRule', 'protectedMainRoutes'], 'WeChat page-plan options');
  const known = new Set(pageData.map(page => page.path));
  if (!pageData.length || known.size !== pageData.length || pageData.some(page => !safeLogicalPath(page.path))) throw new Error('Page paths must be unique absolute logical routes');
  const protectedRoutes = new Set([pageData[0].path]), declaredProtected = new Set();
  for (const path of dataArray(settings.protectedMainRoutes === undefined ? [] : settings.protectedMainRoutes, 'Protected main routes')) {
    if (!safeLogicalPath(path) || !known.has(path) || declaredProtected.has(path)) throw new Error('Protected main routes must be distinct registered absolute logical routes');
    declaredProtected.add(path); protectedRoutes.add(path);
  }
  const assigned = new Map(), roots = [], packages = [], identifiers = new Map();
  for (const declaration of packageData) {
    const { root, name, independent } = declaration;
    if (!safeRelativePath(root) || ['__APP__', '__ALL__'].includes(root) || roots.some(other => root === other || root.startsWith(`${other}/`) || other.startsWith(`${root}/`))) throw new Error('Subpackage roots must be safe, unique and non-overlapping');
    // Shared bootstrap and ordinary subpackages depend on the main package.
    // Taro supports independent packages, but Mizar does not implement a second
    // isolated app/bootstrap; passing true cannot silently claim that support.
    if (independent !== undefined && independent !== false) throw new Error('Independent subpackages are not supported by the shared Mizar bootstrap');
    if (name !== undefined && !safePackageName(name)) throw new Error('Subpackage names must be non-empty safe aliases');
    const logicalPages = dataArray(declaration.pages === undefined ? [] : declaration.pages, 'Subpackage pages');
    const sourceDirs = dataArray(declaration.sourceDirs === undefined ? [] : declaration.sourceDirs, 'Subpackage sourceDirs');
    if ((!logicalPages.length && !sourceDirs.length) || logicalPages.length > pageData.length - 1) throw new Error('Each subpackage needs a bounded non-empty list of logical page paths or sourceDirs');
    if (sourceDirs.some(directory => !safeRelativePath(directory)) || new Set(sourceDirs).size !== sourceDirs.length) throw new Error('Subpackage sourceDirs must be distinct safe directories relative to src/pages, without globs');
    for (const identifier of name === undefined || name === root ? [root] : [root, name]) {
      if (identifiers.has(identifier)) throw new Error('Subpackage root and name identifiers must be unambiguous');
      identifiers.set(identifier, root);
    }
    roots.push(root);
    packages.push({ root, ...(name === undefined ? {} : { name }), sourceDirs });
    for (const path of logicalPages) {
      if (!safeLogicalPath(path) || !known.has(path) || assigned.has(path)) throw new Error('Subpackage pages must exist exactly once in the logical page list');
      if (path === pageData[0].path) throw new Error('The application entry must remain in the main package');
      if (protectedRoutes.has(path)) throw new Error('Protected main routes, including the tabBar host page, must remain in the main package');
      assigned.set(path, root);
    }
  }
  // Only the declared page manifest is inspected; no directory scanning or
  // business-source duplication. Explicit routes win before directory rules.
  const directoryPackages = packages.filter(declaration => declaration.sourceDirs.length);
  if (directoryPackages.length && pageData.some(page => !safeSourcePath(page.source))) throw new Error('Directory grouping needs safe relative source paths in every declared page');
  for (const page of pageData) {
    if (assigned.has(page.path) || protectedRoutes.has(page.path)) continue;
    const matches = directoryPackages.filter(declaration => declaration.sourceDirs.some(directory => page.source.startsWith(`${directory}/`)));
    if (matches.length > 1) throw new Error(`Page ${page.path} matches multiple subpackage sourceDirs; assign it explicitly`);
    if (matches.length) assigned.set(page.path, matches[0].root);
  }
  for (const declaration of packages) if (!pageData.some(page => assigned.get(page.path) === declaration.root)) throw new Error(`Subpackage ${declaration.root} has no pages after directory grouping and main-route protection`);
  const entries = pageData.map(page => ({ ...page, physicalPath: `${assigned.has(page.path) ? `${assigned.get(page.path)}/` : ''}${page.path.slice(1)}` }));
  if (new Set(entries.map(page => page.physicalPath)).size !== entries.length) throw new Error('Physical page paths collide');
  const mainPages = entries.filter(page => !assigned.has(page.path)).map(page => page.physicalPath);
  if (mainPages.some(path => roots.some(root => path === root || path.startsWith(`${root}/`)))) throw new Error('Main-package pages must not live inside a subpackage root');
  const physical = new Map(entries.map(page => [page.path, page.physicalPath]));
  const preload = settings.preloadRule === undefined ? Object.create(null) : dataObject(settings.preloadRule, null, 'preloadRule');
  const preloadEntries = [];
  for (const path of Object.keys(preload)) {
    if (!safeLogicalPath(path) || !known.has(path)) throw new Error('Preload rule keys must be registered absolute logical routes');
    const rule = dataObject(preload[path], ['network', 'packages'], 'Preload rule');
    const targets = dataArray(rule.packages, 'Preload packages');
    const network = rule.network === undefined ? 'wifi' : rule.network;
    if (network !== 'all' && network !== 'wifi') throw new Error('Preload network must be all or wifi');
    if (!targets.length || targets.length > packages.length) throw new Error('Preload packages must be non-empty and cannot exceed the declared subpackage count');
    const seen = new Set();
    for (const target of targets) {
      // __APP__ is meaningful for independent entrypoints only; __ALL__ is not
      // a documented preloadRule target. Neither is an ordinary package alias.
      if (target === '__APP__' || target === '__ALL__') throw new Error('Special main/all preload targets are not supported by ordinary Mizar subpackages');
      const root = typeof target === 'string' ? identifiers.get(target) : undefined;
      if (root === undefined || seen.has(root)) throw new Error('Preload targets must be known, distinct subpackage roots or names');
      if (assigned.get(path) === root) throw new Error('A page cannot preload its own already-loaded subpackage');
      seen.add(root);
    }
    preloadEntries.push([physical.get(path), { network, packages: targets }]);
  }
  return {
    entries,
    mainPages,
    subPackages: packages.map(declaration => ({ root: declaration.root, ...(declaration.name === undefined ? {} : { name: declaration.name }), pages: entries.filter(page => assigned.get(page.path) === declaration.root).map(page => page.path.slice(1)) })),
    routes: Object.fromEntries(entries.map(page => [page.path, `/${page.physicalPath}`])),
    preloadRule: Object.fromEntries(preloadEntries),
  };
}
