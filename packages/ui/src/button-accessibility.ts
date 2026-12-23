import { Comment, Fragment, Text, isVNode } from '@mizar/vue';
import type { VNode } from '@mizar/vue';

function boundedName(value: string): string | undefined {
  if (value.length > 512) return;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) { const low = value.charCodeAt(++index); if (!(low >= 0xdc00 && low <= 0xdfff)) return; }
    else if (code >= 0xdc00 && code <= 0xdfff) return;
  }
  const name = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim();
  return name || undefined;
}
function withoutDecorativeGlyphs(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index++) {
    const first = value.charCodeAt(index), pair = first >= 0xd800 && first <= 0xdbff && index + 1 < value.length;
    const code = pair ? 0x10000 + ((first - 0xd800) << 10) + value.charCodeAt(index + 1) - 0xdc00 : first;
    const size = pair ? 2 : 1;
    // Font-icon PUA, pictographs, dingbats/arrows and emoji modifiers have no
    // reliable action name. Never turn them into guessed labels such as Close.
    const decorative = code >= 0xe000 && code <= 0xf8ff || code >= 0xf0000 && code <= 0x10ffff || code >= 0x1f000 && code <= 0x1faff || code >= 0x2190 && code <= 0x27ff || code === 0x00d7 || code === 0x00f7 || code === 0x200d || code === 0x20e3 || code === 0xfe0e || code === 0xfe0f;
    if (!decorative) result += value.slice(index, index + size);
    index += size - 1;
  }
  return result;
}

/** Walk only already-rendered plain text/transparent fragments. Components,
 * images and unknown descendants remain opaque; their render is never called. */
export function buttonSlotLabel(nodes: readonly VNode[], explicit?: string): string | undefined {
  if (typeof explicit === 'string') { const name = boundedName(explicit); if (name) return name; }
  let visited = 0, text = '';
  const visit = (value: unknown, depth: number): boolean => {
    if (++visited > 64 || depth > 8) return false;
    if (typeof value === 'string' || typeof value === 'number' && Number.isFinite(value)) { text += String(value); return text.length <= 2048; }
    if (value === null || value === undefined || typeof value === 'boolean') return true;
    if (Array.isArray(value)) return value.every(child => visit(child, depth + 1));
    if (!isVNode(value)) return false;
    if (value.type === Comment) return true;
    if (value.props?.['aria-hidden'] === true || value.props?.['aria-hidden'] === 'true' || value.props?.['accessibility-hidden'] === true || value.props?.['accessibility-element'] === false) return true;
    if (value.type === Text || value.type === Fragment || value.type === 'text' || value.type === 'span') return visit(value.children, depth + 1);
    return false;
  };
  if (!visit(nodes, 0)) return;
  const name = boundedName(withoutDecorativeGlyphs(text));
  // Punctuation-only and font symbols are not actionable names. Preserve the
  // original child semantics until the application supplies an explicit label.
  return name && /[0-9A-Za-z\u00c0-\u02ff\u0370-\u052f\u0590-\u1fff\u2c00-\ud7ff\uf900-\ufdcf\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/.test(name) ? name : undefined;
}
