import { relative, resolve, sep } from 'node:path';
import { parse } from '@vue/compiler-sfc';
import { parse as parseTemplate } from '@vue/compiler-dom';
import MagicString from 'magic-string';
import { parseSync } from '@babel/core';
import { convertRpxValue } from '../../packages/ui/src/rpx-value.mjs';

/** Before Vue compilation: canonical runtime styles and inherited attrs on both threads. */
export function transformSfcRpx(source, { root, filename, includeWidth }) {
  const clean = filename.split('?')[0];
  if (!clean.endsWith('.vue') || !/<(?:template|script)(?:\s|>)/.test(source)) return null;
  const parsed = parse(source, { filename: clean });
  if (parsed.errors.length) throw parsed.errors[0];
  const descriptor = parsed.descriptor, template = descriptor.template;
  if (!template || template.src) return null;
  const output = new MagicString(source);
  const helperFile = resolve(root, 'packages/ui/src/use-rpx-renderer.ts');
  const compatHelpers = new Map([
    [resolve(root, 'packages/ui-compat/src/primitives/element.ts'), 'useCompatElement'],
    [resolve(root, 'packages/ui-compat/src/primitives/input.ts'), 'useCompatInput'],
  ]);
  let helperPath = relative(resolve(clean, '..'), helperFile).split(sep).join('/');
  if (!helperPath.startsWith('.')) helperPath = './' + helperPath;
  const imports = new Map();
  const normalizedCompatCalls = new Set();
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (!block || block.src) continue;
    const ast = parseSync(block.content, { filename: clean, configFile: false, babelrc: false, parserOpts: { sourceType: 'module', plugins: ['typescript'] } });
    const factories = new Set();
    const compatFactories = new Set();
    for (const node of ast.program.body) {
      if (node.type !== 'ImportDeclaration' || node.importKind === 'type') continue;
      const importedFile = resolve(resolve(clean, '..'), node.source.value);
      for (const binding of node.specifiers) {
        if (binding.type !== 'ImportSpecifier' || binding.importKind === 'type') continue;
        const name = binding.imported.name ?? binding.imported.value;
        if (importedFile === helperFile && name === 'useRpxRenderer') factories.add(binding.local.name);
        if (name === compatHelpers.get(importedFile)) compatFactories.add(binding.local.name);
      }
    }
    for (const node of ast.program.body) if (node.type === 'VariableDeclaration') for (const binding of node.declarations) {
      if (binding.id.type !== 'ObjectPattern' || binding.init?.type !== 'CallExpression' || binding.init.callee.type !== 'Identifier') continue;
      const responsive = factories.has(binding.init.callee.name);
      const compat = node.kind === 'const' && compatFactories.has(binding.init.callee.name);
      if (!responsive && !compat) continue;
      for (const property of binding.id.properties) if (property.type === 'ObjectProperty' && !property.computed && property.value.type === 'Identifier') {
        const key = property.key.name ?? property.key.value;
        if (responsive && ['style', 'attrs'].includes(key)) imports.set(key === 'style' ? 'renderStyle' : 'renderAttrs', property.value.name);
        // Compat's zero-argument renderer already normalizes styles. It is not
        // interchangeable with the generic attrs(input) helper for other binds.
        if (compat && key === 'renderAttrs') normalizedCompatCalls.add(property.value.name + '()');
      }
    }
  }
  const added = new Map();
  function helper(name) {
    if (imports.has(name)) return imports.get(name);
    if (added.has(name)) return added.get(name);
    const base = name === 'renderStyle' ? '__mizarRpxStyle' : '__mizarRpxAttrs';
    let alias = base, count = 0;
    while (new RegExp('\\b' + alias + '\\b').test(source)) alias = base + ++count;
    added.set(name, alias);
    return alias;
  }
  let changed = false;
  function visit(node) {
    if (node.type === 1) for (const prop of node.props) {
      if (prop.type === 6 && prop.name === 'style' && prop.value) {
        const converted = convertRpxValue(prop.value.content, { includeWidth });
        if (converted === prop.value.content) continue;
        const expression = helper('renderStyle') + '(' + JSON.stringify(prop.value.content) + ')';
        const escaped = expression.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        // `style` + `:style` is legal Vue and order-sensitive around spreads.
        // A no-op camel modifier gives the generated binding a unique source
        // name while Vue still merges the same style key in its original place.
        let attribute = ':style';
        if (node.props.some(item => item.type === 7 && item.name === 'bind' && item.arg?.isStatic && item.arg.content === 'style')) attribute += '.camel';
        while (node.props.some(item => item !== prop && item.loc.source.split('=')[0].trim() === attribute)) attribute += '.camel';
        output.overwrite(template.loc.start.offset + prop.loc.start.offset, template.loc.start.offset + prop.loc.end.offset, attribute + '="' + escaped + '"'); changed = true;
      }
      if (prop.type !== 7 || prop.name !== 'bind' || !prop.exp || prop.arg && (!prop.arg.isStatic || prop.arg.content !== 'style')) continue;
      const name = prop.arg ? 'renderStyle' : 'renderAttrs', existing = imports.get(name), expression = prop.exp.content;
      if (existing && expression.trim().startsWith(existing + '(')) continue;
      if (name === 'renderAttrs' && normalizedCompatCalls.has(expression.replace(/\s/g, ''))) continue;
      const binding = helper(name);
      output.overwrite(template.loc.start.offset + prop.exp.loc.start.offset, template.loc.start.offset + prop.exp.loc.end.offset, binding + '(' + expression + ')'); changed = true;
    }
    for (const child of node.children ?? []) visit(child);
  }
  visit(parseTemplate(template.content));
  if (!changed) return null;
  if (added.size) {
    if (descriptor.script && !descriptor.scriptSetup) throw new Error('[Mizar] Dynamic responsive styles require <script setup>; Options API is not enabled for this framework.');
    let factory = '__mizarUseRpxRenderer', count = 0;
    while (new RegExp('\\b' + factory + '\\b').test(source)) factory = '__mizarUseRpxRenderer' + ++count;
    const statement = 'import { useRpxRenderer as ' + factory + ' } from ' + JSON.stringify(helperPath) + ';\nconst { ' + [...added].map(([name, alias]) => (name === 'renderStyle' ? 'style' : 'attrs') + ': ' + alias).join(', ') + ' } = ' + factory + '();\n';
    if (descriptor.scriptSetup) output.appendLeft(descriptor.scriptSetup.loc.start.offset, '\n' + statement);
    else output.prepend('<script setup>\n' + statement + '</script>\n');
  }
  return { code: output.toString(), map: output.generateMap({ hires: true, source: clean, includeContent: true }) };
}
