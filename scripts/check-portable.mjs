import { readFile, readdir } from 'node:fs/promises';
import { resolve, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import { getAutoImportCatalog, getPluginComponentCatalog, getCompatUiCatalog } from '../toolchains/auto-import/catalog.mjs';
import { mayHaveConditionalDirectives, preprocessConditional } from '../toolchains/conditional/transform.mjs';
import { contextLabel, createCheckContexts, parseCheckArguments, readConditionalConfiguration } from '../toolchains/conditional/typecheck-projection.mjs';

const catalogRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pluginComponents = { ...getPluginComponentCatalog(catalogRoot), ...getCompatUiCatalog(catalogRoot) };
const allowedPackages = new Set(['@mizar/core', '@mizar/vue', '@mizar/ui', '@mizar/ui/navbar-layout', '@mizar/ui/pane-layout', '@mizar/pinia', ...Object.keys(pluginComponents)]);
const forbiddenGlobals = new Set(['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'NativeModules', 'lynx', 'wx', 'uni', 'Taro']);
const directAPIs = new Set(['fetch', 'alert', 'confirm', 'XMLHttpRequest', 'WebSocket']);
const uiBootstrapFactories = new Set(['createShellNavigation', 'createRouteBackGesture', 'createOverlayController', 'createKeyboardController']);
const portableComponentTags = new Set(Object.values(getAutoImportCatalog(resolve(dirname(fileURLToPath(import.meta.url)), '..'))).flat()
  .filter(name => /^Mz[A-Z]/.test(name)).map(name => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()));
/** Local business functions such as confirm()/document are not browser globals. */
function localValueBindings(ast) {
  const scopes = new WeakMap();
  const rootScope = { parent: null, names: new Set(), function: true };
  function names(binding, scope) {
    if (ts.isIdentifier(binding)) scope.names.add(binding.text);
    else if (ts.isObjectBindingPattern(binding) || ts.isArrayBindingPattern(binding)) {
      for (const element of binding.elements) if (ts.isBindingElement(element)) names(element.name, scope);
    }
  }
  function visit(node, inherited) {
    if (ts.isFunctionDeclaration(node) && node.name) names(node.name, inherited);
    if (ts.isClassDeclaration(node) && node.name) names(node.name, inherited);
    const functionScope = ts.isFunctionLike(node) && !ts.isFunctionTypeNode(node) && !ts.isConstructorTypeNode(node);
    const boundary = node !== ast && (functionScope || ts.isBlock(node) || ts.isCatchClause(node)
      || ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node));
    const scope = boundary ? { parent: inherited, names: new Set(), function: functionScope } : inherited;
    scopes.set(node, scope);
    if (functionScope) {
      if (ts.isFunctionExpression(node) && node.name) names(node.name, scope);
      for (const parameter of node.parameters ?? []) names(parameter.name, scope);
    }
    if (ts.isImportDeclaration(node) && node.importClause && !node.importClause.isTypeOnly) {
      const clause = node.importClause;
      if (clause.name) names(clause.name, scope);
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) names(clause.namedBindings.name, scope);
        else for (const item of clause.namedBindings.elements) if (!item.isTypeOnly) names(item.name, scope);
      }
    }
    if (ts.isVariableDeclaration(node)) {
      const declaration = node.parent;
      const statement = declaration?.parent;
      const ambient = statement?.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword);
      if (!ambient) {
        let owner = scope;
        if (ts.isVariableDeclarationList(declaration) && !(declaration.flags & ts.NodeFlags.BlockScoped)) {
          while (owner.parent && !owner.function) owner = owner.parent;
        }
        names(node.name, owner);
      }
    }
    if (ts.isCatchClause(node) && node.variableDeclaration) names(node.variableDeclaration.name, scope);
    ts.forEachChild(node, child => visit(child, scope));
  }
  visit(ast, rootScope);
  return node => {
    for (let scope = scopes.get(node); scope; scope = scope.parent) if (scope.names.has(node.text)) return true;
    return false;
  };
}
export function checkPortableSource(source, file = 'page.vue') {
  const failures = [];
  const checkModule = name => {
    if (!allowedPackages.has(name) && !name.startsWith('.')) failures.push(`Business import is not portable: ${name}`);
    if (name.startsWith('.')) {
      const target = posix.normalize(posix.join(posix.dirname(file.replaceAll('\\', '/').replace(/^src\//, '')), name));
      if (target === '..' || target.startsWith('../')) failures.push('Business imports must stay inside src or use public Mizar packages');
    }
  };
  const { descriptor, errors } = file.endsWith('.vue')
    ? parse(source, { filename: file })
    : { descriptor: { script: { content: source }, scriptSetup: null, template: null }, errors: [] };
  for (const error of errors) failures.push(String(error));
  for (const script of [descriptor.script, descriptor.scriptSetup].filter(Boolean)) {
    const ast = ts.createSourceFile(file + '.ts', script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const locallyBound = localValueBindings(ast);
    const walk = node => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const name = node.moduleSpecifier.text;
        checkModule(name);
        if (pluginComponents[name] && !node.importClause?.isTypeOnly) {
          const bindings = node.importClause?.namedBindings;
          if (!bindings || !ts.isNamedImports(bindings) || node.importClause.name) failures.push('Plugin business imports must name declared portable components');
          else for (const item of bindings.elements) {
            const imported = (item.propertyName ?? item.name).text;
            if (!item.isTypeOnly && !pluginComponents[name].includes(imported)) failures.push('Plugin capabilities must use mz.callPlugin; only declared portable components may be imported');
          }
        }
        // Bootstrap and plugin internals may use factories. Business SFCs keep
        // one public capability surface rather than growing per-SDK entrypoints.
        if (name === '@mizar/core' && !node.importClause?.isTypeOnly) {
          const bindings = node.importClause?.namedBindings;
          if (bindings && ts.isNamedImports(bindings)) for (const specifier of bindings.elements) {
            const imported = (specifier.propertyName ?? specifier.name).text;
            if (!specifier.isTypeOnly && !['mz', 'MizarError'].includes(imported)) failures.push(`Business capability calls must use mz.xxx, not ${imported}`);
            if (!specifier.isTypeOnly && imported === 'mz' && specifier.name.text !== 'mz') failures.push('Keep the business facade named mz so calls remain mz.xxx');
          }
          else if (node.importClause) failures.push('Business core imports must use the named mz facade');
        }
        if (name === '@mizar/ui' && !node.importClause?.isTypeOnly) {
          const bindings = node.importClause?.namedBindings;
          if (bindings && ts.isNamedImports(bindings)) {
            for (const specifier of bindings.elements) if (!specifier.isTypeOnly && uiBootstrapFactories.has((specifier.propertyName ?? specifier.name).text)) {
              failures.push('UI bootstrap factories belong in main.ts; business capabilities use mz.xxx');
            }
          } else if (node.importClause) failures.push('Business UI imports must name portable components or composables');
        }
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        checkModule(node.moduleSpecifier.text);
        if (allowedPackages.has(node.moduleSpecifier.text) && !node.isTypeOnly
            && !(node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.every(item => item.isTypeOnly))) {
          failures.push('Business code must import mz directly instead of re-exporting a second capability facade');
        }
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        if (ts.isIdentifier(node.expression) && directAPIs.has(node.expression.text) && !locallyBound(node.expression)) failures.push('Direct platform API call belongs in mz');
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
          const name = node.arguments[0];
          if (!name || !ts.isStringLiteral(name)) failures.push('Dynamic business imports must use a static portable module');
          else { checkModule(name.text); if (allowedPackages.has(name.text)) failures.push('Business framework imports must use static named imports and the mz facade'); }
        }
      }
      if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
          && ts.isIdentifier(node.expression) && ['globalThis', 'self'].includes(node.expression.text)) {
        const member = ts.isPropertyAccessExpression(node) ? node.name.text
          : ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : null;
        if (member && (forbiddenGlobals.has(member) || directAPIs.has(member))) failures.push(`Platform-specific identifier belongs in a facade: ${member}`);
      }
      const propertyName = node.parent && (
        (ts.isPropertyAssignment(node.parent) || ts.isPropertySignature(node.parent) || ts.isPropertyAccessExpression(node.parent))
        && node.parent.name === node
      );
      if (ts.isIdentifier(node) && forbiddenGlobals.has(node.text) && !propertyName && !locallyBound(node)) failures.push(`Platform-specific identifier belongs in a facade: ${node.text}`);
      ts.forEachChild(node, walk);
    };
    walk(ast);
  }
  const template = descriptor.template?.content ?? '';
  const rawTags = [...template.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([a-z][\w-]*)\b/g)].map(match => match[1]);
  for (const tag of rawTags) if (!['template', 'slot', 'component'].includes(tag) && !portableComponentTags.has(tag)) failures.push(`Use a Mizar UI component instead of raw <${tag}>`);
  const viewportSource = source.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  if (/window\.screen|100vw|100vh/.test(viewportSource)) failures.push('Viewport dimensions must come from the page/window facade');
  return [...new Set(failures)];
}

function checkEveryBusinessBranch(source, file) {
  if (!file.endsWith('.vue')) return checkPortableSource(source, file);
  // Mutually exclusive SFC blocks are not a valid raw SFC. Inspect all script
  // branches independently, and inspect markup without those script/style
  // bodies: disabled branches still cannot become a second platform facade.
  const failures = [];
  const markup = source.replace(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, kind, content) => {
    if (kind.toLowerCase() === 'script') failures.push(...checkPortableSource(content, file + '.ts'));
    return '';
  });
  failures.push(...checkPortableSource(`<template>${markup}</template>`, file));
  return [...new Set(failures)];
}

export async function checkPortable(root, options = {}) {
  const configuration = await readConditionalConfiguration(root);
  const contexts = options.contexts ?? createCheckContexts({ ...options, defines: options.defines ?? configuration.defines });
  const directory = resolve(root, 'src');
  const collect = async (folder, prefix = '') => {
    const found = [];
    for (const entry of await readdir(folder, {withFileTypes:true})) {
      if (entry.isDirectory()) found.push(...await collect(resolve(folder, entry.name), prefix + entry.name + '/'));
      else if (entry.isFile() && /\.(?:vue|ts|js|mjs)$/.test(entry.name)) found.push(prefix + entry.name);
    }
    return found;
  };
  const files = await collect(directory);
  if (!files.some(file => file.startsWith('pages/'))) throw new Error('No shared business pages found');
  const failures = [];
  // These two exact bootstrap modules install plugin implementations; business
  // helpers/composables do not get a blanket platform-import exemption.
  const bootstrap = new Set(['main.ts', 'plugins.ts']);
  for (const file of files) {
    const source = await readFile(resolve(directory, file), 'utf8');
    if (!mayHaveConditionalDirectives(source)) {
      if (!bootstrap.has(file)) for (const error of checkPortableSource(source, file)) failures.push(`${file}: ${error}`);
      continue;
    }
    let conditional = false;
    const checked = new Set();
    for (const context of contexts) {
      try {
        const transformed = preprocessConditional(source, { filename: file, context });
        conditional ||= Boolean(transformed);
        const code = transformed?.code ?? source;
        if (bootstrap.has(file) || checked.has(code)) continue;
        checked.add(code);
        for (const error of checkPortableSource(code, file)) failures.push(`${file} [${contextLabel(context)}]: ${error}`);
      } catch (error) { failures.push(`${file} [${contextLabel(context)}]: ${error.message}`); }
    }
    if (conditional && !bootstrap.has(file)) {
      for (const error of checkEveryBusinessBranch(source, file)) failures.push(`${file}: ${error}`);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
  console.log(`[Mizar] ${files.filter(file => !bootstrap.has(file)).length} shared business source files passed portability and mz facade checks`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { await checkPortable(resolve(dirname(fileURLToPath(import.meta.url)), '..'), parseCheckArguments(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
