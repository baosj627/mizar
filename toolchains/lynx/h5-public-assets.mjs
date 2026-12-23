import { babelParse } from '@vue/compiler-sfc';

const isHostModule = name => /^[\w-]+\.mjs$/.test(name);

// Keep logical copy names intact for module selection; these are public URLs only.
export function h5PublicPath(name) {
  if (isHostModule(name)) return 'runtime/' + name.replace(/\.mjs$/, '.js');
  if (/^(?:vendor\/)?[^/]+-(?:LICENSE\.txt|NOTICE\.md)$/.test(name)) return 'licenses/' + name.split('/').pop();
  if (name === 'jsqr.js') return 'vendor/jsqr.js';
  if (/^(?:favicon\.png|apple-touch-icon\.png|mizar-iconfont\.css)$/.test(name)) return 'static/site/' + name;
  if (name === 'web-core' || name.startsWith('web-core/')) return 'vendor/' + name;
  if (name === 'mizar-face/vision_bundle.mjs') return 'plugins/mizar-face/vision_bundle.js';
  if (/^(?:local-map|mizar-face)(?:\/|$)/.test(name)) return 'plugins/' + name;
  return name;
}

// Sources remain .mjs for Node. Only change real local ESM specifiers in the
// published browser graph, never strings, plugin payloads or vendor binaries.
export function publishH5Module(content) {
  const code = content.toString();
  if (!code.includes('.mjs')) return content;
  const edits = [];
  function visit(node) {
    if (!node?.type) return;
    const spec = ['ImportDeclaration', 'ExportAllDeclaration', 'ExportNamedDeclaration', 'ImportExpression'].includes(node.type)
      ? node.source : node.type === 'CallExpression' && node.callee?.type === 'Import' ? node.arguments[0] : null;
    if (spec?.type === 'StringLiteral' && /^\.\/[\w-]+\.mjs$/.test(spec.value)) edits.push(spec);
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else if (child?.type) visit(child);
    }
  }
  visit(babelParse(code, { sourceType: 'module' }).program);
  let result = code;
  for (const spec of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, spec.start) + JSON.stringify(spec.value.replace(/\.mjs$/, '.js')) + result.slice(spec.end);
  }
  return result;
}

export function publishH5Copy(resource) {
  const to = h5PublicPath(resource.to);
  if (!isHostModule(resource.to)) return { ...resource, to };
  return { ...resource, to, transform: content => publishH5Module(resource.transform ? resource.transform(content) : content) };
}
