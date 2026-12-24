import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@vue/compiler-sfc';

const root = fileURLToPath(new URL('../packages/ui/src/', import.meta.url));
// These surfaces own measured page/window geometry; the runtime migration owns them.
export const runtimeOwnedUiFiles = new Set(['PageSlot.vue', 'MzAppShell.vue', 'MzRootPortal.vue', 'MzPage.vue']);
export function uiStyleFiles(directory = root) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? uiStyleFiles(file) : /\.(?:vue|scss)$/.test(entry.name) && !runtimeOwnedUiFiles.has(entry.name) ? [file] : [];
  });
}

// Mask comments, quoted strings and URLs so font data, comments and content text
// never become dimensions. Positions remain aligned with the original source.
export function maskCssNonDimensions(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, value => value.replace(/[^\n]/g, ' '));
}
function propertyAt(masked, offset) {
  const start = Math.max(masked.lastIndexOf(';', offset), masked.lastIndexOf('{', offset), masked.lastIndexOf('}', offset)) + 1;
  return masked.slice(start, offset).match(/(?:^|\s)(\$?[\w-]+)\s*:/)?.[1] ?? '';
}
export function remainingCssPixels(source) {
  const masked = maskCssNonDimensions(source);
  return [...masked.matchAll(/(?<![\w.-])(-?(?:\d+(?:\.\d+)?|\.\d+))px\b/g)].map(match => {
    const value = Number(match[1]), property = propertyAt(masked, match.index);
    const allowed = value === 0 || value === 1 && /^border(?:-(?:top|right|bottom|left|width))?$/.test(property)
      || value === 1 && /^(?:width|height)$/.test(property) && /^1px;\s*\/\* mz-rpx: physical hairline \*\//.test(source.slice(match.index))
      || property === 'min-height' && /^44px;\s*\/\* mz-rpx: physical touch minimum \*\//.test(source.slice(match.index))
      || property === '$dock-unit' && /^1px;\s*\/\* mz-rpx: logical dock unit \*\//.test(source.slice(match.index))
      || /var\(--mz-rf?,\s*$/.test(masked.slice(0, match.index)) && /^0\.5px\)/.test(masked.slice(match.index))
      || property === 'max-width' && value >= 300 && /mz-rpx: physical maximum/.test(source.slice(match.index, match.index + 100));
    return { value, property, offset: match.index, allowed };
  });
}
export function migrateCssPixels(source) {
  const dimensions = remainingCssPixels(source);
  let output = source;
  for (const item of dimensions.reverse()) {
    const literal = source.slice(item.offset).match(/^-?(?:\d+(?:\.\d+)?|\.\d+)px/)?.[0];
    if (!literal) throw new Error('Unrecognized CSS dimension at ' + item.offset);
    if (item.allowed) continue;
    const replacement = item.property === 'max-width' && item.value >= 300
      ? literal + (source.slice(item.offset, item.offset + 100).includes('mz-rpx: physical maximum') ? '' : ' /* mz-rpx: physical maximum */')
      : Number((item.value * 2).toFixed(6)) + 'rpx';
    output = output.slice(0, item.offset) + replacement + output.slice(item.offset + literal.length);
  }
  return output;
}
export function uiStyleRegions(file, source) {
  if (file.endsWith('.scss')) return [{ content: source, start: 0, end: source.length }];
  const parsed = parse(source, { filename: file });
  if (parsed.errors.length) throw new Error('Invalid SFC: ' + file);
  return parsed.descriptor.styles.map(style => ({ content: style.content, start: style.loc.start.offset, end: style.loc.end.offset }));
}
export function auditUiRpx() {
  const files = uiStyleFiles(), violations = [], dynamicFiles = [];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const region of uiStyleRegions(file, source)) for (const item of remainingCssPixels(region.content).filter(value => !value.allowed)) {
      const line = source.slice(0, region.start + item.offset).split('\n').length;
      violations.push({ file: path.relative(root, file), line, property: item.property, value: item.value });
    }
    if (file.endsWith('.vue')) {
      const parsed = parse(source, { filename: file }).descriptor;
      const logic = [parsed.script?.content, parsed.scriptSetup?.content, parsed.template?.content].filter(Boolean).join('\n');
      const count = (logic.match(/(?:['"`]px['"`]|\}px|\dpx\b)/g) ?? []).length;
      if (count) dynamicFiles.push({ file: path.relative(root, file), pixelExpressions: count, rationale: /useDesignPx/.test(logic)
        ? 'responsive design resolved to logical pixels; explicit numeric props and measured coordinates stay px'
        : /(?:size\.value|size \+|height:|fontSize|font-scale)/.test(logic)
          ? 'explicit prop dimensions or native control geometry; review against the component contract'
          : 'actual window, safe-area, measured layout or gesture coordinates remain logical px' });
    }
  }
  return { files: files.length, violations, dynamicFiles };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = auditUiRpx();
  if (result.violations.length) { console.error(JSON.stringify(result, null, 2)); process.exitCode = 1; }
  else console.log(JSON.stringify({ files: result.files, staticStyles: 'rpx', remainingRuntimePixelExpressions: result.dynamicFiles }, null, 2));
}
