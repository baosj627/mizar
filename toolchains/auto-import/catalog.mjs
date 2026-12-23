import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

// Only portable public values. Compiler macros and host/bootstrap factories
// deliberately remain outside this list. Both renderers resolve these facades.
export const vueAutoImports = [
  'ref', 'reactive', 'computed', 'readonly', 'shallowRef', 'shallowReactive', 'shallowReadonly',
  'customRef', 'triggerRef', 'toRef', 'toRefs', 'toValue', 'toRaw', 'unref', 'isRef',
  'isReactive', 'isReadonly', 'isProxy', 'isShallow', 'markRaw',
  'watch', 'watchEffect', 'watchPostEffect', 'watchSyncEffect', 'onWatcherCleanup',
  'onMounted', 'onBeforeMount', 'onUnmounted', 'onBeforeUnmount', 'onUpdated', 'onBeforeUpdate',
  'onActivated', 'onDeactivated', 'onErrorCaptured', 'nextTick',
  'provide', 'inject', 'hasInjectionContext', 'effectScope', 'getCurrentScope', 'onScopeDispose',
  'getCurrentInstance', 'useAttrs', 'useSlots', 'useId', 'useTemplateRef', 'defineComponent',
  'usePageContext', 'onLoad', 'onReady', 'onShow', 'onHide', 'onUnload',
  'onShareAppMessage', 'onShareTimeline', 'onAddToFavorites',
];
export const uiAutoImports = [
  'useWindowInfo', 'usePageNavigation', 'usePageScope', 'useSafeArea', 'useKeyboardInset', 'useUiConfig',
  'readScrollTop', 'normalizeInputValue',
  'useAdaptiveSplit', 'useHapticPreference', 'useSharedElement', 'usePeekHost', 'usePeekSource',
  'useMiniProgramNavbarLayout',
  'useAppViewportVisibility',
];

/** Official migration UI, with an explicit component/utility export contract.
 * No package-prefix wildcard or capability API is admitted to business code. */
export function getCompatUiCatalog(root) {
  const file = resolve(root, 'packages/ui-compat/package.json');
  if (!existsSync(file)) return {};
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  const components = pkg.mizar?.portableComponents;
  const utilities = pkg.mizar?.portableUtilities;
  const allowedUtilities = ['compatUi', 'encodeCompatQr', 'readCompatViewport', 'useCompatGlobalEvent',
    'useCompatKeyboardInset', 'useCompatHarmonyKeyboardAvoidOverride', 'installCompatMessageViewport', 'useCompatPageFrame'];
  if (pkg.name !== '@mizar/ui-compat' || pkg.private !== true || !Array.isArray(components)
      || components.some(name => typeof name !== 'string' || !/^MzCompat[A-Z][A-Za-z0-9]*$/.test(name))
      || !Array.isArray(utilities) || utilities.some(name => !allowedUtilities.includes(name))
      || new Set([...components, ...utilities]).size !== components.length + utilities.length) {
    throw new Error('Invalid official compatibility UI public declaration: ' + file);
  }
  const source = readFileSync(resolve(root, 'packages/ui-compat/src/index.ts'), 'utf8');
  const ast = ts.createSourceFile('ui-compat-index.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const exports = new Set();
  for (const statement of ast.statements) if (ts.isExportDeclaration(statement) && !statement.isTypeOnly
      && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
    for (const specifier of statement.exportClause.elements) if (!specifier.isTypeOnly) exports.add(specifier.name.text);
  }
  for (const name of [...components, ...utilities]) if (!exports.has(name)) throw new Error('Missing public UI compatibility export: ' + name);
  return { [pkg.name]: [...components, ...utilities] };
}

/** Opt-in public component contracts, never private renderer or SDK entrypoints. */
export function getPluginComponentCatalog(root) {
  const directory = resolve(root, 'plugins'), result = {};
  if (!existsSync(directory)) return result;
  for (const folder of readdirSync(directory, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const file = resolve(directory, folder.name, 'package.json');
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    const names = pkg.mizar?.portableComponents;
    if (names === undefined) continue;
    if (pkg.private !== true || !/^@mizar\/plugin-[a-z0-9-]+$/.test(pkg.name) ||
        !Array.isArray(names) || names.some(name => typeof name !== 'string' || !/^Mz[A-Z][A-Za-z0-9]*$/.test(name)) ||
        new Set(names).size !== names.length || result[pkg.name]) throw new Error('Invalid portable plugin component declaration: ' + file);
    result[pkg.name] = [...names];
  }
  return result;
}

export function getAutoImportCatalog(root) {
  const file = resolve(root, 'packages/ui/src/index.ts');
  const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const components = [];
  for (const statement of ast.statements) {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly || !statement.exportClause
      || !ts.isNamedExports(statement.exportClause)) continue;
    for (const specifier of statement.exportClause.elements) {
      if (!specifier.isTypeOnly && /^Mz[A-Z]/.test(specifier.name.text)) components.push(specifier.name.text);
    }
  }
  const plugins = { ...getPluginComponentCatalog(root), ...getCompatUiCatalog(root) };
  const reserved = new Set(['mz', 'MizarError', ...vueAutoImports, ...uiAutoImports, ...components]);
  for (const names of Object.values(plugins)) for (const name of names) {
    if (reserved.has(name)) throw new Error('Duplicate public Mizar component: ' + name);
    reserved.add(name);
  }
  return {
    '@mizar/core': ['mz', 'MizarError'],
    '@mizar/vue': [...vueAutoImports],
    '@mizar/ui': [...new Set(components)].sort().concat(uiAutoImports),
    ...plugins,
  };
}

export function createAutoImportDeclarations(root) {
  const catalog = getAutoImportCatalog(root);
  const lines = [
    '// Generated by scripts/prepare-auto-imports.mjs. Do not edit by hand.',
    '// These are editor types for compile-time imports in src/, NOT runtime globals.',
    'export {};',
    'declare global {',
  ];
  for (const [from, names] of Object.entries(catalog)) {
    for (const name of names) lines.push(`  const ${name}: typeof import('${from}')['${name}'];`);
  }
  lines.push('}', "declare module 'vue' {", '  export interface GlobalComponents {');
  for (const [from, names] of Object.entries(catalog)) for (const name of names.filter(name => /^Mz[A-Z]/.test(name))) {
    lines.push(`    ${name}: typeof import('${from}')['${name}'];`);
  }
  lines.push('  }', '  export interface ComponentCustomProperties {');
  for (const [from, names] of Object.entries(catalog)) {
    for (const name of names.filter(name => !/^Mz[A-Z]/.test(name))) {
      lines.push(`    readonly ${name}: typeof import('${from}')['${name}'];`);
    }
  }
  lines.push('  }', '}', '');
  return lines.join('\n');
}
