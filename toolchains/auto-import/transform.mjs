import { relative, resolve, sep } from 'node:path';
import { parseSync, traverse } from '@babel/core';
import { parse, compileScript } from '@vue/compiler-sfc';
import { compile, parse as parseTemplate } from '@vue/compiler-dom';
import MagicString from 'magic-string';
import { getAutoImportCatalog } from './catalog.mjs';
import { bindPageResources } from './page-resources.mjs';

function valueReference(path) {
  // Babel's ReferencedIdentifier includes TS type names. A type annotation
  // must never pull a runtime module into a page.
  for (let parent = path.parentPath; parent; parent = parent.parentPath) {
    if (!parent.node.type.startsWith('TS')) continue;
    if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSInstantiationExpression'].includes(parent.node.type)
      && parent.get('expression') === path) continue;
    // An expression inside an `as` node is still a value, including descendants.
    if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSInstantiationExpression'].includes(parent.node.type)) {
      let child = path;
      while (child.parentPath !== parent) child = child.parentPath;
      if (child.key === 'expression') continue;
    }
    return false;
  }
  return true;
}

function freeValues(code, catalog, filename) {
  const found = new Set();
  const ast = parseSync(code, {
    filename, configFile: false, babelrc: false,
    parserOpts: { sourceType: 'module', plugins: ['typescript'], allowAwaitOutsideFunction: true },
  });
  traverse(ast, {
    ReferencedIdentifier(path) {
      const name = path.node.name;
      if (catalog.has(name) && valueReference(path) && !path.scope.hasBinding(name)) found.add(name);
    },
  });
  return found;
}

function moduleBindings(code, filename) {
  const ast = parseSync(code, { filename, configFile: false, babelrc: false,
    parserOpts: { sourceType: 'module', plugins: ['typescript'] } });
  let names = new Set();
  traverse(ast, { Program(path) { names = new Set(Object.keys(path.scope.bindings)); } });
  return names;
}

const kebab = name => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
function normalizeComponentTags(source, block, names) {
  const known = new Map(names.filter(name => /^Mz[A-Z]/.test(name)).map(name => [kebab(name), name]));
  const ast = parseTemplate(block.content, { comments: true });
  const text = new MagicString(source);
  function visit(node) {
    if (node.type === 1 && known.has(node.tag)) {
      const name = known.get(node.tag);
      const offset = block.loc.start.offset + node.loc.start.offset;
      text.overwrite(offset + 1, offset + 1 + node.tag.length, name);
      if (!node.isSelfClosing) {
        const ending = node.loc.source.lastIndexOf(`</${node.tag}`);
        if (ending >= 0) text.overwrite(offset + ending + 2, offset + ending + 2 + node.tag.length, name);
      }
    }
    for (const child of node.children ?? []) visit(child);
  }
  visit(ast);
  return text;
}

function importStatements(used, catalog) {
  return Object.entries(catalog).flatMap(([from, names]) => {
    const selected = names.filter(name => used.has(name));
    return selected.length ? [`import { ${selected.join(', ')} } from '${from}';`] : [];
  }).join('\n');
}

/** Shared, binding-aware source transform, before either renderer compiles Vue. */
export function transformAutoImports(source, { root, filename, pageResources = false, development = false, audit }) {
  const clean = filename.split('?')[0];
  const inside = relative(resolve(root, 'src'), resolve(clean));
  if (!inside || ['main.ts', 'plugins.ts'].includes(inside) || inside === '..' || inside.startsWith(`..${sep}`) || resolve(clean) === resolve(root, 'src')
    || inside.startsWith(sep) || !/\.(?:vue|ts|js|mjs)$/.test(clean)) return null;
  const catalog = getAutoImportCatalog(root);
  const names = new Set(Object.values(catalog).flat());
  let working = source;
  let output = new MagicString(source);
  let used;
  const templateUsed = new Set();
  let script;
  let setupScript;
  let scriptOffset;
  if (clean.endsWith('.vue')) {
    // Vue's virtual script/template/style requests still carry the whole SFC
    // before vue-loader selects a block. Transform that same descriptor on both
    // Lynx threads. Already-selected CSS/JS is not another SFC.
    if (!/<(?:template|script)(?:\s|>)/.test(source)) return null;
    let parsed = parse(working, { filename: clean });
    if (parsed.errors.length) throw parsed.errors[0];
    if (parsed.descriptor.template?.src || parsed.descriptor.script?.src || parsed.descriptor.scriptSetup?.src) {
      throw new Error(`[Mizar] Automatic imports require inline SFC blocks: ${clean}`);
    }
    scriptOffset = (parsed.descriptor.scriptSetup ?? parsed.descriptor.script)?.loc.start.offset;
    if (parsed.descriptor.template) {
      output = normalizeComponentTags(working, parsed.descriptor.template, Object.values(catalog).flat());
      working = output.toString();
      parsed = parse(working, { filename: clean });
    }
    const descriptor = parsed.descriptor;
    setupScript = descriptor.scriptSetup;
    script = descriptor.scriptSetup ?? descriptor.script;
    const compiled = script ? compileScript(descriptor, { id: 'mizar-auto-import-analysis' }) : null;
    used = compiled ? freeValues(compiled.content, names, clean) : new Set();
    if (descriptor.template) {
      const manualBindings = script && !setupScript ? moduleBindings(script.content, clean) : new Set();
      const bindings = Object.fromEntries([...names].map(name => [name, /^Mz[A-Z]/.test(name) ? 'setup-const' : 'setup-maybe-ref']));
      Object.assign(bindings, compiled?.bindings);
      // Vue handles v-for aliases, slot props, event parameters and script props
      // before Babel checks free value references. No expression regex guessing.
      const render = compile(descriptor.template.content, {
        mode: 'module', prefixIdentifiers: true, inline: true, bindingMetadata: bindings,
        expressionPlugins: ['typescript'],
      });
      for (const name of freeValues(render.code, names, clean)) {
        if (!compiled?.bindings[name] && !manualBindings.has(name)) templateUsed.add(name);
      }
      if (script && !setupScript && templateUsed.size) {
        // Adding a setup block to an Options API SFC can replace its existing
        // setup() or collide with module locals. Never silently change ownership.
        throw new Error(`[Mizar] Template automatic imports require <script setup>: ${clean}`);
      }
      if (setupScript || !script) for (const name of templateUsed) used.add(name);
    }
  } else {
    used = freeValues(source, names, clean);
  }
  const label = inside.split(sep).join('/');
  const scoped = pageResources && /^(pages|components)\//.test(label) && (setupScript || !clean.endsWith('.vue'))
    && bindPageResources(setupScript ? source.slice(scriptOffset, scriptOffset + setupScript.content.length) : source, {
      filename: clean, setup: !!setupScript, offset: scriptOffset ?? 0, output, development, label, audit,
    });
  const imports = importStatements(used, catalog);
  if (!imports && working === source && !scoped) return null;
  if (imports) {
    if (!clean.endsWith('.vue')) {
      // Respect hashbangs (useful for JS helpers) and insert after that line.
      const start = working.startsWith('#!') ? working.indexOf('\n') + 1 : 0;
      output.appendLeft(start, `${imports}\n`);
    } else if (script) {
      output.appendLeft(scriptOffset, `\n${imports}\n`);
    } else {
      output.prepend(`<script setup lang="ts">\n${imports}\n</script>\n`);
    }
  }
  return { code: output.toString(), map: output.generateMap({ source: clean, includeContent: true, hires: true }) };
}
