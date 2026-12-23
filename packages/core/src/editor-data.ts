import { MizarError } from './errors.ts';
import { sandboxUtf8Size } from './sandbox-files.mjs';
import { webViewFields, snapshotWebViewData } from './webview-context-validation.mjs';
import { validateOpenURL } from './system-validation.mjs';
import { editorImage, MAX_EDITOR_IMAGES } from './editor-image.ts';
import { editorImageAsset } from './editor-assets.ts';
import type { EditorAttributes, EditorDeltaOperation, EditorContentInput, EditorSelection, EditorContents, EditorContextOptions, EditorFormatOptions, EditorInsertLinkOptions } from './editor-context.ts';

export const inlineFormats = Object.freeze(['fontSize', 'fontFamily', 'backgroundColor'] as const);
export const blockFormats = Object.freeze(['heading', 'align', 'list', 'indent'] as const);
export const formats = Object.freeze(['bold', 'italic', 'underline', 'color', 'link', ...inlineFormats, ...blockFormats] as const);
export const editorFontFamilies = Object.freeze({ 'system-sans': 'system-ui,sans-serif', 'system-serif': 'ui-serif,serif', monospace: 'ui-monospace,monospace' } as const);
const fail = (output = false): never => { throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid bounded editor document data'); };
const utf8 = (value: string, maximum: number, output: boolean) => { try { if (sandboxUtf8Size(value) > maximum) fail(output); } catch { fail(output); } };
export function text(value: unknown, output = false): string { if (typeof value !== 'string') return fail(output); utf8(value, 16384, output); return value; }
/** Data only: parsing an explicit URL never loads or opens it. Output URLs must
 * already be canonical, so an untrusted document cannot smuggle a second HTML. */
export function editorLink(value: unknown, output = false): string {
  if (typeof value !== 'string' || /[\s\u0000-\u001f\u007f\\]/.test(value) || /%(?![0-9a-fA-F]{2})/.test(value)) return fail(output);
  utf8(value, 2048, output);
  try {
    const match = /^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?([/?#].*)?$/i.exec(value);
    if (!match) return fail(output);
    const [, scheme, host, port, suffix = ''] = match, protocol = scheme!.toLowerCase();
    // Only data is accepted here; HTTP does not gain an openURL/network port.
    validateOpenURL({ url: 'https://' + host + (port ? ':' + port : '') + suffix });
    if (!/^[a-zA-Z0-9\-._~:/?#\[\]@!$&()*+,;=%]*$/.test(suffix) || suffix.split(/[?#]/, 1)[0]!.split('/').some(part => /^(?:\.|%2e){1,2}$/i.test(part))) return fail(output);
    const tail = (suffix.startsWith('/') ? suffix : '/' + suffix).replace(/%[0-9a-f]{2}/gi, escape => escape.toUpperCase());
    const normalizedPort = port && !((protocol === 'https' && Number(port) === 443) || (protocol === 'http' && Number(port) === 80)) ? ':' + Number(port) : '';
    const canonical = protocol + '://' + host!.toLowerCase() + normalizedPort + tail;
    if (output && value !== canonical) return fail(output);
    utf8(canonical, 2048, output); return canonical;
  } catch { return fail(output); }
}
function boundary(value: string, position: number) { return !(position > 0 && position < value.length && /[\uD800-\uDBFF]/.test(value[position - 1]!) && /[\uDC00-\uDFFF]/.test(value[position]!)); }
export function editorSelection(input: unknown, currentText?: string, output = false): EditorSelection {
  const raw = webViewFields(input, ['start', 'end'], output);
  if (Object.keys(raw).length !== 2 || !Number.isSafeInteger(raw.start) || !Number.isSafeInteger(raw.end) || Number(raw.start) < 0 || Number(raw.end) < Number(raw.start) || Number(raw.end) > 16384) return fail(output);
  if (currentText !== undefined && (Number(raw.end) > currentText.length || !boundary(currentText, Number(raw.start)) || !boundary(currentText, Number(raw.end)))) return fail(output);
  return { start: Number(raw.start), end: Number(raw.end) };
}
export function editorOps(input: unknown, output = false): EditorDeltaOperation[] {
  const raw = snapshotWebViewData(input, output);
  if (!Array.isArray(raw) || raw.length > 512) return fail(output);
  let images = 0;
  const result: EditorDeltaOperation[] = raw.map(item => {
    const value = webViewFields(item, ['insert', 'attributes'], output);
    if (typeof value.insert !== 'string') {
      const embedding = webViewFields(value.insert, ['image'], output);
      if (Object.keys(value).length !== 1 || Object.keys(embedding).length !== 1 || ++images > MAX_EDITOR_IMAGES) return fail(output);
      const imageFields = webViewFields(embedding.image, ['base64', 'width', 'height', 'alt', 'assetId', 'mimeType', 'size'], output);
      return { insert: { image: imageFields.assetId === undefined ? editorImage(embedding.image, output) : editorImageAsset(embedding.image, output) } };
    }
    const insert = text(value.insert, output);
    if (!insert || Object.keys(value).length !== (value.attributes === undefined ? 1 : 2)) return fail(output);
    if (value.attributes === undefined) return { insert };
    const attrs = webViewFields(value.attributes, [...formats], output), attributes: EditorAttributes = {};
    for (const [name, value] of Object.entries(attrs)) {
      if (name === 'link') attributes.link = editorLink(value, output);
      else if (name === 'color' || name === 'backgroundColor') { if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return fail(output); attributes[name] = value.toLowerCase(); }
      else if (name === 'fontSize') { if (!Number.isSafeInteger(value) || Number(value) < 8 || Number(value) > 72) return fail(output); attributes.fontSize = Number(value); }
      else if (name === 'fontFamily') { if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(editorFontFamilies, value)) return fail(output); attributes.fontFamily = value as keyof typeof editorFontFamilies; }
      else if (name === 'heading') { if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 3) return fail(output); attributes.heading = Number(value) as 1 | 2 | 3; }
      else if (name === 'align') { if (!['left', 'center', 'right', 'justify'].includes(value as string)) return fail(output); attributes.align = value as NonNullable<EditorAttributes['align']>; }
      else if (name === 'list') { if (!['bullet', 'ordered'].includes(value as string)) return fail(output); attributes.list = value as NonNullable<EditorAttributes['list']>; }
      else if (name === 'indent') { if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 4) return fail(output); attributes.indent = Number(value) as 1 | 2 | 3 | 4; }
      else { if (typeof value !== 'boolean') return fail(output); (attributes as Record<string, unknown>)[name] = value; }
    }
    return { insert, attributes };
  });
  text(result.map(editorOpText).join(''), output);
  return editorBlockOps(result, output);
}
/** An embedded image occupies exactly one UTF16 object-replacement position. */
export function editorOpText(op: EditorDeltaOperation): string { return typeof op.insert === 'string' ? op.insert : '\uFFFC'; }
function escape(value: string) { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
type EditorBlockAttributes = Pick<EditorAttributes, 'heading' | 'align' | 'list' | 'indent'>;
export interface EditorBlockRow { runs: EditorDeltaOperation[]; newline?: Extract<EditorDeltaOperation, { insert: string }>; attributes: EditorBlockAttributes; start: number; end: number }
/** Newline remains actual text, never a synthetic sentinel. Images are immutable
 * atoms without attributes; only a real text/newline anchor owns block marks. */
export function editorBlockRows(ops: readonly EditorDeltaOperation[], output = false): EditorBlockRow[] {
  const rows: EditorBlockRow[] = []; let at = 0, row: EditorBlockRow = { runs: [], attributes: {}, start: 0, end: 0 };
  const collect = (attributes?: EditorAttributes) => { for (const key of blockFormats) if (attributes?.[key] !== undefined) { if (row.attributes[key] !== undefined && row.attributes[key] !== attributes[key]) fail(output); (row.attributes as Record<string, unknown>)[key] = attributes[key]; } };
  for (const op of ops) {
    if (typeof op.insert !== 'string') { row.runs.push(op); at++; continue; }
    const pieces = op.insert.split('\n');
    for (let i = 0; i < pieces.length; i++) {
      const insert = pieces[i]!;
      if (insert) { collect(op.attributes); row.runs.push({ insert, ...(op.attributes ? { attributes: op.attributes } : {}) }); at += insert.length; }
      if (i < pieces.length - 1) { collect(op.attributes); row.end = at; row.newline = { insert: '\n', ...(op.attributes ? { attributes: op.attributes } : {}) }; rows.push(row); at++; row = { runs: [], attributes: {}, start: at, end: at }; }
    }
  }
  row.end = at; rows.push(row); return rows;
}
function editorBlockOps(ops: EditorDeltaOperation[], output: boolean): EditorDeltaOperation[] {
  if (!ops.some(op => blockFormats.some(key => op.attributes?.[key] !== undefined))) return ops;
  const rows = editorBlockRows(ops, output); if (rows.length > 128) return fail(output);
  const result: EditorDeltaOperation[] = [];
  for (const row of rows) for (const op of [...row.runs, ...(row.newline ? [row.newline] : [])]) {
    if (typeof op.insert !== 'string') { result.push(op); continue; }
    const attributes = { ...op.attributes }; for (const key of blockFormats) delete attributes[key]; Object.assign(attributes, row.attributes);
    const previous = result[result.length - 1];
    if (previous && typeof previous.insert === 'string' && JSON.stringify(previous.attributes ?? {}) === JSON.stringify(attributes)) previous.insert += op.insert;
    else result.push(Object.keys(attributes).length ? { insert: op.insert, attributes } : { insert: op.insert });
  }
  if (result.length > 512) return fail(output); return result;
}
function editorRunHTML(op: EditorDeltaOperation): string {
    if (typeof op.insert !== 'string') {
      const image = op.insert.image;
      const source = 'assetId' in image ? 'mizar-editor-asset:' + image.assetId : 'data:image/png;base64,' + image.base64;
      return '<img src="' + source + '" width="' + image.width + '" height="' + image.height + '" alt="' + escape(image.alt) + '">';
    }
    let value = escape(op.insert).replace(/\n/g, '<br>');
    if (op.attributes?.bold) value = '<strong>' + value + '</strong>';
    if (op.attributes?.italic) value = '<em>' + value + '</em>';
    if (op.attributes?.underline) value = '<u>' + value + '</u>';
    if (op.attributes?.color) value = '<span style="color:' + op.attributes.color + '">' + value + '</span>';
    if (op.attributes?.fontSize) value = '<span style="font-size:' + op.attributes.fontSize + 'px">' + value + '</span>';
    if (op.attributes?.fontFamily) value = '<span style="font-family:' + editorFontFamilies[op.attributes.fontFamily] + '">' + value + '</span>';
    if (op.attributes?.backgroundColor) value = '<span style="background-color:' + op.attributes.backgroundColor + '">' + value + '</span>';
    if (op.attributes?.link) value = '<a href="' + escape(op.attributes.link) + '" rel="noopener noreferrer">' + value + '</a>';
    return value;
}
/** Byte-identical legacy HTML until a block attribute is actually present. Lists
 * are flat bounded paragraphs; a heading can compose inside its list item. */
export function editorHTML(ops: readonly EditorDeltaOperation[]) {
  if (!ops.some(op => blockFormats.some(key => op.attributes?.[key] !== undefined))) return '<p>' + (ops.map(editorRunHTML).join('') || '<br>') + '</p>';
  let html = '', list: string | undefined;
  for (const row of editorBlockRows(ops)) {
    const attrs = row.attributes, kind = attrs.list === 'bullet' ? 'ul' : attrs.list === 'ordered' ? 'ol' : undefined;
    if (kind !== list) { if (list) html += '</' + list + '>'; if (kind) html += '<' + kind + '>'; list = kind; }
    const tag = attrs.heading ? 'h' + attrs.heading : 'p';
    const style = (attrs.align ? 'text-align:' + attrs.align : '') + (attrs.indent ? (attrs.align ? ';' : '') + 'margin-left:' + attrs.indent * 24 + 'px' : '');
    const styleAttribute = style ? ' style="' + style + '"' : '', value = row.runs.map(editorRunHTML).join('') || '<br>';
    html += kind ? '<li' + styleAttribute + '>' + (attrs.heading ? '<' + tag + '>' + value + '</' + tag + '>' : value) + '</li>' : '<' + tag + styleAttribute + '>' + value + '</' + tag + '>';
  }
  return html + (list ? '</' + list + '>' : '');
}
function budget(value: EditorContents, output: boolean) { utf8(value.html, 32768, output); utf8(JSON.stringify(value), 60000, output); }
export function editorContentInput(input: unknown, output = false): EditorContentInput {
  const raw = webViewFields(input, ['text', 'ops'], output);
  if (Object.keys(raw).length !== 1) return fail(output);
  const ops = raw.text !== undefined ? (text(raw.text, output) ? [{ insert: raw.text as string }] : []) : editorOps(raw.ops, output);
  const currentText = ops.map(editorOpText).join('');
  budget({ text: currentText, html: editorHTML(ops), ops, revision: 0, selection: { start: 0, end: 0 } }, output);
  return raw.text !== undefined ? { text: currentText } : { ops };
}
export function editorContents(input: unknown): EditorContents {
  const raw = webViewFields(input, ['text', 'html', 'ops', 'revision', 'selection'], true);
  if (Object.keys(raw).length !== 5 || !Number.isSafeInteger(raw.revision) || Number(raw.revision) < 0 || typeof raw.html !== 'string') return fail(true);
  const ops = editorOps(raw.ops, true), currentText = text(raw.text, true);
  if (currentText !== ops.map(editorOpText).join('') || raw.html !== editorHTML(ops)) return fail(true);
  const result = { text: currentText, html: raw.html, ops, revision: Number(raw.revision), selection: editorSelection(raw.selection, currentText, true) };
  budget(result, true); return result;
}
export function snapshotEditorContextOptions(input: unknown = {}): EditorContextOptions & { timeout: number } {
  const raw = webViewFields(input, ['contents', 'timeout', 'signal']), timeout = raw.timeout === undefined ? 60000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000) return fail();
  const signal = raw.signal as AbortSignal | undefined;
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) return fail();
  return { contents: raw.contents === undefined ? { text: '' } : editorContentInput(raw.contents), timeout: Number(timeout), signal };
}
export function formatOptions(input: unknown): EditorFormatOptions {
  const raw = webViewFields(input, ['name', 'value']);
  if (Object.keys(raw).length !== 2 || !formats.includes(raw.name as typeof formats[number])) return fail();
  if (raw.name === 'link') return { name: 'link', value: raw.value === false ? false : editorLink(raw.value) };
  if (raw.name === 'color') { if (typeof raw.value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.value)) return fail(); return { name: 'color', value: raw.value.toLowerCase() }; }
  if (raw.name === 'backgroundColor') { if (raw.value === false) return { name: 'backgroundColor', value: false }; if (typeof raw.value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.value)) return fail(); return { name: 'backgroundColor', value: raw.value.toLowerCase() }; }
  if (raw.name === 'fontSize') { if (raw.value === false) return { name: 'fontSize', value: false }; if (!Number.isSafeInteger(raw.value) || Number(raw.value) < 8 || Number(raw.value) > 72) return fail(); return { name: 'fontSize', value: Number(raw.value) }; }
  if (raw.name === 'fontFamily') { if (raw.value === false) return { name: 'fontFamily', value: false }; if (typeof raw.value !== 'string' || !Object.prototype.hasOwnProperty.call(editorFontFamilies, raw.value)) return fail(); return { name: 'fontFamily', value: raw.value }; }
  if (raw.name === 'heading') { if (raw.value === false) return { name: 'heading', value: false }; if (!Number.isSafeInteger(raw.value) || Number(raw.value) < 1 || Number(raw.value) > 3) return fail(); return { name: 'heading', value: Number(raw.value) }; }
  if (raw.name === 'align') { if (raw.value === false) return { name: 'align', value: false }; if (!['left', 'center', 'right', 'justify'].includes(raw.value as string)) return fail(); return { name: 'align', value: raw.value as string }; }
  if (raw.name === 'list') { if (raw.value === false) return { name: 'list', value: false }; if (!['bullet', 'ordered'].includes(raw.value as string)) return fail(); return { name: 'list', value: raw.value as string }; }
  if (raw.name === 'indent') { if (raw.value === false || raw.value === 0) return { name: 'indent', value: false }; if (!Number.isSafeInteger(raw.value) || Number(raw.value) < 1 || Number(raw.value) > 4) return fail(); return { name: 'indent', value: Number(raw.value) }; }
  if (typeof raw.value !== 'boolean') return fail();
  return { name: raw.name as EditorFormatOptions['name'], value: raw.value };
}
export function insertLinkOptions(input: unknown): EditorInsertLinkOptions {
  const raw = webViewFields(input, ['text', 'url']);
  if (Object.keys(raw).length !== 2) return fail();
  const label = text(raw.text); if (!label) return fail();
  return { text: label, url: editorLink(raw.url) };
}

